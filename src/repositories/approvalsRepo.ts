/** Approvals repository (APR-01/02/05, ATT-12, design §8.2). */
import { supabase } from '../services/supabaseClient';
import { parseOrThrow, approvalDecisionSchema } from '../lib/validation';
import { AppError, toAppError } from '../lib/errors';
import { slaAgeHours, formatRelative } from '../lib/format';
import { isOnline, unwrap, queueOffline } from './_shared';
import { writeAudit } from '../services/audit';
import type { ApprovalRow, ApprovalAuditRow, PunchExceptionRow, CustomerRow } from '../types/database';
import type { ApprovalInboxItem } from '../types/domain';

/** Unified approval inbox, prioritised by SLA age (APR-01). */
export async function inbox(scope: { assignedTo?: string; statuses?: string[] } = {}): Promise<ApprovalInboxItem[]> {
  if (!isOnline()) return [];
  try {
    let query = supabase.from('approvals').select('*');
    if (scope.assignedTo) query = query.eq('assigned_to', scope.assignedTo);
    if (scope.statuses?.length) query = query.in('status', scope.statuses);
    const { data, error } = await query.order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    const rows = (data ?? []) as ApprovalRow[];

    const items = await Promise.all(rows.map(async (row) => {
      const requester = await supabase.from('profiles').select('full_name')
        .eq('id', row.requester_id).maybeSingle();
      const subjectDetail: Record<string, unknown> = {};
      // Canonical singular values — must match the DB triggers (migration 0016)
      // and trg_approval_decided (migration 0013), which switch on these exact strings.
      if (row.subject_type === 'punch_exception') {
        const { data: subject } = await supabase.from('punch_exceptions').select('*')
          .eq('id', row.subject_id).maybeSingle();
        Object.assign(subjectDetail, (subject as PunchExceptionRow | null) ?? {});
      } else if (row.subject_type === 'customer') {
        const { data: subject } = await supabase.from('customers').select('*')
          .eq('id', row.subject_id).maybeSingle();
        Object.assign(subjectDetail, (subject as CustomerRow | null) ?? {});
      }
      return {
        id: row.id,
        type: row.type,
        subjectId: row.subject_id,
        subjectType: row.subject_type,
        requesterName: (requester.data as { full_name: string } | null)?.full_name ?? 'Employee',
        requesterId: row.requester_id,
        status: row.status,
        remarks: row.remarks,
        createdAt: row.created_at,
        slaDueAt: row.sla_due_at,
        slaAgeHours: row.sla_due_at ? slaAgeHours(row.sla_due_at) : 0,
        decision: row.decision,
        subjectDetail,
      } as ApprovalInboxItem;
    }));
    return items;
  } catch (error) {
    throw toAppError(error);
  }
}

/**
 * Approve / reject / send back with a MANDATORY remark (APR-02 AC2).
 * The DB trigger writes approval_audit + audit_log and updates the subject;
 * the client also writes a mirrored audit entry for demo/offline resilience.
 */
export async function decide(id: string, decision: 'approved' | 'rejected' | 'sent_back', remark: string): Promise<void> {
  const parsed = parseOrThrow(approvalDecisionSchema, { decision, remarks: remark });
  if (!parsed.remarks) throw new AppError('APR_001');

  if (!isOnline()) {
    await queueOffline({
      entity: 'approval', operation: 'update', tableName: 'approvals',
      payload: { id, status: decision, decision, remarks: parsed.remarks, decided_at: new Date().toISOString() },
    });
    return;
  }
  const { error } = await supabase.from('approvals').update({
    status: decision,
    decision,
    remarks: parsed.remarks,
    decided_by: (await supabase.auth.getUser()).data.user?.id ?? null,
    decided_at: new Date().toISOString(),
  }).eq('id', id);
  if (error) throw toAppError(error);
  await writeAudit({
    eventType: `approval_${decision}`,
    entityType: 'approvals',
    entityId: id,
    after: { decision, remarks: parsed.remarks },
  });
}

/** Immutable approval audit trail for one request (APR-05). */
export async function auditTrail(approvalId: string): Promise<ApprovalAuditRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('approval_audit').select('*')
    .eq('approval_id', approvalId).order('decided_at', { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []) as ApprovalAuditRow[];
}

/** Human SLA label for a request, e.g. "overdue by 3 hours" or "due in 2 hours". */
export function slaLabel(item: ApprovalInboxItem): string {
  if (!item.slaDueAt) return 'No SLA';
  return item.slaAgeHours > 0
    ? `Overdue by ${formatRelative(item.slaDueAt).replace(' ago', '')}`
    : `Due ${formatRelative(item.slaDueAt)}`;
}
