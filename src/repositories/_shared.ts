/**
 * Shared repository helpers. Every repository function:
 *  1. takes typed params and validates them with Zod,
 *  2. calls supabase-js with parameterized queries (never string concatenation),
 *  3. maps errors to AppError via toAppError,
 *  4. falls back to the offline outbox when there is no connection.
 * Components never import supabase-js directly.
 */
import { isSupabaseConfigured } from '../services/supabaseClient';
import { enqueue } from '../sync/engine';
import { toAppError, AppError } from '../lib/errors';
import type { EnqueueInput } from '../sync/engine';

/** True only when a real Supabase project is configured AND the device is online. */
export function isOnline(): boolean {
  return isSupabaseConfigured && typeof navigator !== 'undefined' && navigator.onLine;
}

/** Unwrap a supabase-js result, throwing a mapped AppError on failure. */
export function unwrap<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw toAppError(result.error);
  // `data` can be null for a successful single-row select with no match.
  return result.data as T;
}

/** Map an unexpected error to AppError. */
export function fail(error: unknown): never {
  throw toAppError(error);
}

/** Queue a mutation offline and return a synthetic optimistic record id. */
export async function queueOffline(input: EnqueueInput): Promise<string> {
  return enqueue(input);
}

/** Throw a consistent "offline" error when a read cannot be served. */
export function offlineRead(): never {
  throw new AppError('NET_001');
}

/** Generate a client-side UUID for idempotent inserts. */
export function newId(): string {
  return globalThis.crypto.randomUUID();
}
