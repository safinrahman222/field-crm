-- 0008_visits.sql
-- Purpose: one client visit from check-in to check-out, plus its photo/PDF evidence.
-- Design reference: section 4.6. Safe to re-run.
--
-- Plain English: a visit is the second trusted event ("one tap at the client").
-- Original device timestamps are kept beside server timestamps so an offline
-- check-in still proves when it really happened.

CREATE TABLE IF NOT EXISTS public.visits (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(), -- client-generated
  org_id                   uuid NOT NULL REFERENCES public.organisations(id),
  employee_id              uuid NOT NULL REFERENCES public.profiles(id),
  customer_id              uuid NOT NULL REFERENCES public.customers(id),
  beat_entry_id            uuid REFERENCES public.beat_entries(id),
  is_planned               boolean DEFAULT true,
  check_in_lat             double precision,
  check_in_lng             double precision,
  check_in_accuracy_m      double precision,
  distance_from_pin_m      double precision,
  check_in_device_ts       timestamptz,
  check_in_server_ts       timestamptz,
  check_out_device_ts      timestamptz,
  check_out_server_ts      timestamptz,
  duration_minutes         int,
  purpose_code             text,
  purpose_label_snapshot   text,
  notes                    text,
  outcome_code             text,
  outcome_label_snapshot   text,
  order_value              numeric(14,2),
  currency_code            text DEFAULT 'USD',
  remarks                  text,
  next_action              text,
  next_action_owner_id     uuid REFERENCES public.profiles(id),
  next_action_due_date     date,
  status                   public.visit_status DEFAULT 'open',
  deviation_flag           boolean DEFAULT false,
  device_id                uuid REFERENCES public.devices(id),
  integrity_signals        jsonb DEFAULT '{}',
  sync_state               public.sync_state DEFAULT 'pending',
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_visits_geo CHECK (
    (check_in_lat IS NULL AND check_in_lng IS NULL) OR
    (check_in_lat BETWEEN -90 AND 90 AND check_in_lng BETWEEN -180 AND 180)
  ),
  -- Blocks a corrupt duration before it can reach a report (VIS-04).
  CONSTRAINT ck_visits_duration_order CHECK (
    check_out_device_ts IS NULL OR check_in_device_ts IS NULL
    OR check_out_device_ts >= check_in_device_ts
  ),
  CONSTRAINT ck_visits_value_non_negative CHECK (order_value IS NULL OR order_value >= 0)
);
CREATE INDEX IF NOT EXISTS idx_visits_employee_checkin
  ON public.visits (employee_id, check_in_device_ts DESC);
CREATE INDEX IF NOT EXISTS idx_visits_customer_checkin
  ON public.visits (customer_id, check_in_device_ts DESC); -- VIS-14 timeline
CREATE INDEX IF NOT EXISTS idx_visits_org_status_checkin
  ON public.visits (org_id, status, check_in_device_ts DESC);
CREATE INDEX IF NOT EXISTS idx_visits_beat_entry ON public.visits (beat_entry_id);
CREATE INDEX IF NOT EXISTS idx_visits_deviation ON public.visits (deviation_flag);

-- VIS-03 duplicate guard: only one OPEN visit per employee+customer at a time.
-- The additional "checked in too recently" 30-minute window is an app-side check
-- (design MVP default Q6), because it depends on the last CLOSED visit as well.
CREATE UNIQUE INDEX IF NOT EXISTS uq_visits_one_open_per_customer
  ON public.visits (employee_id, customer_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS public.visit_evidence (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES public.organisations(id),
  visit_id            uuid NOT NULL REFERENCES public.visits(id) ON DELETE CASCADE,
  evidence_type       public.evidence_type NOT NULL,
  storage_path        text NOT NULL,
  caption             text,
  captured_device_ts  timestamptz,
  lat                 double precision,
  lng                 double precision,
  sync_state          public.sync_state DEFAULT 'pending',
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_evidence_geo CHECK (
    (lat IS NULL AND lng IS NULL) OR
    (lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)
  )
);
CREATE INDEX IF NOT EXISTS idx_evidence_visit ON public.visit_evidence (visit_id);
