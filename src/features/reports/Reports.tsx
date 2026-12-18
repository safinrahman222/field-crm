/** Reports & Export — REP-03/04/05/08. Role-scoped reports with Excel/CSV/PDF export. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { run, exportReport, type ReportKey } from '../../repositories/reportsRepo';
import { useRole } from '../../hooks/useRole';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Select, Input } from '../../components';
import { DataTable } from '../../components/DataTable';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { currentMonthRange, todayLocal } from '../../lib/format';
import { writeAudit } from '../../services/audit';

/** Report selector, filters, data table and export actions. */
export function Reports() {
  const { canExport } = useRole();
  const pushToast = useAppStore((state) => state.pushToast);
  const range = currentMonthRange();
  const [key, setKey] = useState<ReportKey>('attendance-summary');
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(todayLocal());
  const report = useQuery({
    queryKey: ['report', key, from, to],
    queryFn: () => run(key, { from, to }),
  });

  const doExport = (format: 'excel' | 'csv' | 'pdf') => {
    if (!canExport) { pushToast('danger', 'Your role does not allow exports.'); return; }
    if (!report.data || report.data.rows.length === 0) { pushToast('warning', 'Nothing to export for these filters.'); return; }
    try {
      exportReport(report.data, format, key);
      void writeAudit({ eventType: 'export', entityType: 'report', entityId: key, after: { format, from, to } });
      pushToast('success', `Exported ${format.toUpperCase()}.`);
    } catch (caught) {
      pushToast('danger', (caught as Error).message || 'Export failed.');
    }
  };

  return (
    <div>
      <PageHeader title="Reports & Export" subtitle="Filtered results are exported exactly as shown." />
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="min-w-48"><Select label="Report" value={key} onChange={(event) => setKey(event.target.value as ReportKey)} options={[
          { value: 'attendance-summary', label: 'Attendance Summary' },
          { value: 'visit-coverage', label: 'Visit Coverage & Productivity' },
          { value: 'missed-deviation', label: 'Missed Visits & Deviations' },
        ]} /></div>
        <Input label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <Input label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        <Button variant="secondary" onClick={() => void report.refetch()}>Run</Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => doExport('excel')} disabled={!canExport}>Export Excel</Button>
        <Button variant="secondary" onClick={() => doExport('csv')} disabled={!canExport}>Export CSV</Button>
        <Button variant="secondary" onClick={() => doExport('pdf')} disabled={!canExport}>Export PDF</Button>
        {!canExport && <span className="self-center text-xs text-muted">Exports are not enabled for your role.</span>}
      </div>

      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
        {report.isLoading ? <LoadingState /> : !report.data || report.data.rows.length === 0 ? (
          <EmptyState title="No data for these filters" message="Adjust the date range and run the report again." />
        ) : (
          <DataTable
            rows={report.data.rows}
            getKey={(row) => String(row.Employee ?? row['Customer ID'] ?? JSON.stringify(row))}
            columns={report.data.columns.map((column) => ({ key: column, header: column }))}
          />
        )}
      </section>
    </div>
  );
}
