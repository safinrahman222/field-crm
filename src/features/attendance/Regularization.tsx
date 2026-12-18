/** Attendance Regularization — ATT-08/12. Correct a missed/wrong punch with reason + proof. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import { useAppStore } from '../../store/useAppStore';
import { submitException, listMyExceptions } from '../../repositories/attendanceRepo';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Select, Textarea, EvidenceUploader, StatusPill } from '../../components';
import { ErrorMessage } from '../../components/ErrorMessage';
import { AppError } from '../../lib/errors';
import { todayLocal, formatDate, formatDateTime } from '../../lib/format';

/** Request a correction to a missed, wrong or duplicate punch. */
export function Regularization() {
  const { session } = useAuth();
  const pushToast = useAppStore((state) => state.pushToast);
  const [date, setDate] = useState(todayLocal());
  const [time, setTime] = useState('09:00');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const history = useQuery({ queryKey: ['my-regularizations', session?.id], queryFn: () => listMyExceptions(session?.id ?? ''), enabled: Boolean(session?.id) });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!reason.trim()) {
      setError(new AppError('VAL_001', { message: 'A written reason is required.' }));
      return;
    }
    setBusy(true);
    try {
      await submitException({
        employeeId: session?.id ?? '',
        requestType: 'regularization',
        attDate: date,
        correctedTime: new Date(`${date}T${time}:00`).toISOString(),
        reasonCode: reason,
      });
      pushToast('success', 'Correction request submitted for approval.');
      setReason('');
      await history.refetch();
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('VAL_001', { message: (caught as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  const mine = (history.data ?? []).filter((row) => row.request_type === 'regularization');

  return (
    <div>
      <PageHeader title="Attendance Regularization" subtitle="Correct a missed or mis-recorded punch with a reason and proof." />
      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={(event) => void submit(event)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <ErrorMessage error={error} />
          <Input label="Attendance date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
          <Input label="Corrected time" type="time" value={time} onChange={(event) => setTime(event.target.value)} required />
          <Select label="Reason" value={reason} onChange={(event) => setReason(event.target.value)} options={[
            { value: 'missed_punch_in', label: 'Missed clock-in' },
            { value: 'missed_punch_out', label: 'Missed clock-out' },
            { value: 'wrong_time', label: 'Wrong time recorded' },
            { value: 'duplicate_punch', label: 'Duplicate punch' },
          ]} />
          <EvidenceUploader onFilesQueued={() => undefined} maxFiles={3} />
          <Button type="submit" fullWidth loading={busy}>Submit correction</Button>
        </form>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">My corrections</h2>
          {mine.length === 0 ? <p className="mt-2 text-sm text-muted">No correction requests yet.</p> : (
            <ul className="mt-3 space-y-2 text-sm">
              {mine.map((row) => (
                <li key={row.id} className="rounded-xl bg-slate-50 p-3">
                  <div className="flex items-center justify-between"><span>{formatDate(row.att_date)}</span><StatusPill status={row.status} /></div>
                  <p className="mt-1 text-xs text-muted">{row.reason_code} {row.corrected_time ? `· ${formatDateTime(row.corrected_time)}` : ''}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
