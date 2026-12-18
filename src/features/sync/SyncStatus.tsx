/** Offline / Sync Status — ATT-13 / INT-06. Pending count, last sync, failed items. */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSync } from '../../hooks/useSync';
import { localDb } from '../../sync/localDb';
import { getMeta } from '../../sync/localDb';
import { PageHeader } from '../../components/PageHeader';
import { Button, StatusPill } from '../../components';
import { formatDateTime } from '../../lib/format';

/** User-visible sync state with failed/conflict rows and retry actions. */
export function SyncStatusScreen() {
  const sync = useSync();
  const [conflicts, setConflicts] = useState<unknown[]>([]);
  const rows = useQuery({ queryKey: ['outbox-snapshot'], queryFn: () => localDb.outbox.orderBy('sequence').toArray() });

  useEffect(() => { void getMeta<unknown[]>('conflictLog').then((value) => setConflicts(value ?? [])); }, [sync.pending, sync.conflicts]);

  return (
    <div>
      <PageHeader title="Sync Status" subtitle="Your offline work is kept on this device until it is safely uploaded." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Connectivity', value: sync.online ? 'Online' : 'Offline' },
          { label: 'Pending items', value: sync.pending },
          { label: 'Conflicts', value: sync.conflicts },
          { label: 'Failed items', value: sync.failed },
        ].map((tile) => (
          <div key={tile.label} className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase text-muted">{tile.label}</p>
            <p className="mt-2 text-2xl font-bold text-brand-700">{tile.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <StatusPill status={sync.online ? 'synced' : 'pending'} label={sync.online ? 'Connected' : 'Working offline'} />
        <span className="text-sm text-muted">Last successful sync: {formatDateTime(sync.lastSyncAt)}</span>
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" onClick={() => void sync.drain()} loading={sync.syncing}>Sync now</Button>
          {(sync.failed > 0 || sync.conflicts > 0) && <Button onClick={() => void sync.retry()}>Retry failed</Button>}
        </div>
      </div>
      {sync.lastError && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-danger">{sync.lastError}</p>}

      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold text-ink">Queued items (in sync order)</h2>
        {(rows.data ?? []).length === 0 ? <p className="mt-2 text-sm text-muted">Nothing queued — everything is synced.</p> : (
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {rows.data?.map((row) => (
              <li key={row.clientId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>#{row.sequence} · {row.entity} · saved {formatDateTime(row.originalDeviceTs)}</span>
                <span className="flex items-center gap-2"><StatusPill status={row.status === 'syncing' ? 'pending' : row.status} />{row.retryCount > 0 && <span className="text-xs text-muted">{row.retryCount} retries</span>}</span>
                {row.lastError && <p className="w-full text-xs text-danger">{row.lastError}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {conflicts.length > 0 && (
        <section className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="font-bold text-warning">Conflict log (server decision kept)</h2>
          <pre className="mt-2 overflow-auto text-xs">{JSON.stringify(conflicts.slice(-5), null, 2)}</pre>
        </section>
      )}
    </div>
  );
}
