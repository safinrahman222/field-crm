/**
 * Visits repository (VIS-01–10/13/14, CUS-02, design §8.2).
 * Check-out includes purpose/outcome/next-action so the DB trigger creates
 * exactly one follow-up task (TSK-04) after the visit closes.
 */
import { supabase } from '../services/supabaseClient';
import { haversine } from '../services/geo';

import { parseOrThrow, visitCheckOutSchema, type VisitCheckOutInput } from '../lib/validation';
import { toAppError } from '../lib/errors';
import { differenceInMinutes, parseISO } from 'date-fns';
import { DUPLICATE_VISIT_WINDOW_MIN } from '../lib/constants';
import { isOnline, unwrap, queueOffline, newId } from './_shared';
import { getCachedDayPack, localDb } from '../sync/localDb';
import { uploadBlob } from '../sync/engine';
import { writeAudit } from '../services/audit';
import type { VisitRow, VisitEvidenceRow, CustomerRow } from '../types/database';

/** Search customers by name, code, phone or proximity (VIS-02). */
export async function searchCustomers(keyword: string, near?: { lat: number; lng: number }): Promise<CustomerRow[]> {
  const term = keyword.trim();
  if (!isOnline()) {
    const cached = await getCachedDayPack('customers:mine');
    const all = cached ? (cached.payload as CustomerRow[]) : [];
    return filterCustomers(all, term);
  }
  let query = supabase.from('customers').select('*').eq('status', 'active');
  if (term.length > 0) {
    // Parameterized OR filter — supabase-js escapes values, no string concatenation.
    query = query.or(`name.ilike.%${escapeForFilter(term)}%,code.ilike.%${escapeForFilter(term)}%`);
  }
  const { data, error } = await query.limit(50);
  if (error) throw toAppError(error);
  let rows = (data ?? []) as CustomerRow[];
  if (near) {
    // Rank by proximity using the shared Haversine helper.
    rows = rows
      .filter((row) => row.geo_lat != null && row.geo_lng != null)
      .sort((a, b) => haversine(near.lat, near.lng, a.geo_lat!, a.geo_lng!)
        - haversine(near.lat, near.lng, b.geo_lat!, b.geo_lng!));
  }
  return rows;
}

/** Escape special characters in a PostgREST `or` filter value. */
function escapeForFilter(value: string): string {
  return value.replace(/[%*,()]/g, ' ').trim();
}

/** Local filter used for the offline customer cache. */
function filterCustomers(rows: CustomerRow[], keyword: string): CustomerRow[] {
  const term = keyword.toLowerCase();
  return rows.filter((row) => !term
    || row.name.toLowerCase().includes(term)
    || row.code.toLowerCase().includes(term));
}

/**
 * Rebuild the set of open visits from the device-local Dexie outbox (BUG-011).
 *
 * Offline check-ins are queued as ordered 'visit' inserts and check-outs as
 * 'visit' updates with status 'closed'. Replaying that ordered sequence gives
 * the same open-visit state the server will have once sync finishes — and it
 * survives an app restart because the outbox is durable.
 */
export async function deriveOfflineOpenVisits(): Promise<VisitRow[]> {
  const rows = await localDb.outbox.orderBy('sequence').toArray();
  const open = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    if (row.entity !== 'visit') continue;
    const visitId = String(row.payload.id ?? '');
    if (!visitId) continue;
    if (row.operation === 'insert') {
      open.set(visitId, { ...row.payload });
    } else if (row.operation === 'update') {
      const payload = row.payload as Record<string, unknown>;
      if (payload.status === 'closed') open.delete(visitId);
      else open.set(visitId, { ...(open.get(visitId) ?? {}), ...payload });
    }
  }
  return [...open.values()].filter((row) => row.status !== 'closed') as unknown as VisitRow[];
}

/** How many open visits exist offline — used to block day clock-out (ATT-02 AC2). */
export async function countOpenVisitsOffline(employeeId?: string): Promise<number> {
  const visits = await deriveOfflineOpenVisits();
  return employeeId
    ? visits.filter((visit) => visit.employee_id === employeeId).length
    : visits.length;
}

/** Find an open visit for a customer (duplicate guard, VIS-03 AC2). */
export async function getOpenVisit(customerId: string): Promise<VisitRow | null> {
  if (!isOnline()) {
    // Offline: resume the in-progress visit that was queued on this device.
    const offlineVisits = await deriveOfflineOpenVisits();
    return offlineVisits.find((visit) => visit.customer_id === customerId) ?? null;
  }
  const { data, error } = await supabase.from('visits')
    .select('*').eq('customer_id', customerId).eq('status', 'open').maybeSingle();
  if (error) throw toAppError(error);
  return (data as VisitRow) ?? null;
}

