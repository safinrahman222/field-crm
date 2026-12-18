/**
 * Notification helpers (COM-01, COM-04, TSK-07).
 *
 * Server-side notifications are inserted by SECURITY DEFINER functions; the
 * client also evaluates a small set of local, foreground-only rules (overdue
 * tasks, missing punch, DSR cut-off) and shows an in-app banner. Location-based
 * reminders are foreground-only on a browser PWA (design §6.3) — documented.
 */
import type { AlertEvent } from '../types/domain';

type Listener = (event: AlertEvent) => void;
const listeners = new Set<Listener>();

/** Subscribe to locally-generated alert events. Returns an unsubscribe function. */
export function subscribeAlerts(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Emit a local alert to all subscribers. */
export function emitLocalAlert(event: AlertEvent): void {
  listeners.forEach((listener) => listener(event));
}

/**
 * Evaluate foreground rules against current data and emit alerts.
 * The scheduled/server-side half of COM-04 lives in the Edge Function
 * `evaluate-alerts`; this covers what the app can check while open.
 */
export function evaluateForegroundRules(input: {
  recipientId: string;
  overdueTasks: { title: string; dueAt: string }[];
  hasPunchIn: boolean;
  shiftStartLocal: string | null;
  dsrCutoffLocal: string;
  dsrSubmitted: boolean;
}): void {
  input.overdueTasks.forEach((task) => {
    emitLocalAlert({
      eventType: 'overdue_task',
      title: 'Task overdue',
      body: `"${task.title}" was due at ${task.dueAt}.`,
      recipientId: input.recipientId,
      deepLink: '/tasks',
    });
  });

  if (!input.hasPunchIn && input.shiftStartLocal) {
    emitLocalAlert({
      eventType: 'missed_punch',
      title: 'No clock-in recorded',
      body: `Your shift starts at ${input.shiftStartLocal}. Remember to punch in.`,
      recipientId: input.recipientId,
      deepLink: '/attendance/punch',
    });
  }

  if (!input.dsrSubmitted) {
    emitLocalAlert({
      eventType: 'dsr_cutoff',
      title: 'Daily report not submitted',
      body: `Submit your daily sales report before ${input.dsrCutoffLocal}.`,
      recipientId: input.recipientId,
      deepLink: '/dsr',
    });
  }
}
