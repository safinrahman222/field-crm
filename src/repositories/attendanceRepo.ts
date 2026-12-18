/**
 * Attendance repository (ATT-01/02/04/06/07/08/09/10/11/13/15, design §8.2).
 *
 * The authoritative hours/status calculation lives in the DB function
 * `recompute_attendance()` triggered by punch changes. This client ALSO derives
 * a display value from the punch sequence so the UI can show it instantly.
 */
import { supabase } from '../services/supabaseClient';
import { parseOrThrow, clockInSchema, exceptionSchema, type ClockInInput, type ExceptionInput } from '../lib/validation';
import { toAppError } from '../lib/errors';
import { differenceInMinutes, parseISO } from 'date-fns';
import { isOnline, unwrap, queueOffline } from './_shared';
import { getCachedDayPack, putCachedDayPack } from '../sync/localDb';
import { writeAudit } from '../services/audit';
import type {
  PunchRow, AttendanceRow, PunchExceptionRow, GeofenceRow, RequestType,
} from '../types/database';

/** Today's punches for one employee, oldest first (ATT-09 detail). */
export async function getTodayPunches(employeeId: string, date: string): Promise<PunchRow[]> {
  if (!isOnline()) {
    const cached = await getCachedDayPack(`punches:${employeeId}:${date}`);
    return cached ? (cached.payload as PunchRow[]) : [];
  }
  try {
    const start = `${date}T00:00:00`;
    const end = `${date}T23:59:59`;
    const { data, error } = await supabase.from('punches')
      .select('*').eq('employee_id', employeeId)
      .gte('device_ts', start).lte('device_ts', end)
      .order('device_ts', { ascending: true });
    if (error) throw error;
    const rows = (data ?? []) as PunchRow[];
    await putCachedDayPack({ key: `punches:${employeeId}:${date}`, employeeId, date, payload: rows, updatedAt: new Date().toISOString() });
    return rows;
  } catch (error) {
    throw toAppError(error);
  }
}

/** All active geofences — employees need the boundary to punch inside it. */
export async function listGeofences(): Promise<GeofenceRow[]> {
  if (!isOnline()) {
    const cached = await getCachedDayPack('geofences:all');
    return cached ? (cached.payload as GeofenceRow[]) : [];
  }
  const { data, error } = await supabase.from('geofences').select('*').eq('is_active', true);
  if (error) throw toAppError(error);
  const rows = (data ?? []) as GeofenceRow[];
  await putCachedDayPack({ key: 'geofences:all', employeeId: 'all', date: new Date().toISOString().slice(0, 10), payload: rows, updatedAt: new Date().toISOString() });
  return rows;
}

/**
 * Capture a punch (ATT-01/02/04/06/13).
 * Offline calls are queued with the ORIGINAL device timestamp and a client-
 * generated id (idempotency key) — nothing waits on the network.
 */
export async function recordPunch(input: ClockInInput): Promise<PunchRow> {
  const parsed = parseOrThrow(clockInSchema, input);
  const row = {
    id: parsed.idempotencyKey, // client-generated -> idempotent replay
    employee_id: parsed.employeeId,
    punch_type: parsed.punchType,
    source: (parsed.geofenceResult === 'inside' ? 'geofenced'
      : parsed.reasonCode ? 'field_reason' : 'exception_approved') as PunchRow['source'],
    lat: parsed.position?.lat ?? null,
    lng: parsed.position?.lng ?? null,
    gps_accuracy_m: parsed.position?.accuracy ?? null,
    address_snapshot: parsed.address ?? null,
    geofence_result: parsed.geofenceResult,
    distance_from_center_m: parsed.distanceM ?? null,
    reason_code: parsed.reasonCode ?? null,
    reason_label_snapshot: parsed.reasonLabelSnapshot ?? null,
    landmark: parsed.landmark ?? null,
    device_id: null,
    device_ts: parsed.originalDeviceTs,
    device_tz_offset: parsed.deviceTzOffset,
    sync_state: 'pending' as const,
  };

  if (!isOnline()) {
    await queueOffline({
      entity: 'punch', operation: 'insert', tableName: 'punches', payload: row,
      originalDeviceTs: parsed.originalDeviceTs, deviceTzOffset: parsed.deviceTzOffset,
    });
    await writeAudit({ eventType: 'punch_offline', entityType: 'punches', entityId: row.id });
    return row as PunchRow;
  }
  const result = await supabase.from('punches').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  await writeAudit({ eventType: 'punch', entityType: 'punches', entityId: row.id });
  return result.data as PunchRow;
}