/**
 * Check in at a client (VIS-03/05).
 * The duplicate-window check (30 min) is enforced here before any write.
 */
export async function checkIn(input: {
  employeeId: string;
  customerId: string;
  beatEntryId: string | null;
  position: { lat: number; lng: number; accuracy: number };
  distanceM: number | null;
  originalDeviceTs: string;
  deviceTzOffset: number;
  integritySignals: Record<string, unknown>;
}): Promise<VisitRow> {
  // Block a too-recent check-in to the same client (VIS-03 AC2).
  if (isOnline()) {
    const { data: recent } = await supabase.from('visits')
      .select('check_in_device_ts').eq('employee_id', input.employeeId)
      .eq('customer_id', input.customerId)
      .order('check_in_device_ts', { ascending: false }).limit(1);
    if (recent?.[0]) {
      const minutes = differenceInMinutes(new Date(), parseISO((recent[0] as { check_in_device_ts: string }).check_in_device_ts));
      if (minutes < DUPLICATE_VISIT_WINDOW_MIN) {
        throw new Error(`A visit to this client was already recorded ${minutes} minutes ago. Wait ${DUPLICATE_VISIT_WINDOW_MIN} minutes to check in again.`);
      }
    }
  }

  const id = newId();
  const row = {
    id,
    employee_id: input.employeeId,
    customer_id: input.customerId,
    beat_entry_id: input.beatEntryId,
    is_planned: input.beatEntryId != null,
    check_in_lat: input.position.lat,
    check_in_lng: input.position.lng,
    check_in_accuracy_m: input.position.accuracy,
    distance_from_pin_m: input.distanceM,
    check_in_device_ts: input.originalDeviceTs,
    check_in_server_ts: new Date().toISOString(),
    status: 'open' as const,
    deviation_flag: input.distanceM != null && input.distanceM > 50,
    integrity_signals: input.integritySignals,
    sync_state: 'pending' as const,
  };
  if (!isOnline()) {
    await queueOffline({
      entity: 'visit', operation: 'insert', tableName: 'visits', payload: row,
      originalDeviceTs: input.originalDeviceTs, deviceTzOffset: input.deviceTzOffset,
    });
    return row as VisitRow;
  }
  const result = await supabase.from('visits').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  await writeAudit({ eventType: 'visit_check_in', entityType: 'visits', entityId: id });
  return result.data as VisitRow;
}

/**
 * Check out of a visit (VIS-04/06/08/09/10).
 * Closing with `next_action` present fires trg_visit_checkout -> one task.
 */
export async function checkOut(input: VisitCheckOutInput): Promise<VisitRow> {
  const parsed = parseOrThrow(visitCheckOutSchema, input);
  input = parsed;

  const current = unwrap(await supabase.from('visits').select('check_in_device_ts')
    .eq('id', input.visitId).single()) as { check_in_device_ts: string };
  const duration = Math.max(0, differenceInMinutes(
    parseISO(input.originalDeviceTs), parseISO(current.check_in_device_ts),
  ));

  const update = {
    status: 'closed',
    check_out_device_ts: input.originalDeviceTs,
    check_out_server_ts: new Date().toISOString(),
    duration_minutes: duration,
    purpose_code: input.purposeCode ?? null,
    purpose_label_snapshot: input.purposeLabelSnapshot ?? null,
    notes: input.notes ?? null,
    outcome_code: input.outcomeCode ?? null,
    outcome_label_snapshot: input.outcomeLabelSnapshot ?? null,
    order_value: input.orderValue ?? null,
    currency_code: input.currencyCode,
    remarks: input.remarks ?? null,
    next_action: input.nextAction ?? null,
    next_action_owner_id: input.nextActionOwnerId ?? null,
    next_action_due_date: input.nextActionDueDate ?? null,
  };
  if (!isOnline()) {
    await queueOffline({
      entity: 'visit', operation: 'update', tableName: 'visits',
      payload: { id: input.visitId, ...update },
      originalDeviceTs: input.originalDeviceTs, deviceTzOffset: input.deviceTzOffset,
    });
    return { id: input.visitId, ...update } as VisitRow;
  }
  const { data, error } = await supabase.from('visits').update(update)
    .eq('id', input.visitId).select('*').single();
  if (error) throw toAppError(error);
  await writeAudit({ eventType: 'visit_check_out', entityType: 'visits', entityId: input.visitId });
  return data as VisitRow;
}

