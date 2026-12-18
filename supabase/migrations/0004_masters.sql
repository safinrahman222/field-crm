-- 0004_masters.sql
-- Purpose: territory, shift, holiday, leave type, geofence and picklist masters.
-- Design reference: section 4.3. Safe to re-run.
--
-- Plain English: managers and admins maintain these lists. The phone downloads a
-- copy at login so the app still works with no signal (the "day pack").

CREATE TABLE IF NOT EXISTS public.territories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES public.organisations(id),
  code       text NOT NULL,
  name       text NOT NULL,
  region     text,
  is_active  boolean DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_territories_org_code UNIQUE (org_id, code)
);

-- Working-time policy (ATT-10/11). No hard-coded formula in the app: HR changes
-- these numbers in the web console (design Q7).
CREATE TABLE IF NOT EXISTS public.shifts (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                  uuid NOT NULL REFERENCES public.organisations(id),
  name                    text NOT NULL,
  start_local             time NOT NULL,
  end_local               time NOT NULL,
  grace_minutes           int NOT NULL DEFAULT 0,
  min_hours_for_full_day  numeric(4,2) NOT NULL DEFAULT 8,
  half_day_hours          numeric(4,2) NOT NULL DEFAULT 4,
  overtime_after_minutes  int NOT NULL DEFAULT 480,
  is_active               boolean DEFAULT true,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.holidays (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES public.organisations(id),
  holiday_date      date NOT NULL,
  name              text NOT NULL,
  holiday_type      text CHECK (holiday_type IN ('public','company','plant_shutdown')),
  is_weekly_off     boolean NOT NULL DEFAULT false,
  applies_to_region text, -- NULL = whole company
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_holidays_org_date_region UNIQUE (org_id, holiday_date, applies_to_region)
);
CREATE INDEX IF NOT EXISTS idx_holidays_org_date ON public.holidays (org_id, holiday_date);

-- Foundation only: the leave workflow is P1, so no MVP UI touches this table.
CREATE TABLE IF NOT EXISTS public.leave_types (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id    uuid NOT NULL REFERENCES public.organisations(id),
  code      text NOT NULL,
  label     text NOT NULL,
  is_paid   boolean DEFAULT true,
  is_active boolean DEFAULT true,
  CONSTRAINT uq_leave_types_org_code UNIQUE (org_id, code)
);

-- Circular geofences for clock-in and customer-site validation (Q6).
-- Polygon JSON is reserved for P1; the MVP validates the circle only.
CREATE TABLE IF NOT EXISTS public.geofences (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES public.organisations(id),
  name         text NOT NULL,
  type         public.geofence_type NOT NULL,
  center_lat   double precision NOT NULL CHECK (center_lat BETWEEN -90 AND 90),
  center_lng   double precision NOT NULL CHECK (center_lng BETWEEN -180 AND 180),
  radius_m     int NOT NULL CHECK (radius_m BETWEEN 10 AND 5000),
  polygon_json jsonb, -- reserved for P1 polygon validation
  address      text,
  customer_id  uuid, -- FK added in 0005 after customers exists
  is_active    boolean DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_geofences_org_type_active
  ON public.geofences (org_id, type, is_active);
CREATE INDEX IF NOT EXISTS idx_geofences_customer ON public.geofences (customer_id);

-- Admin-maintained dropdown values (ADM-08). Historical rows store a label
-- snapshot so retiring a value never changes what old records display.
CREATE TABLE IF NOT EXISTS public.picklists (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES public.organisations(id),
  list_name     text NOT NULL,
  value_code    text NOT NULL,
  label         text NOT NULL,
  sort_order    int DEFAULT 0,
  is_active     boolean DEFAULT true,
  retired_label text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_picklists_org_list_value UNIQUE (org_id, list_name, value_code)
);
CREATE INDEX IF NOT EXISTS idx_picklists_lookup
  ON public.picklists (org_id, list_name, is_active, sort_order);

-- ---- Forward foreign keys -------------------------------------------------
-- PostgreSQL requires the referenced table to exist when a FK is created.
-- These guarded ALTERs finish the relationships whose target lives in a later file.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'profiles_shift_id_fkey'
                   AND conrelid = 'public.profiles'::regclass) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_shift_id_fkey FOREIGN KEY (shift_id) REFERENCES public.shifts(id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'user_territories_territory_id_fkey'
                   AND conrelid = 'public.user_territories'::regclass) THEN
    ALTER TABLE public.user_territories
      ADD CONSTRAINT user_territories_territory_id_fkey
      FOREIGN KEY (territory_id) REFERENCES public.territories(id) ON DELETE CASCADE;
  END IF;
END
$$;
