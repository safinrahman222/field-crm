-- 0001_extensions.sql
-- Purpose: enable the PostgreSQL extensions used by the Field Employee CRM schema.
-- This file is safe to re-run: every statement is guarded.
--
-- Plain English: extensions are optional "toolboxes" that add functions to PostgreSQL.
-- We only need UUID generation for certain; the geo/search toolboxes are optional
-- because the MVP computes distances in the phone app (see design section 6).

-- gen_random_uuid() gives every row a globally unique id that the phone can also
-- generate while offline. On PostgreSQL 13+ this function is built in; pgcrypto is
-- still enabled for older/self-hosted versions. 【需自行验证 on the chosen Supabase plan】
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- PostGIS would allow real geographic distance queries in SQL. The MVP does NOT
-- depend on it: we store plain lat/lng columns and compute Haversine in the PWA.
-- If the platform does not offer it, we simply carry on. 【需自行验证 plan availability】
DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS postgis;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PostGIS unavailable - using plain lat/lng columns (expected for MVP).';
  END;
END
$$;

-- pg_trgm makes fuzzy name search (VIS-02) faster. The schema also creates a
-- full-text index, so search still works if this extension is unavailable.
-- 【需自行验证 plan availability】
DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm unavailable - name search falls back to the full-text index.';
  END;
END
$$;