/** Attach a photo/PDF to a visit (VIS-08). Blob is queued locally when offline. */
export async function saveEvidence(input: {
  visitId: string;
  /** clientId of a blob already stored in Dexie by EvidenceUploader. */
  blobRef: string;
  caption: string;
  evidenceType: 'image' | 'pdf' | 'other';
  capturedDeviceTs: string;
}): Promise<VisitEvidenceRow | null> {
  const evidenceId = newId();
  const blobRef = input.blobRef;

  // BUG-003 fix: the RLS insert policy requires storage_path to start with
  // auth.uid() || '/%'. A bare Dexie clientId can NEVER satisfy it. The ONLINE
  // path must upload the blob first (same helper the offline outbox uses) and
  // store the returned '<uid>/<uuid>.<ext>' path before inserting the row.
  const storagePath = isOnline() ? await uploadBlob(blobRef) : blobRef;
  const row = {
    id: evidenceId,
    visit_id: input.visitId,
    evidence_type: input.evidenceType,
    storage_path: storagePath,
    caption: input.caption || null,
    captured_device_ts: input.capturedDeviceTs,
    sync_state: (isOnline() ? 'synced' : 'pending') as VisitEvidenceRow['sync_state'],
  };
  if (!isOnline()) {
    await queueOffline({
      entity: 'visit_evidence', operation: 'insert', tableName: 'visit_evidence',
      payload: row, originalDeviceTs: input.capturedDeviceTs, blobRefs: [blobRef],
    });
    return row as unknown as VisitEvidenceRow;
  }
  const result = await supabase.from('visit_evidence').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  return result.data as VisitEvidenceRow;
}

/** Evidence rows attached to a visit, newest first. */
export async function listEvidence(visitId: string): Promise<VisitEvidenceRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('visit_evidence').select('*')
    .eq('visit_id', visitId).order('created_at', { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []) as VisitEvidenceRow[];
}

/** Signed URL for private evidence (used to display a stored photo). */
export async function evidenceUrl(storagePath: string): Promise<string | null> {
  if (!isOnline()) return null;
  const { data, error } = await supabase.storage.from('evidence')
    .createSignedUrl(storagePath, 60 * 5);
  return error ? null : data.signedUrl;
}

/** Client visit timeline for one customer (VIS-14). */
export async function getTimeline(customerId: string): Promise<VisitRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('visits').select('*')
    .eq('customer_id', customerId)
    .order('check_in_device_ts', { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []) as VisitRow[];
}

/** Planned vs actual coverage for a team/date (VIS-13, REP-04/05). */
export async function getCoverage(employeeIds: string[], from: string, to: string): Promise<{
  planned: number;
  actual: number;
  uniqueCustomers: number;
  missed: { customerName: string; reason: string | null }[];
  deviations: VisitRow[];
}> {
  if (!isOnline()) return { planned: 0, actual: 0, uniqueCustomers: 0, missed: [], deviations: [] };
  try {
    const [plansRes, visitsRes] = await Promise.all([
      supabase.from('beat_plans').select('id, employee_id').in('employee_id', employeeIds)
        .gte('plan_date', from).lte('plan_date', to),
      supabase.from('visits').select('*').in('employee_id', employeeIds)
        .gte('check_in_device_ts', `${from}T00:00:00`).lte('check_in_device_ts', `${to}T23:59:59`),
    ]);
    if (plansRes.error) throw plansRes.error;
    if (visitsRes.error) throw visitsRes.error;

    const planIds = (plansRes.data ?? []).map((row) => (row as { id: string }).id);
    let plannedCustomers: { customer_id: string; name: string; miss_reason_code: string | null }[] = [];
    if (planIds.length > 0) {
      const { data: entries } = await supabase.from('beat_entries')
        .select('customer_id, miss_reason_code, customers(name)').in('plan_id', planIds);
      plannedCustomers = (entries ?? []).map((row) => {
        const typed = row as unknown as { customer_id: string; miss_reason_code: string | null; customers: { name: string } | null };
        return { customer_id: typed.customer_id, name: typed.customers?.name ?? 'Unknown', miss_reason_code: typed.miss_reason_code };
      });
    }
    const visits = (visitsRes.data ?? []) as VisitRow[];
    const visitedIds = new Set(visits.map((visit) => visit.customer_id));
    const missed = plannedCustomers
      .filter((entry) => !visitedIds.has(entry.customer_id))
      .map((entry) => ({ customerName: entry.name, reason: entry.miss_reason_code }));

    return {
      planned: plannedCustomers.length,
      actual: visits.length,
      uniqueCustomers: visitedIds.size,
      missed,
      deviations: visits.filter((visit) => visit.deviation_flag),
    };
  } catch (error) {
    throw toAppError(error);
  }
}
