/** Shift & Week-Off Roster — PRO-04 / ATT-15. */
import { useQuery } from '@tanstack/react-query';
import { getMyShiftRoster } from '../../repositories/profileRepo';
import { PageHeader } from '../../components/PageHeader';
import { LoadingState } from '../../components/LoadingState';
import { StatusPill } from '../../components/StatusPill';
import { currentMonthRange, formatDate } from '../../lib/format';

/** Show shift times, weekly offs and holidays for the current month. */
export function Roster() {
  const range = currentMonthRange();
  const roster = useQuery({ queryKey: ['roster', range.from], queryFn: () => getMyShiftRoster(range) });

  return (
    <div>
      <PageHeader title="Shift & Week-Off Roster" subtitle={`${formatDate(range.from)} – ${formatDate(range.to)}`} />
      {roster.isLoading ? <LoadingState /> : (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {roster.data?.map((day) => (
            <div key={day.date} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3 text-sm">
              <span className="font-semibold text-ink">{formatDate(day.date)}</span>
              <span className="flex items-center gap-2">
                <span className="text-xs text-muted">{day.shiftStart && day.shiftEnd ? `${day.shiftStart}–${day.shiftEnd}` : 'No shift'}</span>
                <StatusPill status={day.status} label={day.holidayName ?? undefined} />
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
