/** ADM-06 — Shift, Holiday and Leave Policy. Grace periods, holidays, weekly offs. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../services/supabaseClient';
import { saveShift } from '../../repositories/adminRepo';
import { useRole } from '../../hooks/useRole';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, DataTable } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import { formatDate, statusLabel } from '../../lib/format';
import { toAppError } from '../../lib/errors';
import type { ShiftRow, HolidayRow, LeaveTypeRow } from '../../types/database';

/** Configure shifts and publish holidays/leave types. */
export function PolicyMaster() {
  const pushToast = useAppStore((state) => state.pushToast);
  const { isReadOnly } = useRole();
  const queryClient = useQueryClient();
  const shifts = useQuery({
    queryKey: ['admin-shifts'],
    queryFn: async () => {
      const { data, error } = await supabase.from('shifts').select('*');
      if (error) throw toAppError(error);
      return (data ?? []) as ShiftRow[];
    },
  });
  const holidays = useQuery({
    queryKey: ['admin-holidays'],
    queryFn: async () => {
      const { data, error } = await supabase.from('holidays').select('*').order('holiday_date');
      if (error) throw toAppError(error);
      return (data ?? []) as HolidayRow[];
    },
  });
  const leaveTypes = useQuery({
    queryKey: ['admin-leave-types'],
    queryFn: async () => {
      const { data, error } = await supabase.from('leave_types').select('*');
      if (error) throw toAppError(error);
      return (data ?? []) as LeaveTypeRow[];
    },
  });

  const [name, setName] = useState('');
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('18:00');
  const [grace, setGrace] = useState('15');
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');

  const save = async () => {
    if (isReadOnly) return; // BUG-010: auditor role is read-only
    try {
      await saveShift({
        name: name || 'Default Shift', startLocal: start, endLocal: end,
        graceMinutes: Number(grace), minHoursForFullDay: 8, halfDayHours: 4, overtimeAfterMinutes: 480,
      });
      pushToast('success', 'Shift policy saved. Late/early and hours calculations use it immediately.');
      setName('');
      await queryClient.invalidateQueries({ queryKey: ['admin-shifts'] });
    } catch (caught) { pushToast('danger', (caught as Error).message); }
  };

  const addHoliday = async () => {
    if (isReadOnly || !holidayDate || !holidayName) return;
    const { error } = await supabase.from('holidays').insert({
      holiday_date: holidayDate, name: holidayName, holiday_type: 'company', is_weekly_off: false,
    });
    if (error) pushToast('danger', error.message);
    else { pushToast('success', 'Holiday published.'); setHolidayDate(''); setHolidayName(''); await queryClient.invalidateQueries({ queryKey: ['admin-holidays'] }); }
  };

  return (
    <div>
      <PageHeader title="Policy Master" subtitle="Shift timing, grace period, holidays and leave types drive attendance classification." />
      {isReadOnly && <p className="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-muted">Read-only access: your role can view policies but cannot save shifts or publish holidays.</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">Shift policy</h2>
          {!isReadOnly && (<>
          <Input label="Shift name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Default Shift" />
          <div className="grid grid-cols-3 gap-3">
            <Input label="Start" type="time" value={start} onChange={(event) => setStart(event.target.value)} />
            <Input label="End" type="time" value={end} onChange={(event) => setEnd(event.target.value)} />
            <Input label="Grace (min)" type="number" min={0} value={grace} onChange={(event) => setGrace(event.target.value)} />
          </div>
          <Button onClick={() => void save()}>Save shift policy</Button>
          </>)}
          {shifts.isLoading ? <LoadingState /> : (
            <DataTable rows={shifts.data ?? []} getKey={(row) => row.id} columns={[
              { key: 'name', header: 'Name' },
              { key: 'timing', header: 'Timing', render: (row) => `${row.start_local} – ${row.end_local}` },
              { key: 'grace', header: 'Grace', render: (row) => `${row.grace_minutes} min` },
            ]} />
          )}
        </section>

        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">Holidays & weekly offs</h2>
          {!isReadOnly && (<>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Date" type="date" value={holidayDate} onChange={(event) => setHolidayDate(event.target.value)} />
            <Input label="Name" value={holidayName} onChange={(event) => setHolidayName(event.target.value)} />
          </div>
          <Button onClick={() => void addHoliday()}>Publish holiday</Button>
          </>)}
          {holidays.isLoading ? <LoadingState /> : (
            <DataTable rows={holidays.data ?? []} getKey={(row) => row.id} columns={[
              { key: 'date', header: 'Date', render: (row) => formatDate(row.holiday_date) },
              { key: 'name', header: 'Name' },
              { key: 'type', header: 'Type', render: (row) => statusLabel(row.holiday_type ?? 'company') },
            ]} />
          )}
          <h3 className="pt-3 font-bold text-ink">Leave types (foundation for Phase 2)</h3>
          <DataTable rows={leaveTypes.data ?? []} getKey={(row) => row.id} columns={[
            { key: 'code', header: 'Code' }, { key: 'label', header: 'Label' },
            { key: 'paid', header: 'Paid', render: (row) => row.is_paid ? 'Yes' : 'No' },
          ]} />
        </section>
      </div>
    </div>
  );
}
