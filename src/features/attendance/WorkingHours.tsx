/** Working Hours Calculation — ATT-10/11. Derived display from punches + shift policy. */
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import { getTodayPunches, computeWorkedMinutes } from '../../repositories/attendanceRepo';
import { getMyShiftRoster } from '../../repositories/profileRepo';
import { PageHeader } from '../../components/PageHeader';
import { LoadingState } from '../../components/LoadingState';
import { formatHours, formatTime, todayLocal } from '../../lib/format';
import { DEFAULT_FULL_DAY_HOURS, DEFAULT_HALF_DAY_HOURS, DEFAULT_OVERTIME_AFTER_MIN } from '../../lib/constants';

/** Show worked minutes, overtime/shortfall and classification for today. */
export function WorkingHours() {
  const { session } = useAuth();
  const employeeId = session?.id ?? '';
  const today = todayLocal();
  const punches = useQuery({ queryKey: ['punches', employeeId, today], queryFn: () => getTodayPunches(employeeId, today), enabled: Boolean(employeeId) });
  const roster = useQuery({ queryKey: ['roster-today'], queryFn: () => getMyShiftRoster(), enabled: Boolean(employeeId) });

  if (punches.isLoading) return <LoadingState />;
  const list = punches.data ?? [];
  const minutes = computeWorkedMinutes(list);
  const overtime = Math.max(0, minutes - DEFAULT_OVERTIME_AFTER_MIN);
  const shortfall = Math.max(0, DEFAULT_FULL_DAY_HOURS * 60 - minutes);
  const classification = minutes >= DEFAULT_FULL_DAY_HOURS * 60 ? 'Full day'
    : minutes >= DEFAULT_HALF_DAY_HOURS * 60 ? 'Half day' : minutes > 0 ? 'Short day' : 'No punches';
  const shift = roster.data?.find((day) => day.date === today);

  return (
    <div>
      <PageHeader title="Working Hours" subtitle={`${today} · calculated from your punch sequence and HR policy`} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Total duty time', value: formatHours(minutes) },
          { label: 'Overtime', value: formatHours(overtime) },
          { label: 'Shortfall', value: formatHours(shortfall) },
          { label: 'Classification', value: classification },
        ].map((item) => (
          <div key={item.label} className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase text-muted">{item.label}</p>
            <p className="mt-2 text-2xl font-bold text-brand-700">{item.value}</p>
          </div>
        ))}
      </div>
      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold text-ink">Shift policy in effect</h2>
        <p className="mt-2 text-sm text-muted">
          {shift?.shiftStart && shift?.shiftEnd
            ? `Shift ${shift.shiftStart} – ${shift.shiftEnd}`
            : 'No shift assigned (defaults shown below).'}
        </p>
        <p className="mt-1 text-xs text-muted">
          Full day: {DEFAULT_FULL_DAY_HOURS} h · Half day: {DEFAULT_HALF_DAY_HOURS} h · Overtime after: {formatHours(DEFAULT_OVERTIME_AFTER_MIN)}
        </p>
        <p className="mt-3 text-xs text-muted">
          Break-time exclusion is a Phase 2 feature and is not applied in this MVP. Late-in / early-out thresholds come from HR's configured grace period.
        </p>
      </section>
    </div>
  );
}
