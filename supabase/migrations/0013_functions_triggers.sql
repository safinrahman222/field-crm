-- 0013_functions_triggers.sql
-- Purpose: SECURITY DEFINER helpers, server-side RPCs, triggers, finance views and grants.
-- Design reference: sections 4.8, 4.9, 4.2/4.5/4.7 (views), 8.4 (Edge Function split).
-- Safe to re-run: every function uses CREATE OR REPLACE, every trigger is dropped first.
--
-- IMPORTANT: all helpers are SECURITY DEFINER with a fixed search_path. This lets a
-- policy ask "is this user a manager?" by reading user_roles WITHOUT that read being
-- filtered by the very policy being evaluated (the classic recursive-RLS bug).
-- auth.uid() is always written with its schema prefix because it lives in auth, not public.

-- ---------------------------------------------------------------------------
-- 1. Identity and hierarchy helpers (design section 4.8)
-- ---------------------------------------------------------------------------

-- Returns the current auth user id. profiles.id deliberately equals auth.users.id.
CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT auth.uid();
$$;

-- Returns the organisation of a user (defaults to the current user).
-- Used by policies and by write_audit, so org_id can never be trusted from the client.
CREATE OR REPLACE FUNCTION public.current_org_id(p_user_id uuid DEFAULT auth.uid())
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT p.org_id FROM public.profiles p WHERE p.id = p_user_id LIMIT 1;
$$;

-- True when the current user holds the given role. Never read user_roles directly
-- from a policy; always call this function instead (avoids recursive RLS).
CREATE OR REPLACE FUNCTION public.has_role(p_code public.role_code)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = auth.uid() AND ur.role_code = p_code
  );
$$;

-- Direct AND indirect reports of a manager. The path array stops an accidental
-- reporting-line cycle from looping forever.
CREATE OR REPLACE FUNCTION public.get_report_ids(p_manager uuid)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  WITH RECURSIVE reports(id, path) AS (
    SELECT p.id, ARRAY[p.id]
      FROM public.profiles p
     WHERE p.manager_id = p_manager
    UNION ALL
    SELECT p.id, r.path || p.id
      FROM public.profiles p
      JOIN reports r ON p.manager_id = r.id
     WHERE NOT (p.id = ANY (r.path))
  )
  SELECT id FROM reports;
$$;

-- True when target reports directly to the current user (TSK-02 assignment rule).
CREATE OR REPLACE FUNCTION public.is_direct_report(p_target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_target AND p.manager_id = auth.uid()
  );
$$;

-- Territories assigned to the current user (customer visibility for employees).
CREATE OR REPLACE FUNCTION public.my_territory_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT ut.territory_id FROM public.user_territories ut WHERE ut.user_id = auth.uid();
$$;

