/** Activity Logging — TSK-06. Calls, meetings, visits and emails against a customer. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { activitySchema } from '../../lib/validation';
import { listActivities, logActivity } from '../../repositories/tasksRepo';
import { listMine } from '../../repositories/customersRepo';
import { useAuth } from '../../hooks/useAuth';
import { PageHeader } from '../../components/PageHeader';
import { Button, Select, Input, Textarea } from '../../components';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { formatDateTime } from '../../lib/format';

/** Log an interaction and review the customer's activity history. */
export function ActivityLog() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const customers = useQuery({ queryKey: ['customers-mine'], queryFn: listMine });
  const [customerId, setCustomerId] = useState('');
  const [activityType, setActivityType] = useState('call');
  const [notes, setNotes] = useState('');
  const [duration, setDuration] = useState('');
  const [busy, setBusy] = useState(false);
  const activities = useQuery({ queryKey: ['activities', customerId], queryFn: () => listActivities(customerId), enabled: Boolean(customerId) });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!customerId) return;
    setBusy(true);
    try {
      const payload = activitySchema.parse({
        customerId,
        activityType,
        notes: notes || undefined,
        durationMinutes: duration ? Number(duration) : null,
        activityDeviceTs: new Date().toISOString(),
        deviceTzOffset: -new Date().getTimezoneOffset(),
      });
      await logActivity(payload);
      setNotes(''); setDuration('');
      await queryClient.invalidateQueries({ queryKey: ['activities'] });
    } catch (caught) {
      window.alert((caught as Error).message || 'Could not log the activity.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Activity Log" subtitle="Record calls, meetings, visits and emails against a customer." />
      <form onSubmit={(event) => void submit(event)} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <Select label="Customer" required value={customerId} onChange={(event) => setCustomerId(event.target.value)}
          options={(customers.data ?? []).map((row) => ({ value: row.id, label: row.name }))} />
        <Select label="Activity type" value={activityType} onChange={(event) => setActivityType(event.target.value)} options={[
          { value: 'call', label: 'Call' }, { value: 'meeting', label: 'Meeting' },
          { value: 'visit', label: 'Visit' }, { value: 'email', label: 'Email' },
        ]} />
        <Input label="Duration (minutes)" type="number" min="0" value={duration} onChange={(event) => setDuration(event.target.value)} />
        <div className="sm:col-span-2"><Textarea label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} /></div>
        <div className="sm:col-span-2"><Button type="submit" loading={busy}>Log activity</Button></div>
      </form>

      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold text-ink">History</h2>
        {!customerId ? <p className="mt-2 text-sm text-muted">Select a customer to see their activity history.</p>
          : activities.isLoading ? <LoadingState />
            : (activities.data?.length ?? 0) === 0 ? <EmptyState title="No activities yet" message="Log your first call or meeting above." />
              : (
                <ul className="mt-3 divide-y divide-slate-100 text-sm">
                  {activities.data?.map((row) => (
                    <li key={row.id} className="py-2">
                      <p className="font-semibold capitalize">{row.activity_type} · {formatDateTime(row.activity_device_ts)}</p>
                      <p className="text-muted">{row.notes ?? 'No notes'} {row.duration_minutes != null ? `· ${row.duration_minutes} min` : ''}</p>
                    </li>
                  ))}
                </ul>
              )}
      </section>
    </div>
  );
}
