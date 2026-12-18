-- 0017_integrity_guards.sql
-- Purpose: BUG-005 (clock-out blocked while a visit is open) and BUG-008
--          (do not trust client-supplied GPS/distance claims).
-- Safe to re-run: CREATE OR REPLACE functions, triggers dropped first.
--
-- Plain English: a phone can claim "I am inside the geofence". The database
-- must recompute the distance from the real centre and correct the claim, for
-- both online writes and offline rows that sync later.
--
-- REAL COLUMN NAMES USED (verified against 0004/0007/0008, no invented columns):
--   public.geofences:       center_lat, center_lng, radius_m, customer_id, type, is_active
--   public.customers:        geo_lat, geo_lng, validation_radius_m
--   public.punches:          lat, lng, geofence_id, geofence_result,
--                            distance_from_center_m, integrity_signals
--   public.visits:           check_in_lat, check_in_lng, distance_from_pin_m,
--                            deviation_flag, integrity_signals
-- No new column is needed: deviation_flag and integrity_signals already provide
-- the "flag for review" markers the design calls for. 【需自行验证】 that the PWA
-- reads integrity_signals.server_validation when rendering a review badge.

-- ---------------------------------------------------------------------------
-- 1. Haversine helper (metres between two lat/lng points)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_haversine_m(
  p_lat1 double precision,
  p_lng1 double precision,
  p_lat2 double precision,
  p_lng2 double precision
)
RETURNS double precision
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp
AS $$
DECLARE
  v_a double precision;
BEGIN
  IF p_lat1 IS NULL OR p_lng1 IS NULL OR p_lat2 IS NULL OR p_lng2 IS NULL THEN
    RETURN NULL;
  END IF;
  v_a := power(sin(radians(p_lat2 - p_lat1) / 2), 2)
       + cos(radians(p_lat1)) * cos(radians(p_lat2))
         * power(sin(radians(p_lng2 - p_lng1) / 2), 2);
  -- least/greatest keep asin() inside its domain on floating-point rounding.
  RETURN 6371000.0 * 2 * asin(sqrt(least(1.0, greatest(0.0, v_a))));
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. BUG-005 - server-authoritative clock-out rule (ATT-02 AC2)
-- ---------------------------------------------------------------------------
-- The PWA only checked this while online. A BEFORE INSERT trigger makes it true
-- for offline-synced punches too.
CREATE OR REPLACE FUNCTION public.fn_block_clockout_while_visit_open()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT'
     AND NEW.punch_type = 'out'
     AND NEW.employee_id IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.visits v
        WHERE v.employee_id = NEW.employee_id
          AND v.status = 'open'
     ) THEN
    RAISE EXCEPTION 'Cannot clock out while a client visit is still open'
      USING ERRCODE = '23514'; -- check_violation: a clear, client-mappable code
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_clockout_while_visit_open ON public.punches;
CREATE TRIGGER trg_block_clockout_while_visit_open
  BEFORE INSERT ON public.punches
  FOR EACH ROW EXECUTE FUNCTION public.fn_block_clockout_while_visit_open();

-- ---------------------------------------------------------------------------
-- 3. BUG-008 - recompute distance from an authoritative centre
-- ---------------------------------------------------------------------------
-- One function serves both tables via TG_TABLE_NAME. All computation happens in
-- local variables inside a nested exception block; NEW is only changed at the
-- very end, so a validation hiccup can NEVER abort or half-modify a real insert.
CREATE OR REPLACE FUNCTION public.fn_validate_geo_claims()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_lat        double precision;
  v_lng        double precision;
  v_center_lat double precision;
  v_center_lng double precision;
  v_radius     double precision;
  v_distance   double precision;
  v_verdict    text := 'none'; -- 'none' | 'verified' | 'mismatch'
  v_signal     jsonb;