-- Login gate: active profile and active account status.
CREATE OR REPLACE FUNCTION public.is_active_employee()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.is_active = true AND p.account_status = 'active'
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Audit writer (privileged; only service role / other definer functions call it)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.write_audit(
  p_event       text,
  p_entity_type text DEFAULT NULL,
  p_before      jsonb DEFAULT NULL,
  p_after       jsonb DEFAULT NULL,
  p_entity_id   uuid DEFAULT NULL,
  p_result      text DEFAULT 'success',
  p_actor       uuid DEFAULT auth.uid()
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_role    public.role_code;
  v_ip      inet;
  v_headers text;
  v_org     uuid;
BEGIN
  -- Choose the primary role; fall back to any role for multi-role users.
  SELECT ur.role_code INTO v_role FROM public.user_roles ur
   WHERE ur.user_id = p_actor AND ur.is_primary = true LIMIT 1;
  IF v_role IS NULL THEN
    SELECT ur.role_code INTO v_role FROM public.user_roles ur
     WHERE ur.user_id = p_actor LIMIT 1;
  END IF;

  -- Supabase puts request headers in a GUC. Parsing is best-effort: an absent or
  -- malformed header must never block the business write.
  BEGIN
    v_headers := current_setting('request.headers', true);
    IF v_headers IS NOT NULL AND v_headers <> '' THEN
      v_ip := nullif(split_part(v_headers::jsonb ->> 'x-forwarded-for', ',', 1), '')::inet;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_ip := NULL;
  END;

  -- Fallback for calls made by the service role (no JWT): single-tenant org.
  v_org := COALESCE(public.current_org_id(p_actor),
                    (SELECT o.id FROM public.organisations o ORDER BY o.created_at LIMIT 1));

  INSERT INTO public.audit_log
    (org_id, event_type, actor_id, actor_role, device_id, ip, "timestamp",
     entity_type, entity_id, before_summary, after_summary, result)
  VALUES
    (v_org, p_event, p_actor, v_role, NULL, v_ip, now(),
     p_entity_type, p_entity_id, p_before, p_after, COALESCE(p_result, 'success'));
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Notification helper (used by approvals, login gate and the alert engine)
-- ---------------------------------------------------------------------------
-- One alert per recipient/event/record/day: prevents duplicate spam when the
-- scheduled Edge Function runs more than once.
CREATE OR REPLACE FUNCTION public.raise_notification(
  p_org          uuid,
  p_recipient    uuid,
  p_event        public.notification_event,
  p_title        text,
  p_body         text DEFAULT NULL,
  p_related_type text DEFAULT NULL,
  p_related_id   uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_recipient IS NULL THEN RETURN false; END IF;
  IF EXISTS (
    SELECT 1 FROM public.notifications n
     WHERE n.recipient_id = p_recipient
       AND n.event_type = p_event
       AND n.related_id IS NOT DISTINCT FROM p_related_id
       AND n.created_at >= current_date::timestamptz
  ) THEN
    RETURN false;
  END IF;

  INSERT INTO public.notifications
    (id, org_id, recipient_id, event_type, title, body,
     related_type, related_id, deep_link, is_read, created_at)
  VALUES
    (gen_random_uuid(), p_org, p_recipient, p_event, left(p_title, 200), left(p_body, 1000),
     p_related_type, p_related_id,
     CASE WHEN p_related_type IS NULL OR p_related_id IS NULL
          THEN NULL ELSE '/' || p_related_type || '/' || p_related_id::text END,
     false, now());
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Approval creation (ADM/ATT/CUS flows; client cannot INSERT into approvals)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.raise_approval(
  p_type         public.approval_type,
  p_requester    uuid,
  p_subject_type text,
  p_subject_id   uuid,
  p_sla_hours    integer DEFAULT 24
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_id      uuid := gen_random_uuid();
  v_manager uuid;
  v_org     uuid;
  v_admin   uuid;
BEGIN
  -- A user may only raise a request for themselves; admins may raise on behalf
  -- of someone, which is needed when correcting a record in the web console.
  IF auth.uid() IS DISTINCT FROM p_requester AND NOT public.has_role('admin') THEN
    RAISE EXCEPTION 'You cannot raise an approval for another user'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.manager_id, p.org_id INTO v_manager, v_org
    FROM public.profiles p WHERE p.id = p_requester;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Requester profile not found' USING ERRCODE = '23503';
  END IF;

  INSERT INTO public.approvals
    (id, org_id, type, requester_id, subject_type, subject_id,
     assigned_to, status, sla_due_at, remarks, created_at, updated_at)
  VALUES
    (v_id, v_org, p_type, p_requester, p_subject_type, p_subject_id,
     v_manager, 'pending',
     now() + make_interval(hours => GREATEST(COALESCE(p_sla_hours, 24), 1)),
     '', now(), now());

  -- Route to the reporting manager; if none is set, fall back to an admin.
  IF v_manager IS NOT NULL THEN
    PERFORM public.raise_notification(
      v_org, v_manager, 'approval_pending', 'Approval request pending',
      'A new ' || p_type::text || ' request is waiting for your decision.',
      'approvals', v_id);
  ELSE
    FOR v_admin IN
      SELECT ur.user_id FROM public.user_roles ur WHERE ur.role_code = 'admin'
    LOOP
      PERFORM public.raise_notification(
        v_org, v_admin, 'approval_pending', 'Approval request pending',
        'A new ' || p_type::text || ' request needs a decision (no manager assigned).',
        'approvals', v_id);
    END LOOP;
  END IF;

  PERFORM public.write_audit('approval_raised', 'approvals', NULL,
    jsonb_build_object('id', v_id, 'type', p_type, 'subject_id', p_subject_id), v_id);
  RETURN v_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Admin employee creation (ADM-01)
--    Supabase Auth creates the login; this function creates the matching profile,
--    role and territory assignment in ONE privileged step with a trusted org_id.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_employee_profile(
  p_user_id       uuid,
  p_employee_code text,
  p_full_name     text,
  p_email         text,
  p_role          public.role_code DEFAULT 'employee',
  p_manager_id    uuid DEFAULT NULL,
  p_mobile        text DEFAULT NULL,
  p_designation   text DEFAULT NULL,
  p_department    text DEFAULT NULL,
  p_shift_id      uuid DEFAULT NULL,
  p_territory_ids uuid[] DEFAULT '{}'::uuid[]
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_org     uuid;
  v_terr    uuid;
BEGIN
  IF NOT public.has_role('admin') THEN
    RAISE EXCEPTION 'Only an admin may create employee profiles' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR btrim(p_employee_code) = '' OR btrim(p_full_name) = ''
     OR btrim(p_email) = '' THEN
    RAISE EXCEPTION 'user_id, employee_code, full_name and email are required'
      USING ERRCODE = '22023';
  END IF;
  v_org := public.current_org_id(); -- never take org_id from the client
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'No organisation configured' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.profiles
    (id, org_id, employee_code, full_name, email, mobile, designation,
     department, manager_id, shift_id, account_status, created_at, updated_at)
  VALUES
    (p_user_id, v_org, p_employee_code, p_full_name, p_email, p_mobile,
     p_designation, p_department, p_manager_id, p_shift_id, 'invited', now(), now());

  INSERT INTO public.user_roles (user_id, role_code, is_primary, granted_by)
  VALUES (p_user_id, p_role, true, auth.uid());

  FOREACH v_terr IN ARRAY COALESCE(p_territory_ids, ARRAY[]::uuid[]) LOOP
    INSERT INTO public.user_territories (user_id, territory_id)
    VALUES (p_user_id, v_terr)
    ON CONFLICT DO NOTHING;
  END LOOP;

  PERFORM public.write_audit('employee_created', 'profiles', NULL,
    jsonb_build_object('user_id', p_user_id, 'employee_code', p_employee_code,
                       'role', p_role), p_user_id);
  RETURN p_user_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Attendance calculation (ATT-10/11/15)
--    Sums paired in/out punches against the employee's shift policy, then writes
--    the daily summary. Called by triggers and by admin corrections.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recompute_attendance(p_employee uuid, p_day date)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp SET TimeZone = 'UTC'
AS $$
DECLARE
  v_org         uuid;
  v_shift_id    uuid;
  v_region      text;
  v_start       time;
  v_end         time;
  v_grace       int;
  v_min_hours   numeric(4,2);
  v_over        int;
  v_target      int;
  v_total       int := 0;
  v_office      int := 0;
  v_field       int := 0;
  v_minutes     int;
  v_open_in     timestamptz := NULL;
  v_has_in      boolean := false;
  v_has_out     boolean := false;
  v_first_local time;
  v_last_local  time;
  v_status      public.attendance_status := 'absent';
  v_is_holiday  boolean := false;
  v_is_weekoff  boolean := false;
  v_source      text := 'system';
  v_punch       record;
BEGIN
  SELECT p.org_id, p.shift_id, p.region INTO v_org, v_shift_id, v_region
    FROM public.profiles p WHERE p.id = p_employee;
  IF v_org IS NULL THEN RETURN; END IF; -- unknown employee: nothing to calculate

  SELECT s.start_local, s.end_local, s.grace_minutes,
         s.min_hours_for_full_day, s.overtime_after_minutes
    INTO v_start, v_end, v_grace, v_min_hours, v_over
    FROM public.shifts s WHERE s.id = v_shift_id;

  -- Sensible defaults keep the calculation running before HR configures a shift.
  v_start     := COALESCE(v_start, time '09:00');
  v_end       := COALESCE(v_end, time '18:00');
  v_grace     := COALESCE(v_grace, 15);
  v_min_hours := COALESCE(v_min_hours, 8);
  v_over      := COALESCE(v_over, 480);
  v_target    := GREATEST(ROUND(v_min_hours * 60)::int, 1);

  -- Pair punches in chronological order. An unmatched "in" is not counted: an
  -- open session is not worked time yet. device_tz_offset converts UTC back to
  -- the device's wall clock for the late/early comparison (design Q7).
  FOR v_punch IN
    SELECT pu.*, g.type AS geofence_type
      FROM public.punches pu
      LEFT JOIN public.geofences g ON g.id = pu.geofence_id
     WHERE pu.employee_id = p_employee
       AND pu.device_ts >= p_day::timestamptz
       AND pu.device_ts < (p_day + 1)::timestamptz
     ORDER BY pu.device_ts ASC, pu.session_seq ASC NULLS LAST, pu.created_at ASC
  LOOP
    IF v_punch.punch_type = 'in' THEN
      IF v_open_in IS NULL THEN
        v_open_in := v_punch.device_ts;
        v_has_in := true;
        v_first_local := (v_punch.device_ts
                          + make_interval(mins => v_punch.device_tz_offset))::time;
      END IF;
    ELSIF v_punch.punch_type = 'out' AND v_open_in IS NOT NULL THEN
      v_minutes := GREATEST(
        (EXTRACT(EPOCH FROM (v_punch.device_ts - v_open_in)) / 60)::int, 0);
      -- Office time vs field time: office punches use an office/plant/warehouse
      -- geofence; anything else counts as field minutes.
      IF COALESCE(v_punch.geofence_type, 'customer_site') IN ('office','plant','warehouse') THEN
        v_office := v_office + v_minutes;
      ELSE
        v_field := v_field + v_minutes;
      END IF;
      v_total := v_total + v_minutes;
      v_last_local := (v_punch.device_ts
                       + make_interval(mins => v_punch.device_tz_offset))::time;
      v_open_in := NULL;
      v_has_out := true;
    END IF;
  END LOOP;

  SELECT EXISTS (
    SELECT 1 FROM public.holidays h
     WHERE h.org_id = v_org AND h.holiday_date = p_day
       AND (h.applies_to_region IS NULL
            OR h.applies_to_region = v_region
            OR h.is_weekly_off = true)
  ) INTO v_is_holiday;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    CROSS JOIN LATERAL unnest(COALESCE(p.weekly_off_pattern, ARRAY[]::smallint[])) AS w(weekday)
     WHERE p.id = p_employee
       AND w.weekday = EXTRACT(ISODOW FROM p_day)::smallint
  ) INTO v_is_weekoff;

  IF v_is_holiday THEN
    v_status := 'holiday';
  ELSIF v_is_weekoff THEN
    v_status := 'week_off';
  ELSIF NOT v_has_in THEN
    v_status := 'absent';
  ELSIF v_first_local > (v_start + make_interval(mins => v_grace))::time THEN
    v_status := 'late';
  ELSIF v_has_out AND v_last_local < (v_end - make_interval(mins => v_grace))::time THEN
    v_status := 'early_out';
  ELSIF v_total >= v_target THEN
    v_status := CASE WHEN v_field > 0
                     THEN 'present_field'::public.attendance_status
                     ELSE 'present_office'::public.attendance_status END;
  ELSE
    v_status := 'half_day';
  END IF;

  -- An approved exception overrides the computed classification source.
  IF EXISTS (
    SELECT 1 FROM public.punch_exceptions pe
     WHERE pe.employee_id = p_employee AND pe.att_date = p_day
       AND pe.status = 'approved'
  ) THEN
    v_source := 'approved';
  END IF;

  INSERT INTO public.attendance
    (id, org_id, employee_id, att_date, status, total_duty_minutes, field_minutes,
     overtime_minutes, shortfall_minutes, is_closed, classification_source,
     computed_at, created_at, updated_at)
  VALUES
    (gen_random_uuid(), v_org, p_employee, p_day, v_status, v_total, v_field,
     GREATEST(v_total - v_over, 0),
     CASE WHEN v_is_holiday OR v_is_weekoff THEN 0 ELSE GREATEST(v_target - v_total, 0) END,
     v_has_out, v_source, now(), now(), now())
  ON CONFLICT (employee_id, att_date) DO UPDATE SET
     status            = EXCLUDED.status,
     total_duty_minutes= EXCLUDED.total_duty_minutes,
     field_minutes     = EXCLUDED.field_minutes,
     overtime_minutes  = EXCLUDED.overtime_minutes,
     shortfall_minutes = EXCLUDED.shortfall_minutes,
     is_closed         = EXCLUDED.is_closed,
     classification_source = CASE WHEN attendance.classification_source = 'approved'
                                  THEN 'approved' ELSE EXCLUDED.classification_source END,
     computed_at       = now(),
     updated_at        = now();
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Login device check (AUTH-04). Atomic verify + audit, called by Edge Function.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_login_device(
  p_device_uid uuid,
  p_user_id    uuid DEFAULT auth.uid()
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile record;
  v_device  record;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'No authenticated user' USING ERRCODE = '42501';
  END IF;
  -- With a user JWT the caller may only check their own binding; the service
  -- role (no JWT) may check any user because it calls this from a trusted function.
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id
     AND NOT public.has_role('admin') THEN
    RAISE EXCEPTION 'You cannot check device binding for another user'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND OR v_profile.is_active = false OR v_profile.account_status <> 'active' THEN
    PERFORM public.write_audit('login_denied', 'profiles', NULL,
      jsonb_build_object('reason', 'account_inactive'), p_user_id, 'denied', p_user_id);
    RETURN jsonb_build_object('ok', false, 'reason', 'account_inactive');
  END IF;

  SELECT * INTO v_device FROM public.devices
   WHERE device_uid = p_device_uid AND user_id = p_user_id;
  IF NOT FOUND OR v_device.binding_status <> 'approved' THEN
    PERFORM public.write_audit('login_denied', 'devices', NULL,
      jsonb_build_object('device_uid', p_device_uid, 'reason', 'device_unregistered'),
      p_user_id, 'denied', p_user_id);
    PERFORM public.raise_notification(
      v_profile.org_id, p_user_id, 'device_unregistered',
      'Unregistered device', 'A sign-in attempt was blocked from an unregistered device.',
      'devices', p_user_id);
    RETURN jsonb_build_object('ok', false, 'reason', 'device_unregistered');
  END IF;

  UPDATE public.devices SET last_seen_at = now() WHERE id = v_device.id;
  PERFORM public.write_audit('login_success', 'devices', NULL,
    jsonb_build_object('device_uid', p_device_uid, 'device_id', v_device.id),
    v_device.id, 'success', p_user_id);
  RETURN jsonb_build_object('ok', true, 'user_id', p_user_id,
                            'org_id', v_profile.org_id, 'device_id', v_device.id);
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Rule-based alert evaluation (COM-04). Invoked by evaluate-alerts Edge Function.
--    Every rule is isolated: one bad condition_json cannot stop the other rules.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.evaluate_alert_rules()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET TimeZone = 'UTC'
AS $$
DECLARE
  v_rule        record;
  v_row         record;
  v_recipient   uuid;
  v_subject     uuid;
  v_recipients  uuid[];
  v_created     int := 0;
  v_rules       int := 0;
  v_errors      int := 0;
  v_threshold   int;
  v_cutoff      text;
  v_org_tz      text;
  v_min_pct     numeric;
  v_planned     int;
  v_actual      int;
BEGIN
  FOR v_rule IN SELECT * FROM public.alert_rules WHERE is_active = true LOOP
    v_rules := v_rules + 1;
    BEGIN
      -- Recipients = explicit user ids plus every user holding a configured role.
      v_recipients := ARRAY(
        SELECT DISTINCT u.rid
          FROM unnest(
            COALESCE(v_rule.recipient_user_ids, ARRAY[]::uuid[]) ||
            ARRAY(SELECT ur.user_id FROM public.user_roles ur
                   WHERE ur.role_code = ANY (COALESCE(v_rule.recipients_role,
                                                      ARRAY[]::public.role_code[])))
          ) AS u(rid)
      );

      CASE v_rule.rule_type
        WHEN 'missed_punch' THEN
          FOR v_subject IN
            SELECT p.id FROM public.profiles p
             WHERE p.is_active = true AND p.account_status = 'active'
               AND NOT EXISTS (
                 SELECT 1 FROM public.punches pu
                  WHERE pu.employee_id = p.id
                    AND pu.device_ts >= current_date::timestamptz
                    AND pu.device_ts < (current_date + 1)::timestamptz)
          LOOP
            FOREACH v_recipient IN ARRAY v_recipients LOOP
              IF public.raise_notification(v_rule.org_id, v_recipient, 'missed_punch',
                   'Missed punch', 'No punch was recorded today for an employee.',
                   'profiles', v_subject) THEN v_created := v_created + 1; END IF;
            END LOOP;
          END LOOP;

        WHEN 'geofence_breach' THEN
          v_threshold := COALESCE((v_rule.condition_json ->> 'lookback_hours')::int, 24);
          FOR v_row IN
            SELECT pu.employee_id, pu.id AS punch_id
              FROM public.punches pu
             WHERE pu.geofence_result = 'outside'
               AND pu.server_ts > now() - make_interval(hours => GREATEST(v_threshold, 1))
               AND NOT EXISTS (
                 SELECT 1 FROM public.punch_exceptions pe
                  WHERE pe.punch_id = pu.id AND pe.status = 'approved')
          LOOP
            FOREACH v_recipient IN ARRAY v_recipients LOOP
              IF public.raise_notification(v_rule.org_id, v_recipient, 'geofence_breach',
                   'Geofence breach', 'A punch was recorded outside its geofence.',
                   'punches', v_row.punch_id) THEN v_created := v_created + 1; END IF;
            END LOOP;
          END LOOP;

        WHEN 'overdue_task' THEN
          FOR v_row IN
            SELECT t.id, t.assignee_id, t.title FROM public.tasks t
             WHERE t.status NOT IN ('done','deferred') AND t.due_at < now()
          LOOP
            FOREACH v_recipient IN ARRAY v_recipients LOOP
              IF public.raise_notification(v_rule.org_id, v_recipient, 'overdue_task',
                   'Overdue task', 'A task is past its due time: ' || left(v_row.title, 120),
                   'tasks', v_row.id) THEN v_created := v_created + 1; END IF;
            END LOOP;
          END LOOP;

        WHEN 'missed_visit' THEN
          FOR v_row IN
            SELECT be.id AS entry_id, bp.employee_id, c.name AS customer_name
              FROM public.beat_entries be
              JOIN public.beat_plans bp ON bp.id = be.plan_id
              LEFT JOIN public.customers c ON c.id = be.customer_id
             WHERE bp.plan_date < current_date
               AND be.miss_reason_code IS NULL
               AND NOT EXISTS (SELECT 1 FROM public.visits v WHERE v.beat_entry_id = be.id)
          LOOP
            FOREACH v_recipient IN ARRAY v_recipients LOOP
              IF public.raise_notification(v_rule.org_id, v_recipient, 'missed_visit',
                   'Missed visit', 'A planned visit was not covered: ' || left(COALESCE(v_row.customer_name,'client'), 100),
                   'beat_entries', v_row.entry_id) THEN v_created := v_created + 1; END IF;
            END LOOP;
          END LOOP;

        WHEN 'low_coverage' THEN
          v_min_pct := COALESCE((v_rule.condition_json ->> 'min_coverage_pct')::numeric, 80);
          FOR v_row IN
            SELECT bp.employee_id,
                   count(be.id)::int AS planned,
                   count(DISTINCT v.id)::int AS actual
              FROM public.beat_plans bp
              JOIN public.beat_entries be ON be.plan_id = bp.id
              LEFT JOIN public.visits v ON v.beat_entry_id = be.id
             WHERE bp.plan_date = current_date
             GROUP BY bp.employee_id
          LOOP
            IF v_row.planned > 0
               AND (v_row.actual::numeric * 100 / v_row.planned) < v_min_pct THEN
              FOREACH v_recipient IN ARRAY v_recipients LOOP
                IF public.raise_notification(v_rule.org_id, v_recipient, 'low_coverage',
                     'Low beat coverage', 'Today''s planned coverage is below threshold.',
                     'profiles', v_row.employee_id) THEN v_created := v_created + 1; END IF;
              END LOOP;
            END IF;
          END LOOP;

        WHEN 'dsr_cutoff' THEN
          v_cutoff := COALESCE(v_rule.condition_json ->> 'cutoff_local', '21:00');
          v_org_tz := (SELECT o.timezone FROM public.organisations o WHERE o.id = v_rule.org_id);
          IF (now() AT TIME ZONE COALESCE(v_org_tz, 'UTC'))::time >= v_cutoff::time THEN
            FOR v_subject IN
              SELECT d.employee_id FROM public.daily_sales_reports d
               WHERE d.report_date = current_date - 1
                 AND d.status IN ('draft','pending')
            LOOP
              FOREACH v_recipient IN ARRAY v_recipients LOOP
                IF public.raise_notification(v_rule.org_id, v_recipient, 'dsr_cutoff',
                     'Daily report overdue', 'Yesterday''s daily sales report was not submitted.',
                     'profiles', v_subject) THEN v_created := v_created + 1; END IF;
              END LOOP;
            END LOOP;
          END IF;

        WHEN 'idle' THEN
          v_threshold := COALESCE((v_rule.condition_json ->> 'idle_minutes')::int, 120);
          FOR v_subject IN
            SELECT p.id FROM public.profiles p
             WHERE p.is_active = true AND p.account_status = 'active'
               AND NOT EXISTS (
                 SELECT 1 FROM public.punches pu
                  WHERE pu.employee_id = p.id
                    AND pu.server_ts > now() - make_interval(mins => GREATEST(v_threshold,1)))
               AND NOT EXISTS (
                 SELECT 1 FROM public.visits v
                  WHERE v.employee_id = p.id
                    AND v.check_in_server_ts > now() - make_interval(mins => GREATEST(v_threshold,1)))
          LOOP
            FOREACH v_recipient IN ARRAY v_recipients LOOP
              IF public.raise_notification(v_rule.org_id, v_recipient, 'idle',
                   'No field activity', 'An employee has had no recorded activity recently.',
                   'profiles', v_subject) THEN v_created := v_created + 1; END IF;
            END LOOP;
          END LOOP;
      END CASE;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
      -- Keep going: a malformed threshold must not disable the other rules.
    END;
  END LOOP;

  RETURN jsonb_build_object('rules_evaluated', v_rules,
                            'notifications_created', v_created,
                            'rule_errors', v_errors);
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. Trigger functions
-- ---------------------------------------------------------------------------

-- Shared updated_at maintenance. Checks the column exists so the same function
-- can be attached to every table safely.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = TG_TABLE_NAME
       AND column_name = 'updated_at') THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

-- Never trust a client-supplied org_id: force it to the caller's organisation on
-- INSERT and refuse changes on UPDATE. Service-role inserts (no JWT) are left alone.
CREATE OR REPLACE FUNCTION public.enforce_org_scope()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.org_id := public.current_org_id();
    END IF;
  ELSIF NEW.org_id IS DISTINCT FROM OLD.org_id THEN
    NEW.org_id := OLD.org_id;
  END IF;
  RETURN NEW;
END;
$$;

-- Exactly one organisation row. Same-id re-inserts are allowed so the idempotent
-- seed can use ON CONFLICT (id) DO NOTHING.
CREATE OR REPLACE FUNCTION public.trg_single_org()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.organisations o WHERE o.id <> NEW.id) THEN
    RAISE EXCEPTION 'This deployment already has an organisation row'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- One approved device per user (partial unique index is the hard backstop).
CREATE OR REPLACE FUNCTION public.trg_active_device()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.binding_status = 'approved' AND EXISTS (
    SELECT 1 FROM public.devices d
     WHERE d.user_id = NEW.user_id
       AND d.binding_status = 'approved'
       AND d.id <> NEW.id) THEN
    RAISE EXCEPTION 'This user already has an approved device'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- Recalculate the day whenever a punch arrives or changes (trg_recompute_attendance).
CREATE OR REPLACE FUNCTION public.trg_punch_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp SET TimeZone = 'UTC'
AS $$
BEGIN
  PERFORM public.recompute_attendance(
    NEW.employee_id, date(NEW.device_ts AT TIME ZONE 'UTC'));
  PERFORM public.write_audit(
    CASE WHEN TG_OP = 'INSERT' THEN 'punch_created' ELSE 'punch_updated' END,
    'punches',
    CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END,
    to_jsonb(NEW), NEW.id);
  RETURN NEW;
END;
$$;

-- Approval decision is the single transaction that writes the immutable audit,
-- updates the subject record, notifies the requester and recomputes attendance.
CREATE OR REPLACE FUNCTION public.trg_approval_decided()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_employee uuid;
  v_day      date;
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.status = OLD.status
     OR NEW.status NOT IN ('approved','rejected','sent_back') THEN
    RETURN NEW;
  END IF;
  IF NEW.remarks IS NULL OR btrim(NEW.remarks) = '' THEN
    RAISE EXCEPTION 'A remark is required to decide an approval'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.approval_audit
    (id, org_id, approval_id, approver_id, action, decided_at, device_id,
     remarks, evidence_snapshot)
  SELECT gen_random_uuid(), NEW.org_id, NEW.id,
         COALESCE(NEW.decided_by, auth.uid()), NEW.status,
         COALESCE(NEW.decided_at, now()), NEW.decision_device_id, NEW.remarks,
         CASE NEW.subject_type
           WHEN 'punch_exception' THEN (
             SELECT to_jsonb(pe) || jsonb_build_object('punch',
                      (SELECT to_jsonb(pu) FROM public.punches pu WHERE pu.id = pe.punch_id))
               FROM public.punch_exceptions pe WHERE pe.id = NEW.subject_id)
           WHEN 'customer' THEN (
             SELECT to_jsonb(c) FROM public.customers c WHERE c.id = NEW.subject_id)
           ELSE NULL
         END;

  IF NEW.subject_type = 'punch_exception' THEN
    UPDATE public.punch_exceptions pe
       SET status = NEW.status, updated_at = now()
     WHERE pe.id = NEW.subject_id;

    IF NEW.status = 'approved' THEN
      UPDATE public.punches pu
         SET source = 'exception_approved', sync_state = 'synced', updated_at = now()
        FROM public.punch_exceptions pe
       WHERE pe.id = NEW.subject_id AND pe.punch_id = pu.id;

      SELECT pe.employee_id, pe.att_date INTO v_employee, v_day
        FROM public.punch_exceptions pe WHERE pe.id = NEW.subject_id;
      IF v_employee IS NOT NULL AND v_day IS NOT NULL THEN
        PERFORM public.recompute_attendance(v_employee, v_day);
      END IF;
    END IF;
  ELSIF NEW.subject_type = 'customer' THEN
    UPDATE public.customers c
       SET registration_status = NEW.status,
           status = CASE WHEN NEW.status = 'approved' THEN 'active' ELSE 'inactive' END,
           updated_at = now()
     WHERE c.id = NEW.subject_id;
  ELSIF NEW.subject_type = 'daily_sales_report' THEN
    UPDATE public.daily_sales_reports d
       SET status = NEW.status,
           submitted_at = COALESCE(d.submitted_at, now()),
           updated_at = now()
     WHERE d.id = NEW.subject_id;
  END IF;

  PERFORM public.raise_notification(
    NEW.org_id, NEW.requester_id, 'approval_decided',
    'Approval ' || NEW.status,
    'Your request was ' || NEW.status || '. Remark: ' || left(NEW.remarks, 300),
    'approvals', NEW.id);

  PERFORM public.write_audit('approval_decided', 'approvals',
                             to_jsonb(OLD), to_jsonb(NEW), NEW.id);
  RETURN NEW;
END;
$$;

-- Closing a visit with a next action creates exactly ONE follow-up task (TSK-04).
CREATE OR REPLACE FUNCTION public.trg_visit_checkout()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_due timestamptz;
  v_tz  text;
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.status <> 'closed' OR OLD.status = 'closed' THEN
    RETURN NEW;
  END IF;
  IF NEW.next_action IS NULL OR btrim(NEW.next_action) = '' THEN
    RETURN NEW; -- "no action" visit: correctly creates no task
  END IF;
  IF EXISTS (SELECT 1 FROM public.tasks t WHERE t.visit_id = NEW.id) THEN
    RETURN NEW; -- idempotent even if the sync replays the check-out
  END IF;

  SELECT o.timezone INTO v_tz FROM public.organisations o WHERE o.id = NEW.org_id;
  IF NEW.next_action_due_date IS NOT NULL THEN
    v_due := (NEW.next_action_due_date::timestamp
              AT TIME ZONE COALESCE(v_tz, 'UTC'));
  END IF;

  INSERT INTO public.tasks
    (id, org_id, title, instructions, assignee_id, creator_id, customer_id,
     visit_id, priority, due_at, status, source, created_at, updated_at)
  VALUES
    (gen_random_uuid(), NEW.org_id, 'Follow-up: ' || left(NEW.next_action, 120),
     NEW.next_action, COALESCE(NEW.next_action_owner_id, NEW.employee_id),
     NEW.employee_id, NEW.customer_id, NEW.id, 'medium', v_due, 'open',
     'from_visit', now(), now());

  PERFORM public.write_audit('visit_followup_created', 'tasks', NULL,
                             jsonb_build_object('visit_id', NEW.id), NEW.id);
  RETURN NEW;
END;
$$;

-- Append-only defence in depth: log the attempt, then refuse it.
CREATE OR REPLACE FUNCTION public.trg_immutable_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    INSERT INTO public.audit_log
      (org_id, event_type, actor_id, entity_type, before_summary, after_summary,
       result, "timestamp")
    VALUES
      (public.current_org_id(), 'immutable_write_denied', auth.uid(), TG_TABLE_NAME,
       to_jsonb(OLD), CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END,
       'denied', now());
  EXCEPTION WHEN OTHERS THEN
    NULL; -- logging must never hide the real denial
  END;
  RAISE EXCEPTION '% is append-only; % was refused', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

-- Column-level guards. RLS is row-level; these triggers enforce "which columns a
-- role may edit", which PostgreSQL policies cannot express on a shared DB role.
CREATE OR REPLACE FUNCTION public.trg_protect_profile_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.has_role('admin') THEN RETURN NEW; END IF;

  IF public.has_role('manager') AND OLD.manager_id = auth.uid() THEN
    -- A manager may move a direct report and activate/deactivate them only.
    IF NEW.photo_path IS DISTINCT FROM OLD.photo_path
       OR NEW.mobile IS DISTINCT FROM OLD.mobile
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.employee_code IS DISTINCT FROM OLD.employee_code
       OR NEW.full_name IS DISTINCT FROM OLD.full_name
       OR NEW.designation IS DISTINCT FROM OLD.designation
       OR NEW.department IS DISTINCT FROM OLD.department
       OR NEW.grade IS DISTINCT FROM OLD.grade
       OR NEW.region IS DISTINCT FROM OLD.region
       OR NEW.shift_id IS DISTINCT FROM OLD.shift_id
       OR NEW.weekly_off_pattern IS DISTINCT FROM OLD.weekly_off_pattern
       OR NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'A manager may only change manager_id and is_active on a report'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.id = auth.uid() THEN
    -- Employee self-service is limited to photo, mobile and email.
    IF NEW.employee_code IS DISTINCT FROM OLD.employee_code
       OR NEW.full_name IS DISTINCT FROM OLD.full_name
       OR NEW.manager_id IS DISTINCT FROM OLD.manager_id
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.account_status IS DISTINCT FROM OLD.account_status
       OR NEW.designation IS DISTINCT FROM OLD.designation
       OR NEW.department IS DISTINCT FROM OLD.department
       OR NEW.grade IS DISTINCT FROM OLD.grade
       OR NEW.region IS DISTINCT FROM OLD.region
       OR NEW.shift_id IS DISTINCT FROM OLD.shift_id
       OR NEW.weekly_off_pattern IS DISTINCT FROM OLD.weekly_off_pattern THEN
      RAISE EXCEPTION 'You may only change photo_path, mobile and email on your profile'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'You may not modify another employee profile' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_protect_approval_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.has_role('admin') THEN RETURN NEW; END IF;
  IF NEW.requester_id IS DISTINCT FROM OLD.requester_id
     OR NEW.subject_type IS DISTINCT FROM OLD.subject_type
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
     OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.sla_due_at IS DISTINCT FROM OLD.sla_due_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Only the decision fields of an approval may be changed'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_protect_task_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.has_role('admin') THEN RETURN NEW; END IF;
  IF NEW.title IS DISTINCT FROM OLD.title
     OR NEW.instructions IS DISTINCT FROM OLD.instructions
     OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
     OR NEW.creator_id IS DISTINCT FROM OLD.creator_id
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.visit_id IS DISTINCT FROM OLD.visit_id
     OR NEW.priority IS DISTINCT FROM OLD.priority
     OR NEW.due_at IS DISTINCT FROM OLD.due_at
     OR NEW.source IS DISTINCT FROM OLD.source THEN
    RAISE EXCEPTION 'Only status, remarks, proof and reminder fields of a task may be changed'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- One function serves visit_evidence (caption only) and activities (notes only).
CREATE OR REPLACE FUNCTION public.trg_protect_note_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.has_role('admin') THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'visit_evidence' THEN
    IF NEW.storage_path IS DISTINCT FROM OLD.storage_path
       OR NEW.evidence_type IS DISTINCT FROM OLD.evidence_type
       OR NEW.visit_id IS DISTINCT FROM OLD.visit_id
       OR NEW.captured_device_ts IS DISTINCT FROM OLD.captured_device_ts THEN
      RAISE EXCEPTION 'Only the caption of an evidence item may be changed'
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'activities' THEN
    IF NEW.activity_type IS DISTINCT FROM OLD.activity_type
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
       OR NEW.activity_device_ts IS DISTINCT FROM OLD.activity_device_ts
       OR NEW.duration_minutes IS DISTINCT FROM OLD.duration_minutes THEN
      RAISE EXCEPTION 'Only the notes of an activity may be changed'
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'daily_sales_reports' THEN
    -- A manager sending someone else's report back may change only status/remarks.
    IF NEW.employee_id <> auth.uid() THEN
      IF NEW.status <> 'sent_back'
         OR NEW.visit_count IS DISTINCT FROM OLD.visit_count
         OR NEW.punch_summary IS DISTINCT FROM OLD.punch_summary
         OR NEW.task_summary IS DISTINCT FROM OLD.task_summary
         OR NEW.attachment_paths IS DISTINCT FROM OLD.attachment_paths
         OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
         OR NEW.report_date IS DISTINCT FROM OLD.report_date THEN
        RAISE EXCEPTION 'A manager may only send a daily report back with a remark'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'notifications' THEN
    IF NEW.body IS DISTINCT FROM OLD.body
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.event_type IS DISTINCT FROM OLD.event_type
       OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
       OR NEW.deep_link IS DISTINCT FROM OLD.deep_link THEN
      RAISE EXCEPTION 'Only the read state of a notification may be changed'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Admin corrections of sensitive records must leave an audit entry.
CREATE OR REPLACE FUNCTION public.trg_audit_admin_edit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.has_role('admin') THEN
    PERFORM public.write_audit('admin_edit_' || TG_TABLE_NAME, TG_TABLE_NAME,
                               to_jsonb(OLD), to_jsonb(NEW),
                               (to_jsonb(NEW) ->> 'id')::uuid);
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 10. Attach triggers (drop first -> safe to re-run)
-- ---------------------------------------------------------------------------

-- updated_at on every table that has that column.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'organisations','profiles','roles','devices','territories','shifts','holidays',
    'geofences','picklists','customers','contacts','leads','beat_plans',
    'attendance','punches','punch_exceptions','visits','visit_evidence',
    'tasks','activities','daily_sales_reports','approvals','alert_rules'
  ]::text[]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_set_updated_at ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', v_table);
  END LOOP;
END
$$;

-- Force trusted org_id on every org-scoped table (not on organisations itself).
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'profiles','consents','territories','shifts','holidays','leave_types',
    'geofences','picklists','customers','contacts','leads','beat_plans',
    'attendance','punches','punch_exceptions','visits','visit_evidence',
    'tasks','activities','daily_sales_reports','approvals','approval_audit',
    'notifications','alert_rules','audit_log','sync_queue'
  ]::text[]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_00_enforce_org ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER trg_00_enforce_org BEFORE INSERT OR UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.enforce_org_scope()', v_table);
  END LOOP;
