/** Approval Audit Trail — APR-05. Immutable decision log for one request. */
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { auditTrail } from '../../repositories/approvalsRepo';
import { PageHeader } from '../../components/PageHeader';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { formatDateTime } from '../../lib/format';

/** Read-only immutable audit entries: who decided, when, from which device, remarks. */
export function ApprovalAudit() {
  const { id = '' } = useParams();
  const trail = useQuery({ queryKey: ['approval-audit', id], queryFn: () => auditTrail(id), enabled: Boolean(id) });

  return (
    <div>
      <PageHeader title="Approval Audit Trail" subtitle="This log is append-only and cannot be edited or deleted from the app." />
      {trail.isLoading ? <LoadingState /> : (trail.data?.length ?? 0) === 0 ? (
        <EmptyState title="No decision recorded yet" message="Audit entries appear after an approval decision is made." />
      ) : (
        <ol className="space-y-3 border-l-2 border-brand-100 pl-5">
          {trail.data?.map((entry) => (
            <li key={entry.id} className="relative rounded-2xl border border-slate-200 bg-white p-4">
              <span className="absolute -left-[27px] top-6 h-3 w-3 rounded-full bg-brand-600" aria-hidden="true" />
              <p className="font-bold text-ink">{entry.action} by {entry.approver_id.slice(0, 8)}</p>
              <p className="mt-1 text-sm text-muted">{formatDateTime(entry.decided_at)} · Device: {entry.device_id?.slice(0, 8) ?? 'not recorded'}</p>
              <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm text-ink">“{entry.remarks}”</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
