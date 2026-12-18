/** ADM-01 — Employee & Hierarchy Management (two-step Auth user → profile). */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createEmployee, listEmployees, setEmployeeActive } from '../../repositories/adminRepo';
import { useAppStore } from '../../store/useAppStore';
import { useRole } from '../../hooks/useRole';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Select, StatusPill } from '../../components';
import { DataTable } from '../../components/DataTable';
import { LoadingState } from '../../components/LoadingState';
import { ConfirmDialog } from '../../components/ConfirmDialog';

/** Employee list with create form and activate/deactivate confirmation. */
export function Employees() {
  const pushToast = useAppStore((state) => state.pushToast);
  const queryClient = useQueryClient();
  const { isReadOnly } = useRole();
  const employees = useQuery({ queryKey: ['admin-employees'], queryFn: listEmployees });
  const [showForm, setShowForm] = useState(false);
  const [authUserId, setAuthUserId] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [manager, setManager] = useState('');
  const [target, setTarget] = useState<{ id: string; active: boolean } | null>(null);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isReadOnly) return;
    try {
      await createEmployee({ authUserId, employeeCode: code, fullName: name, email, managerId: manager || null });
      pushToast('success', 'Employee profile created and linked to the Auth user.');
      setShowForm(false); setAuthUserId(''); setCode(''); setName(''); setEmail('');
      await queryClient.invalidateQueries({ queryKey: ['admin-employees'] });
    } catch (caught) {
      pushToast('danger', (caught as Error).message || 'Could not create employee.');
    }
  };

  return (
    <div>
      <PageHeader title="Employee & Hierarchy" subtitle="Create employees, set reporting lines and activate or deactivate accounts."
        actions={!isReadOnly ? <Button onClick={() => setShowForm((value) => !value)}>{showForm ? 'Close form' : 'Add employee'}</Button> : undefined} />

      {isReadOnly && <p className="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-muted">Read-only access: your role can view this screen but cannot create or edit employees.</p>}

      {showForm && !isReadOnly && (
        <form onSubmit={(event) => void create(event)} className="mb-5 grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
          <div className="sm:col-span-2 rounded-xl bg-brand-50 p-3 text-sm text-brand-700">
            <strong>Two-step setup.</strong> A browser using only the anon key cannot create Auth users.
            <ol className="mt-1 list-decimal pl-5">
              <li>Go to Supabase Dashboard → Authentication → Users and create or invite the user.</li>
              <li>Copy that user's UUID from the Users list and paste it below.</li>
            </ol>
          </div>
          <div className="sm:col-span-2">
            <Input label="Auth User ID (from Supabase Dashboard → Authentication → Users)" required
              placeholder="00000000-0000-0000-0000-000000000000"
              value={authUserId} onChange={(event) => setAuthUserId(event.target.value)} />
          </div>
          <Input label="Employee code" required value={code} onChange={(event) => setCode(event.target.value)} />
          <Input label="Full name" required value={name} onChange={(event) => setName(event.target.value)} />
          <Input label="Email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          <Select label="Reporting manager" value={manager} onChange={(event) => setManager(event.target.value)}
            options={(employees.data ?? []).map((row) => ({ value: row.id, label: row.full_name }))} />
          <div className="sm:col-span-2"><Button type="submit">Create profile</Button></div>
        </form>
      )}

      {employees.isLoading ? <LoadingState /> : (
        <DataTable
          rows={employees.data ?? []}
          getKey={(row) => row.id}
          columns={[
            { key: 'employee_code', header: 'Code' },
            { key: 'full_name', header: 'Name' },
            { key: 'department', header: 'Department', render: (row) => row.department ?? '—' },
            { key: 'manager', header: 'Manager', render: (row) => (employees.data ?? []).find((item) => item.id === row.manager_id)?.full_name ?? '—' },
            { key: 'is_active', header: 'Status', render: (row) => <StatusPill status={row.is_active ? 'approved' : 'closed'} label={row.is_active ? 'Active' : 'Inactive'} /> },
            { key: 'action', header: 'Action', render: (row) => isReadOnly
              ? <span className="text-xs text-muted">Read-only</span>
              : <Button variant="secondary" onClick={() => setTarget({ id: row.id, active: row.is_active })}>{row.is_active ? 'Deactivate' : 'Activate'}</Button> },
          ]}
        />
      )}

      <ConfirmDialog open={target !== null} title={target?.active ? 'Deactivate employee?' : 'Activate employee?'}
        message={target?.active ? 'They will be unable to sign in after this change.' : 'They will be able to sign in again.'}
        confirmLabel={target?.active ? 'Deactivate' : 'Activate'} tone={target?.active ? 'danger' : 'primary'}
        onCancel={() => setTarget(null)}
        onConfirm={() => {
          if (!target || isReadOnly) return;
          void setEmployeeActive(target.id, !target.active).then(async () => {
            pushToast('success', 'Employee status updated.');
            setTarget(null);
            await queryClient.invalidateQueries({ queryKey: ['admin-employees'] });
          });
        }} />
    </div>
  );
}