END
$$;

DROP TRIGGER IF EXISTS trg_single_org ON public.organisations;
CREATE TRIGGER trg_single_org BEFORE INSERT ON public.organisations
  FOR EACH ROW EXECUTE FUNCTION public.trg_single_org();

DROP TRIGGER IF EXISTS trg_active_device ON public.devices;
CREATE TRIGGER trg_active_device BEFORE UPDATE ON public.devices
  FOR EACH ROW EXECUTE FUNCTION public.trg_active_device();

DROP TRIGGER IF EXISTS trg_recompute_attendance ON public.punches;
CREATE TRIGGER trg_recompute_attendance AFTER INSERT OR UPDATE ON public.punches
  FOR EACH ROW EXECUTE FUNCTION public.trg_punch_changed();

DROP TRIGGER IF EXISTS trg_approval_decided ON public.approvals;
CREATE TRIGGER trg_approval_decided AFTER UPDATE ON public.approvals
  FOR EACH ROW EXECUTE FUNCTION public.trg_approval_decided();

DROP TRIGGER IF EXISTS trg_visit_checkout ON public.visits;
CREATE TRIGGER trg_visit_checkout AFTER UPDATE ON public.visits
  FOR EACH ROW EXECUTE FUNCTION public.trg_visit_checkout();

