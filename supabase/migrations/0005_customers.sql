-- 0005_customers.sql
-- Purpose: customer master, contacts, leads and the delayed geofence FK.
-- Design reference: section 4.4. Safe to re-run.
--
-- Plain English: "who we sell to". Employees may only create a NEW customer in a
-- pending state (CUS-06); the admin approves it before it becomes a real master row.

CREATE TABLE IF NOT EXISTS public.customers (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES public.organisations(id),
  code                text NOT NULL,
  name                text NOT NULL,
  category            text,
  address             text,
  geo_lat             double precision,
  geo_lng             double precision,
  validation_radius_m int DEFAULT 50,
  geo_pinned_at       timestamptz,
  geo_pinned_by       uuid,
  tax_id              text,
  credit_terms        text,
  status              text DEFAULT 'active'
                        CHECK (status IN ('active','inactive','pending_approval')),
  territory_id        uuid REFERENCES public.territories(id),
  owner_id            uuid REFERENCES public.profiles(id),
  source              text CHECK (source IN ('master','field_registration')),
  registration_status public.request_status,
  merge_log           jsonb, -- reserved for P1 customer merge
  created_by          uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_customers_org_code UNIQUE (org_id, code),
  -- A pin must be complete or absent; half a pin is useless for VIS-05.
  CONSTRAINT ck_customers_geo_pair CHECK ((geo_lat IS NULL) = (geo_lng IS NULL)),
  CONSTRAINT ck_customers_radius CHECK (validation_radius_m IS NULL OR validation_radius_m BETWEEN 10 AND 5000)
);
CREATE INDEX IF NOT EXISTS idx_customers_territory_status
  ON public.customers (territory_id, status);
CREATE INDEX IF NOT EXISTS idx_customers_owner ON public.customers (owner_id);
CREATE INDEX IF NOT EXISTS idx_customers_registration_status
  ON public.customers (registration_status);
CREATE INDEX IF NOT EXISTS idx_customers_status ON public.customers (status);

-- VIS-02 name search. 'simple' is locale-neutral and suits international names;
-- trigram gives fuzzy matching when pg_trgm is available (0001). 【需自行验证】
CREATE INDEX IF NOT EXISTS idx_customers_name_fts
  ON public.customers USING gin (to_tsvector('simple', name));
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE INDEX IF NOT EXISTS idx_customers_name_trgm
      ON public.customers USING gin (name gin_trgm_ops);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Trigram index skipped; full-text index remains available.';
END
$$;

-- Contacts: one-tap call / WhatsApp / email (CUS-03).
CREATE TABLE IF NOT EXISTS public.contacts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organisations(id),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  name        text NOT NULL,
  designation text,
  mobile      text,
  email       text,
  is_primary  boolean DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contacts_customer ON public.contacts (customer_id);
CREATE INDEX IF NOT EXISTS idx_contacts_mobile ON public.contacts (mobile);

-- Quick field-captured prospect (LED-01). Money is stored as a number plus an
-- explicit currency code; the browser formats it with Intl.NumberFormat.
CREATE TABLE IF NOT EXISTS public.leads (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES public.organisations(id),
  owner_id       uuid REFERENCES public.profiles(id),
  customer_id    uuid REFERENCES public.customers(id),
  source         text NOT NULL,
  requirement    text,
  expected_value numeric(14,2),
  currency_code  text DEFAULT 'USD',
  status         text DEFAULT 'new',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_leads_value_non_negative
    CHECK (expected_value IS NULL OR expected_value >= 0)
);
CREATE INDEX IF NOT EXISTS idx_leads_owner_created ON public.leads (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_customer ON public.leads (customer_id);

-- Finish the geofence -> customer link (customers now exists).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'geofences_customer_id_fkey'
                   AND conrelid = 'public.geofences'::regclass) THEN
    ALTER TABLE public.geofences
      ADD CONSTRAINT geofences_customer_id_fkey
      FOREIGN KEY (customer_id) REFERENCES public.customers(id);
  END IF;
END
$$;
