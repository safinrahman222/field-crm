/** Lead repository (LED-01, design §8.2). */
import { supabase } from '../services/supabaseClient';
import { parseOrThrow, leadSchema, type LeadInput } from '../lib/validation';
import { toAppError } from '../lib/errors';
import { isOnline, unwrap, queueOffline, newId } from './_shared';
import { writeAudit } from '../services/audit';
import type { LeadRow } from '../types/database';

/** Capture a field lead with international currency/value format (LED-01). */
export async function capture(input: LeadInput): Promise<LeadRow> {
  const parsed = parseOrThrow(leadSchema, input);
  const userId = isOnline() ? ((await supabase.auth.getUser()).data.user?.id ?? null) : null;
  const row = {
    id: newId(),
    org_id: '00000000-0000-0000-0000-000000000000',
    owner_id: userId ?? '00000000-0000-0000-0000-000000000001',
    customer_id: null,
    source: parsed.source,
    requirement: parsed.requirement ?? null,
    expected_value: parsed.expectedValue ?? null,
    currency_code: parsed.currencyCode,
    status: 'new',
  };
  if (!isOnline()) {
    await queueOffline({ entity: 'lead', operation: 'insert', tableName: 'leads', payload: row });
    return row as LeadRow;
  }
  const result = await supabase.from('leads').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  await writeAudit({ eventType: 'lead_captured', entityType: 'leads', entityId: row.id });
  return result.data as LeadRow;
}

/** Leads owned by the current user, newest first. */
export async function listMine(): Promise<LeadRow[]> {
  if (!isOnline()) return [];
  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) return [];
  const { data, error } = await supabase.from('leads').select('*')
    .eq('owner_id', userId).order('created_at', { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []) as LeadRow[];
}
