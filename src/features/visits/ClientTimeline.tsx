/** Client Visit Timeline — VIS-14. Full history for a selected client. */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getTimeline } from '../../repositories/visitsRepo';
import { listMine } from '../../repositories/customersRepo';
import { PageHeader } from '../../components/PageHeader';
import { Select, StatusPill } from '../../components';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { formatDateTime, formatHours, statusLabel } from '../../lib/format';

/** Pick a client and review every past visit with purpose, outcome and duration. */
export function ClientTimeline() {
  const [params, setParams] = useSearchParams();
  const [customerId, setCustomerId] = useState(params.get('customer') ?? '');
  const customers = useQuery({ queryKey: ['customers-mine'], queryFn: listMine });
  const timeline = useQuery({
    queryKey: ['timeline', customerId],
    queryFn: () => getTimeline(customerId),
    enabled: Boolean(customerId),
  });
  const customerName = customers.data?.find((row) => row.id === customerId)?.name ?? 'this client';

  return (
    <div>
      <PageHeader title="Client History" subtitle="Review a client's complete visit history before your next visit." />
      <div className="max-w-md">
        <Select label="Select a client" value={customerId}
          onChange={(event) => { setCustomerId(event.target.value); setParams({ customer: event.target.value }); }}
          options={(customers.data ?? []).map((row) => ({ value: row.id, label: `${row.name} (${row.code})` }))} />
      </div>

      <section className="mt-5">
        {!customerId ? (
          <EmptyState title="Choose a client" message="Select a client above to see their visit timeline." />
        ) : timeline.isLoading ? <LoadingState /> : (timeline.data?.length ?? 0) === 0 ? (
          <EmptyState title="No prior visits" message={`There are no recorded visits for ${customerName} yet.`} />
        ) : (
          <ol className="space-y-3 border-l-2 border-brand-100 pl-5">
            {timeline.data?.map((visit) => (
              <li key={visit.id} className="relative rounded-2xl border border-slate-200 bg-white p-4">
                <span className="absolute -left-[27px] top-6 h-3 w-3 rounded-full bg-brand-600" aria-hidden="true" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-ink">{formatDateTime(visit.check_in_device_ts)}</strong>
                  <StatusPill status={visit.status} />
                </div>
                <p className="mt-1 text-sm text-muted">
                  Purpose: {visit.purpose_label_snapshot ?? 'not recorded'} · Outcome: {visit.outcome_label_snapshot ?? 'not recorded'}
                </p>
                <p className="mt-1 text-sm text-muted">Duration: {formatHours(visit.duration_minutes)} · {statusLabel(visit.sync_state)}</p>
                {visit.notes && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm text-ink">{visit.notes}</p>}
                {visit.deviation_flag && <p className="mt-2 text-xs text-warning">⚠ Outside the client's geo-pin radius</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
