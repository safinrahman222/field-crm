/** Set a new password after following a Supabase recovery link — AUTH-03. */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { updatePassword } from '../../repositories/authRepo';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { ErrorMessage } from '../../components/ErrorMessage';
import { AppError } from '../../lib/errors';

/** New-password form with confirmation and strength rules. */
export function SetPassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await updatePassword(password, confirm);
      navigate('/login', { replace: true });
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('VAL_001', { message: (caught as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow sm:p-8">
        <h1 className="text-xl font-bold text-ink">Choose a new password</h1>
        <p className="mt-1 text-sm text-muted">At least 8 characters, with a letter and a number.</p>
        <ErrorMessage error={error} />
        <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
          <Input label="New password" type="password" autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
          <Input label="Confirm new password" type="password" autoComplete="new-password" required value={confirm} onChange={(event) => setConfirm(event.target.value)} />
          <Button type="submit" fullWidth loading={busy}>Save new password</Button>
        </form>
        <Link to="/login" className="mt-5 block text-center text-sm font-semibold text-brand-700 hover:underline">Back to sign in</Link>
      </div>
    </div>
  );
}
