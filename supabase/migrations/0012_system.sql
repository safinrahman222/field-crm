-- 0012_system.sql
-- Purpose: the system-wide immutable audit log and the sync idempotency ledger.
-- Design reference: section 4.7. Safe to re-run.
--
-- Plain English: audit_log is the "camera footage" of the system - only privileged
-- database functions may append to it, and nobody may edit or delete an entry.
-- sync_queue is the server's "I already accepted this offline item" receipt book;
-- the real offline queue lives on the phone in IndexedDB (design section 5).

CREATE TABLE IF NOT EXISTS public.audit_log (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id         uuid NOT NULL REFERENCES public.organisations(id),
  event_type     text NOT NULL,
  actor_id       uuid, -- deliberately no FK: an ex-employee must not break history
  actor_role     public.role_code,
  device_id      uuid,
  ip             inet,
  "timestamp"    timestamptz NOT NULL DEFAULT now(),
  entity_type    text,
  entity_id      uuid,
  before_summary jsonb,
  after_summary  jsonb,
  result         text CHECK (result IN ('success','denied','error'))
);
CREATE INDEX IF NOT EXISTS idx_audit_actor_time
  ON public.audit_log (actor_id, "timestamp" DESC);
CREATE INDEX IF NOT EXISTS idx_audit_event_time
  ON public.audit_log (event_type, "timestamp" DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity
  ON public.audit_log (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS public.sync_queue (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES public.organisations(id),
  idempotency_key  uuid NOT NULL UNIQUE,
  employee_id      uuid REFERENCES public.profiles(id),
  entity_type      text NOT NULL,
  operation        text NOT NULL,
  device_ts        timestamptz NOT NULL,
  received_at      timestamptz DEFAULT now(),
  status           text DEFAULT 'applied'
                     CHECK (status IN ('applied','rejected','conflict')),
  result_entity_id uuid,
  error_code       text
);
CREATE INDEX IF NOT EXISTS idx_sync_queue_employee_received
  ON public.sync_queue (employee_id, received_at DESC);
