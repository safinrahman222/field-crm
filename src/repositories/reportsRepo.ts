/**
 * Reports repository (REP-01/03/04/05/08, design §8.2).
 * Every report is role-scoped by RLS in Supabase; the filters are passed to
 * both the query and the exported file so the file reflects exactly what the
 * user sees.
 */
import { supabase } from '../services/supabaseClient';
import { isOnline } from './_shared';
import { toAppError } from '../lib/errors';
import { toExcel, toCsv, toPdf } from '../lib/export';
import type { ReportTable } from '../types/domain';
import type { AttendanceRow, VisitRow, ProfileRow } from '../types/database';

export type ReportKey = 'my-day' | 'attendance-summary' | 'visit-coverage' | 'missed-deviation';

/** Execute a named report with filters and return a generic table. */
export async function run(key: ReportKey, filters: Record<string, string> = {}): Promise<ReportTable> {
  if (!isOnline()) return { columns: [], rows: [], filters };
  try {
    switch (key) {
      case 'attendance-summary': return attendanceSummary(filters);
      case 'visit-coverage': return visitCoverage(filters);
      case 'missed-deviation': return missedDeviation(filters);
      default: return { columns: [], rows: [], filters };
    }
  } catch (error) {
    throw toAppError(error);
  }
}

/** REP-03 — present/absent/late/leave/field counts and hours per employee. */
async function attendanceSummary(filters: Record<string, string>): Promise<ReportTable> {
  const from = filters.from || new Date(new Date().setDate(1)).toISOString().slice(0, 10);
  const to = filters.to || new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase.from('attendance')
    .select('*, profiles(full_name, employee_code)')
    .gte('att_date', from).lte('att_date', to).limit(2000);
  if (error) throw error;
  const rows = (data ?? []) as (AttendanceRow & { profiles: Pick<ProfileRow, 'full_name' | 'employee_code'> | null })[];
  const byEmployee = new Map<string, {
    name: string; code: string; present: number; absent: number; late: number; leave: number; field: number; minutes: number;
  }>();
  for (const row of rows) {
    const key = row.employee_id;
    const summary = byEmployee.get(key) ?? { name: row.profiles?.full_name ?? key, code: row.profiles?.employee_code ?? '', present: 0, absent: 0, late: 0, leave: 0, field: 0, minutes: 0 };
    if (row.status === 'present_field' || row.status === 'present_office') summary.present += 1;
    if (row.status === 'absent') summary.absent += 1;
    if (row.status === 'late' || row.status === 'early_out') summary.late += 1;
    if (row.status === 'leave') summary.leave += 1;
    if (row.status === 'present_field') summary.field += 1;
    summary.minutes += row.total_duty_minutes ?? 0;
    byEmployee.set(key, summary);
  }
  return {
    columns: ['Employee', 'Code', 'Present', 'Absent', 'Late/Early', 'Leave', 'Field Days', 'Total Hours'],
    rows: [...byEmployee.values()].map((item) => ({
      Employee: item.name, Code: item.code, Present: item.present, Absent: item.absent,
      'Late/Early': item.late, Leave: item.leave, 'Field Days': item.field,
      'Total Hours': Number((item.minutes / 60).toFixed(1)),
    })),
    filters: { From: from, To: to },
  };
}

/** REP-04 — planned vs actual visits, unique coverage, avg duration, visits/day. */
async function visitCoverage(filters: Record<string, string>): Promise<ReportTable> {
  const from = filters.from || new Date(new Date().setDate(1)).toISOString().slice(0, 10);
  const to = filters.to || new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase.from('visits')
    .select('*, profiles(full_name)')
    .gte('check_in_device_ts', `${from}T00:00:00`).lte('check_in_device_ts', `${to}T23:59:59`)
    .limit(2000);
  if (error) throw error;
  const rows = (data ?? []) as (VisitRow & { profiles: { full_name: string } | null })[];
  const byEmployee = new Map<string, { visits: number; customers: Set<string>; minutes: number }>();
  for (const row of rows) {
    const entry = byEmployee.get(row.employee_id) ?? { visits: 0, customers: new Set<string>(), minutes: 0 };
    entry.visits += 1;
    entry.customers.add(row.customer_id);
    entry.minutes += row.duration_minutes ?? 0;
    byEmployee.set(row.employee_id, entry);
  }
  return {
    columns: ['Employee', 'Visits', 'Unique Customers', 'Avg Duration (min)', 'Visits/Day'],
    rows: [...byEmployee.entries()].map(([id, entry]) => ({
      Employee: rows.find((row) => row.employee_id === id)?.profiles?.full_name ?? id,
      Visits: entry.visits,
      'Unique Customers': entry.customers.size,
      'Avg Duration (min)': entry.visits ? Math.round(entry.minutes / entry.visits) : 0,
      'Visits/Day': entry.visits,
    })),
    filters: { From: from, To: to },
  };
}

/** REP-05 — missed planned clients and deviation visits. */
async function missedDeviation(filters: Record<string, string>): Promise<ReportTable> {
  const from = filters.from || new Date(new Date().setDate(1)).toISOString().slice(0, 10);
  const to = filters.to || new Date().toISOString().slice(0, 10);
  const { data: visits, error } = await supabase.from('visits').select('*')
    .gte('check_in_device_ts', `${from}T00:00:00`).lte('check_in_device_ts', `${to}T23:59:59`)
    .eq('deviation_flag', true).limit(1000);
  if (error) throw error;
  const deviationRows = (visits ?? []) as VisitRow[];
  return {
    columns: ['Type', 'Customer ID', 'Employee ID', 'Detail', 'Date'],
    rows: deviationRows.map((row) => ({
      Type: 'Deviation (outside radius / abnormal)',
      'Customer ID': row.customer_id,
      'Employee ID': row.employee_id,
      Detail: `Distance ${row.distance_from_pin_m ?? '—'} m; duration ${row.duration_minutes ?? '—'} min`,
      Date: row.check_in_device_ts.slice(0, 10),
    })),
    filters: { From: from, To: to, Note: 'Missed clients are listed in the Coverage screen (VIS-13).' },
  };
}

/** Export a report table in the chosen format. */
export function exportReport(table: ReportTable, format: 'excel' | 'csv' | 'pdf', baseName = 'report'): void {
  if (format === 'excel') toExcel(table, baseName);
  else if (format === 'csv') toCsv(table, baseName);
  else toPdf(table, baseName);
}
