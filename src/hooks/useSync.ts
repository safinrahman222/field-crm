/** Reactive sync status for the banner and Sync Status screen (ATT-13, INT-06). */
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { localDb } from '../sync/localDb';
import { subscribeSync, syncStatus, drainOutbox, retryFailed } from '../sync/engine';
import type { SyncStatusSnapshot } from '../types/domain';

/** Returns live sync counts plus explicit drain/retry actions. */
export function useSync(): SyncStatusSnapshot & { drain: () => Promise<void>; retry: () => Promise<void> } {
  const [snapshot, setSnapshot] = useState<SyncStatusSnapshot>({
    online: navigator.onLine, pending: 0, conflicts: 0, failed: 0,
    syncing: false, lastSyncAt: null, lastError: null,
  });

  // Dexie liveQuery re-runs whenever the outbox table changes.
  useLiveQuery(() => localDb.outbox.toArray());

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const next = await syncStatus();
      if (active) setSnapshot(next);
    };
    void refresh();
    const unsubscribe = subscribeSync(() => { void refresh(); });
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
    };
  }, []);

  return {
    ...snapshot,
    drain: drainOutbox,
    retry: retryFailed,
  };
}
