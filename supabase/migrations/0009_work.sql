-- 0009_work.sql
-- Purpose: tasks, activity log and the daily sales report.
-- Design reference: section 4.7. Safe to re-run.
--
-- Plain English: these are the "what happens next" tables. A follow-up task can be
-- created automatically when a visit closes (TSK-04); the unique index on visit_id
-- guarantees it happens exactly once even if the sync retries.

CREATE TABLE IF NOT EXISTS public.tasks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES public.organisations(id),
  title            text NOT NULL,
  instructions     text,
  assignee_id      uuid NOT NULL REFERENCES public.profiles(id),
  creator_id       uuid REFERENCES public.profiles(id),
  customer_id      uuid REFERENCES public.customers(id),
  visit_id         uuid REFERENCES public.visits(id),
  priority         text CHECK (priority IN ('low','medium','high','urgent')),
  due_at           timestamptz,
  status           public.task_status DEFAULT 'open',
  remarks          text,
  proof_paths      text[],
  source           public.task_source DEFAULT 'manual',
  deferred_reason  text,
  reminder_state   text DEFAULT 'none',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee_status_due
  ON public.tasks (assignee_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_tasks_customer ON public.tasks (customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_task_per_visit
  ON public.tasks (visit_id) WHERE visit_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.activities (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES public.organisations(id),
  customer_id         uuid REFERENCES public.customers(id),
  employee_id         uuid REFERENCES public.profiles(id),
  activity_type       text CHECK (activity_type IN ('call','meeting','visit','email')),
  notes               text,
  duration_minutes    int CHECK (duration_minutes IS NULL OR duration_minutes >= 0),
  activity_device_ts  timestamptz, -- original device time survives offline sync
  server_ts           timestamptz DEFAULT now(),
  sync_state          public.sync_state DEFAULT 'pending',
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activities_customer_ts
  ON public.activities (customer_id, activity_device_ts DESC);
CREATE INDEX IF NOT EXISTS idx_activities_employee_ts
  ON public.activities (employee_id, activity_device_ts DESC);

-- End-of-day report. The MVP pre-fills visit/punch/task counts only; orders,
-- collections and mileage are P1/P2 and deliberately absent (PRD section 4, step 13).
CREATE TABLE IF NOT EXISTS public.daily_sales_reports (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES public.organisations(id),
  employee_id      uuid NOT NULL REFERENCES public.profiles(id),
  report_date      date NOT NULL,
  visit_count      int DEFAULT 0,
  punch_summary    jsonb DEFAULT '{}',
  task_summary     jsonb DEFAULT '{}',
  remarks          text,
  attachment_paths text[],
  status           public.request_status DEFAULT 'draft',
  submitted_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_dsr_employee_date UNIQUE (employee_id, report_date)
);
CREATE INDEX IF NOT EXISTS idx_dsr_employee_date
  ON public.daily_sales_reports (employee_id, report_date DESC);
CREATE INDEX IF NOT EXISTS idx_dsr_status_submitted
  ON public.daily_sales_reports (status, submitted_at);
