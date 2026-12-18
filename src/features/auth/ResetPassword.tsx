/** Password reset request — AUTH-03 (Supabase resetPasswordForEmail). */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { resetPassword } from '../../repositories/authRepo';
import { configurationHint } from '../../services/supabaseClient';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';

/** Ask Supabase to email a password-reset link. */
export function ResetPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await resetPassword(email);
      setMessage('If that address is registered, a reset link has been sent. Open it to set a new password.');
    } catch (caught) {
      setError((caught as Error).message || 'Could not send the reset link.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow sm:p-8">
        <h1 className="text-xl font-bold text-ink">Reset your password</h1>
        <p className="mt-1 text-sm text-muted">We will email you a secure link to set a new password.</p>
        {configurationHint() && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-warning">{configurationHint()}</p>}
        {message && <p role="status" className="mt-4 rounded-xl bg-green-50 p-3 text-sm text-success">{message}</p>}
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-danger">{error}</p>}
        <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
          <Input label="Registered email address" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          <Button type="submit" fullWidth loading={busy}>Send reset link</Button>
        </form>
        <Link to="/login" className="mt-5 block text-center text-sm font-semibold text-brand-700 hover:underline">Back to sign in</Link>
      </div>
    </div>
  );
}
