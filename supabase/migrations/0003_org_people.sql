-- 0003_org_people.sql
-- Purpose: organisation, employee master, roles, territory assignment, devices, consents.
-- Design reference: section 4.2. Safe to re-run (IF NOT EXISTS / guarded constraints).
--
-- Plain English: these are the "who is who" tables. Everything later points back
-- to an employee (profile) and to the one organisation that owns the deployment.

-- One company per deployment. The "only one row" rule is enforced by a trigger in
-- 0013, not by a CHECK on a subquery (PostgreSQL forbids subqueries in CHECK).
CREATE TABLE IF NOT EXISTS public.organisations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  timezone      text NOT NULL DEFAULT 'UTC',
  locale        text NOT NULL DEFAULT 'en',
  currency_code text NOT NULL DEFAULT 'USD',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Employee master. profiles.id == auth.users.id, so auth.uid() is also the profile id.
-- shift_id references shifts (created in 0004); the FK is added there to respect
-- migration order. The same pattern is used for user_territories.
CREATE TABLE IF NOT EXISTS public.profiles (
  id                 uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  org_id             uuid NOT NULL REFERENCES public.organisations(id),
  employee_code      text UNIQUE NOT NULL,
  full_name          text NOT NULL,
  photo_path         text,
  email              text UNIQUE NOT NULL,
  mobile             text UNIQUE,
  designation        text,
  department         text,
  grade              text,
  region             text,
  manager_id         uuid REFERENCES public.profiles(id),
  shift_id           uuid, -- FK added in 0004 after shifts exists
  weekly_off_pattern smallint[], -- ISO weekdays: 1=Mon ... 7=Sun, e.g. {6,7}
  is_active          boolean NOT NULL DEFAULT true,
  account_status     text NOT NULL DEFAULT 'active'
                       CHECK (account_status IN ('active', 'locked', 'invited')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_weekly_off_valid
    CHECK (weekly_off_pattern IS NULL
           OR weekly_off_pattern <@ ARRAY[1,2,3,4,5,6,7]::smallint[])
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_org_employee_code
  ON public.profiles (org_id, employee_code);
CREATE INDEX IF NOT EXISTS idx_profiles_manager ON public.profiles (manager_id);
CREATE INDEX IF NOT EXISTS idx_profiles_active  ON public.profiles (is_active);
CREATE INDEX IF NOT EXISTS idx_profiles_shift   ON public.profiles (shift_id);

-- The five role definitions. menu_keys drives UI visibility; data_scope is a
-- human-readable label. Actual row filtering is done by RLS, not by this column.
CREATE TABLE IF NOT EXISTS public.roles (
  code       public.role_code PRIMARY KEY,
  label      text NOT NULL,
  menu_keys  text[] NOT NULL DEFAULT '{}',
  data_scope text NOT NULL
               CHECK (data_scope IN ('own','hierarchy','org','approved_only','org_readonly')),
  can_export boolean NOT NULL DEFAULT false,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Which role(s) a person holds. One primary role per user in the MVP, but the
-- table stays many-to-many so a future "manager + finance" user needs no rework.
CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_code  public.role_code NOT NULL REFERENCES public.roles(code),
  is_primary boolean NOT NULL DEFAULT true,
  granted_at timestamptz DEFAULT now(),
  granted_by uuid REFERENCES public.profiles(id),
  PRIMARY KEY (user_id, role_code)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_primary_role
  ON public.user_roles (user_id) WHERE is_primary;

-- Employee <-> territory bridge. territory_id FK is added in 0004.
CREATE TABLE IF NOT EXISTS public.user_territories (
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  territory_id uuid NOT NULL,
  assigned_at  timestamptz DEFAULT now(),
  PRIMARY KEY (user_id, territory_id)
);

-- Phone-to-account binding (AUTH-04). The app-generated device_uid is the stable
-- identifier; IMEI/Android ID is unavailable in a browser (design Q2).
CREATE TABLE IF NOT EXISTS public.devices (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES public.profiles(id),
  device_uid     uuid NOT NULL UNIQUE,
  platform       text CHECK (platform IN ('ios','android','web')),
  user_agent     text,
  fingerprint_hash text, -- weak fingerprint only; never claim hardware-level security
  binding_status text NOT NULL DEFAULT 'pending'
                   CHECK (binding_status IN ('pending','approved','blocked','revoked')),
  first_seen_at  timestamptz,
  last_seen_at   timestamptz,
  approved_by    uuid REFERENCES public.profiles(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_device
  ON public.devices (user_id) WHERE binding_status = 'approved';
CREATE INDEX IF NOT EXISTS idx_devices_user_status
  ON public.devices (user_id, binding_status);

-- Append-only consent events (PRO-05, INT-07). A withdrawal is a NEW row with
-- granted=false, never an UPDATE of an old row.
CREATE TABLE IF NOT EXISTS public.consents (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id               uuid NOT NULL REFERENCES public.organisations(id),
  user_id              uuid REFERENCES public.profiles(id),
  consent_type         public.consent_type NOT NULL,
  granted              boolean NOT NULL,
  tracking_start_local time,
  tracking_end_local   time,
  policy_version       text NOT NULL,
  recorded_device_id   uuid,
  recorded_at          timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_consents_current
  ON public.consents (user_id, consent_type, recorded_at DESC);
