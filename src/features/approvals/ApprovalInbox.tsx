/** Unified Approval Inbox — APR-01/02. Approve/reject/send back with mandatory remark. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { inbox, decide, slaLabel } from '../../repositories/approvalsRepo';
import { useRole } from '../../hooks/useRole';
import { useAuth } from '../../hooks/useAuth';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Textarea, StatusPill, ConfirmDialog } from '../../components';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { formatDateTime, statusLabel } from '../../lib/format';
import type { ApprovalInboxItem } from '../../types/domain';

/** Manager/admin inbox with decision form and audit link. */
export function ApprovalInbox() {
  const { session } = useAuth();
  const { isReadOnly } = useRole();
  const queryClient = useQueryClient();
  const pushToast = useAppStore((state) => state.pushToast);
  const [active, setActive] = useState<ApprovalInboxItem | null>(null);
  const [decision, setDecision] = useState<'approved' | 'rejected' | 'sent_back'>('approved');
  const [remark, setRemark] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const approvals = useQuery({
    queryKey: ['approvals', session?.id],
    queryFn: () => inbox({ statuses: ['pending'] }),
    enabled: Boolean(session?.id),
  });

  const openDecision = (item: ApprovalInboxItem, choice: 'approved' | 'rejected' | 'sent_back') => {
    setActive(item); setDecision(choice); setRemark(''); setError(null); setConfirmOpen(true);
  };

  const confirm = async () => {
    if (!active) return;
    if (!remark.trim()) {
      setError('A remark is required before you can save this decision.');
      return;
    }
    setBusy(true);
    try {
      await decide(active.id, decision, remark);
      pushToast('success', `Request ${statusLabel(decision).toLowerCase()}.`);
      setConfirmOpen(false); setActive(null);
      await queryClient.invalidateQueries({ queryKey: ['approvals'] });
    } catch (caught) {
      setError((caught as Error).message || 'Could not save the decision.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Approval Inbox" subtitle="Exception punches, regularizations and new customers — ordered by SLA age." />
      {approvals.isLoading ? <LoadingState /> : (approvals.data?.length ?? 0) === 0 ? (
        <EmptyState title="Nothing to approve" message="New requests will appear here as your team submits them." />
      ) : (
        <ul className="space-y-3">
          {approvals.data?.map((item) => (
            <li key={item.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-ink">{item.type.replace(/_/g, ' ')}</p>
                  <p className="text-sm text-muted">Requested by {item.requesterName} · {formatDateTime(item.createdAt)}</p>
                  <p className="mt-1 text-xs font-semibold text-warning">{slaLabel(item)}</p>
                </div>
                <StatusPill status={item.status} />
              </div>
              {item.subjectDetail && Object.keys(item.subjectDetail).length > 0 && (
                <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-muted">
                  Reason: {String(item.subjectDetail.reason_code ?? '—')} · Landmark: {String(item.subjectDetail.landmark ?? '—')}
                  {item.subjectDetail.name != null && ` · Customer: ${String(item.subjectDetail.name)}`}
                </div>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {!isReadOnly && <>
                  <Button onClick={() => openDecision(item, 'approved')}>Approve</Button>
                  <Button variant="danger" onClick={() => openDecision(item, 'rejected')}>Reject</Button>
                  <Button variant="secondary" onClick={() => openDecision(item, 'sent_back')}>Send back</Button>
                </>}
                <Link to={`/approvals/${item.id}/audit`} className="min-h-tap rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-ink">Audit trail</Link>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={`${decision.replace('_', ' ')} this request?`}
        message={<>
          <p>A remark is mandatory and will be visible to the requester.</p>
          <Textarea label="Remark" value={remark} onChange={(event) => setRemark(event.target.value)} maxLength={2000} />
          {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        </>}
        confirmLabel={`Confirm ${statusLabel(decision).toLowerCase()}`}
        tone={decision === 'rejected' ? 'danger' : 'primary'}
        busy={busy}
        onConfirm={() => void confirm()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
