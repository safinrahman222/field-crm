/**
 * Supabase client singleton (design §7.7, §8.1).
 *
 * SECURITY: the client is initialised ONLY from VITE_ environment variables.
 * There is no hard-coded URL, no anon key in source, and never a service_role
 * key in the browser bundle. The anon key is public by design — Row Level
 * Security in Supabase is the actual access barrier.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const RAW_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const RAW_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** True when the user has pasted real project values into .env.local. */
export const isSupabaseConfigured = Boolean(
  RAW_URL && RAW_KEY &&
  !RAW_URL.includes('YOUR-PROJECT') &&
  !RAW_KEY.includes('YOUR-PUBLIC') &&
  RAW_URL.startsWith('http'),
);

/**
 * The singleton client. When env vars are missing we still create a client
 * with inert placeholders so the app shell renders and the offline engine
 * keeps working; every network call will fail fast and map to AppError.NET_001.
 */
export const supabase: SupabaseClient = createClient(
  RAW_URL && RAW_URL.startsWith('http') ? RAW_URL : 'https://placeholder.supabase.co',
  RAW_KEY || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'crm-auth-token',
    },
    global: {
      headers: { 'x-application-name': 'field-crm-pwa' },
    },
  },
);

/** Current authenticated user id, or null when signed out. */
export async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/** Human-readable configuration state for the Sign In screen. */
export function configurationHint(): string {
  return isSupabaseConfigured
    ? ''
    : 'Demo mode: add your Supabase URL and anon key to .env.local to enable sign-in and live data. Offline features still work.';
}
