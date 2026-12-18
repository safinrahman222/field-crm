/** ADM-08 — Picklist and Reason Code Setup. Dropdown values maintained without a code deploy. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../services/supabaseClient';
import { savePicklist } from '../../repositories/adminRepo';
import { useRole } from '../../hooks/useRole';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Select, DataTable, StatusPill } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import { toAppError } from '../../lib/errors';
import type { PicklistRow } from '../../types/database';

/** Manage the configurable dropdown values used across the app. */
export function Picklists() {
  const pushToast = useAppStore((state) => state.pushToast);
  const { isReadOnly } = useRole();
  const queryClient = useQueryClient();
  const picklists = useQuery({
    queryKey: ['admin-picklists'],
    queryFn: async () => {
      const { data, error } = await supabase.from('picklists').select('*').order('list_name').order('sort_order');
      if (error) throw toAppError(error);
      return (data ?? []) as PicklistRow[];
    },
  });
  const [listName, setListName] = useState('visit_purpose');
  const [valueCode, setValueCode] = useState('');
  const [label, setLabel] = useState('');

  const add = async () => {
    // BUG-010: auditor role is read-only.
    if (isReadOnly || !valueCode.trim() || !label.trim()) return;
    try {
      await savePicklist({ listName, valueCode, label, sortOrder: (picklists.data?.length ?? 0) + 1 });
      pushToast('success', 'Picklist value added. It appears in dropdowns on next refresh.');
      setValueCode(''); setLabel('');
      await queryClient.invalidateQueries({ queryKey: ['admin-picklists'] });
    } catch (caught) { pushToast('danger', (caught as Error).message); }
  };

  const retire = async (row: PicklistRow) => {
    if (isReadOnly) return;
    const { error } = await supabase.from('picklists').update({ is_active: false }).eq('id', row.id);
    if (error) pushToast('danger', error.message);
    else { pushToast('info', 'Value retired. Historical records still show the old label snapshot.'); await queryClient.invalidateQueries({ queryKey: ['admin-picklists'] }); }
  };

  return (
    <div>
      <PageHeader title="Picklist & Reason Codes" subtitle="Visit purpose/outcome, field-punch reason, rejection reason, miss reason and task priority." />
      {isReadOnly && <p className="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-muted">Read-only access: your role can view picklist values but cannot add or retire them.</p>}
      {!isReadOnly && (<section className="mb-5 grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <Select label="List" value={listName} onChange={(event) => setListName(event.target.value)} options={[
          { value: 'visit_purpose', label: 'Visit purpose' }, { value: 'visit_outcome', label: 'Visit outcome' },
          { value: 'field_punch_reason', label: 'Field-punch reason' }, { value: 'rejection_reason', label: 'Rejection reason' },
          { value: 'miss_reason', label: 'Miss reason' }, { value: 'task_priority', label: 'Task priority' },
        ]} />
        <Input label="Value code" value={valueCode} onChange={(event) => setValueCode(event.target.value)} />
        <Input label="Display label" value={label} onChange={(event) => setLabel(event.target.value)} />
        <div className="flex items-end"><Button onClick={() => void add()}>Add value</Button></div>
      </section>)}

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        {picklists.isLoading ? <LoadingState /> : (
          <DataTable rows={picklists.data ?? []} getKey={(row) => row.id} columns={[
            { key: 'list_name', header: 'List' },
            { key: 'value_code', header: 'Code' },
            { key: 'label', header: 'Label' },
            { key: 'active', header: 'Status', render: (row) => <StatusPill status={row.is_active ? 'approved' : 'closed'} /> },
            { key: 'action', header: 'Action', render: (row) => isReadOnly
              ? <span className="text-xs text-muted">Read-only</span>
              : row.is_active ? <Button variant="secondary" onClick={() => void retire(row)}>Retire</Button> : <span className="text-xs text-muted">Retired</span> },
          ]} />
        )}
      </section>
    </div>
  );
}