DROP TRIGGER IF EXISTS trg_immutable_guard ON public.approval_audit;
CREATE TRIGGER trg_immutable_guard BEFORE UPDATE OR DELETE ON public.approval_audit
  FOR EACH ROW EXECUTE FUNCTION public.trg_immutable_guard();

DROP TRIGGER IF EXISTS trg_immutable_guard ON public.audit_log;
CREATE TRIGGER trg_immutable_guard BEFORE UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.trg_immutable_guard();

DROP TRIGGER IF EXISTS trg_01_protect_fields ON public.profiles;
CREATE TRIGGER trg_01_protect_fields BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_profile_fields();

DROP TRIGGER IF EXISTS trg_01_protect_fields ON public.approvals;
CREATE TRIGGER trg_01_protect_fields BEFORE UPDATE ON public.approvals
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_approval_fields();

DROP TRIGGER IF EXISTS trg_01_protect_fields ON public.tasks;
CREATE TRIGGER trg_01_protect_fields BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_task_fields();

DROP TRIGGER IF EXISTS trg_01_protect_fields ON public.visit_evidence;
CREATE TRIGGER trg_01_protect_fields BEFORE UPDATE ON public.visit_evidence
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_note_fields();

DROP TRIGGER IF EXISTS trg_01_protect_fields ON public.activities;
CREATE TRIGGER trg_01_protect_fields BEFORE UPDATE ON public.activities
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_note_fields();

