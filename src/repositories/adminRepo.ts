/**
 * Admin/master-data repository (ADM-01/02/03/04/06/08/09/10).
 * All writes are guarded by RLS (admin only); the UI additionally checks role.
 */
import { supabase } from '../services/supabaseClient';
import {
  parseOrThrow, employeeSchema, geofenceSchema, shiftSchema, picklistSchema,
  type EmployeeInput, type GeofenceInput, type ShiftInput, type PicklistInput,
} from '../lib/validation';
import { toAppError } from '../lib/errors';
import { isOnline, unwrap, newId } from './_shared';
import { writeAudit } from '../services/audit';
import type {
  ProfileRow, TerritoryRow, GeofenceRow, CustomerRow, ShiftRow, HolidayRow,
  PicklistRow, RoleRow, AuditLogRow, BeatPlanRow, BeatEntryRow,
} from '../types/database';

// --- ADM-01 Employees & hierarchy -----------------------------------------
export async function listEmployees(): Promise<ProfileRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('profiles').select('*')
    .order('employee_code', { ascending: true }).limit(500);
  if (error) throw toAppError(error);
  return (data ?? []) as ProfileRow[];
}

/**
 * Create an employee profile via the SECURITY DEFINER RPC (BUG-004 fix).
 *
 * `profiles` has NO INSERT policy and `profiles.id` FK-references
 * auth.users(id), so a direct insert with a random UUID always fails. The
 * `create_employee_profile()` RPC (migration 0013:257-311) is granted to
 * `authenticated`, requires the admin role, derives org_id server-side, creates
 * the primary user_roles row and assigns territories atomically, and writes its
 * own immutable audit entry. It RETURNS the new profile id (uuid).
 *
 * The browser cannot create Auth users with only the anon key — the admin must
 * create/invite the user in Supabase Dashboard → Authentication → Users first
 * and paste that UUID here. See the Employees screen for the two-step flow.
 */
export async function createEmployee(input: EmployeeInput): Promise<string> {
  const parsed = parseOrThrow(employeeSchema, input);
  const { data, error } = await supabase.rpc('create_employee_profile', {
    p_user_id: parsed.authUserId,
    p_employee_code: parsed.employeeCode,
    p_full_name: parsed.fullName,
    p_email: parsed.email,
    p_role: 'employee',
    p_manager_id: parsed.managerId ?? null,
    p_mobile: parsed.mobile ?? null,
    p_designation: parsed.designation ?? null,
    p_department: parsed.department ?? null,
    p_shift_id: parsed.shiftId ?? null,
    p_territory_ids: [],
  });
  if (error) throw toAppError(error);
  const employeeId = String(data);
  // Redundant client-side audit hint (the RPC already wrote the canonical one).
  await writeAudit({ eventType: 'employee_created', entityType: 'profiles', entityId: employeeId });
  return employeeId;
}

export async function setEmployeeActive(id: string, isActive: boolean): Promise<void> {
  const { error } = await supabase.from('profiles').update({ is_active: isActive }).eq('id', id);
  if (error) throw toAppError(error);
  await writeAudit({ eventType: isActive ? 'employee_activated' : 'employee_deactivated', entityType: 'profiles', entityId: id });
}

// --- ADM-02 Territories & beat --------------------------------------------
export async function listTerritories(): Promise<TerritoryRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('territories').select('*').order('code');
  if (error) throw toAppError(error);
  return (data ?? []) as TerritoryRow[];
}

export async function createTerritory(input: { code: string; name: string; region?: string }): Promise<TerritoryRow> {
  const org = unwrap(await supabase.from('organisations').select('id').limit(1).single()) as { id: string };
  const row = { org_id: org?.id ?? '00000000-0000-0000-0000-000000000000', code: input.code, name: input.name, region: input.region ?? null };
  const result = await supabase.from('territories').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  return result.data as TerritoryRow;
}

export async function listBeatPlans(date?: string): Promise<BeatPlanRow[]> {
  if (!isOnline()) return [];
  let query = supabase.from('beat_plans').select('*');
  if (date) query = query.eq('plan_date', date);
  const { data, error } = await query.order('plan_date', { ascending: false }).limit(200);
  if (error) throw toAppError(error);
  return (data ?? []) as BeatPlanRow[];
}

