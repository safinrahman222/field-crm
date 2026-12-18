/** Today's Beat — VIS-01 / PRO-03. Ordered client route with offline day pack. */
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useBeat } from '../../hooks/useBeat';
import { useOnline } from '../../hooks/useOnline';
import { PageHeader } from '../../components/PageHeader';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { StatusPill } from '../../components/StatusPill';
import { Button } from '../../components/Button';
import { formatDate, formatTime, todayLocal } from '../../lib/format';

/** Show today's planned clients in route order with last-visit date. */
export function TodayBeat() {
  const { session } = useAuth();
  const online = useOnline();
  const beat = useBeat(session?.id, todayLocal());

  return (
    <div>
      <PageHeader
        title="Today's Beat"
        subtitle={`${formatDate(todayLocal())} · ${online ? 'Live data' : 'Offline — showing last downloaded plan'}`}
        actions={<Link to="/beat/search"><Button variant="secondary">Find a client</Button></Link>}
      />
      {beat.isLoading ? <LoadingState /> : (beat.data?.entries.length ?? 0) === 0 ? (
        <EmptyState
          title="No beat assigned for today"
          message="Your manager has not published a route for today yet. You can still find a client and record a visit; the request is sent for review."
          action={<Link to="/beat/search" className="mt-2 min-h-tap rounded-xl bg-brand-600 px-4 font-semibold text-white">Search clients</Link>}
        />
      ) : (
        <ol className="space-y-2">
          {beat.data?.entries.map((entry, index) => (
            <li key={entry.id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 font-bold text-white">{index + 1}</span>
                  <div>
                    <p className="font-semibold text-ink">{entry.customer_name}</p>
                    <p className="text-sm text-muted">{entry.customer_address ?? 'No address on file'}</p>
                    {entry.planned_time_local && <p className="mt-1 text-xs text-muted">Planned: {entry.planned_time_local}</p>}
                  </div>
                </div>
                <div className="text-right">
                  {entry.last_visit ? (
                    <><StatusPill status="done" label={`Last visit ${formatDate(entry.last_visit.slice(0, 10))}`} /><p className="mt-1 text-xs text-muted">{formatTime(entry.last_visit)}</p></>
                  ) : <StatusPill status="pending" label="Not visited" />}
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <Link to={`/visits/${entry.customer_id}`} className="min-h-tap rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Open visit</Link>
                <Link to={`/customers/history?customer=${entry.customer_id}`} className="min-h-tap rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-ink">History</Link>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
