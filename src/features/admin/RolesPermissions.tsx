/** ADM-09 — Role and Permission Configuration. Menu keys, data scope and export flag. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listRoles, saveRole } from '../../repositories/adminRepo';
import { useRole } from '../../hooks/useRole';
import { useAppStore } from '../../store/useAppStore';
import { MENU_CATALOGUE } from '../../lib/constants';
import { PageHeader } from '../../components/PageHeader';
import { Button, DataTable, StatusPill } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import type { RoleRow, DataScope } from '../../types/database';

/** Edit each role's menu access, data scope and export permission. */
export function RolesPermissions() {
  const pushToast = useAppStore((state) => state.pushToast);
  const { isReadOnly } = useRole();
  const queryClient = useQueryClient();
  const roles = useQuery({ queryKey: ['admin-roles'], queryFn: listRoles });
  const [editing, setEditing] = useState<RoleRow | null>(null);
  const [menuKeys, setMenuKeys] = useState<string[]>([]);
  const [scope, setScope] = useState<DataScope>('own');
  const [canExport, setCanExport] = useState(false);

  const open = (role: RoleRow) => {
    if (isReadOnly) return; // BUG-010: auditor role is read-only
    setEditing(role); setMenuKeys(role.menu_keys ?? []); setScope(role.data_scope); setCanExport(role.can_export);
  };

  const save = async () => {
    if (isReadOnly || !editing) return;
    try {
      await saveRole({ code: editing.code, label: editing.label, menuKeys, dataScope: scope, canExport });
      pushToast('success', `${editing.code} role updated. Affected users see changes on next reload.`);
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
    } catch (caught) { pushToast('danger', (caught as Error).message); }
  };

  return (
    <div>
      <PageHeader title="Role & Permission" subtitle="UI visibility follows these settings; database RLS remains the real access barrier." />
      {isReadOnly && <p className="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-muted">Read-only access: your role can view role settings but cannot change them.</p>}
      {roles.isLoading ? <LoadingState /> : (
        <DataTable rows={roles.data ?? []} getKey={(row) => row.code} columns={[
          { key: 'code', header: 'Role' },
          { key: 'label', header: 'Label' },
          { key: 'scope', header: 'Data scope' },
          { key: 'export', header: 'Export', render: (row) => <StatusPill status={row.can_export ? 'approved' : 'closed'} /> },
          { key: 'action', header: 'Action', render: (row) => isReadOnly
            ? <span className="text-xs text-muted">Read-only</span>
            : <Button variant="secondary" onClick={() => open(row)}>Configure</Button> },
        ]} />
      )}

      {editing && !isReadOnly && (
        <section className="mt-5 rounded-2xl border border-brand-200 bg-white p-5">
          <div className="flex items-center justify-between"><h2 className="font-bold text-ink">Configure {editing.code}</h2><button type="button" onClick={() => setEditing(null)} className="min-h-tap text-muted">✕</button></div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {MENU_CATALOGUE.map((entry) => (
              <label key={entry.key} className="flex min-h-tap items-center gap-2 text-sm">
                <input type="checkbox" checked={menuKeys.includes(entry.key)} onChange={(event) => setMenuKeys((previous) => event.target.checked ? [...previous, entry.key] : previous.filter((key) => key !== entry.key))} />
                {entry.label}
              </label>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-4">
            <label className="text-sm font-medium text-ink">Data scope
              <select value={scope} onChange={(event) => setScope(event.target.value as DataScope)} className="mt-1 min-h-tap rounded-xl border border-slate-300 px-3">
                <option value="own">Own records</option><option value="hierarchy">Reporting hierarchy</option>
                <option value="org">Whole organisation</option><option value="approved_only">Approved data only</option>
                <option value="org_readonly">Organisation (read-only)</option>
              </select>
            </label>
            <label className="flex min-h-tap items-center gap-2 text-sm font-medium text-ink">
              <input type="checkbox" checked={canExport} onChange={(event) => setCanExport(event.target.checked)} /> Allow export
            </label>
            <Button onClick={() => void save()}>Save role</Button>
          </div>
        </section>
      )}
    </div>
  );
}
