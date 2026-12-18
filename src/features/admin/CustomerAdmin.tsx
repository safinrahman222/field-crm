/** ADM-04 — Customer Master Management with duplicate detection and merge log. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { findDuplicates, listCustomers, mergeCustomers } from '../../repositories/adminRepo';
import { deactivate } from '../../repositories/customersRepo';
import { useRole } from '../../hooks/useRole';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input } from '../../components';
import { DataTable as Table } from '../../components/DataTable';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { StatusPill } from '../../components/StatusPill';
import type { CustomerRow } from '../../types/database';

/** Admin customer list, duplicate finder, merge and deactivate actions. */
export function CustomerAdmin() {
  const pushToast = useAppStore((state) => state.pushToast);
  const { isReadOnly } = useRole();
  const customers = useQuery({ queryKey: ['admin-customers'], queryFn: listCustomers });
  const [duplicateName, setDuplicateName] = useState('');
  const duplicates = useQuery({ queryKey: ['duplicates', duplicateName], queryFn: () => findDuplicates(duplicateName), enabled: duplicateName.length > 2 });
  const [primary, setPrimary] = useState<CustomerRow | null>(null);
  const [mergeTarget, setMergeTarget] = useState<CustomerRow | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<CustomerRow | null>(null);

  return (
    <div>
      <PageHeader title="Customer Master" subtitle="Create, edit, merge and deactivate customers. Duplicate detection flags similar names." />
      {isReadOnly && <p className="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-muted">Read-only access: your role can view customers but cannot merge or deactivate them.</p>}
      {!isReadOnly && (<section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold text-ink">Find potential duplicates</h2>
        <div className="mt-3 flex gap-3"><Input label="Customer name" value={duplicateName} onChange={(event) => setDuplicateName(event.target.value)} /></div>
        {(duplicates.data?.length ?? 0) > 1 && (
          <ul className="mt-3 space-y-2 text-sm">
            {duplicates.data?.map((row) => (
              <li key={row.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
                <span>{row.name} ({row.code})</span>
                <Button variant="secondary" onClick={() => { setPrimary(row); setMergeTarget(null); }}>Set as primary</Button>
              </li>
            ))}
          </ul>
        )}
        {primary && (
          <div className="mt-3 rounded-xl bg-brand-50 p-3 text-sm">
            Primary: <strong>{primary.name}</strong>. Choose a duplicate to merge:
            <div className="mt-2 flex flex-wrap gap-2">
              {duplicates.data?.filter((row) => row.id !== primary.id).map((row) => (
                <Button key={row.id} variant="danger" onClick={() => setMergeTarget(row)}>Merge {row.name}</Button>
              ))}
            </div>
          </div>
        )}
      </section>)}

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold text-ink">All customers</h2>
        <div className="mt-3">
          <Table rows={customers.data ?? []} getKey={(row) => row.id} columns={[
            { key: 'code', header: 'Code' },
            { key: 'name', header: 'Name' },
            { key: 'category', header: 'Category', render: (row) => row.category ?? '—' },
            { key: 'status', header: 'Status', render: (row) => <StatusPill status={row.status} /> },
            { key: 'action', header: 'Action', render: (row) => isReadOnly
              ? <span className="text-xs text-muted">Read-only</span>
              : row.status !== 'inactive' ? <Button variant="secondary" onClick={() => setDeactivateTarget(row)}>Deactivate</Button> : <span className="text-xs text-muted">Inactive</span> },
          ]} />
        </div>
      </section>

      <ConfirmDialog open={mergeTarget !== null} title="Merge duplicate customer?"
        message={`The duplicate will be deactivated and a merge log recorded pointing to ${primary?.name ?? 'the primary'}.`}
        confirmLabel="Merge" onCancel={() => setMergeTarget(null)}
        onConfirm={() => {
          if (!primary || !mergeTarget) return;
          void mergeCustomers(primary.id, mergeTarget.id).then(async () => {
            pushToast('success', 'Customers merged and logged.'); setMergeTarget(null); setPrimary(null);
          }).catch((error: Error) => pushToast('danger', error.message));
        }} />

      <ConfirmDialog open={deactivateTarget !== null} title="Deactivate customer?"
        message="Existing visits remain intact. Check-in to an inactive customer is blocked or flagged."
        confirmLabel="Deactivate" tone="danger" onCancel={() => setDeactivateTarget(null)}
        onConfirm={() => {
          if (!deactivateTarget) return;
          void deactivate(deactivateTarget.id).then(async () => {
            pushToast('success', 'Customer deactivated.'); setDeactivateTarget(null);
          }).catch((error: Error) => pushToast('danger', error.message));
        }} />
    </div>
  );
}
