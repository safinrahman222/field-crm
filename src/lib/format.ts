/**
 * International date/time/number formatting (design §1.1, PRD §7.5).
 * Inputs are stored in UTC (ISO strings) and displayed in the device's local
 * zone; the original device timestamp + offset are preserved separately for
 * punches and visits (ATT-13 AC2).
 */
import { format, formatDistanceToNow, parseISO, differenceInMinutes } from 'date-fns';

/** Format an ISO timestamp as a local date + time, e.g. "17 Dec 2026, 11:15". */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = parseISO(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return format(date, 'd MMM yyyy, HH:mm');
}

/** Format an ISO timestamp as local time only, e.g. "11:15". */
export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = parseISO(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return format(date, 'HH:mm');
}

/** Format a YYYY-MM-DD date for display, e.g. "17 Dec 2026". */
export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const date = parseISO(dateStr);
  if (Number.isNaN(date.getTime())) return '—';
  return format(date, 'd MMM yyyy');
}

/** Relative age, e.g. "3 hours ago" — used for SLA age and notifications. */
export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = parseISO(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return formatDistanceToNow(date, { addSuffix: true });
}

/** Whole hours from minutes with one decimal, e.g. 495 -> "8.3 h". */
export function formatHours(minutes: number | null | undefined): string {
  if (minutes == null) return '—';
  return `${(minutes / 60).toFixed(1)} h`;
}

/** International currency format via Intl, e.g. USD 1,250.00. */
export function formatMoney(value: number | null | undefined, currency = 'USD'): string {
  if (value == null) return '—';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    // Unknown currency code — fall back to a locale-neutral number.
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  }
}

/** Locale-neutral number format. */
export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value == null) return '—';
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(value);
}

/** Convert minutes from UTC into a +/-HH:mm offset label, e.g. 480 -> "UTC+08:00". */
export function formatUtcOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const hours = String(Math.floor(abs / 60)).padStart(2, '0');
  const minutes = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hours}:${minutes}`;
}

/** SLA age in whole hours from a due timestamp to now. */
export function slaAgeHours(iso: string | null | undefined): number {
  if (!iso) return 0;
  const due = parseISO(iso);
  if (Number.isNaN(due.getTime())) return 0;
  return Math.max(0, differenceInMinutes(new Date(), due) / 60);
}

/** Local YYYY-MM-DD for "today" (device local date, not UTC). */
export function todayLocal(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

/** First/last day of the current month as YYYY-MM-DD. */
export function currentMonthRange(): { from: string; to: string } {
  const now = new Date();
  return {
    from: format(new Date(now.getFullYear(), now.getMonth(), 1), 'yyyy-MM-dd'),
    to: format(new Date(now.getFullYear(), now.getMonth() + 1, 0), 'yyyy-MM-dd'),
  };
}

/** Human label for attendance/request/visit status values. */
export function statusLabel(value: string): string {
  const labels: Record<string, string> = {
    present_field: 'Present – Field', present_office: 'Present – Office',
    absent: 'Absent', late: 'Late', early_out: 'Early Out', half_day: 'Half Day',
    leave: 'Leave', holiday: 'Holiday', week_off: 'Week Off',
    pending: 'Pending', approved: 'Approved', rejected: 'Rejected',
    sent_back: 'Sent Back', draft: 'Draft',
    open: 'Open', in_progress: 'In Progress', done: 'Done', deferred: 'Deferred',
    closed: 'Closed', void: 'Void',
    inside: 'Inside geofence', outside: 'Outside geofence',
    weak_accuracy: 'Weak GPS accuracy', unknown: 'Unknown',
    synced: 'Synced', conflict: 'Conflict', failed: 'Failed',
    local_only: 'On this device',
  };
  return labels[value] ?? value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
