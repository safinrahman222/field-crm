/** Today's beat data loaded through TanStack Query with offline cache fallback. */
import { useQuery } from '@tanstack/react-query';
import { getTodayBeat } from '../repositories/profileRepo';
import { todayLocal } from '../lib/format';

/** Query key factory so other screens can invalidate the day pack. */
export const beatKeys = {
  today: (employeeId: string, date: string) => ['beat', employeeId, date] as const,
};

/** Load the employee's beat plan for a date (default: today). */
export function useBeat(employeeId: string | undefined, date = todayLocal()) {
  return useQuery({
    queryKey: beatKeys.today(employeeId ?? 'none', date),
    queryFn: () => getTodayBeat(employeeId ?? '', date),
    enabled: Boolean(employeeId),
    staleTime: 60 * 1000,
    retry: 1,
  });
}
