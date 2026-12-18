-- 0006_planning.sql
-- Purpose: daily beat plans and their ordered entries.
-- Design reference: section 4.3. Safe to re-run.
--
-- Plain English: the manager publishes "today you visit A, then B, then C".
-- Employees can read this plan but never write it, so the day pack is authoritative.

CREATE TABLE IF NOT EXISTS public.beat_plans (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES public.organisations(id),
  employee_id  uuid REFERENCES public.profiles(id),
  territory_id uuid REFERENCES public.territories(id),
  plan_date    date NOT NULL,
  status       text DEFAULT 'published'
                 CHECK (status IN ('draft','published','revised')),
  published_at timestamptz,
  created_by   uuid REFERENCES public.profiles(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_beat_plan_employee_date UNIQUE (employee_id, plan_date)
);
CREATE INDEX IF NOT EXISTS idx_beat_plans_employee_date
  ON public.beat_plans (employee_id, plan_date DESC);

-- One row per customer in the route. No org_id here: ownership is inherited via plan_id.
CREATE TABLE IF NOT EXISTS public.beat_entries (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id            uuid NOT NULL REFERENCES public.beat_plans(id) ON DELETE CASCADE,
  customer_id        uuid REFERENCES public.customers(id),
  sequence           int NOT NULL,
  planned_time_local time,
  address_snapshot   text,
  miss_reason_code   text, -- VIS-13: why a planned client was not covered
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_beat_entry_sequence UNIQUE (plan_id, sequence)
);
CREATE INDEX IF NOT EXISTS idx_beat_entries_plan ON public.beat_entries (plan_id);
CREATE INDEX IF NOT EXISTS idx_beat_entries_customer ON public.beat_entries (customer_id);
