/**
 * Audit helper (design §4.8 write_audit, §7.4, ADM-10).
 *
 * The browser cannot write to the immutable audit_log directly — that needs
 * elevated rights. `public.write_audit` is revoked from PUBLIC and granted to
 * service_role only, so the client MUST NOT call it. Instead we call
 * `public.client_write_audit` (migration 0016), a SECURITY DEFINER wrapper
 * granted to `authenticated` that derives the actor from auth.uid() server-side
 * so a caller cannot forge who performed the action.
 *
 * Auditing must never block a business action: on failure we only log a warning
 * in development and return. We deliberately DO NOT queue audit events in the
 * offline outbox — earlier code enqueued `entity: 'audit_event'`, and the sync
 * engine then tried to INSERT into a table that does not exist, turning every
 * failed audit into a terminal SYNC conflict. The database itself already
 * writes immutable audit rows for sensitive actions (login, punches, approvals,
 * admin edits) via its own triggers, so losing a redundant client-side hint is
 * safe; losing a working punch is not.
 */
import { supabase, isSupabaseConfigured } from './supabaseClient';

export interface AuditEvent {
  eventType: string;
  entityType?: string;
  entityId?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  result?: 'success' | 'denied' | 'error';
}

/**
 * Append an audit entry via the authorised client RPC.
 * Never throws and never queues: auditing is best-effort by design.
 */
export async function writeAudit(event: AuditEvent): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    const { error } = await supabase.rpc('client_write_audit', {
      p_event: event.eventType,
      p_entity_type: event.entityType ?? null,
      p_entity_id: event.entityId ?? null,
      p_before: event.before ?? null,
      p_after: event.after ?? null,
      p_result: event.result ?? 'success',
    });
    if (error && import.meta.env.DEV) {
      console.warn('[audit] client_write_audit failed:', error.message);
    }
  } catch (error) {
    if (import.meta.env.DEV) {
      console.warn('[audit] client_write_audit threw:', error);
    }
  }
}
