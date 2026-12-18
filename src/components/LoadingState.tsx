/** Loading skeleton and empty-state placeholders shared by all screens. */

/** Centered spinner with an accessible label. */
export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-3 p-6 text-muted" role="status">
      <span className="animate-spin text-3xl text-brand-600" aria-hidden="true">◌</span>
      <span className="text-sm">{label}</span>
    </div>
  );
}

/** Friendly empty state instead of an error or blank screen. */
export function EmptyState({ title, message, action }: { title: string; message: string; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 p-8 text-center">
      <span className="text-3xl" aria-hidden="true">📭</span>
      <h3 className="font-semibold text-ink">{title}</h3>
      <p className="max-w-sm text-sm text-muted">{message}</p>
      {action}
    </div>
  );
}
