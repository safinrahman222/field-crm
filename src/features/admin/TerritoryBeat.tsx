/** ADM-02 — Territory & Beat Master. Define territories and publish daily beat plans. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createBeatPlan, createTerritory, listBeatPlans, listCustomers, listEmployees, listTerritories } from '../../repositories/adminRepo';
import { useRole } from '../../hooks/useRole';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Select } from '../../components';
import { DataTable } from '../../components/DataTable';
import { LoadingState } from '../../components/LoadingState';
import { formatDate } from '../../lib/format';

/** Manage territories and assign an ordered daily route to an employee. */
export function TerritoryBeat() {
  const pushToast = useAppStore((state) => state.pushToast);
  const { isReadOnly } = useRole();
  const queryClient = useQueryClient();
  const territories = useQuery({ queryKey: ['admin-territories'], queryFn: listTerritories });
  const employees = useQuery({ queryKey: ['admin-employees'], queryFn: listEmployees });
  const customers = useQuery({ queryKey: ['admin-customers'], queryFn: listCustomers });
  const plans = useQuery({ queryKey: ['admin-beats'], queryFn: () => listBeatPlans() });

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [employee, setEmployee] = useState('');
  const [territory, setTerritory] = useState('');
  const [planDate, setPlanDate] = useState(new Date().toISOString().slice(0, 10));
  const [selectedCustomers, setSelectedCustomers] = useState<string[]>([]);

  const refresh = async () => { await queryClient.invalidateQueries(); };

  return (
    <div>
      <PageHeader title="Territory & Beat Master" subtitle="Territories and day-wise routes are pushed to employees and cached offline." />
      {isReadOnly && <p className="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-muted">Read-only access: your role can view territories and plans but cannot create or publish them.</p>}
      {!isReadOnly && (<div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">New territory</h2>
          <Input label="Code" value={code} onChange={(event) => setCode(event.target.value)} />
          <Input label="Name" value={name} onChange={(event) => setName(event.target.value)} />
          <Button onClick={() => void createTerritory({ code, name }).then(() => { pushToast('success', 'Territory created.'); setCode(''); setName(''); void refresh(); }).catch((error: Error) => pushToast('danger', error.message))}>Add territory</Button>
        </section>

        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">Publish a beat plan</h2>
          <Select label="Employee" value={employee} onChange={(event) => setEmployee(event.target.value)} options={(employees.data ?? []).map((row) => ({ value: row.id, label: row.full_name }))} />
          <Select label="Territory" value={territory} onChange={(event) => setTerritory(event.target.value)} options={(territories.data ?? []).map((row) => ({ value: row.id, label: row.name }))} />
          <Input label="Plan date" type="date" value={planDate} onChange={(event) => setPlanDate(event.target.value)} />
          <div>
            <p className="mb-1 text-sm font-medium text-ink">Clients in route order (click to add/remove)</p>
            <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 p-2">
              {(customers.data ?? []).map((customer, index) => (
                <label key={customer.id} className="flex min-h-tap items-center gap-2 text-sm">
                  <input type="checkbox" checked={selectedCustomers.includes(customer.id)}
                    onChange={(event) => setSelectedCustomers((previous) => event.target.checked ? [...previous, customer.id] : previous.filter((id) => id !== customer.id))} />
                  {index + 1}. {customer.name}
                </label>
              ))}
            </div>
          </div>
          <Button disabled={!employee || !territory || selectedCustomers.length === 0}
            onClick={() => void createBeatPlan({
              employeeId: employee, territoryId: territory, planDate,
              entries: selectedCustomers.map((customerId, index) => ({ customerId, sequence: index + 1 })),
            }).then(() => { pushToast('success', 'Beat published. It replaces the previous day pack on next sync.'); void refresh(); }).catch((error: Error) => pushToast('danger', error.message))}>
            Publish beat
          </Button>
        </section>
      </div>)}

      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold text-ink">Published plans</h2>
        {plans.isLoading ? <LoadingState /> : (
          <DataTable rows={plans.data ?? []} getKey={(row) => row.id} columns={[
            { key: 'plan_date', header: 'Date', render: (row) => formatDate(row.plan_date) },
            { key: 'employee', header: 'Employee', render: (row) => (employees.data ?? []).find((item) => item.id === row.employee_id)?.full_name ?? row.employee_id.slice(0, 8) },
            { key: 'status', header: 'Status' },
          ]} />
        )}
      </section>
    </div>
  );
}
