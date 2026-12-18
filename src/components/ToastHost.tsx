/** Transient toast messages (success/info/warning) with auto-dismiss. */
import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';

const TONES: Record<string, string> = {
  success: 'bg-success text-white',
  info: 'bg-brand-600 text-white',
  warning: 'bg-warning text-white',
  danger: 'bg-danger text-white',
};

/** Fixed-position stack rendered once inside the app shell. */
export function ToastHost() {
  const toasts = useAppStore((state) => state.toasts);
  const dismiss = useAppStore((state) => state.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((toast) => setTimeout(() => dismiss(toast.id), 4500));
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [toasts, dismiss]);

  return (
    <div className="pointer-events-none fixed bottom-24 left-1/2 z-[60] flex w-full max-w-sm -translate-x-1/2 flex-col gap-2 px-4 sm:bottom-6">
      {toasts.map((toast) => (
        <div key={toast.id} role="status" className={`pointer-events-auto rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${TONES[toast.tone]}`}>
          {toast.text}
        </div>
      ))}
    </div>
  );
}
