/**
 * Profile repository (PRO-01/03/04/05, INT-07, design §8.2).
 */
import { supabase } from '../services/supabaseClient';
import { parseOrThrow, consentSchema } from '../lib/validation';
import { toAppError } from '../lib/errors';
import { currentMonthRange, formatDate } from '../lib/format';
import { CONSENT_POLICY_VERSION } from '../lib/constants';
import { isOnline, unwrap } from './_shared';
import { getCachedDayPack, putCachedDayPack } from '../sync/localDb';
import type {
  ProfileRow, ShiftRow, HolidayRow, ConsentRow, TerritoryRow, BeatPlanRow, BeatEntryRow,
} from '../types/database';
import type { RosterDay } from '../types/domain';
import type { ConsentInput } from '../lib/validation';

/** Today's beat plan plus its ordered, enriched entries. */
export interface TodayBeat {
  plan: BeatPlanRow | null;
  entries: (BeatEntryRow & {
    customer_name: string;
    customer_address: string | null;
    last_visit: string | null;
  })[];
}

/** Get the current user's employee profile (digital ID card, PRO-01). */
export async function getMyProfile(): Promise<ProfileRow | null> {
  if (!isOnline()) {
    const cached = await getCachedDayPack('profile:me');
    return cached ? (cached.payload as ProfileRow) : null;
  }
  try {
    const userId = (await supabase.auth.getUser()).data.user?.id;
    if (!userId) return null;
    const row = unwrap(await supabase.from('profiles').select('*').eq('id', userId).single());
    await putCachedDayPack({ key: 'profile:me', employeeId: userId, date: formatDate(new Date().toISOString()), payload: row, updatedAt: new Date().toISOString() });
    return row as unknown as ProfileRow;
  } catch (error) {
    throw toAppError(error);
  }
}

/** Update only the fields an employee may change on their own profile. */
export async function updateMyProfile(fields: Partial<Pick<ProfileRow, 'photo_path' | 'mobile' | 'email'>>): Promise<void> {
  if (!isOnline()) return;
  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) return;
  const { error } = await supabase.from('profiles').update(fields).eq('id', userId);
  if (error) throw toAppError(error);
}

/** Territories assigned to the current user (via user_territories). */
export async function getMyTerritories(): Promise<TerritoryRow[]> {
  if (!isOnline()) {
    const cached = await getCachedDayPack('territories:mine');
    return cached ? (cached.payload as TerritoryRow[]) : [];
  }
  try {
    const userId = (await supabase.auth.getUser()).data.user?.id;
    if (!userId) return [];
    const { data, error } = await supabase
      .from('user_territories')
      .select('territories(*)')
      .eq('user_id', userId);
    if (error) throw error;
    const rows = (data ?? []) as unknown as { territories: TerritoryRow | null }[];
    const territories = rows.map((row) => row.territories).filter((row): row is TerritoryRow => Boolean(row));
    await putCachedDayPack({ key: 'territories:mine', employeeId: userId, date: new Date().toISOString().slice(0, 10), payload: territories, updatedAt: new Date().toISOString() });
    return territories;
  } catch (error) {
    throw toAppError(error);
  }
}

/**
 * Shift + weekly-off + holiday roster for a month (PRO-04, ATT-15).
 * Combines the assigned shift with published holidays into calendar days.
 */
