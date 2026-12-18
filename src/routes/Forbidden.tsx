/** Access-denied page shown when a role lacks menu access (UI convenience). */
import { Link } from 'react-router-dom';

/** Plain-English 403 screen with a safe way back. */
export function Forbidden() {
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-6 text-center">
      <div className="max-w-md rounded-2xl bg-white p-8 shadow">
        <p className="text-4xl" aria-hidden="true">🔒</p>
        <h1 className="mt-3 text-xl font-bold text-ink">You don't have access to this screen</h1>
        <p className="mt-2 text-sm text-muted">
          Your role does not include this menu. If you think this is wrong, ask your administrator to update your role.
        </p>
        <Link to="/" className="mt-5 inline-flex min-h-tap items-center rounded-xl bg-brand-600 px-5 font-semibold text-white">
          Back to My Day
        </Link>
      </div>
    </div>
  );
}