export async function createBeatPlan(input: {
  employeeId: string; territoryId: string; planDate: string; entries: { customerId: string; sequence: number; plannedTime?: string }[];
}): Promise<BeatPlanRow> {
  const org = unwrap(await supabase.from('organisations').select('id').limit(1).single()) as { id: string };
  const userId = (await supabase.auth.getUser()).data.user?.id ?? null;
  const planRow = {
    id: newId(), org_id: org?.id ?? '00000000-0000-0000-0000-000000000000',
    employee_id: input.employeeId, territory_id: input.territoryId,
    plan_date: input.planDate, status: 'published' as const,
    published_at: new Date().toISOString(), created_by: userId,
  };
  const result = await supabase.from('beat_plans').upsert(planRow, { onConflict: 'employee_id,plan_date' }).select('*').single();
  if (result.error) throw toAppError(result.error);
  const plan = result.data as BeatPlanRow;
  const entries: BeatEntryRow[] = input.entries.map((entry) => ({
    id: newId(), plan_id: plan.id, customer_id: entry.customerId,
    sequence: entry.sequence, planned_time_local: entry.plannedTime ?? null,
    address_snapshot: null, miss_reason_code: null, created_at: new Date().toISOString(),
  }));
  if (entries.length > 0) {
    const { error: entryError } = await supabase.from('beat_entries').upsert(entries, { onConflict: 'plan_id,sequence' });
    if (entryError) throw toAppError(entryError);
  }
  await writeAudit({ eventType: 'beat_published', entityType: 'beat_plans', entityId: plan.id });
  return plan;
}

// --- ADM-03 Geofences -----------------------------------------------------
export async function listGeofences(): Promise<GeofenceRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('geofences').select('*').order('name');
  if (error) throw toAppError(error);
  return (data ?? []) as GeofenceRow[];
}

export async function saveGeofence(input: GeofenceInput & { id?: string }): Promise<void> {
  const parsed = parseOrThrow(geofenceSchema, input);
  const org = unwrap(await supabase.from('organisations').select('id').limit(1).single()) as { id: string };
  const row = {
    id: input.id ?? newId(),
    org_id: org?.id ?? '00000000-0000-0000-0000-000000000000',
    name: parsed.name, type: parsed.type,
    center_lat: parsed.centerLat, center_lng: parsed.centerLng, radius_m: parsed.radiusM,
    address: parsed.address ?? null, is_active: true,
  };
  const { error } = await supabase.from('geofences').upsert(row);
  if (error) throw toAppError(error);
  await writeAudit({ eventType: 'geofence_saved', entityType: 'geofences', entityId: row.id });
}

// --- ADM-04 Customer master -----------------------------------------------
export async function listCustomers(): Promise<CustomerRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('customers').select('*').order('name').limit(500);
  if (error) throw toAppError(error);
  return (data ?? []) as CustomerRow[];
}

/** Flag potential duplicates by exact name (recorded in merge_log by admin). */
export async function findDuplicates(name: string): Promise<CustomerRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('customers').select('*')
    .ilike('name', `%${name.trim()}%`).limit(20);
  if (error) throw toAppError(error);
  return (data ?? []) as CustomerRow[];
}

export async function mergeCustomers(primaryId: string, duplicateId: string): Promise<void> {
  const { error } = await supabase.from('customers').update({
    status: 'inactive',
    merge_log: { mergedInto: primaryId, at: new Date().toISOString() },
  }).eq('id', duplicateId);
  if (error) throw toAppError(error);
  await writeAudit({ eventType: 'customer_merged', entityType: 'customers', entityId: duplicateId, after: { primaryId } });
}

// --- ADM-06 Policy: shifts & holidays -------------------------------------
export async function listShifts(): Promise<ShiftRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('shifts').select('*').order('name');
  if (error) throw toAppError(error);
  return (data ?? []) as ShiftRow[];
}

