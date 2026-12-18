/** App Permission & Consent Settings — PRO-05 / INT-07. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import { useAppStore } from '../../store/useAppStore';
import { getConsents, recordConsent } from '../../repositories/profileRepo';
import { CONSENT_POLICY_VERSION, DEFAULT_DSR_CUTOFF_LOCAL } from '../../lib/constants';
import { PageHeader } from '../../components/PageHeader';
import { Button, StatusPill } from '../../components';
import { formatDateTime } from '../../lib/format';
import type { ConsentType } from '../../types/database';

/** Show browser permission status and record each consent decision (append-only). */
export function ConsentSettings() {
  const { session } = useAuth();
  const pushToast = useAppStore((state) => state.pushToast);
  const queryClient = useQueryClient();
  const consents = useQuery({ queryKey: ['consents', session?.id], queryFn: () => getConsents(session?.id ?? ''), enabled: Boolean(session?.id) });
  const [busy, setBusy] = useState<ConsentType | null>(null);

  const permissions: { type: ConsentType; title: string; detail: string; api: string }[] = [
    { type: 'location', title: 'Location', detail: 'Used only at punch-in/out and client check-in to prove where you are. Tracking is limited to your shift window.', api: 'geolocation' },
    { type: 'camera', title: 'Camera / photos', detail: 'Used to capture evidence photos at client visits and for new-customer registration.', api: 'camera' },
    { type: 'storage', title: 'Storage', detail: 'Stores your offline day pack and queued punches so they survive a weak signal.', api: 'storage' },
    { type: 'tracking', title: 'Shift-hour tracking', detail: `Location is only collected within your agreed shift window; a visible notice is shown while tracking is active.`, api: 'tracking' },
  ];

  const grant = async (type: ConsentType, api: string) => {
    setBusy(type);
    try {
      if (api !== 'tracking' && api in navigator) {
        // Request browser permission where the API exposes it; the result is
        // still recorded explicitly by the employee in the consent row.
        await (navigator as unknown as Record<string, { requestPermission?: () => Promise<string> }>)[api]?.requestPermission?.();
      }
      await recordConsent(session?.id ?? '', {
        consentType: type, granted: true, policyVersion: CONSENT_POLICY_VERSION,
        trackingStartLocal: type === 'tracking' ? '09:00' : undefined,
        trackingEndLocal: type === 'tracking' ? DEFAULT_DSR_CUTOFF_LOCAL : undefined,
      });
      pushToast('success', `${type} consent recorded.`);
      await queryClient.invalidateQueries({ queryKey: ['consents'] });
    } catch (caught) {
      pushToast('warning', (caught as Error).message || 'Permission was not granted.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader title="Permission & Consent" subtitle={`Policy version ${CONSENT_POLICY_VERSION} · every decision is recorded and append-only.`} />
      <p className="mb-4 rounded-xl bg-brand-50 p-3 text-sm text-brand-700">
        We only collect location during punches and client visits, within your shift window. You can see the current status of every permission below.
      </p>
      <ul className="space-y-3">
        {permissions.map((permission) => {
          const latest = consents.data?.find((row) => row.consent_type === permission.type);
          const browserStatus = permission.api in navigator && 'permissions' in navigator
            ? 'Browser permission available' : 'Managed by your browser';
          return (
            <li key={permission.type} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="font-bold capitalize text-ink">{permission.type}</h2><p className="mt-1 max-w-xl text-sm text-muted">{permission.detail}</p></div>
                <StatusPill status={latest?.granted ? 'approved' : 'pending'} label={latest ? (latest.granted ? 'Granted' : 'Denied') : 'Not set'} />
              </div>
              <p className="mt-2 text-xs text-muted">{browserStatus} · {latest ? `Recorded ${formatDateTime(latest.recorded_at)}` : 'No consent recorded yet'}</p>
              <div className="mt-3"><Button onClick={() => void grant(permission.type, permission.api)} loading={busy === permission.type}>{latest?.granted ? 'Renew consent' : 'Grant consent'}</Button></div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
