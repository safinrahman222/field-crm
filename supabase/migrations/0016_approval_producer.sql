-- 0016_approval_producer.sql
-- Purpose: make the approval inbox actually receive work (BUG-001 + BUG-007),
--          and give the PWA a safe way to append an audit entry (BUG-002, DB half).
-- Safe to re-run: functions use CREATE OR REPLACE, triggers are dropped first.
--
-- Plain English: before this file, public.raise_approval() existed and was granted
-- to authenticated users, but NOTHING ever called it. So an attendance exception
-- or a newly registered customer never appeared in a manager's Approval Inbox.
-- These AFTER INSERT triggers call it automatically on the server, which also
-- covers offline rows that arrive later through the sync outbox.
--
-- ===========================================================================
-- CANONICAL subject_type VALUES (SINGULAR - do not pluralise)
-- ===========================================================================
--   'punch_exception'      -> one public.punch_exceptions row
--   'customer'            -> one public.customers row
--   'daily_sales_report'  -> one public.daily_sales_reports row (already in 0013)
-- trg_approval_decided() in 0013 matches these strings exactly, and its
-- approval_audit.evidence_snapshot CASE uses them too. The frontend repo must
-- use the same singular strings. This is the single source of truth.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Approval producer for attendance exceptions (ATT-07/08/12, APR-01/02/05)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_punch_exception_approval_producer()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_requester uuid;
  v_type      public.approval_type;
BEGIN
  IF TG_OP <> 'INSERT' THEN RETURN NEW; END IF;
  IF NEW.status IS DISTINCT FROM 'pending'::public.request_status THEN RETURN NEW; END IF;
  IF NEW.request_type::text NOT IN ('geofence_exception','field_punch','regularization') THEN
    RETURN NEW;
  END IF;

  v_requester := COALESCE(NEW.employee_id, auth.uid());
  -- A row with no owner cannot be routed to a manager; never abort the punch.
  IF v_requester IS NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_requester) THEN
    RETURN NEW;
  END IF;

  -- request_type and approval_type are DIFFERENT enums. 'geofence_exception' has
  -- no direct equivalent in approval_type, so map it to 'attendance_exception'.
  -- A blind NEW.request_type::public.approval_type cast would throw 22P02 here.
  v_type := CASE NEW.request_type::text
    WHEN 'geofence_exception' THEN 'attendance_exception'::public.approval_type
    WHEN 'field_punch'       THEN 'field_punch'::public.approval_type
    WHEN 'regularization'    THEN 'regularization'::public.approval_type
    ELSE NULL
  END;
  IF v_type IS NULL THEN RETURN NEW; END IF;

  -- Approval creation is best-effort. The nested block turns ANY failure into a
  -- warning so an offline-synced punch/visit insert is never rolled back.
  BEGIN
    -- Idempotency: an outbox replay must not create a second pending approval.
    IF EXISTS (
      SELECT 1 FROM public.approvals a
       WHERE a.subject_type = 'punch_exception'
         AND a.subject_id = NEW.id
         AND a.status = 'pending'
    ) THEN
      RETURN NEW;
    END IF;

    PERFORM public.raise_approval(
      p_type         => v_type,
      p_requester    => v_requester,
      p_subject_type => 'punch_exception',
      p_subject_id   => NEW.id
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Approval producer skipped for punch_exception %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_punch_exception_approval_producer ON public.punch_exceptions;
CREATE TRIGGER trg_punch_exception_approval_producer
  AFTER INSERT ON public.punch_exceptions
  FOR EACH ROW EXECUTE FUNCTION public.fn_punch_exception_approval_producer();

-- ---------------------------------------------------------------------------
-- 2. Approval producer for field-registered customers (CUS-06)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_customer_approval_producer()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_requester uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN RETURN NEW; END IF;
  IF NEW.source IS DISTINCT FROM 'field_registration' THEN RETURN NEW; END IF;
  IF NEW.registration_status IS DISTINCT FROM 'pending'::public.request_status THEN
    RETURN NEW;
  END IF;

  v_requester := COALESCE(NEW.owner_id, NEW.created_by, auth.uid());
  IF v_requester IS NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_requester) THEN
    RETURN NEW;
  END IF;

  BEGIN
    IF EXISTS (
      SELECT 1 FROM public.approvals a
       WHERE a.subject_type = 'customer'
         AND a.subject_id = NEW.id
         AND a.status = 'pending'
    ) THEN
      RETURN NEW;
    END IF;

    PERFORM public.raise_approval(
      p_type         => 'new_customer'::public.approval_type,
      p_requester    => v_requester,
      p_subject_type => 'customer',
      p_subject_id   => NEW.id
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Approval producer skipped for customer %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_approval_producer ON public.customers;
CREATE TRIGGER trg_customer_approval_producer
  AFTER INSERT ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.fn_customer_approval_producer();

-- ---------------------------------------------------------------------------
-- 3. Narrow client audit wrapper (BUG-002, DB half)
-- ---------------------------------------------------------------------------
-- public.write_audit() is deliberately revoked from PUBLIC and granted only to
-- service_role (0013), so a browser cannot call it. This wrapper is the ONLY
-- client-reachable entry point. It derives the actor from the verified JWT
-- (auth.uid()) and NEVER accepts a caller-supplied actor argument.
--
-- PostgREST RPC contract (frontend-builder must use EXACTLY these names):
--   supabase.rpc('client_write_audit', {
--     p_event, p_entity_type, p_before, p_after, p_entity_id, p_result
--   })
-- There is no p_entity parameter; the broken 'audit_event' outbox fallback must
-- be removed from the sync engine because no such table exists.
CREATE OR REPLACE FUNCTION public.client_write_audit(
  p_event       text,
  p_entity_type text DEFAULT NULL,
  p_before      jsonb DEFAULT NULL,
  p_after       jsonb DEFAULT NULL,
  p_entity_id   uuid DEFAULT NULL,
  p_result      text DEFAULT 'success'
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to write an audit entry'
      USING ERRCODE = '42501';
  END IF;
  IF p_event IS NULL OR btrim(p_event) = '' OR length(p_event) > 120 THEN
    RAISE EXCEPTION 'p_event must be 1-120 characters' USING ERRCODE = '22023';
  END IF;
  IF p_entity_type IS NOT NULL AND length(p_entity_type) > 120 THEN
    RAISE EXCEPTION 'p_entity_type is too long' USING ERRCODE = '22023';
  END IF;
  IF p_result IS NULL OR p_result NOT IN ('success','denied','error') THEN
    RAISE EXCEPTION 'p_result must be success, denied or error' USING ERRCODE = '22023';
  END IF;

  PERFORM public.write_audit(
    p_event       => btrim(p_event),
    p_entity_type => p_entity_type,
    p_before      => p_before,
    p_after       => p_after,
    p_entity_id   => p_entity_id,
    p_result      => p_result,
    p_actor       => auth.uid()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION
  public.client_write_audit(text, text, jsonb, jsonb, uuid, text) TO authenticated;