/** Month calendar of computed attendance statuses (ATT-09). */
export async function getCalendar(employeeId: string, from: string, to: string): Promise<AttendanceRow[]> {
  if (!isOnline()) {
    const cached = await getCachedDayPack(`calendar:${employeeId}:${from}`);
    return cached ? (cached.payload as AttendanceRow[]) : [];
  }
  const { data, error } = await supabase.from('attendance').select('*')
    .eq('employee_id', employeeId).gte('att_date', from).lte('att_date', to)
    .order('att_date', { ascending: true });
  if (error) throw toAppError(error);
  const rows = (data ?? []) as AttendanceRow[];
  await putCachedDayPack({ key: `calendar:${employeeId}:${from}`, employeeId, date: from, payload: rows, updatedAt: new Date().toISOString() });
  return rows;
}

/** Attendance row for one day, or null. */
export async function getAttendanceForDate(employeeId: string, date: string): Promise<AttendanceRow | null> {
  if (!isOnline()) return null;
  const { data, error } = await supabase.from('attendance').select('*')
    .eq('employee_id', employeeId).eq('att_date', date).maybeSingle();
  if (error) throw toAppError(error);
  return (data as AttendanceRow) ?? null;
}

/**
 * Derive worked minutes from the punch sequence (ATT-10, client display).
 * Pairs consecutive in/out punches and sums the gaps; overlapping or
 * out-of-order punches are ignored rather than producing negative time.
 */
export function computeWorkedMinutes(punches: PunchRow[]): number {
  const ordered = [...punches].sort((a, b) => a.device_ts.localeCompare(b.device_ts));
  let total = 0;
  let openIn: string | null = null;
  for (const punch of ordered) {
    if (punch.punch_type === 'in' && !openIn) openIn = punch.device_ts;
    else if (punch.punch_type === 'out' && openIn) {
      const minutes = differenceInMinutes(parseISO(punch.device_ts), parseISO(openIn));
      if (minutes > 0) total += minutes;
      openIn = null;
    }
  }
  return total;
}

/** Submit a field punch / geofence exception / regularization (ATT-06/07/08). */
export async function submitException(input: ExceptionInput & { requestType: RequestType }): Promise<PunchExceptionRow> {
  const parsed = parseOrThrow(exceptionSchema, input);
  const row = {
    employee_id: parsed.employeeId,
    attendance_id: parsed.attendanceId ?? null,
    punch_id: parsed.punchId ?? null,
    request_type: parsed.requestType,
    att_date: parsed.attDate,
    corrected_time: parsed.correctedTime ?? null,
    reason_code: parsed.reasonCode, // mandatory (Zod) — ATT-06 AC2 / ATT-08 AC2
    landmark: parsed.landmark ?? null,
    status: 'pending' as const,
    submitted_at: new Date().toISOString(),
  };
  if (!isOnline()) {
    await queueOffline({
      entity: 'punch_exception', operation: 'insert', tableName: 'punch_exceptions', payload: row,
      originalDeviceTs: parsed.correctedTime ?? new Date().toISOString(),
    });
    return row as PunchExceptionRow;
  }
  const result = await supabase.from('punch_exceptions').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  await writeAudit({ eventType: 'exception_submitted', entityType: 'punch_exceptions', entityId: result.data.id });
  return result.data as PunchExceptionRow;
}

/** List the employee's own exception/regularization requests. */
export async function listMyExceptions(employeeId: string): Promise<PunchExceptionRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('punch_exceptions').select('*')
    .eq('employee_id', employeeId).order('att_date', { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []) as PunchExceptionRow[];
}

/** True when an employee has an unclosed punch-in for the day (blocks clock-out guard). */
export function hasOpenSession(punches: PunchRow[]): boolean {
  const ordered = [...punches].sort((a, b) => a.device_ts.localeCompare(b.device_ts));
  let open = false;
  for (const punch of ordered) {
    if (punch.punch_type === 'in') open = true;
    if (punch.punch_type === 'out') open = false;
  }
  return open;
}
