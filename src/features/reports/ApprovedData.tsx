/** Approved Data View — Finance placeholder (PRD §5.4). P0 approved attendance only. */
import { useQuery } from '@tanstack/react-query';
import { run, exportReport } from '../../repositories/reportsRepo';
import { useRole } from '../../hooks/useRole';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components';
import { DataTable } from '../../components/DataTable';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { currentMonthRange } from '../../lib/format';

/** Finance reads approved P0 attendance outputs; claims/orders arrive in Phase 2. */
export function ApprovedData() {
  const { canExport } = useRole();
  const range = currentMonthRange();
  const report = useQuery({
    queryKey: ['report', 'attendance-summary', range.from, range.to],
    queryFn: () => run('attendance-summary', { from: range.from, to: range.to }),
  });

  return (
    <div>
      <PageHeader title="Approved Data" subtitle="Approved attendance outputs for payroll verification (current month)."
        actions={canExport && report.data ? <Button variant="secondary" onClick={() => exportReport(report.data!, 'csv', 'approved-data')}>Export CSV</Button> : undefined} />
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-warning">
        Expense claims, collections and orders are Phase 2 functions and are not available in this MVP. Only approved P0 attendance data is shown here.
      </div>
      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
        {report.isLoading ? <LoadingState /> : !report.data || report.data.rows.length === 0 ? (
          <EmptyState title="No approved data" message="Approved attendance records will appear here." />
        ) : (
          <DataTable rows={report.data.rows} getKey={(row) => String(row.Employee ?? JSON.stringify(row))}
            columns={report.data.columns.map((column) => ({ key: column, header: column }))} />
        )}
      </section>
    </div>
  );
}
