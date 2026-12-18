/**
 * IndexedDB via Dexie — the "waterproof notepad" (design §5.2).
 *
 * Object stores:
 *  - outbox : pending business mutations, ordered by monotonic `sequence`.
 *  - cache  : the downloaded day pack (shift, beat, customers, picklists...).
 *  - meta   : device_uid, sync watermark, consent flags (NO auth tokens).
 *  - blobs  : evidence photos/documents awaiting upload.
 *
 * SECURITY: no passwords, service-role keys or auth tokens are ever written
 * here. Session tokens stay inside supabase-js's own storage.
 */
import Dexie, { type Table } from 'dexie';
import type { OutboxItem, CachedDayPack } from '../types/domain';
import { LOCAL_DB_NAME, LOCAL_DB_VERSION } from '../lib/constants';

/** A generic key/value meta record. */
export interface MetaRecord {
  key: string;
  value: unknown;
}

/** A stored evidence blob awaiting upload. */
export interface BlobRecord {
  clientId: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  createdAt: string;
}

/** Typed Dexie database for the offline engine. */
export class CrmLocalDb extends Dexie {
  outbox!: Table<OutboxItem, string>;
  cache!: Table<CachedDayPack, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  blobs!: Table<BlobRecord, string>;

  constructor() {
    super(LOCAL_DB_NAME);
    this.version(LOCAL_DB_VERSION).stores({
      // `clientId` is the primary key; `sequence` drives ordered drain.
      outbox: 'clientId, sequence, status, entity, createdAt',
      cache: 'key, employeeId, date',
      meta: 'key',
      blobs: 'clientId, createdAt',
    });
  }
}

/** Singleton local database. */
export const localDb = new CrmLocalDb();

/** Get/set a meta value (device uid, last sync cursor, consent flags). */
export async function getMeta<T>(key: string): Promise<T | null> {
  const row = await localDb.meta.get(key);
  return row ? (row.value as T) : null;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await supabaseMetaPut(key, value);
}

async function supabaseMetaPut(key: string, value: unknown): Promise<void> {
  await supabaseMetaTable().put({ key, value });
}

function supabaseMetaTable() {
  return localDb.meta;
}

/** Store or replace a cached day-pack entry. */
export async function putCachedDayPack(pack: CachedDayPack): Promise<void> {
  await localDb.cache.put(pack);
}

/** Read a cached day pack by key. */
export function getCachedDayPack(key: string): Promise<CachedDayPack | undefined> {
  return localDb.cache.get(key);
}

/** Store an evidence blob for deferred upload. */
export async function putBlob(clientId: string, blob: Blob, fileName?: string): Promise<void> {
  // Storage contract from the DB worker: object name = '<uuid>.<ext>', path = '<uid>/<name>'.
  const safeName = fileName && /^[a-zA-Z0-9._-]+$/.test(fileName)
    ? fileName
    : `${clientId}.bin`;
  await localDb.blobs.put({ clientId, blob, fileName: safeName, mimeType: blob.type, createdAt: new Date().toISOString() });
}

/** Retrieve a queued blob record (blob + generated filename) by its client id. */
export function getBlobRecord(clientId: string): Promise<BlobRecord | undefined> {
  return localDb.blobs.get(clientId);
}

/** Count of pending outbox rows — shown on the OfflineBanner and Sync Status. */
export function pendingCount(): Promise<number> {
  return localDb.outbox.where('status').anyOf('pending', 'failed', 'conflict').count();
}
