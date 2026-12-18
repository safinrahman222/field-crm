/** Colour + label status indicator. Status is never conveyed by colour alone. */
import { statusLabel } from '../lib/format';

const TONES: Record<string, string> = {
  approved: 'bg-green-100 text-success', synced: 'bg-green-100 text-success',
  done: 'bg-green-100 text-success', inside: 'bg-green-100 text-success',
  present_field: 'bg-green-100 text-success', present_office: 'bg-green-100 text-success',
  pending: 'bg-amber-100 text-warning', open: 'bg-amber-100 text-warning',
  in_progress: 'bg-blue-100 text-brand-700', weak_accuracy: 'bg-amber-100 text-warning',
  rejected: 'bg-red-100 text-danger', failed: 'bg-red-100 text-danger',
  conflict: 'bg-red-100 text-danger', absent: 'bg-red-100 text-danger',
  outside: 'bg-red-100 text-danger', deferred: 'bg-slate-200 text-muted',
  closed: 'bg-slate-200 text-muted', draft: 'bg-slate-200 text-muted',
};

const ICONS: Record<string, string> = {
  approved: '✓', synced: '✓', done: '✓', present_field: '✓', inside: '✓',
  pending: '◷', open: '◷', in_progress: '◷', weak_accuracy: '⚠',
  rejected: '✕', failed: '✕', conflict: '✕', absent: '✕', outside: '⚠',
};

/** Small pill showing a human-readable status with an icon. */
export function StatusPill({ status, label }: { status: string; label?: string }) {
  const tone = TONES[status] ?? 'bg-slate-100 text-muted';
  const icon = ICONS[status] ?? '•';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>
      <span aria-hidden="true">{icon}</span>
      {label ?? statusLabel(status)}
    </span>
  );
}
