/**
 * Offline sync engine (design §5.3–5.6, ATT-13, INT-06).
 *
 * Guarantees:
 *  - Outbox rows are written BEFORE any network call; the UI never waits.
 *  - `sequence` is monotonic, so punch-in drains before punch-out.
 *  - `clientId` doubles as the idempotency key; a 23505 duplicate is SUCCESS.
 *  - Original `device_ts` / `device_tz_offset` are sent unchanged; the server
 *    adds `server_ts`. Offline timestamps are never overwritten.
 *  - Web Locks give single-flight drain across open tabs.
 *  - Terminal 4xx -> conflict surfaced to UI; network/5xx -> retry w/ backoff.
 */
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';
import { localDb, getMeta, setMeta, getBlobRecord } from './localDb';
import { SYNC_LOCK_NAME, SYNC_BACKOFF_MS, SYNC_MAX_ATTEMPTS } from '../lib/constants';
import { AppError, toAppError } from '../lib/errors';
import type { OutboxItem, SyncStatusSnapshot } from '../types/domain';

// Web Crypto's randomUUID is available in all modern secure contexts (HTTPS /
// localhost), which the PWA requires anyway for geolocation.
const uuid = (): string => globalThis.crypto.randomUUID();

export interface EnqueueInput {
  entity: string;
  operation: 'insert' | 'update';
  payload: Record<string, unknown>;
  tableName?: string;
  originalDeviceTs?: string;
  deviceTzOffset?: number;
  blobRefs?: string[];
}

type SyncListener = () => void;
const listeners = new Set<SyncListener>();
let lastSyncAt: string | null = null;
let lastError: string | null = null;
let draining = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
// Fallback single-flight flag for browsers without the Web Locks API.
let localLockHeld = false;

/** Subscribe to sync-state changes (UI refreshes its counts on each event). */
export function subscribeSync(listener: SyncListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Allocate the next monotonic sequence number, stored in `meta` so it survives
 * an app restart. This ordering is what keeps in/out punch pairs consistent.
 */
async function nextSequence(): Promise<number> {
  const current = await getMeta<number>('outbox.sequence');
  const next = (current ?? 0) + 1;
  await setMeta('outbox.sequence', next);
  return next;
}

/**
 * Add one operation to the durable outbox. Returns the generated clientId,
 * which is also the idempotency key used during drain.
 */
export async function enqueue(input: EnqueueInput): Promise<string> {
  const clientId = uuid();
  const item: OutboxItem = {
    clientId,
    entity: input.entity,
    operation: input.operation,
    tableName: input.tableName ?? input.entity,
    payload: { ...input.payload, id: input.payload.id ?? clientId },
    originalDeviceTs: input.originalDeviceTs ?? new Date().toISOString(),
    deviceTzOffset: input.deviceTzOffset ?? -new Date().getTimezoneOffset(),
    sequence: await nextSequence(),
    status: 'pending',
    retryCount: 0,
    lastError: null,
    errorCode: null,
    blobRefs: input.blobRefs ?? [],
    createdAt: new Date().toISOString(),
  };
  await localDb.outbox.put(item);
  notify();
  // Try immediately when online; the call is safe to fire-and-forget.
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    void drainOutbox();
  }
  return clientId;
}

/**
 * Upload a queued evidence blob to the PRIVATE `evidence` bucket.
 * Storage RLS contract (migration 0015): the object path MUST be
 * '<auth.uid()>/<generated-uuid-filename>'. The exact returned path string is
 * what gets stored in visit_evidence.storage_path — no org_id prefix, no public URL.
 */
export async function uploadBlob(clientId: string): Promise<string> {
  const record = await getBlobRecord(clientId);
  if (!record) return `${clientId}.bin`; // nothing to upload; caller keeps the reference
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) throw new AppError('AUTH_001');
  const path = `${userId}/${record.fileName}`;
  const { error } = await supabase.storage.from('evidence').upload(path, record.blob, {
    contentType: record.mimeType || 'application/octet-stream',
    upsert: true,
  });
  if (error) throw error;
  await localDb.blobs.delete(clientId);
  return path;
}

/** Apply one outbox row to Supabase. Throws on failure. */
async function applyItem(item: OutboxItem): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new AppError('NET_001', { message: 'Supabase is not configured yet. The item stays queued.' });
  }

  const payload = { ...item.payload };
  // Upload evidence blobs first, then reference their storage paths.
  if (item.blobRefs.length > 0) {
    const paths: string[] = [];
    for (const ref of item.blobRefs) paths.push(await uploadBlob(ref));
    payload.storage_path = paths[0];
    payload.photo_paths = paths;
  }

  const table = supabase.from(item.tableName);
  const { error } = item.operation === 'insert'
    ? await table.insert(payload)
    : await table.update(payload).eq('id', String(payload.id));
  if (error) throw error;
}

