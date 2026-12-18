/** Customers & contacts repository (CUS-01/02/03/06, design §8.2). */
import { supabase } from '../services/supabaseClient';
import { parseOrThrow, customerRegistrationSchema } from '../lib/validation';
import { toAppError } from '../lib/errors';
import { isOnline, unwrap, newId, queueOffline } from './_shared';
import { getCachedDayPack, putCachedDayPack } from '../sync/localDb';
import { writeAudit } from '../services/audit';
import type { CustomerRow, ContactRow } from '../types/database';
import type { CustomerRegistrationInput } from '../lib/validation';

/** Get one customer by id (RLS enforces territory access). */
export async function get(id: string): Promise<CustomerRow | null> {
  if (!isOnline()) {
    const cached = await getCachedDayPack('customers:mine');
    const all = cached ? (cached.payload as CustomerRow[]) : [];
    return all.find((row) => row.id === id) ?? null;
  }
  const result = await supabase.from('customers').select('*').eq('id', id).maybeSingle();
  if (result.error) throw toAppError(result.error);
  return (result.data as CustomerRow) ?? null;
}

/** All customers visible to the current user (cached for offline use). */
export async function listMine(): Promise<CustomerRow[]> {
  if (!isOnline()) {
    const cached = await getCachedDayPack('customers:mine');
    return cached ? (cached.payload as CustomerRow[]) : [];
  }
  const { data, error } = await supabase.from('customers').select('*')
    .eq('status', 'active').order('name', { ascending: true }).limit(500);
  if (error) throw toAppError(error);
  const rows = (data ?? []) as CustomerRow[];
  await putCachedDayPack({ key: 'customers:mine', employeeId: 'me', date: new Date().toISOString().slice(0, 10), payload: rows, updatedAt: new Date().toISOString() });
  return rows;
}

/** Pin a customer's GPS location with a validation radius (CUS-02). */
export async function geoPin(customerId: string, lat: number, lng: number, radiusM: number): Promise<void> {
  if (!isOnline()) return;
  const userId = (await supabase.auth.getUser()).data.user?.id ?? null;
  const { error } = await supabase.from('customers').update({
    geo_lat: lat,
    geo_lng: lng,
    validation_radius_m: radiusM,
    geo_pinned_at: new Date().toISOString(),
    geo_pinned_by: userId,
  }).eq('id', customerId);
  if (error) throw toAppError(error);
  await writeAudit({ eventType: 'customer_geo_pin', entityType: 'customers', entityId: customerId });
}

/** Contacts for click-to-action call/WhatsApp/email (CUS-03). */
export async function getContacts(customerId: string): Promise<ContactRow[]> {
  if (!isOnline()) return [];
  const { data, error } = await supabase.from('contacts').select('*')
    .eq('customer_id', customerId).order('is_primary', { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []) as ContactRow[];
}

/** Add a contact to a customer (admin or while own registration is pending). */
export async function addContact(customerId: string, contact: {
  name: string; mobile?: string; email?: string; designation?: string; isPrimary?: boolean;
}): Promise<ContactRow | null> {
  if (!isOnline()) return null;
  const userId = (await supabase.auth.getUser()).data.user?.id ?? null;
  const customer = await get(customerId);
  const row = {
    org_id: customer?.org_id ?? '00000000-0000-0000-0000-000000000000',
    customer_id: customerId,
    name: contact.name,
    mobile: contact.mobile ?? null,
    email: contact.email ?? null,
    designation: contact.designation ?? null,
    is_primary: contact.isPrimary ?? false,
  };
  void userId; // RLS uses auth.uid(); no need to send user_id explicitly.
  const result = await supabase.from('contacts').insert(row).select('*').single();
  if (result.error) throw toAppError(result.error);
  return result.data as ContactRow;
}

/**
 * Register a new prospect from the field (CUS-06).
 * Creates a customer in `pending_approval` with a geo-pin + mandatory contact,
 * then a contact row. Both are queued offline if there is no connection.
 */
export async function registerNew(input: CustomerRegistrationInput): Promise<CustomerRow> {
  const parsed = parseOrThrow(customerRegistrationSchema, input);
  const id = newId();
  const userId = isOnline() ? ((await supabase.auth.getUser()).data.user?.id ?? null) : null;
  const customer = {
    id,
    org_id: '00000000-0000-0000-0000-000000000000', // RLS/trigger sets the real org on insert.
    code: `FIELD-${id.slice(0, 8).toUpperCase()}`,
    name: parsed.name,
    category: parsed.category ?? null,
    address: parsed.address ?? null,
    geo_lat: parsed.geoLat,
    geo_lng: parsed.geoLng,
    validation_radius_m: parsed.validationRadiusM,
    geo_pinned_at: new Date().toISOString(),
    geo_pinned_by: userId,
    status: 'pending_approval' as const,
    source: 'field_registration' as const,
    registration_status: 'pending' as const,
    owner_id: userId,
    created_by: userId,
  };
  const contactRow = {
    customer_id: id,
    name: parsed.contactName,
    mobile: parsed.contactMobile ?? null,
    email: parsed.contactEmail ?? null,
  };

  if (!isOnline()) {
    await queueOffline({ entity: 'customer', operation: 'insert', tableName: 'customers', payload: customer });
    await queueOffline({ entity: 'contact', operation: 'insert', tableName: 'contacts', payload: contactRow });
    return customer as CustomerRow;
  }
  const result = await supabase.from('customers').insert(customer).select('*').single();
  if (result.error) throw toAppError(result.error);
  await supabase.from('contacts').insert({ ...contactRow, org_id: (result.data as CustomerRow).org_id });
  await writeAudit({ eventType: 'customer_registered', entityType: 'customers', entityId: id });
  return result.data as CustomerRow;
}

/** Deactivate a customer (admin) — never a hard delete. */
export async function deactivate(customerId: string): Promise<void> {
  const { error } = await supabase.from('customers')
    .update({ status: 'inactive' }).eq('id', customerId);
  if (error) throw toAppError(error);
  await writeAudit({ eventType: 'customer_deactivated', entityType: 'customers', entityId: customerId });
}