export async function getMyShiftRoster(month = currentMonthRange()): Promise<RosterDay[]> {
  let shift: ShiftRow | null = null;
  let holidays: HolidayRow[] = [];

  if (isOnline()) {
    try {
      const userId = (await supabase.auth.getUser()).data.user?.id;
      if (userId) {
        const profile = unwrap(await supabase.from('profiles')
          .select('shift_id, weekly_off_pattern')
          .eq('id', userId).single()) as Pick<ProfileRow, 'shift_id' | 'weekly_off_pattern'>;
        if (profile.shift_id) {
          shift = unwrap(await supabase.from('shifts').select('*')
            .eq('id', profile.shift_id).single()) as ShiftRow;
        }
        const { data } = await supabase.from('holidays').select('*')
          .gte('holiday_date', month.from).lte('holiday_date', month.to);
        holidays = (data ?? []) as HolidayRow[];
      }
    } catch (error) {
      throw toAppError(error);
    }
  } else {
    const cached = await getCachedDayPack(`roster:${month.from}`);
    if (cached) return cached.payload as RosterDay[];
  }

  const weeklyOff = new Set<number>(shift ? [] : []);
  const days: RosterDay[] = [];
  const start = new Date(`${month.from}T00:00:00`);
  const end = new Date(`${month.to}T00:00:00`);
  for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    const iso = cursor.toISOString().slice(0, 10);
    const isoWeekday = cursor.getDay() === 0 ? 7 : cursor.getDay();
    const holiday = holidays.find((row) => row.holiday_date === iso);
    const isWeeklyOff = holiday?.is_weekly_off ?? weeklyOff.has(isoWeekday);
    days.push({
      date: iso,
      status: isWeeklyOff ? 'week_off' : (holiday ? 'holiday' : 'absent'),
      isHoliday: Boolean(holiday),
      isWeeklyOff,
      holidayName: holiday?.name ?? null,
      shiftStart: shift?.start_local ?? null,
      shiftEnd: shift?.end_local ?? null,
    });
  }
  await putCachedDayPack({ key: `roster:${month.from}`, employeeId: 'me', date: month.from, payload: days, updatedAt: new Date().toISOString() });
  return days;
}

/** Consent history for a user (PRO-05, INT-07), newest first. */
export async function getConsents(userId: string): Promise<ConsentRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('consents').select('*')
    .eq('user_id', userId).order('recorded_at', { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []) as ConsentRow[];
}

/** Record a new consent event (append-only — a change is a new row). */
export async function recordConsent(userId: string, input: ConsentInput): Promise<ConsentRow | null> {
  const parsed = parseOrThrow(consentSchema, input);
  const orgId = (await getMyProfile())?.org_id ?? '00000000-0000-0000-0000-000000000000';
  const row = {
    org_id: orgId,
    user_id: userId,
    consent_type: parsed.consentType,
    granted: parsed.granted,
    policy_version: parsed.policyVersion || CONSENT_POLICY_VERSION,
    tracking_start_local: parsed.trackingStartLocal ?? null,
    tracking_end_local: parsed.trackingEndLocal ?? null,
    recorded_device_id: null,
  };
  if (!isOnline()) return null;
  const result = await supabase.from('consents').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  return result.data as ConsentRow;
}

/** Today's beat plan with ordered entries joined to customers (PRO-03, VIS-01). */
export async function getTodayBeat(employeeId: string, planDate: string): Promise<TodayBeat> {
  if (!isOnline()) {
    const cached = await getCachedDayPack(`beat:${employeeId}:${planDate}`);
    if (cached) return cached.payload as TodayBeat;
    return { plan: null, entries: [] };
  }
  try {
    const { data: plans, error: planError } = await supabase.from('beat_plans')
      .select('*').eq('employee_id', employeeId).eq('plan_date', planDate).limit(1);
    if (planError) throw planError;
    const plan = (plans?.[0] as BeatPlanRow) ?? null;
    if (!plan) return { plan: null, entries: [] };

    const { data: entries, error: entryError } = await supabase.from('beat_entries')
      .select('*, customers(name, address)')
      .eq('plan_id', plan.id).order('sequence', { ascending: true });
    if (entryError) throw entryError;

    const typed = (entries ?? []) as (BeatEntryRow & { customers: { name: string; address: string | null } | null })[];
    const enriched = await Promise.all(typed.map(async (entry) => {
      let lastVisit: string | null = null;
      const { data: visits } = await supabase.from('visits')
        .select('check_in_device_ts').eq('customer_id', entry.customer_id)
        .order('check_in_device_ts', { ascending: false }).limit(1);
      if (visits?.[0]) lastVisit = (visits[0] as { check_in_device_ts: string }).check_in_device_ts;
      return {
        ...entry,
        customer_name: entry.customers?.name ?? 'Unknown customer',
        customer_address: entry.customers?.address ?? null,
        last_visit: lastVisit,
      };
    }));
    const result = { plan, entries: enriched };
    await putCachedDayPack({ key: `beat:${employeeId}:${planDate}`, employeeId, date: planDate, payload: result, updatedAt: new Date().toISOString() });
    return result;
  } catch (error) {
    throw toAppError(error);
  }
}
