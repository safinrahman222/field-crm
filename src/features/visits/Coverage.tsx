/** Planned vs Actual Coverage — VIS-13 / REP-04 / REP-05 (manager). */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../services/supabaseClient';
import { getCoverage } from '../../repositories/visitsRepo';
import { PageHeader } from '../../components/PageHeader';
import { Input, Button } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import { run as runReport, exportReport } from '../../repositories/reportsRepo';
import { todayLocal, currentMonthRange, formatDateTime } from '../../lib/format';

/** Coverage board comparing the published beat with completed visits. */
export function Coverage() {
  const range = currentMonthRange();
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(todayLocal());
  const [employeeIds, setEmployeeIds] = useState<string[]>([]);

  const employees = useQuery({
    queryKey: ['employee-options'],
    queryFn: async () => {
      const { data } = await supabase.from('profiles').select('id, full_name').eq('is_active', true).limit(200);
      return (data ?? []) as { id: string; full_name: string }[];
    },
  });
  const coverage = useQuery({
    queryKey: ['coverage', employeeIds, from, to],
    queryFn: () => getCoverage(employeeIds.length ? employeeIds : (employees.data ?? []).map((row) => row.id), from, to),
    enabled: (employees.data?.length ?? 0) > 0,
  });

  return (
    <div>
      <PageHeader title="Coverage & Deviation" subtitle="Planned versus actual visits, missed clients and flagged anomalies." />
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <Input label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <Input label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        <Button variant="secondary" onClick={() => void coverage.refetch()}>Refresh</Button>
        <Button variant="secondary" onClick={() => void runReport('missed-deviation', { from, to }).then((table) => exportReport(table, 'pdf', 'deviation-report'))}>Export PDF</Button>
      </div>

      {coverage.isLoading ? <LoadingState /> : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Planned visits', value: coverage.data?.planned ?? 0 },
              { label: 'Actual visits', value: coverage.data?.actual ?? 0 },
              { label: 'Unique customers', value: coverage.data?.uniqueCustomers ?? 0 },
              { label: 'Deviations', value: coverage.data?.deviations.length ?? 0 },
            ].map((tile) => (
              <div key={tile.label} className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold uppercase text-muted">{tile.label}</p>
                <p className="mt-2 text-3xl font-bold text-brand-700">{tile.value}</p>
              </div>
            ))}
          </div>

          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold text-ink">Missed clients</h2>
            {(coverage.data?.missed.length ?? 0) === 0 ? <p className="mt-2 text-sm text-muted">No planned clients were missed in this period.</p> : (
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {coverage.data?.missed.map((missed, index) => (
                  <li key={`${missed.customerName}-${index}`} className="flex justify-between py-2">
                    <span>{missed.customerName}</span><span className="text-muted">{missed.reason ?? 'No reason recorded'}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold text-ink">Deviations</h2>
            {(coverage.data?.deviations.length ?? 0) === 0 ? <p className="mt-2 text-sm text-muted">No deviations recorded.</p> : (
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {coverage.data?.deviations.map((visit) => (
                  <li key={visit.id} className="flex justify-between py-2">
                    <span>{formatDateTime(visit.check_in_device_ts)} · customer {visit.customer_id.slice(0, 8)}</span>
                    <span className="text-warning">{visit.distance_from_pin_m?.toFixed(0) ?? '—'} m from pin</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
