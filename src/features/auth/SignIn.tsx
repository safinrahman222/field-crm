/**
 * Sign In screen — AUTH-01 (OTP/password login), AUTH-04 (device status), AUTH-03 link.
 * Email/password is the working path; email OTP is supported; phone OTP needs
 * an SMS provider (documented in README).
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useAppStore } from '../../store/useAppStore';
import { signInSchema } from '../../lib/validation';
import { configurationHint, isSupabaseConfigured } from '../../services/supabaseClient';
import { getOrCreateDeviceUid, requestOtp, verifyOtp } from '../../repositories/authRepo';
import { landingPath } from '../../services/permissions';
import { AppError } from '../../lib/errors';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { ErrorMessage } from '../../components/ErrorMessage';

/** Email/password + email OTP sign-in form. */
export function SignIn() {
  const navigate = useNavigate();
  const { signIn } = useAuth();
  const pushToast = useAppStore((state) => state.pushToast);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [deviceUid, setDeviceUid] = useState<string>('');

  useEffect(() => { void getOrCreateDeviceUid().then(setDeviceUid); }, []);

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(new AppError('VAL_001', { fieldErrors: { email: parsed.error.issues[0]?.message ?? 'Check your input' } }));
      return;
    }
    setBusy(true);
    try {
      const session = await signIn(parsed.data);
      pushToast('success', `Welcome back, ${session.fullName}.`);
      navigate(landingPath(session.roles), { replace: true });
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('AUTH_001', { message: (caught as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = async () => {
    setError(null);
    try {
      await requestOtp('email', email);
      pushToast('info', isSupabaseConfigured ? 'Enter the code sent to your email.' : 'Demo mode: enter any 6-digit code.');
      setMode('otp');
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('AUTH_001'));
    }
  };

  const submitOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = isSupabaseConfigured
        ? await verifyOtp(email, otp)
        : (await signIn({ email, password: 'demo1234' }));
      navigate(landingPath(session.roles), { replace: true });
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('AUTH_001'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-brand-50 to-white p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-lg sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-2xl text-white" aria-hidden="true">◉</div>
          <h1 className="mt-3 text-2xl font-bold text-ink">Field Employee CRM</h1>
          <p className="mt-1 text-sm text-muted">One tap at the gate, one tap at the client.</p>
        </div>

        {configurationHint() && (
          <p className="mb-4 rounded-xl bg-amber-50 p-3 text-xs text-warning" role="status">{configurationHint()}</p>
        )}

        <ErrorMessage error={error} />

        {mode === 'password' ? (
          <form onSubmit={(event) => void submitPassword(event)} className="space-y-4">
            <Input label="Email address" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            <Input label="Password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            <Button type="submit" fullWidth loading={busy}>Sign in</Button>
            <button type="button" onClick={() => void sendOtp()} className="w-full text-center text-sm font-semibold text-brand-700 hover:underline">
              Sign in with a one-time code instead
            </button>
          </form>
        ) : (
          <form onSubmit={(event) => void submitOtp(event)} className="space-y-4">
            <Input label="Email address" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            <Input label="One-time code" inputMode="numeric" maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))} />
            <Button type="submit" fullWidth loading={busy}>Verify and sign in</Button>
            <button type="button" onClick={() => setMode('password')} className="w-full text-center text-sm font-semibold text-brand-700 hover:underline">
              Back to password
            </button>
          </form>
        )}

        <div className="mt-6 flex justify-between text-sm">
          <Link to="/reset-password" className="font-semibold text-brand-700 hover:underline">Forgot password?</Link>
          <Link to="/register-device" className="font-semibold text-brand-700 hover:underline">Device status</Link>
        </div>
        {deviceUid && <p className="mt-4 truncate text-center text-[11px] text-muted" title={deviceUid}>Device ID: {deviceUid.slice(0, 8)}…</p>}
      </div>
    </div>
  );
}
