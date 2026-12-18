/** Geofence exception / field punch request — ATT-06/07, ATT-12 (submission side). */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useAppStore } from '../../store/useAppStore';
import { submitException, listMyExceptions } from '../../repositories/attendanceRepo';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Select, Textarea, EvidenceUploader, StatusPill } from '../../components';
import { ErrorMessage } from '../../components/ErrorMessage';
import { AppError } from '../../lib/errors';
import { todayLocal, formatDate } from '../../lib/format';

/** Submit a reason-coded out-of-geofence / weak-GPS punch for manager approval. */
export function ExceptionRequest() {
  const { session } = useAuth();
  const pushToast = useAppStore((state) => state.pushToast);
  const [params] = useSearchParams();
  const [reason, setReason] = useState(params.get('reason') ?? '');
  const [landmark, setLandmark] = useState('');
  const [attDate, setAttDate] = useState(todayLocal());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const history = useQuery({ queryKey: ['my-exceptions', session?.id], queryFn: () => listMyExceptions(session?.id ?? ''), enabled: Boolean(session?.id) });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!reason.trim()) {
      setError(new AppError('VAL_001', { message: 'A reason code is required before submitting.' }));
      return;
    }
    setBusy(true);
    try {
      await submitException({
        employeeId: session?.id ?? '',
        requestType: 'geofence_exception',
        attDate,
        reasonCode: reason,
        landmark,
      });
      pushToast('success', 'Exception request sent to your manager.');
      setReason(''); setLandmark('');
      await history.refetch();
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('VAL_001', { message: (caught as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Geofence Exception" subtitle="Record why you punched outside the assigned area or with weak GPS." />
      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={(event) => void submit(event)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <ErrorMessage error={error} />
          <Input label="Date" type="date" value={attDate} onChange={(event) => setAttDate(event.target.value)} required />
          <Select label="Reason code" value={reason} onChange={(event) => setReason(event.target.value)} options={[
            { value: 'outside_geofence', label: 'Outside assigned area' },
            { value: 'weak_gps', label: 'Weak GPS signal' },
            { value: 'client_site', label: 'Working at a client site' },
            { value: 'other', label: 'Other' },
          ]} />
          <Input label="Nearest landmark" value={landmark} onChange={(event) => setLandmark(event.target.value)} maxLength={200} />
          <EvidenceUploader onFilesQueued={() => undefined} maxFiles={3} />
          <p className="text-xs text-muted">Photos are queued on this device and attached when the request syncs.</p>
          <Button type="submit" fullWidth loading={busy}>Submit for approval</Button>
        </form>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">My requests</h2>
          {(history.data ?? []).length === 0 ? <p className="mt-2 text-sm text-muted">No exception requests yet.</p> : (
            <ul className="mt-3 space-y-2 text-sm">
              {history.data?.map((row) => (
                <li key={row.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
                  <span>{formatDate(row.att_date)} · {row.reason_code}</span>
                  <StatusPill status={row.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
