/** Daily Sales Report — TSK-08. Auto-filled from P0 visits, punches and tasks. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import { useAppStore } from '../../store/useAppStore';
import { dsrPrefill, getDsr, submitDsr } from '../../repositories/tasksRepo';
import { PageHeader } from '../../components/PageHeader';
import { Button, Textarea, StatusPill } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import { formatDateTime, todayLocal } from '../../lib/format';

/** End-of-day report with P0-data prefill and remarks. */
export function DailySalesReport() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const pushToast = useAppStore((state) => state.pushToast);
  const date = todayLocal();
  const employeeId = session?.id ?? '';
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);

  const prefill = useQuery({ queryKey: ['dsr-prefill', employeeId, date], queryFn: () => dsrPrefill(employeeId, date), enabled: Boolean(employeeId) });
  const existing = useQuery({ queryKey: ['dsr', employeeId, date], queryFn: () => getDsr(employeeId, date), enabled: Boolean(employeeId) });

  const submit = async () => {
    setBusy(true);
    try {
      await submitDsr({ employeeId, reportDate: date, remarks }, prefill.data ?? { visitCount: 0, punchCount: 0, taskDone: 0 });
      pushToast('success', 'Daily report submitted.');
      await queryClient.invalidateQueries({ queryKey: ['dsr'] });
    } catch (caught) {
      pushToast('danger', (caught as Error).message || 'Could not submit the report.');
    } finally {
      setBusy(false);
    }
  };

  if (prefill.isLoading) return <LoadingState />;

  return (
    <div>
      <PageHeader title="Daily Sales Report" subtitle={`${date} · auto-filled from visits, punches and tasks`}
        actions={existing.data ? <StatusPill status={existing.data.status} /> : undefined} />
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: 'Visits today', value: prefill.data?.visitCount ?? 0 },
          { label: 'Punches recorded', value: prefill.data?.punchCount ?? 0 },
          { label: 'Tasks completed', value: prefill.data?.taskDone ?? 0 },
        ].map((tile) => (
          <div key={tile.label} className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase text-muted">{tile.label}</p>
            <p className="mt-2 text-3xl font-bold text-brand-700">{tile.value}</p>
          </div>
        ))}
      </div>
      <section className="mt-5 max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <Textarea label="Remarks" value={remarks} onChange={(event) => setRemarks(event.target.value)} maxLength={4000} />
        <p className="text-xs text-muted">
          Order, collection and mileage figures are Phase 2 features and are not shown here.
          Reports not submitted by the configured cut-off are escalated automatically.
        </p>
        {existing.data?.submitted_at && <p className="text-xs text-muted">Last submitted: {formatDateTime(existing.data.submitted_at)}</p>}
        <Button onClick={() => void submit()} loading={busy} fullWidth>Submit daily report</Button>
      </section>
    </div>
  );
}
