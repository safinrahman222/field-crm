/** Device registration & binding status — AUTH-04, INT-07. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getOrCreateDeviceUid, registerDevice, verifyDeviceBinding } from '../../repositories/authRepo';
import { configurationHint } from '../../services/supabaseClient';
import { Button } from '../../components/Button';

/** Show the app-generated device id and its binding status; allow self-registration. */
export function DeviceRegistration() {
  const [uid, setUid] = useState('');
  const [binding, setBinding] = useState<{ ok: boolean; reason?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const deviceUid = await getOrCreateDeviceUid();
    setUid(deviceUid);
    setBinding(await verifyDeviceBinding(deviceUid));
  };

  useEffect(() => { void refresh(); }, []);

  const register = async () => {
    setBusy(true);
    try {
      const platform = /iPhone|iPad/i.test(navigator.userAgent) ? 'ios' : /Android/i.test(navigator.userAgent) ? 'android' : 'web';
      await registerDevice(platform);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow sm:p-8">
        <h1 className="text-xl font-bold text-ink">Device status</h1>
        <p className="mt-1 text-sm text-muted">One employee account is bound to one registered device.</p>
        {configurationHint() && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-warning">{configurationHint()}</p>}

        <dl className="mt-5 space-y-3 text-sm">
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="font-semibold text-muted">Device identifier (stable UUID)</dt>
            <dd className="mt-1 break-all font-mono text-xs text-ink">{uid || 'Generating…'}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="font-semibold text-muted">Binding status</dt>
            <dd className={`mt-1 font-semibold ${binding?.ok === false ? 'text-danger' : 'text-success'}`}>
              {binding === null ? 'Checking…' : binding.ok ? 'Approved for this account' : 'Not approved — contact your administrator'}
            </dd>
          </div>
        </dl>

        <p className="mt-4 text-xs text-muted">
          iOS and desktop browsers do not expose IMEI or Android ID. This app-generated UUID is the stable per-device identifier;
          clearing site data requires administrator re-registration.
        </p>
        <div className="mt-5 flex gap-3">
          <Button onClick={() => void register()} loading={busy}>Register this device</Button>
          <Link to="/login" className="inline-flex min-h-tap items-center rounded-xl border border-slate-300 px-4 font-semibold text-ink">Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}
