-- 0010_workflow.sql
-- Purpose: the unified approval request and its immutable decision log.
-- Design reference: section 4.7. Safe to re-run.
--
-- Plain English: every exception / regularization / field punch / new customer
-- becomes one row here, so a manager has a single inbox. `subject_type` plus
-- `subject_id` points to the underlying record (a polymorphic reference).

CREATE TABLE IF NOT EXISTS public.approvals (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES public.organisations(id),
  type                public.approval_type NOT NULL,
  requester_id        uuid NOT NULL REFERENCES public.profiles(id),
  subject_type        text NOT NULL,
  subject_id          uuid NOT NULL,
  assigned_to         uuid REFERENCES public.profiles(id),
  status              public.request_status DEFAULT 'pending',
  sla_due_at          timestamptz,
  decision            text CHECK (decision IN ('approved','rejected','sent_back')),
  -- Empty at creation; the AFTER UPDATE trigger refuses a decision with a blank remark.
  remarks             text NOT NULL DEFAULT '',
  decided_by          uuid REFERENCES public.profiles(id),
  decided_at          timestamptz,
  decision_device_id  uuid REFERENCES public.devices(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_approvals_inbox
  ON public.approvals (assigned_to, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approvals_sla ON public.approvals (status, sla_due_at);
CREATE INDEX IF NOT EXISTS idx_approvals_subject ON public.approvals (subject_type, subject_id);

-- Append-only: the trigger in 0013 raises an exception on UPDATE or DELETE, and
-- no RLS policy grants those operations to the app anyway (defence in depth).
CREATE TABLE IF NOT EXISTS public.approval_audit (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES public.organisations(id),
  approval_id       uuid REFERENCES public.approvals(id),
  approver_id       uuid REFERENCES public.profiles(id),
  action            text NOT NULL,
  decided_at        timestamptz NOT NULL DEFAULT now(),
  device_id         uuid,
  remarks           text NOT NULL,
  evidence_snapshot jsonb -- copy of GPS/photo references as they were at decision time
);
CREATE INDEX IF NOT EXISTS idx_approval_audit_approval ON public.approval_audit (approval_id);
CREATE INDEX IF NOT EXISTS idx_approval_audit_approver
  ON public.approval_audit (approver_id, decided_at DESC);
