-- 0007_attendance.sql
-- Purpose: the calculated day record, the trusted punch events, and exception requests.
-- Design reference: section 4.5. Safe to re-run.
--
-- Plain English: a "punch" is the evidence (where/when/device). "Attendance" is the
-- daily summary the system calculates from those punches. Employees never write
-- the summary directly; a SECURITY DEFINER function does (see 0013).

CREATE TABLE IF NOT EXISTS public.attendance (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                uuid NOT NULL REFERENCES public.organisations(id),
  employee_id           uuid NOT NULL REFERENCES public.profiles(id),
  att_date              date NOT NULL,
  status                public.attendance_status NOT NULL DEFAULT 'absent',
  total_duty_minutes    int DEFAULT 0,
  field_minutes         int DEFAULT 0,
  overtime_minutes      int DEFAULT 0,
  shortfall_minutes     int DEFAULT 0,
  is_closed             boolean DEFAULT false,
  classification_source text DEFAULT 'system', -- 'system' or 'approved'
  computed_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_attendance_employee_date UNIQUE (employee_id, att_date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_employee_date
  ON public.attendance (employee_id, att_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_org_date_status
  ON public.attendance (org_id, att_date, status);

-- The core trusted event. id is client-generated so replaying an offline upload
-- is idempotent (primary-key conflict = "already received").
CREATE TABLE IF NOT EXISTS public.punches (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                  uuid NOT NULL REFERENCES public.organisations(id),
  employee_id             uuid NOT NULL REFERENCES public.profiles(id),
  attendance_id           uuid REFERENCES public.attendance(id),
  punch_type              public.punch_type NOT NULL,
  source                  public.punch_source NOT NULL,
  lat                     double precision,
  lng                     double precision,
  gps_accuracy_m          double precision,
  address_snapshot        text,
  geofence_id             uuid REFERENCES public.geofences(id),
  geofence_result         text CHECK (geofence_result IN ('inside','outside','weak_accuracy','unknown')),
  distance_from_center_m  double precision,
  reason_code             text,
  reason_label_snapshot   text,
  landmark                text,
  integrity_signals       jsonb NOT NULL DEFAULT '{}', -- mock/root heuristics, flags only
  device_id               uuid REFERENCES public.devices(id),
  device_ts               timestamptz NOT NULL, -- ORIGINAL device time, never overwritten
  device_tz_offset        int NOT NULL,          -- minutes from UTC; recovers local time
  server_ts               timestamptz NOT NULL DEFAULT now(),
  sync_state              public.sync_state DEFAULT 'pending',
  session_seq             int,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_punches_geo CHECK (
    (lat IS NULL AND lng IS NULL) OR
    (lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)
  ),
  CONSTRAINT ck_punches_accuracy CHECK (gps_accuracy_m IS NULL OR gps_accuracy_m >= 0),
  CONSTRAINT ck_punches_tz_offset CHECK (device_tz_offset BETWEEN -840 AND 840)
);
CREATE INDEX IF NOT EXISTS idx_punches_employee_device_ts
  ON public.punches (employee_id, device_ts DESC);
CREATE INDEX IF NOT EXISTS idx_punches_attendance_seq
  ON public.punches (attendance_id, session_seq);
CREATE INDEX IF NOT EXISTS idx_punches_org_server_ts
  ON public.punches (org_id, server_ts DESC);
CREATE INDEX IF NOT EXISTS idx_punches_device ON public.punches (device_id);

-- "Exception, not blocking": an out-of-geofence / weak-GPS / missed punch arrives
-- here with a mandatory reason and goes to the manager as an approval (ATT-06/07/08).
CREATE TABLE IF NOT EXISTS public.punch_exceptions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                uuid NOT NULL REFERENCES public.organisations(id),
  employee_id           uuid NOT NULL REFERENCES public.profiles(id),
  attendance_id         uuid REFERENCES public.attendance(id),
  punch_id              uuid REFERENCES public.punches(id),
  request_type          public.request_type NOT NULL,
  att_date              date NOT NULL,
  corrected_time        timestamptz,
  reason_code           text NOT NULL CHECK (btrim(reason_code) <> ''),
  reason_label_snapshot text,
  landmark              text,
  gps_trace             jsonb,   -- sampled points retained as evidence
  photo_paths           text[],
  attachment_paths      text[],
  status                public.request_status DEFAULT 'pending',
  submitted_at          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_exceptions_employee_date
  ON public.punch_exceptions (employee_id, att_date DESC);
CREATE INDEX IF NOT EXISTS idx_exceptions_status_submitted
  ON public.punch_exceptions (status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_exceptions_type_status
  ON public.punch_exceptions (request_type, status);
