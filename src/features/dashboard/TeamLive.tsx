/** Team Live Status board — REP-02 (manager only). */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../services/supabaseClient';
import { PageHeader } from '../../components/PageHeader';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { StatusPill } from '../../components/StatusPill';
import { formatTime, todayLocal } from '../../lib/format';
import { toAppError } from '../../lib/errors';
import type { TeamLiveMember } from '../../types/domain';
import type { ProfileRow, PunchRow, VisitRow, ConsentRow } from '../../types/database';

/** Load direct + indirect reports and their live punch/visit state. */
async function loadTeam(): Promise<TeamLiveMember[]> {
  const today = todayLocal();
  const { data: profiles, error } = await supabase.from('profiles').select('id, full_name, employee_code').eq('is_active', true).limit(200);
  if (error) throw toAppError(error);
  const members = (profiles ?? []) as Pick<ProfileRow, 'id' | 'full_name' | 'employee_code'>[];
  const ids = members.map((member) => member.id);
  if (ids.length === 0) return [];

  const [punchesRes, visitsRes, consentsRes] = await Promise.all([
    supabase.from('punches').select('employee_id, punch_type, device_ts, lat, lng')
      .in('employee_id', ids).gte('device_ts', `${today}T00:00:00`).lte('device_ts', `${today}T23:59:59`),
    supabase.from('visits').select('employee_id')
      .in('employee_id', ids).gte('check_in_device_ts', `${today}T00:00:00`),
    supabase.from('consents').select('user_id, granted')
      .in('user_id', ids).eq('consent_type', 'location').eq('granted', true),
  ]);
  const punches = (punchesRes.data ?? []) as Pick<PunchRow, 'employee_id' | 'punch_type' | 'device_ts' | 'lat' | 'lng'>[];
  const visits = (visitsRes.data ?? []) as Pick<VisitRow, 'employee_id'>[];
  const consents = (consentsRes.data ?? []) as Pick<ConsentRow, 'user_id' | 'granted'>[];

  return members.map((member) => {
    const own = punches.filter((punch) => punch.employee_id === member.id)
      .sort((a, b) => a.device_ts.localeCompare(b.device_ts));
    const last = own[own.length - 1];
    const lastIn = [...own].reverse().find((punch) => punch.punch_type === 'in');
    const locationConsented = consents.some((consent) => consent.user_id === member.id);
    return {
      id: member.id,
      name: member.full_name,
      employeeCode: member.employee_code,
      punchStatus: (last?.punch_type === 'in' ? 'in' : last?.punch_type === 'out' ? 'out' : 'not_started') as TeamLiveMember['punchStatus'],
      lastPosition: locationConsented && lastIn?.lat != null && lastIn.lng != null
        ? { lat: lastIn.lat, lng: lastIn.lng, accuracy: 0 } : null,
      visitsDone: visits.filter((visit) => visit.employee_id === member.id).length,
      locationConsented,
    };
  });
}

/** Manager live board with polling every 30s (no Realtime dependency in MVP). */
export function TeamLive() {
  const query = useQuery({ queryKey: ['team-live'], queryFn: loadTeam, refetchInterval: 30000 });

  return (
    <div>
      <PageHeader title="Team Live Status" subtitle="Who has started, where they are, and visits done today · refreshes every 30 seconds" />
      {query.isLoading ? <LoadingState /> : (query.data?.length ?? 0) === 0 ? (
        <EmptyState title="No team members yet" message="Add employees in Employee & Hierarchy to see them here." />
      ) : (
        <ul className="space-y-2">
          {query.data?.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <p className="font-semibold text-ink">{member.name}</p>
                <p className="text-xs text-muted">{member.employeeCode}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <StatusPill status={member.punchStatus === 'not_started' ? 'absent' : member.punchStatus === 'in' ? 'present_field' : 'closed'} label={member.punchStatus === 'not_started' ? 'Not started' : member.punchStatus === 'in' ? 'Clocked in' : 'Clocked out'} />
                <span className="text-muted">Visits: <strong className="text-ink">{member.visitsDone}</strong></span>
                <span className="text-muted">
                  {member.lastPosition
                    ? `Last GPS: ${member.lastPosition.lat.toFixed(4)}, ${member.lastPosition.lng.toFixed(4)}`
                    : member.locationConsented ? 'No GPS fix yet' : 'Location not consented'}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Referenced so the formatter stays available for future SLA columns.
void formatTime;