DROP TRIGGER IF EXISTS trg_01_protect_fields ON public.notifications;
CREATE TRIGGER trg_01_protect_fields BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_note_fields();

DROP TRIGGER IF EXISTS trg_01_protect_fields ON public.daily_sales_reports;
CREATE TRIGGER trg_01_protect_fields BEFORE UPDATE ON public.daily_sales_reports
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_note_fields();

-- Sensitive tables: an admin edit is always attributable.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'attendance','punches','punch_exceptions','visits','customers'
  ]::text[]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_02_audit_admin_edit ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER trg_02_audit_admin_edit AFTER UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.trg_audit_admin_edit()', v_table);
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- 11. Finance views (column-level masking)
-- ---------------------------------------------------------------------------
-- These views run with the privileges of their owner, so they deliberately include
-- a has_role('finance') predicate: non-finance callers get zero rows. Finance has
-- NO direct SELECT policy on the underlying profiles/attendance/DSR tables.
-- 【需自行验证 view security behaviour on your Supabase version】

CREATE OR REPLACE VIEW public.v_finance_profile AS
SELECT p.id, p.org_id, p.employee_code, p.full_name, p.designation,
       p.department, p.grade, p.region, p.manager_id, p.is_active,
       p.created_at, p.updated_at
  FROM public.profiles p
 WHERE public.has_role('finance');

