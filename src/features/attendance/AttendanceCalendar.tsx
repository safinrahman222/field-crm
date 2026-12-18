/** Attendance Calendar & History — ATT-09/11/15. Month grid with day detail. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { getCalendar, getTodayPunches } from '../../repositories/attendanceRepo';
import { getMyShiftRoster } from '../../repositories/profileRepo';
import { PageHeader } from '../../components/PageHeader';
import { Button, StatusPill } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import { currentMonthRange, formatDate, formatTime, statusLabel } from '../../lib/format';

/** Month calendar of statuses plus punch detail for a selected day. */
export function AttendanceCalendar() {
  const { session } = useAuth();
  const [month] = useState(currentMonthRange());
  const [selected, setSelected] = useState<string | null>(null);
  const employeeId = session?.id ?? '';

  const calendar = useQuery({ queryKey: ['calendar', employeeId, month.from], queryFn: () => getCalendar(employeeId, month.from, month.to), enabled: Boolean(employeeId) });
  const roster = useQuery({ queryKey: ['roster', month.from], queryFn: () => getMyShiftRoster(month), enabled: Boolean(employeeId) });
  const punches = useQuery({ queryKey: ['day-punches', employeeId, selected], queryFn: () => getTodayPunches(employeeId, selected ?? ''), enabled: Boolean(selected) });

  const days = roster.data ?? [];
  const statusFor = (date: string) => calendar.data?.find((row) => row.att_date === date)?.status
    ?? days.find((day) => day.date === date)?.status ?? null;

  return (
    <div>
      <PageHeader title="Attendance Calendar" subtitle={`${formatDate(month.from)} – ${formatDate(month.to)}`}
        actions={<Link to="/attendance/regularization"><Button variant="secondary">Request correction</Button></Link>} />

      <div className="grid grid-cols-7 gap-1 rounded-2xl border border-slate-200 bg-white p-3">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label) => (
          <div key={label} className="pb-2 text-center text-xs font-bold text-muted">{label}</div>
        ))}
        {(() => {
          const first = new Date(`${month.from}T00:00:00`);
          const offset = (first.getDay() + 6) % 7;
          const cells: React.ReactNode[] = [];
          for (let i = 0; i < offset; i += 1) cells.push(<div key={`blank-${i}`} />);
          days.forEach((day) => {
            const status = statusFor(day.date);
            const dateNum = Number(day.date.slice(-2));
            cells.push(
              <button key={day.date} type="button" onClick={() => setSelected(day.date)}
                className={`flex min-h-14 flex-col items-center justify-center rounded-lg border text-xs
                  ${selected === day.date ? 'border-brand-600 bg-brand-50' : 'border-transparent hover:bg-slate-50'}`}>
                <span className="font-semibold text-ink">{dateNum}</span>
                <span className="mt-1 text-[10px] text-muted">{status ? statusLabel(status).replace('Present – ', '') : '—'}</span>
              </button>,
            );
          });
          return cells;
        })()}
      </div>

      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold text-ink">{selected ? formatDate(selected) : 'Select a day'}</h2>
        {calendar.isLoading || roster.isLoading ? <LoadingState /> : !selected ? (
          <p className="mt-2 text-sm text-muted">Tap a day to see its punches and status.</p>
        ) : (
          <>
            <div className="mt-2"><StatusPill status={statusFor(selected) ?? 'pending'} /></div>
            {punches.isLoading ? <LoadingState /> : (punches.data ?? []).length === 0 ? (
              <p className="mt-3 text-sm text-muted">No punches recorded for this day.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {punches.data?.map((punch) => (
                  <li key={punch.id} className="flex justify-between py-2">
                    <span className="capitalize">{punch.punch_type} · {formatTime(punch.device_ts)}</span>
                    <StatusPill status={punch.geofence_result ?? 'unknown'} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}
