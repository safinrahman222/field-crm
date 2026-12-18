/** My Day dashboard — REP-01. Shows punch status, beat progress, tasks due and alerts. */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useBeat } from '../../hooks/useBeat';
import { useSync } from '../../hooks/useSync';
import { useRole } from '../../hooks/useRole';
import { PageHeader } from '../../components/PageHeader';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { StatusPill } from '../../components/StatusPill';
import { getTodayPunches, hasOpenSession } from '../../repositories/attendanceRepo';
import { listMine as listTasks } from '../../repositories/tasksRepo';
import { unreadCount } from '../../repositories/notificationsRepo';
import { inbox } from '../../repositories/approvalsRepo';
import { todayLocal, formatTime } from '../../lib/format';

/** Tile wrapper for a dashboard metric. */
function Tile({ label, value, sub, to, tone = 'brand' }: { label: string; value: string | number; sub?: string; to?: string; tone?: string }) {
  const inner = (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 hover:border-brand-500">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-2 text-3xl font-bold ${tone === 'brand' ? 'text-brand-700' : 'text-ink'}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </div>
  );
  return to ? <Link to={to} className="block">{inner}</Link> : inner;
}

/** Employee home screen aggregating the day's key counters. */
export function MyDay() {
  const { session } = useAuth();
  const { canAccess } = useRole();
  const sync = useSync();
  const employeeId = session?.id ?? '';
  const today = todayLocal();
  const beat = useBeat(employeeId, today);

  const punches = useQuery({
    queryKey: ['punches', employeeId, today],
    queryFn: () => getTodayPunches(employeeId, today),
    enabled: Boolean(employeeId),
  });
  const tasks = useQuery({
    queryKey: ['tasks', employeeId, today],
    queryFn: () => listTasks(today),
    enabled: Boolean(employeeId),
  });
  const unread = useQuery({ queryKey: ['notifications', 'unread'], queryFn: unreadCount });
  const approvals = useQuery({
    queryKey: ['approvals', 'pending'],
    queryFn: () => inbox({ statuses: ['pending'] }),
    enabled: canAccess('approvals'),
  });

  if (punches.isLoading) return <LoadingState />;

  const punchList = punches.data ?? [];
  const punchStatus = punchList.length === 0 ? 'Not started' : hasOpenSession(punchList) ? 'Clocked in' : 'Clocked out';
  const lastPunch = punchList[punchList.length - 1];
  const visited = beat.data?.entries.filter((entry) => entry.last_visit?.slice(0, 10) === today).length ?? 0;
  const dueTasks = (tasks.data ?? []).filter((task) => task.status !== 'done').length;

  return (
    <div>
      <PageHeader
        title={`Good day, ${session?.fullName?.split(' ')[0] ?? 'there'}`}
        subtitle={`${today} · ${session?.employeeCode ?? ''} · ${session?.primaryRole?.toUpperCase() ?? ''}`}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <Tile label="Punch status" value={punchStatus} sub={lastPunch ? `Last ${lastPunch.punch_type} at ${formatTime(lastPunch.device_ts)}` : 'No punches yet'} to="/attendance/punch" />
        <Tile label="Beat progress" value={`${visited}/${beat.data?.entries.length ?? 0}`} sub="Clients visited today" to="/beat" />
        <Tile label="Tasks due" value={dueTasks} sub="Open and in progress" to="/tasks" />
        <Tile label="Unread alerts" value={unread.data ?? 0} sub="Tap to open notifications" to="/notifications" />
      </div>

      {canAccess('approvals') && (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <Tile label="Pending approvals" value={approvals.data?.length ?? 0} sub="Waiting for your decision" to="/approvals" tone="brand" />
        </div>
      )}

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-ink">Today's route</h2>
          <Link to="/beat" className="text-sm font-semibold text-brand-700 hover:underline">View beat →</Link>
        </div>
        {beat.isLoading ? <LoadingState /> : (beat.data?.entries.length ?? 0) === 0 ? (
          <EmptyState title="No beat assigned for today" message="Your manager has not published a route for today yet. You can still search for a client and record a visit." action={<Link to="/beat/search" className="mt-2 min-h-tap rounded-xl bg-brand-600 px-4 font-semibold text-white">Find a client</Link>} />
        ) : (
          <ol className="mt-4 space-y-2">
            {beat.data?.entries.slice(0, 5).map((entry, index) => (
              <li key={entry.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm">
                <span className="flex items-center gap-2"><span className="font-bold text-brand-700">{index + 1}.</span> {entry.customer_name}</span>
                <StatusPill status={entry.last_visit?.slice(0, 10) === today ? 'done' : 'pending'} />
              </li>
            ))}
          </ol>
        )}
      </section>

      {sync.pending > 0 && (
        <p className="mt-4 text-sm text-warning">{sync.pending} saved item(s) will sync when connectivity returns. <Link className="underline" to="/sync">View sync status</Link></p>
      )}
    </div>
  );
}
