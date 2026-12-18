/** Tasks, activities and DSR repository (TSK-01/02/03/04/06/08). */
import { supabase } from '../services/supabaseClient';
import {
  parseOrThrow, taskSchema, taskStatusSchema, activitySchema, dsrSchema,
  type TaskInput, type ActivityInput, type DsrInput,
} from '../lib/validation';
import { toAppError } from '../lib/errors';
import { parseISO } from 'date-fns';
import { isOnline, unwrap, queueOffline, newId } from './_shared';
import { getCachedDayPack, putCachedDayPack } from '../sync/localDb';
import { writeAudit } from '../services/audit';
import type { TaskRow, ActivityRow, DailySalesReportRow, CustomerRow } from '../types/database';
import type { TaskListItem } from '../types/domain';

/** Today's tasks for the signed-in user, priority order (TSK-01). */
export async function listMine(date: string): Promise<TaskListItem[]> {
  if (!isOnline()) {
    const cached = await getCachedDayPack(`tasks:${date}`);
    return cached ? (cached.payload as TaskListItem[]) : [];
  }
  try {
    const userId = (await supabase.auth.getUser()).data.user?.id;
    if (!userId) return [];
    const { data, error } = await supabase.from('tasks').select('*, customers(name)')
      .eq('assignee_id', userId)
      .or(`due_at.is.null,due_at.lte.${date}T23:59:59`)
      .order('status', { ascending: true }).limit(200);
    if (error) throw error;
    const rows = (data ?? []) as (TaskRow & { customers: { name: string } | null })[];
    const priorityRank: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
    const items = rows.map((row) => ({
      id: row.id,
      title: row.title,
      customerName: row.customers?.name ?? null,
      priority: row.priority ?? 'medium',
      dueAt: row.due_at,
      status: row.status,
      isOverdue: Boolean(row.due_at) && parseISO(row.due_at as string) < new Date() && row.status !== 'done',
    })).sort((a, b) => (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9));
    await putCachedDayPack({ key: `tasks:${date}`, employeeId: userId, date, payload: items, updatedAt: new Date().toISOString() });
    return items;
  } catch (error) {
    throw toAppError(error);
  }
}

/** Create and optionally assign a task (TSK-02). Manager assignment to direct reports is RLS-enforced. */
export async function create(input: TaskInput): Promise<TaskRow> {
  const parsed = parseOrThrow(taskSchema, input);
  const userId = isOnline() ? ((await supabase.auth.getUser()).data.user?.id ?? null) : null;
  const row = {
    id: newId(),
    org_id: '00000000-0000-0000-0000-000000000000',
    title: parsed.title,
    instructions: parsed.instructions ?? null,
    assignee_id: parsed.assigneeId,
    creator_id: userId,
    customer_id: parsed.customerId ?? null,
    visit_id: null,
    priority: parsed.priority,
    due_at: parsed.dueAt ?? null,
    status: 'open' as const,
    source: 'manual' as const,
  };
  if (!isOnline()) {
    await queueOffline({ entity: 'task', operation: 'insert', tableName: 'tasks', payload: row });
    return row as TaskRow;
  }
  const result = await supabase.from('tasks').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  await writeAudit({ eventType: 'task_created', entityType: 'tasks', entityId: row.id });
  return result.data as TaskRow;
}

/** Move a task through open → in_progress → done/deferred (TSK-03). */
export async function updateStatus(
  id: string,
  status: 'open' | 'in_progress' | 'done' | 'deferred',
  remark: string,
  proofPaths: string[] = [],
): Promise<void> {
  parseOrThrow(taskStatusSchema, {
    status,
    remarks: remark,
    deferredReason: status === 'deferred' ? remark : undefined,
  });
  const update = {
    status,
    remarks: remark || null,
    deferred_reason: status === 'deferred' ? remark : null,
    proof_paths: proofPaths,
  };
  if (!isOnline()) {
    await queueOffline({ entity: 'task', operation: 'update', tableName: 'tasks', payload: { id, ...update } });
    return;
  }
  const { error } = await supabase.from('tasks').update(update).eq('id', id);
  if (error) throw toAppError(error);
  await writeAudit({ eventType: 'task_status_changed', entityType: 'tasks', entityId: id, after: { status } });
}