BEGIN
  BEGIN
    IF TG_TABLE_NAME = 'punches' THEN
      v_lat := NEW.lat;
      v_lng := NEW.lng;

      -- Prefer the exact geofence the device claimed.
      SELECT g.center_lat, g.center_lng, g.radius_m::double precision
        INTO v_center_lat, v_center_lng, v_radius
        FROM public.geofences g
       WHERE g.id = NEW.geofence_id;

      -- Offline punches may carry no geofence_id: fall back to the nearest
      -- active company location so a forged 'inside' is still checked.
      IF v_center_lat IS NULL AND v_lat IS NOT NULL THEN
        SELECT g.center_lat, g.center_lng, g.radius_m::double precision
          INTO v_center_lat, v_center_lng, v_radius
          FROM public.geofences g
         WHERE g.org_id = NEW.org_id
           AND g.is_active = true
           AND g.type IN ('office','plant','warehouse')
         ORDER BY public.fn_haversine_m(v_lat, v_lng, g.center_lat, g.center_lng)
         LIMIT 1;
      END IF;

      IF v_lat IS NOT NULL AND v_lng IS NOT NULL AND v_center_lat IS NOT NULL THEN
        v_distance := public.fn_haversine_m(v_lat, v_lng, v_center_lat, v_center_lng);
        IF v_distance <= COALESCE(v_radius, 100) THEN
          v_verdict := 'verified';
        ELSIF COALESCE(NEW.geofence_result, 'unknown') = 'inside' THEN
          v_verdict := 'mismatch'; -- the important case: client claimed 'inside'
        ELSE
          v_verdict := 'verified';  -- client already said outside/weak/unknown
        END IF;
      END IF;

    ELSIF TG_TABLE_NAME = 'visits' THEN
      v_lat := NEW.check_in_lat;
      v_lng := NEW.check_in_lng;

      -- Authoritative centre is the customer's geo-pin (VIS-05, CUS-02).
      SELECT c.geo_lat, c.geo_lng,
             COALESCE(c.validation_radius_m, 50)::double precision
        INTO v_center_lat, v_center_lng, v_radius
        FROM public.customers c
       WHERE c.id = NEW.customer_id;

      IF v_lat IS NOT NULL AND v_lng IS NOT NULL AND v_center_lat IS NOT NULL THEN
        v_distance := public.fn_haversine_m(v_lat, v_lng, v_center_lat, v_center_lng);
        v_verdict := CASE WHEN v_distance <= COALESCE(v_radius, 50)
                          THEN 'verified' ELSE 'mismatch' END;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Geo claim validation skipped for %.%: %',
                  TG_TABLE_SCHEMA, TG_TABLE_NAME, SQLERRM;
    v_verdict := 'none';
  END;

  IF v_verdict = 'none' THEN RETURN NEW; END IF;

  IF TG_TABLE_NAME = 'punches' THEN
    -- Always store the server-computed distance, never the client's number.
    NEW.distance_from_center_m := v_distance;
    IF v_verdict = 'mismatch' THEN
      NEW.geofence_result := 'outside'; -- downgrade a forged 'inside'
      v_signal := jsonb_build_object(
        'server_validation', 'distance_mismatch',
        'server_distance_m', round(v_distance::numeric, 2),
        'server_radius_m', v_radius,
        'client_result_overridden', true);
    ELSE
      v_signal := jsonb_build_object(
        'server_validation', 'verified',
        'server_distance_m', round(v_distance::numeric, 2),
        'server_radius_m', v_radius);
    END IF;
    NEW.integrity_signals := COALESCE(NEW.integrity_signals, '{}'::jsonb) || v_signal;

  ELSIF TG_TABLE_NAME = 'visits' THEN
    NEW.distance_from_pin_m := v_distance;
    IF v_verdict = 'mismatch' THEN
      NEW.deviation_flag := true; -- existing "flag for review" column
      v_signal := jsonb_build_object(
        'server_validation', 'pin_distance_mismatch',
        'server_distance_m', round(v_distance::numeric, 2),
        'server_radius_m', v_radius,
        'deviation_flagged', true);
    ELSE
      v_signal := jsonb_build_object(
        'server_validation', 'verified',
        'server_distance_m', round(v_distance::numeric, 2),
        'server_radius_m', v_radius);
    END IF;
    NEW.integrity_signals := COALESCE(NEW.integrity_signals, '{}'::jsonb) || v_signal;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_geo_claims ON public.punches;
CREATE TRIGGER trg_validate_geo_claims
  BEFORE INSERT OR UPDATE ON public.punches
  FOR EACH ROW EXECUTE FUNCTION public.fn_validate_geo_claims();

DROP TRIGGER IF EXISTS trg_validate_geo_claims ON public.visits;
CREATE TRIGGER trg_validate_geo_claims
  BEFORE INSERT OR UPDATE ON public.visits
  FOR EACH ROW EXECUTE FUNCTION public.fn_validate_geo_claims();
