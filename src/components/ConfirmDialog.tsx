/** Second-confirmation modal for sensitive actions (§7.4, OWASP insecure design). */
import type { ReactNode } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Accessible confirm/cancel dialog rendered inline when `open`. */
export function ConfirmDialog({
  open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel',
  tone = 'primary', busy = false, onConfirm, onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="confirm-title" className="mb-2 text-lg font-bold text-ink">{title}</h2>
        <div className="mb-6 text-sm text-muted">{message}</div>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onCancel} className="min-h-tap rounded-xl border border-slate-300 px-4 font-semibold text-ink">
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`min-h-tap rounded-xl px-4 font-semibold text-white disabled:opacity-60 ${tone === 'danger' ? 'bg-danger' : 'bg-brand-600'}`}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
