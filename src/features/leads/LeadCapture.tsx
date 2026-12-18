/** Lead Capture — LED-01. Field prospect with source, requirement and expected value. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { capture, listMine } from '../../repositories/leadsRepo';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Select, Textarea, StatusPill } from '../../components';
import { ErrorMessage } from '../../components/ErrorMessage';
import { AppError } from '../../lib/errors';
import { formatDateTime, formatMoney } from '../../lib/format';

/** Quick lead capture form plus a list of the user's own leads. */
export function LeadCapture() {
  const pushToast = useAppStore((state) => state.pushToast);
  const [source, setSource] = useState('');
  const [requirement, setRequirement] = useState('');
  const [value, setValue] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const leads = useQuery({ queryKey: ['leads-mine'], queryFn: listMine });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!source.trim()) {
      setError(new AppError('VAL_001', { message: 'Select a lead source.' }));
      return;
    }
    setBusy(true);
    try {
      await capture({ source, requirement: requirement || undefined, expectedValue: value ? Number(value) : null, currencyCode: currency });
      pushToast('success', 'Lead captured.');
      setSource(''); setRequirement(''); setValue('');
      await leads.refetch();
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('VAL_001', { message: (caught as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Lead Capture" subtitle="Record a field conversation, referral or inbound enquiry." />
      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={(event) => void submit(event)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <ErrorMessage error={error} />
          <Select label="Source" value={source} onChange={(event) => setSource(event.target.value)} options={[
            { value: 'field_visit', label: 'Field visit' }, { value: 'referral', label: 'Referral' },
            { value: 'inbound', label: 'Inbound enquiry' }, { value: 'phone', label: 'Phone call' },
          ]} />
          <Textarea label="Requirement" value={requirement} onChange={(event) => setRequirement(event.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Expected value" type="number" min="0" step="0.01" value={value} onChange={(event) => setValue(event.target.value)} />
            <Input label="Currency (ISO code)" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} maxLength={3} />
          </div>
          <Button type="submit" fullWidth loading={busy}>Save lead</Button>
        </form>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">My leads</h2>
          {(leads.data ?? []).length === 0 ? <p className="mt-2 text-sm text-muted">No leads captured yet.</p> : (
            <ul className="mt-3 space-y-2 text-sm">
              {leads.data?.map((lead) => (
                <li key={lead.id} className="rounded-xl bg-slate-50 p-3">
                  <div className="flex justify-between"><strong>{lead.source}</strong><StatusPill status={lead.status} /></div>
                  <p className="mt-1 text-muted">{lead.requirement || 'No requirement recorded'}</p>
                  <p className="mt-1 font-semibold text-brand-700">{formatMoney(lead.expected_value, lead.currency_code)} · {formatDateTime(lead.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