/** Log a call/meeting/visit/email against a customer (TSK-06). */
export async function logActivity(input: ActivityInput): Promise<ActivityRow> {
  const parsed = parseOrThrow(activitySchema, input);
  const userId = isOnline() ? ((await supabase.auth.getUser()).data.user?.id ?? null) : null;
  const row = {
    id: newId(),
    org_id: '00000000-0000-0000-0000-000000000000',
    customer_id: parsed.customerId,
    employee_id: userId ?? '00000000-0000-0000-0000-000000000001',
    activity_type: parsed.activityType,
    notes: parsed.notes ?? null,
    duration_minutes: parsed.durationMinutes ?? null,
    activity_device_ts: parsed.activityDeviceTs,
    device_tz_offset: parsed.deviceTzOffset,
    sync_state: 'pending' as const,
  };
  // `device_tz_offset` is a client-only helper column reserved in activities;
  // the SQL migration ignores unknown keys only if present — strip it to be safe.
  delete (row as Record<string, unknown>).device_tz_offset;
  if (!isOnline()) {
    await queueOffline({ entity: 'activity', operation: 'insert', tableName: 'activities', payload: row, originalDeviceTs: parsed.activityDeviceTs, deviceTzOffset: parsed.deviceTzOffset });
    return row as unknown as ActivityRow;
  }
  const result = await supabase.from('activities').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  return result.data as ActivityRow;
}

/** Activities for a customer, newest first. */
export async function listActivities(customerId: string): Promise<ActivityRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('activities').select('*')
    .eq('customer_id', customerId).order('activity_device_ts', { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []) as ActivityRow[];
}

/** Auto-filled DSR counts for a date, computed from P0 data (TSK-08). */
export async function dsrPrefill(employeeId: string, date: string): Promise<{
  visitCount: number; taskDone: number; punchCount: number;
}> {
  if (!isOnline()) return { visitCount: 0, taskDone: 0, punchCount: 0 };
  const [visits, tasks, punches] = await Promise.all([
    supabase.from('visits').select('id', { count: 'exact', head: true })
      .eq('employee_id', employeeId).gte('check_in_device_ts', `${date}T00:00:00`).lte('check_in_device_ts', `${date}T23:59:59`),
    supabase.from('tasks').select('id', { count: 'exact', head: true })
      .eq('assignee_id', employeeId).eq('status', 'done'),
    supabase.from('punches').select('id', { count: 'exact', head: true })
      .eq('employee_id', employeeId).gte('device_ts', `${date}T00:00:00`).lte('device_ts', `${date}T23:59:59`),
  ]);
  return {
    visitCount: visits.count ?? 0,
    taskDone: tasks.count ?? 0,
    punchCount: punches.count ?? 0,
  };
}

/** Get today's DSR draft for an employee/date. */
export async function getDsr(employeeId: string, date: string): Promise<DailySalesReportRow | null> {
  if (!isOnline()) return null;
  const { data, error } = await supabase.from('daily_sales_reports').select('*')
    .eq('employee_id', employeeId).eq('report_date', date).maybeSingle();
  if (error) throw toAppError(error);
  return (data as DailySalesReportRow) ?? null;
}

/** Submit a DSR with remarks (TSK-08). Prefill counts are stored as JSON. */
export async function submitDsr(input: DsrInput, prefill: { visitCount: number; punchCount: number; taskDone: number }): Promise<DailySalesReportRow> {
  const parsed = parseOrThrow(dsrSchema, input);
  const row = {
    employee_id: parsed.employeeId,
    report_date: parsed.reportDate,
    visit_count: prefill.visitCount,
    punch_summary: { count: prefill.punchCount },
    task_summary: { done: prefill.taskDone },
    remarks: parsed.remarks ?? null,
    status: 'draft' as const,
  };
  if (!isOnline()) {
    await queueOffline({ entity: 'dsr', operation: 'insert', tableName: 'daily_sales_reports', payload: row });
    return row as unknown as DailySalesReportRow;
  }
  // Upsert because the table has UNIQUE(employee_id, report_date).
  const result = await supabase.from('daily_sales_reports').upsert(row, {
    onConflict: 'employee_id,report_date', ignoreDuplicates: false,
  }).select('*').single();
  if (result.error) throw toAppError(result.error);
  // A separate update moves it to pending (submitted) after the insert.
  const submitted = await supabase.from('daily_sales_reports')
    .update({ status: 'pending', submitted_at: new Date().toISOString() })
    .eq('id', (result.data as DailySalesReportRow).id).select('*').single();
  if (submitted.error) throw toAppError(submitted.error);
  await writeAudit({ eventType: 'dsr_submitted', entityType: 'daily_sales_reports', entityId: (result.data as DailySalesReportRow).id });
  return submitted.data as DailySalesReportRow;
}

/** Customer name lookup for labels in activity/task screens. */
export async function customerName(customerId: string): Promise<string> {
  if (!isOnline()) return 'Unknown customer';
  const { data } = await supabase.from('customers').select('name').eq('id', customerId).maybeSingle();
  return (data as Pick<CustomerRow, 'name'> | null)?.name ?? 'Unknown customer';
}