/** Handle a failed item: duplicate = success, 4xx = conflict, network = retry. */
async function handleFailure(item: OutboxItem, error: unknown): Promise<void> {
  const appError = toAppError(error, 'NET_001');

  // DB_002 (Postgres 23505) means the server ledger already accepted this key.
  if (appError.code === 'DB_002') {
    await localDb.outbox.delete(item.clientId);
    return;
  }

  const retryable = appError.retryable && item.retryCount < SYNC_MAX_ATTEMPTS - 1;
  if (retryable) {
    const nextRetry = item.retryCount + 1;
    await localDb.outbox.update(item.clientId, {
      retryCount: nextRetry,
      status: 'pending',
      lastError: appError.message,
      errorCode: appError.code,
    });
    lastError = appError.message;
    scheduleRetry(SYNC_BACKOFF_MS[Math.min(nextRetry - 1, SYNC_BACKOFF_MS.length - 1)]);
  } else {
    await localDb.outbox.update(item.clientId, {
      status: appError.retryable ? 'failed' : 'conflict',
      lastError: appError.message,
      errorCode: appError.code,
    });
    lastError = appError.message;
    // Terminal conflicts are logged in the app-level conflict log.
    await logConflict(item, appError);
  }
}

/** Append a deterministic conflict record (server decision wins, §5.5). */
export async function logConflict(item: OutboxItem, error: AppError): Promise<void> {
  await setMeta('conflictLog', [
    ...(await getMeta<unknown[]>('conflictLog') ?? []),
    {
      clientId: item.clientId,
      entity: item.entity,
      code: error.code,
      message: error.message,
      payload: item.payload,
      at: new Date().toISOString(),
    },
  ]);
}

/** Schedule a delayed re-drain with exponential backoff (§5.6). */
function scheduleRetry(delayMs: number): void {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void drainOutbox();
  }, delayMs);
}

/** Drain the outbox in sequence order. Single-flight via Web Locks. */
export async function drainOutbox(): Promise<void> {
  if (draining) return;
  const run = async (): Promise<void> => {
    draining = true;
    notify();
    try {
      const pending = await localDb.outbox.orderBy('sequence').filter(
        (row) => row.status === 'pending',
      ).toArray();

      for (const item of pending) {
        // Mark in-flight so a concurrent UI read does not double-submit.
        await localDb.outbox.update(item.clientId, { status: 'syncing' });
        try {
          await applyItem(item);
          await localDb.outbox.delete(item.clientId);
          lastError = null;
        } catch (error) {
          await handleFailure(item, error);
          // Terminal/concurrent conflicts stop this drain; user must act.
          const updated = await localDb.outbox.get(item.clientId);
          if (updated && (updated.status === 'conflict' || updated.status === 'failed')) {
            break;
          }
        }
      }

      // Advance the sync watermark only after a clean drain.
      const remaining = await localDb.outbox.where('status').anyOf('pending', 'syncing').count();
      if (remaining === 0) {
        lastSyncAt = new Date().toISOString();
        await setMeta('lastSyncAt', lastSyncAt);
      }
    } finally {
      draining = false;
      notify();
    }
  };

  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks) {
    await navigator.locks.request(SYNC_LOCK_NAME, run);
  } else if (!localLockHeld) {
    localLockHeld = true;
    try { await run(); } finally { localLockHeld = false; }
  }
}

/** Retry failed/conflict rows after the user fixes the underlying issue. */
export async function retryFailed(): Promise<void> {
  await localDb.outbox.where('status').anyOf('failed', 'conflict').modify({
    status: 'pending', retryCount: 0, lastError: null, errorCode: null,
  });
  notify();
  await drainOutbox();
}

/** Current sync status for the UI. */
export async function syncStatus(): Promise<SyncStatusSnapshot> {
  const [pending, conflicts, failed, storedLastSync] = await Promise.all([
    localDb.outbox.where('status').equals('pending').count(),
    localDb.outbox.where('status').equals('conflict').count(),
    localDb.outbox.where('status').equals('failed').count(),
    getMeta<string>('lastSyncAt'),
  ]);
  return {
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    pending, conflicts, failed, syncing: draining,
    lastSyncAt: lastSyncAt ?? storedLastSync ?? null,
    lastError,
  };
}

/** Remove every outbox row — used only on explicit sign-out on a shared device. */
export async function clearOutbox(): Promise<void> {
  await localDb.outbox.clear();
  await localDb.blobs.clear();
  notify();
}

/** Named facade matching the design's `syncEngine.*` signatures. */
export const syncEngine = {
  enqueue,
  drain: drainOutbox,
  status: syncStatus,
  retry: retryFailed,
  logConflict,
  clear: clearOutbox,
};
