/** Notifications repository (COM-01, design §8.2). */
import { supabase } from '../services/supabaseClient';
import { isOnline, unwrap } from './_shared';
import { toAppError } from '../lib/errors';
import type { NotificationRow } from '../types/database';

/** In-app notification inbox, newest first (COM-01 AC1). */
export async function list(unreadOnly = false): Promise<NotificationRow[]> {
  if (!isOnline()) return [];
  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) return [];
  let query = supabase.from('notifications').select('*').eq('recipient_id', userId);
  if (unreadOnly) query = query.eq('is_read', false);
  const { data, error } = await query.order('created_at', { ascending: false }).limit(200);
  if (error) throw toAppError(error);
  return (data ?? []) as NotificationRow[];
}

/** Mark one notification read and return the deep link for navigation (COM-01 AC2). */
export async function markRead(id: string): Promise<string | null> {
  if (!isOnline()) return null;
  const { data, error } = await supabase.from('notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('id', id).select('deep_link').single();
  if (error) throw toAppError(error);
  return (data as { deep_link: string | null } | null)?.deep_link ?? null;
}

/** Count unread notifications for the badge. */
export async function unreadCount(): Promise<number> {
  if (!isOnline()) return 0;
  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) return 0;
  const { count, error } = await supabase.from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', userId).eq('is_read', false);
  if (error) throw toAppError(error);
  return count ?? 0;
}

/** Default alert rules shown read-only to non-admins (COM-04). */
export async function listAlertRules(): Promise<{
  id: string; rule_type: string; is_active: boolean; condition_json: Record<string, unknown>;
}[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('alert_rules').select('id, rule_type, is_active, condition_json')
    .order('rule_type', { ascending: true });
  if (error) throw toAppError(error);
  return (data ?? []) as { id: string; rule_type: string; is_active: boolean; condition_json: Record<string, unknown> }[];
}
