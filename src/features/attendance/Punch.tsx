/**
 * Clock In / Clock Out — ATT-01/02/04/06/07/13, INT-05, ATT-10/11 display.
 * One-tap punch: GPS fix + geofence decision recorded with original device time.
 * Outside/weak GPS routes to the exception form instead of silently accepting.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../services/supabaseClient';
import { useGeolocation } from '../../hooks/useGeolocation';
import { useOnline } from '../../hooks/useOnline';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, GeofenceStatus, StatusPill } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import { getTodayPunches, listGeofences, recordPunch, hasOpenSession, computeWorkedMinutes } from '../../repositories/attendanceRepo';
import { countOpenVisitsOffline } from '../../repositories/visitsRepo';
import { validateGeofence, integritySignals, deviceTzOffsetMinutes } from '../../services/geo';
import { clockInSchema } from '../../lib/validation';
import { AppError } from '../../lib/errors';
import { formatHours, formatTime, todayLocal } from '../../lib/format';
import type { GeofenceDecision } from '../../types/domain';

/** Single punch screen for clock-in and clock-out. */
export function PunchScreen() {
  const { session } = useAuth();
  const online = useOnline();
  const geo = useGeolocation();
  const queryClient = useQueryClient();
  const pushToast = useAppStore((state) => state.pushToast);
  const decisionState = useState<GeofenceDecision | null>(null);
  const [decision, setDecision] = decisionState;
  const [reasonCode, setReasonCode] = useState('');
  const [landmark, setLandmark] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const employeeId = session?.id ?? '';
  const today = todayLocal();

  const punches = useQuery({
    queryKey: ['punches', employeeId, today],
    queryFn: () => getTodayPunches(employeeId, today),
    enabled: Boolean(employeeId),
  });
  const fences = useQuery({ queryKey: ['geofences'], queryFn: listGeofences });
  // BUG-011: the open-visit guard must also work offline, otherwise a queued
  // check-in would let the employee close the day with a visit still open.
  // Offline we replay the durable Dexie outbox; online we ask the server.
  const openVisits = useQuery({
    queryKey: ['open-visits-guard', employeeId, online],
    queryFn: async () => {
      if (!online) return countOpenVisitsOffline(employeeId);
      const { data } = await supabase.from('visits').select('id').eq('employee_id', employeeId).eq('status', 'open');
      return data?.length ?? 0;
    },
    enabled: Boolean(employeeId),
    refetchInterval: 15000,
  });

  /** Acquire GPS and compute the geofence decision before writing the punch. */
  const capture = async () => {
    setError(null);
    const position = await geo.getPosition();
    if (!position) return;
    const nearest = (fences.data ?? [])
      .map((fence) => ({ fence, distance: Math.hypot(fence.center_lat - position.lat, fence.center_lng - position.lng) }))
      .sort((a, b) => a.distance - b.distance)[0]?.fence ?? null;
    setDecision(validateGeofence(position, nearest));
  };

  /** Persist a punch, either online or into the offline outbox. */
  const punch = async (punchType: 'in' | 'out') => {
    setError(null);
    const position = geo.position;
    if (!position || !decision) {
      await capture();
      return;
    }
    // ATT-02 AC2: block clock-out while a client visit is still open.
    if (punchType === 'out' && (openVisits.data ?? 0) > 0) {
      setError(new AppError('VAL_001', { message: 'Check out of your open client visit before ending the day.' }));
      return;
    }
    const needsException = decision.result !== 'inside';
    if (needsException && !reasonCode.trim()) {
      setError(new AppError('VAL_001', { message: 'Select a reason code before recording an exception punch.' }));
      return;
    }
    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const idempotencyKey = globalThis.crypto.randomUUID();
      const parsed = clockInSchema.parse({
        employeeId,
        deviceUid: session?.deviceUid ?? globalThis.crypto.randomUUID(),
        punchType,
        position,
        geofenceResult: decision.result,
        distanceM: decision.distanceM,
        reasonCode: reasonCode || undefined,
        landmark: landmark || undefined,
        originalDeviceTs: nowIso,
        deviceTzOffset: deviceTzOffsetMinutes(),
        idempotencyKey,
      });
      await recordPunch(parsed);
      await queryClient.invalidateQueries({ queryKey: ['punches', employeeId, today] });
      pushToast(needsException ? 'warning' : 'success',
        needsException ? 'Exception punch saved — your manager will review it.' : `${punchType === 'in' ? 'Clock-in' : 'Clock-out'} recorded.`);
      if (needsException) {
        // Route to the exception form with pre-filled context (ATT-07).
        window.location.assign(`/attendance/exception?type=${punchType}&reason=${encodeURIComponent(reasonCode)}`);
      }
      setDecision(null);
      setReasonCode('');
      setLandmark('');
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('VAL_001', { message: (caught as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  const list = punches.data ?? [];
  const open = hasOpenSession(list);
  const worked = computeWorkedMinutes(list);

  return (
    <div>
      <PageHeader title="Punch" subtitle={`${today} · ${online ? 'Online' : 'Offline — saved on this device'}`} actions={<Link to="/attendance/hours"><Button variant="secondary">Working hours</Button></Link>} />
      {punches.isLoading ? <LoadingState /> : (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 text-center">
            <StatusPill status={open ? 'in_progress' : list.length ? 'closed' : 'pending'} label={open ? 'Session open' : list.length ? 'Day closed' : 'Not started'} />
            <p className="mt-3 text-3xl font-bold text-ink">{worked ? formatHours(worked) : '0.0 h'}</p>
            <p className="text-sm text-muted">Worked time today from {list.length} punch(es)</p>

            <div className="mx-auto mt-5 max-w-md space-y-3">
              <GeofenceStatus position={geo.position} decision={decision} tzOffset={deviceTzOffsetMinutes()} />
              {geo.error && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-warning">{geo.error}</p>}
              {error && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-danger">{error.message}</div>}

              {decision && decision.result !== 'inside' && (
                <div className="grid gap-2 text-left">
                  <label className="text-sm font-medium text-ink">Reason code (required)
                    <select value={reasonCode} onChange={(event) => setReasonCode(event.target.value)} className="mt-1 min-h-tap w-full rounded-xl border border-slate-300 px-3">
                      <option value="">— Select a reason —</option>
                      <option value="outside_geofence">Outside assigned area</option>
                      <option value="weak_gps">Weak GPS signal</option>
                      <option value="site_visit">Working at a client site</option>
                      <option value="other">Other (describe in landmark)</option>
                    </select>
                  </label>
                  <label className="text-sm font-medium text-ink">Nearest landmark
                    <input value={landmark} onChange={(event) => setLandmark(event.target.value)} maxLength={200} className="mt-1 min-h-tap w-full rounded-xl border border-slate-300 px-3" />
                  </label>
                </div>
              )}

              <div className="flex flex-col gap-3 sm:flex-row">
                <Button fullWidth loading={busy || geo.loading} onClick={() => void (geo.position && decision ? punch(open ? 'out' : 'in') : capture())} className="py-4 text-lg">
                  {geo.loading ? 'Getting GPS…' : !decision ? 'Get GPS & check location' : open ? 'Clock out' : 'Clock in'}
                </Button>
                {decision && <Button fullWidth variant="secondary" onClick={() => void capture()} loading={geo.loading}>Refresh GPS</Button>}
              </div>
            </div>
          </section>

          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-ink">Today's punches</h2>
              <Link to="/attendance/calendar" className="text-sm font-semibold text-brand-700 hover:underline">Calendar →</Link>
            </div>
            {list.length === 0 ? <p className="mt-3 text-sm text-muted">No punches recorded yet.</p> : (
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {list.map((row) => (
                  <li key={row.id} className="flex items-center justify-between py-2">
                    <span className="font-semibold capitalize">{row.punch_type} · {formatTime(row.device_ts)}</span>
                    <span className="flex items-center gap-2"><StatusPill status={row.sync_state === 'pending' ? 'pending' : 'synced'} /> <StatusPill status={row.geofence_result ?? 'unknown'} /></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="mt-4 text-xs text-muted">Raw GPS traces and photos are retained with each punch for audit. Mock-location/root detection is limited in a browser PWA — see README.</p>
        </>
      )}
    </div>
  );
}
