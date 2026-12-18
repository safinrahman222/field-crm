/**
 * Geolocation, Haversine distance and geofence validation (design §6).
 *
 * - Browser `navigator.geolocation` provides a one-shot fix (punch/check-in).
 * - Distance uses the Haversine great-circle formula (circle geofence in MVP).
 * - Accuracy is classified good / weak / unusable (§6.2); unusable routes the
 *   user to the exception path instead of silently accepting a bad punch.
 * - Mock-location/root detection is NOT possible in a browser PWA (§6.4); we
 *   record weak heuristics only and never claim hardware-level detection.
 */
import type { GeoPosition, GeofenceDecision, AccuracyClass } from '../types/domain';
import type { GeofenceRow } from '../types/database';
import { GPS_GOOD_MAX_M, GPS_WEAK_MAX_M } from '../lib/constants';
import { AppError } from '../lib/errors';

const EARTH_RADIUS_M = 6371000;

/** Convert degrees to radians. */
function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Great-circle distance between two lat/lng points in metres (Haversine).
 * @param lat1 latitude of point A
 * @param lng1 longitude of point A
 * @param lat2 latitude of point B
 * @param lng2 longitude of point B
 */
export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Classify a GPS accuracy value (metres) into good / weak / unusable. */
export function classifyAccuracy(accuracy: number | null | undefined): AccuracyClass {
  if (accuracy == null || !Number.isFinite(accuracy) || accuracy > GPS_WEAK_MAX_M) return 'unusable';
  if (accuracy > GPS_GOOD_MAX_M) return 'weak';
  return 'good';
}

/** Options used for every geolocation request (design §6.1). */
const GEO_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 5000,
};

/**
 * Acquire a single GPS fix.
 * @returns GeoPosition with lat/lng/accuracy in metres.
 * @throws AppError GEO_001 when permission is denied or location unavailable.
 */
export function getCurrentPosition(): Promise<GeoPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new AppError('GEO_001', { message: 'This browser does not support location services.' }));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
      }),
      (error) => {
        const message = error.code === error.PERMISSION_DENIED
          ? 'Location permission was denied. Enable it to record punches and visits.'
          : 'Could not get your location. Try again or use the exception path.';
        reject(new AppError('GEO_001', { message }));
      },
      GEO_OPTIONS,
    );
  });
}

/**
 * Validate a position against a geofence circle and its GPS accuracy.
 * Accuracy is applied first: unusable GPS can never confirm "inside".
 */
export function validateGeofence(
  position: GeoPosition,
  geofence: Pick<GeofenceRow, 'id' | 'center_lat' | 'center_lng' | 'radius_m'> | null,
): GeofenceDecision {
  const classification = classifyAccuracy(position.accuracy);
  if (!geofence) {
    return { classification, result: 'unknown', distanceM: null, geofenceId: null };
  }
  const distanceM = haversine(
    position.lat, position.lng, geofence.center_lat, geofence.center_lng,
  );
  if (classification === 'unusable') {
    return { classification, result: 'weak_accuracy', distanceM, geofenceId: geofence.id };
  }
  const inside = distanceM <= geofence.radius_m;
  return {
    classification,
    // Weak-but-usable GPS still records a decision, flagged for review.
    result: classification === 'weak'
      ? 'weak_accuracy'
      : (inside ? 'inside' : 'outside'),
    distanceM,
    geofenceId: geofence.id,
  };
}

/** Validate a visit check-in against the customer's geo-pin and radius. */
export function validateCustomerPin(
  position: GeoPosition,
  pin: { lat: number; lng: number; radiusM: number } | null,
): GeofenceDecision {
  const classification = classifyAccuracy(position.accuracy);
  if (!pin) {
    return { classification, result: 'unknown', distanceM: null, geofenceId: null };
  }
  const distanceM = haversine(position.lat, position.lng, pin.lat, pin.lng);
  if (classification === 'unusable') {
    return { classification, result: 'weak_accuracy', distanceM, geofenceId: null };
  }
  const inside = distanceM <= pin.radiusM;
  return {
    classification,
    result: classification === 'weak' ? 'weak_accuracy' : (inside ? 'inside' : 'outside'),
    distanceM,
    geofenceId: null,
  };
}

/**
 * Weak integrity heuristics recorded with every punch/check-in (INT-05).
 * These are signals for admin review, not proof of fraud.
 * @param accuracy the reported GPS accuracy in metres
 * @param userAgent navigator.userAgent for emulator/devtools hints
 */
export function integritySignals(accuracy: number, userAgent = navigator.userAgent): Record<string, unknown> {
  const suspiciousAgent = /emulator|simulator|devtools|selenium|playwright/i.test(userAgent);
  return {
    accuracyImplausibleZero: accuracy === 0,
    accuracyImplausibleLarge: accuracy > 10000,
    emulatorAgentHint: suspiciousAgent,
    mockLocationNativeFlag: null, // Native flag is unavailable to browser PWAs (iOS restriction).
    rootDetected: null, // Root/jailbreak detection is impossible in the browser sandbox.
    capturedAt: new Date().toISOString(),
  };
}

/** The device timezone offset in minutes from UTC (e.g. UTC+08:00 -> 480). */
export function deviceTzOffsetMinutes(): number {
  return -new Date().getTimezoneOffset();
}