export async function saveShift(input: ShiftInput & { id?: string }): Promise<void> {
  const parsed = parseOrThrow(shiftSchema, input);
  const org = unwrap(await supabase.from('organisations').select('id').limit(1).single()) as { id: string };
  const row = {
    id: input.id ?? newId(), org_id: org?.id ?? '00000000-0000-0000-0000-000000000000',
    name: parsed.name, start_local: parsed.startLocal, end_local: parsed.endLocal,
    grace_minutes: parsed.graceMinutes, min_hours_for_full_day: parsed.minHoursForFullDay,
    half_day_hours: parsed.halfDayHours, overtime_after_minutes: parsed.overtimeAfterMinutes,
    is_active: true,
  };
  const { error } = await supabase.from('shifts').upsert(row);
  if (error) throw toAppError(error);
  await writeAudit({ eventType: 'shift_saved', entityType: 'shifts', entityId: row.id });
}

export async function listHolidays(): Promise<HolidayRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('holidays').select('*').order('holiday_date');
  if (error) throw toAppError(error);
  return (data ?? []) as HolidayRow[];
}

export async function addHoliday(input: { holidayDate: string; name: string; holidayType?: 'public' | 'company' | 'plant_shutdown'; isWeeklyOff?: boolean }): Promise<void> {
  const org = unwrap(await supabase.from('organisations').select('id').limit(1).single()) as { id: string };
  const { error } = await supabase.from('holidays').upsert({
    id: newId(), org_id: org?.id ?? '00000000-0000-0000-0000-000000000000',
    holiday_date: input.holidayDate, name: input.name,
    holiday_type: input.holidayType ?? 'public', is_weekly_off: input.isWeeklyOff ?? false,
    applies_to_region: null,
  });
  if (error) throw toAppError(error);
}

// --- ADM-08 Picklists -----------------------------------------------------
export async function listPicklists(): Promise<PicklistRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('picklists').select('*').order('list_name').order('sort_order');
  if (error) throw toAppError(error);
  return (data ?? []) as PicklistRow[];
}

export async function savePicklist(input: PicklistInput & { id?: string }): Promise<void> {
  const parsed = parseOrThrow(picklistSchema, input);
  const org = unwrap(await supabase.from('organisations').select('id').limit(1).single()) as { id: string };
  const { error } = await supabase.from('picklists').upsert({
    id: input.id ?? newId(), org_id: org?.id ?? '00000000-0000-0000-0000-000000000000',
    list_name: parsed.listName, value_code: parsed.valueCode, label: parsed.label,
    sort_order: parsed.sortOrder, is_active: true,
  });
  if (error) throw toAppError(error);
}

// --- ADM-09 Roles & permissions -------------------------------------------
export async function listRoles(): Promise<RoleRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('roles').select('*').order('code');
  if (error) throw toAppError(error);
  return (data ?? []) as RoleRow[];
}

export async function saveRole(input: {
  code: RoleRow['code']; label: string; menuKeys: string[]; dataScope: RoleRow['data_scope']; canExport: boolean;
}): Promise<void> {
  const { error } = await supabase.from('roles').update({
    label: input.label, menu_keys: input.menuKeys,
    data_scope: input.dataScope, can_export: input.canExport,
  }).eq('code', input.code);
  if (error) throw toAppError(error);
  await writeAudit({ eventType: 'role_updated', entityType: 'roles', entityId: input.code, after: { menuKeys: input.menuKeys, dataScope: input.dataScope } });
}

// --- ADM-10 Audit log -----------------------------------------------------
export async function listAudit(filters: { eventType?: string; from?: string; to?: string } = {}): Promise<AuditLogRow[]> {
  if (!isOnline()) return [];
  let query = supabase.from('audit_log').select('*');
  if (filters.eventType) query = query.eq('event_type', filters.eventType);
  if (filters.from) query = query.gte('timestamp', filters.from);
  if (filters.to) query = query.lte('timestamp', filters.to);
  const { data, error } = await query.order('timestamp', { ascending: false }).limit(1000);
  if (error) throw toAppError(error);
  return (data ?? []) as AuditLogRow[];
}