CREATE OR REPLACE VIEW public.v_finance_approved_attendance AS
SELECT a.id, a.org_id, a.employee_id, a.att_date, a.status,
       a.total_duty_minutes, a.field_minutes, a.overtime_minutes,
       a.shortfall_minutes, a.is_closed, a.computed_at, a.updated_at
  FROM public.attendance a
 WHERE public.has_role('finance')
   AND a.is_closed = true
   AND NOT EXISTS (
     SELECT 1 FROM public.punch_exceptions pe
      WHERE pe.attendance_id = a.id
        AND pe.status IN ('pending','draft','sent_back'));

CREATE OR REPLACE VIEW public.v_finance_approved_reports AS
SELECT d.id, d.org_id, d.employee_id, d.report_date, d.visit_count,
       d.punch_summary, d.task_summary, d.remarks, d.status,
       d.submitted_at, d.updated_at
  FROM public.daily_sales_reports d
 WHERE public.has_role('finance') AND d.status = 'approved';

GRANT SELECT ON public.v_finance_profile TO authenticated;
GRANT SELECT ON public.v_finance_approved_attendance TO authenticated;
GRANT SELECT ON public.v_finance_approved_reports TO authenticated;

-- ---------------------------------------------------------------------------
-- 12. Function permissions
-- ---------------------------------------------------------------------------
-- Policies need these helpers; every authenticated user may call them, but they
-- only read data on behalf of the caller.
GRANT EXECUTE ON FUNCTION public.current_profile_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_org_id(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(public.role_code) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_report_ids(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_direct_report(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_territory_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_employee() TO authenticated;
GRANT EXECUTE ON FUNCTION public.raise_approval(public.approval_type, uuid, text, uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_employee_profile(uuid, text, text, text, public.role_code, uuid, text, text, text, uuid, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_login_device(uuid, uuid) TO authenticated;

-- Admin-only wrapper for manual attendance correction. The raw recompute function
-- is privileged and must not be callable with an arbitrary employee id by a phone.
CREATE OR REPLACE FUNCTION public.admin_recompute_attendance(p_employee uuid, p_day date)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.has_role('admin') THEN
    RAISE EXCEPTION 'Only an admin may correct computed attendance'
      USING ERRCODE = '42501';
  END IF;
  PERFORM public.recompute_attendance(p_employee, p_day);
  PERFORM public.write_audit('attendance_recomputed', 'attendance',
    NULL, jsonb_build_object('employee_id', p_employee, 'att_date', p_day), NULL);
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_recompute_attendance(uuid, date) TO authenticated;

-- Privileged write paths: service role only (the two Edge Functions use these).
REVOKE EXECUTE ON FUNCTION public.recompute_attendance(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.recompute_attendance(uuid, date) TO service_role;
REVOKE EXECUTE ON FUNCTION public.write_audit(text, text, jsonb, jsonb, uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.write_audit(text, text, jsonb, jsonb, uuid, text, uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.evaluate_alert_rules() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.evaluate_alert_rules() TO service_role;
REVOKE EXECUTE ON FUNCTION public.raise_notification(uuid, uuid, public.notification_event, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.raise_notification(uuid, uuid, public.notification_event, text, text, text, uuid) TO service_role;
