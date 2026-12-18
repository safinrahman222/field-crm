/** ADM-10 — Audit Log & Data Export. Searchable immutable log with Excel/CSV/PDF export. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listAudit } from '../../repositories/adminRepo';
import { useRole } from '../../hooks/useRole';
import { exportReport } from '../../repositories/reportsRepo';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, DataTable, StatusPill } from '../../components';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { formatDateTime } from '../../lib/format';
import { writeAudit } from '../../services/audit';

/** Search + export the system-wide immutable audit trail. */
export function AuditExport() {
  const { canExport } = useRole();
  const [eventType, setEventType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const audit = useQuery({
    queryKey: ['audit-log', eventType, from, to],
    queryFn: () => listAudit({ eventType: eventType || undefined, from: from ? `${from}T00:00:00` : undefined, to: to ? `${to}T23:59:59` : undefined }),
  });

  const doExport = (format: 'excel' | 'csv' | 'pdf') => {
    if (!canExport || !audit.data || audit.data.length === 0) return;
    const columns = ['Event', 'Actor', 'Role', 'Device', 'Timestamp', 'Entity', 'Result'];
    const rows = audit.data.map((row) => ({
      Event: row.event_type, Actor: row.actor_id?.slice(0, 8) ?? 'system', Role: row.actor_role ?? '',
      Device: row.device_id?.slice(0, 8) ?? '', Timestamp: formatDateTime(row.timestamp),
      Entity: `${row.entity_type ?? ''} ${row.entity_id?.slice(0, 8) ?? ''}`.trim(), Result: row.result,
    }));
    exportReport({ columns, rows, filters: { Event: eventType || 'all', From: from || '—', To: to || '—' } }, format, 'audit-log');
    void writeAudit({ eventType: 'export', entityType: 'audit_log', after: { format, eventType } });
  };

  return (
    <div>
      <PageHeader title="Audit Log & Export" subtitle="Immutable log of logins, punches, edits, approvals and exports."
        actions={canExport ? <div className="flex gap-2"><Button variant="secondary" onClick={() => doExport('excel')}>Excel</Button><Button variant="secondary" onClick={() => doExport('csv')}>CSV</Button><Button variant="secondary" onClick={() => doExport('pdf')}>PDF</Button></div> : undefined} />
      <div className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <Input label="Event type" placeholder="e.g. login, punch" value={eventType} onChange={(event) => setEventType(event.target.value)} />
        <Input label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <Input label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        <Button variant="secondary" onClick={() => void audit.refetch()}>Search</Button>
      </div>
      {audit.isLoading ? <LoadingState /> : (audit.data?.length ?? 0) === 0 ? (
        <EmptyState title="No audit entries" message="Adjust the filters and search again." />
      ) : (
        <DataTable rows={audit.data ?? []} getKey={(row) => String(row.id)} columns={[
          { key: 'timestamp', header: 'When', render: (row) => formatDateTime(row.timestamp) },
          { key: 'event_type', header: 'Event' },
          { key: 'actor', header: 'Actor', render: (row) => row.actor_id?.slice(0, 8) ?? 'system' },
          { key: 'device', header: 'Device', render: (row) => row.device_id?.slice(0, 8) ?? '—' },
          { key: 'result', header: 'Result', render: (row) => <StatusPill status={row.result === 'success' ? 'approved' : 'failed'} label={row.result} /> },
        ]} />
      )}
    </div>
  );
}
