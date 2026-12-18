/** Notification Center — COM-01. Read/unread inbox with deep links. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { list, markRead, listAlertRules } from '../../repositories/notificationsRepo';
import { subscribeAlerts } from '../../services/notifications';
import { useEffect } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { Button, StatusPill } from '../../components';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { formatRelative } from '../../lib/format';
import type { AlertEvent } from '../../types/domain';

/** In-app alert inbox with local rule alerts and configurable rule list. */
export function NotificationCenter() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const notifications = useQuery({ queryKey: ['notifications', unreadOnly], queryFn: () => list(unreadOnly) });
  const rules = useQuery({ queryKey: ['alert-rules'], queryFn: listAlertRules });
  const [localAlerts, setLocalAlerts] = useState<AlertEvent[]>([]);

  useEffect(() => subscribeAlerts((event) => {
    setLocalAlerts((previous) => [event, ...previous].slice(0, 20));
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  }), [queryClient]);

  const open = async (id: string, deepLink: string | null) => {
    const link = await markRead(id);
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    if (link || deepLink) navigate(link ?? deepLink ?? '/');
  };

  return (
    <div>
      <PageHeader title="Notifications" subtitle="All alerts in one place, newest first."
        actions={<Button variant="secondary" onClick={() => setUnreadOnly((value) => !value)}>{unreadOnly ? 'Show all' : 'Unread only'}</Button>} />

      {localAlerts.length > 0 && (
        <section className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="font-bold text-warning">Live rule alerts (this session)</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {localAlerts.slice(0, 5).map((alert, index) => <li key={`${alert.eventType}-${index}`}>⚠ {alert.title}: {alert.body}</li>)}
          </ul>
        </section>
      )}

      {notifications.isLoading ? <LoadingState /> : (notifications.data?.length ?? 0) === 0 ? (
        <EmptyState title="No notifications" message="Alerts for approvals, exceptions and reminders will appear here." />
      ) : (
        <ul className="space-y-2">
          {notifications.data?.map((row) => (
            <li key={row.id}>
              <button type="button" onClick={() => void open(row.id, row.deep_link)}
                className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-4 text-left
                  ${row.is_read ? 'border-slate-200 bg-white' : 'border-brand-200 bg-brand-50'}`}>
                <span><strong className="text-ink">{row.title}</strong><br /><span className="text-sm text-muted">{row.body ?? ''}</span></span>
                <span className="flex items-center gap-2"><StatusPill status={row.is_read ? 'closed' : 'pending'} label={row.is_read ? 'Read' : 'Unread'} /><span className="text-xs text-muted">{formatRelative(row.created_at)}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold text-ink">Configured alert rules (read-only)</h2>
        <p className="mt-1 text-sm text-muted">Thresholds are maintained by administrators in Policy Master.</p>
        <ul className="mt-3 space-y-1 text-sm">
          {rules.data?.map((rule) => (
            <li key={rule.id} className="flex justify-between"><span>{rule.rule_type.replace(/_/g, ' ')}</span><StatusPill status={rule.is_active ? 'approved' : 'closed'} label={rule.is_active ? 'Active' : 'Paused'} /></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
