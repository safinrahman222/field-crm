/** Daily Task List — TSK-01/03. Priority order, due highlighting, status changes. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import { listMine, updateStatus } from '../../repositories/tasksRepo';
import { PageHeader } from '../../components/PageHeader';
import { Button, Select, Input } from '../../components';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { StatusPill } from '../../components/StatusPill';
import { formatDateTime, todayLocal } from '../../lib/format';

/** Employee task list with inline status update and proof remark. */
export function TaskList() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const tasks = useQuery({ queryKey: ['tasks', session?.id], queryFn: () => listMine(todayLocal()), enabled: Boolean(session?.id) });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState('done');
  const [remark, setRemark] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!activeId) return;
    setBusy(true);
    try {
      await updateStatus(activeId, status as 'open' | 'in_progress' | 'done' | 'deferred', remark);
      setActiveId(null); setRemark('');
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="My Tasks" subtitle={`${todayLocal()} · shown in priority order`} />
      {tasks.isLoading ? <LoadingState /> : (tasks.data?.length ?? 0) === 0 ? (
        <EmptyState title="No tasks for today" message="Follow-up tasks from client visits will appear here automatically." />
      ) : (
        <ul className="space-y-2">
          {tasks.data?.map((task) => (
            <li key={task.id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-ink">{task.title}</p>
                  <p className="text-sm text-muted">{task.customerName ?? 'No customer linked'} · Priority: {task.priority}</p>
                  {task.dueAt && <p className={`mt-1 text-xs ${task.isOverdue ? 'font-bold text-danger' : 'text-muted'}`}>
                    Due {formatDateTime(task.dueAt)}{task.isOverdue ? ' — OVERDUE' : ''}
                  </p>}
                </div>
                <div className="flex items-center gap-2"><StatusPill status={task.status} />{task.isOverdue && <StatusPill status="failed" label="Overdue" />}</div>
              </div>
              {activeId === task.id ? (
                <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
                  <div className="min-w-40 flex-1"><Select label="New status" value={status} onChange={(event) => setStatus(event.target.value)} options={[
                    { value: 'open', label: 'Open' }, { value: 'in_progress', label: 'In Progress' },
                    { value: 'done', label: 'Done' }, { value: 'deferred', label: 'Deferred' },
                  ]} /></div>
                  <div className="min-w-40 flex-1"><Input label="Remark / proof note" value={remark} onChange={(event) => setRemark(event.target.value)} /></div>
                  <Button onClick={() => void save()} loading={busy}>Save</Button>
                  <Button variant="secondary" onClick={() => setActiveId(null)}>Cancel</Button>
                </div>
              ) : (
                <div className="mt-3"><Button variant="secondary" onClick={() => { setActiveId(task.id); setStatus(task.status); }}>Update status</Button></div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
