/** Sync repository facade (INT-06, ATT-13, design §8.2). */
import { enqueue, drainOutbox, retryFailed, syncStatus, clearOutbox, type EnqueueInput } from '../sync/engine';
import type { SyncStatusSnapshot } from '../types/domain';

/** Queue a business operation for ordered sync. */
export function enqueueOp(input: EnqueueInput): Promise<string> {
  return enqueue(input);
}

/** Drain the outbox now (called on reconnect / resume / manual Retry). */
export function drain(): Promise<void> {
  return drainOutbox();
}

/** Current sync status. */
export function status(): Promise<SyncStatusSnapshot> {
  return syncStatus();
}

/** Retry failed/conflict rows. */
export function retry(): Promise<void> {
  return retryFailed();
}

/** Clear all queued work — only on explicit sign-out on a shared device. */
export function clear(): Promise<void> {
  return clearOutbox();
}
