/** Plain-English error rendering from AppError, including field errors. */
import type { AppError } from '../lib/errors';

/** Render an AppError with optional per-field messages. */
export function ErrorMessage({ error, onRetry }: { error: AppError | Error | null; onRetry?: () => void }) {
  if (!error) return null;
  const appError = error as AppError;
  const fieldErrors = appError.fieldErrors ?? {};
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-danger">
      <p className="font-semibold">{error.message}</p>
      {Object.keys(fieldErrors).length > 0 && (
        <ul className="mt-2 list-disc pl-5">
          {Object.entries(fieldErrors).map(([field, message]) => (
            <li key={field}><strong>{field}:</strong> {message}</li>
          ))}
        </ul>
      )}
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-3 min-h-tap rounded-lg bg-danger px-3 font-semibold text-white">
          Try again
        </button>
      )}
    </div>
  );
}
