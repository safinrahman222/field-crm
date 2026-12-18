/** Persistent offline / pending-sync banner (ATT-13 AC1, INT-06). */
import { useSync } from '../hooks/useSync';
import { Button } from './Button';

/** Shows connectivity + pending count, with a manual Retry action. */
export function OfflineBanner() {
  const { online, pending, conflicts, failed, syncing, retry } = useSync();

  if (online && pending === 0 && conflicts === 0 && failed === 0) return null;

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm font-medium
        ${online ? 'bg-amber-100 text-warning' : 'bg-slate-800 text-white'}`}
    >
      <span>
        {!online
          ? `Offline — ${pending} item${pending === 1 ? '' : 's'} saved on this device. They will sync automatically.`
          : syncing
            ? 'Syncing your saved work…'
            : `${pending} item${pending === 1 ? '' : 's'} waiting to sync${conflicts + failed > 0 ? ` · ${conflicts + failed} need attention` : ''}.`}
      </span>
      {online && (conflicts > 0 || failed > 0) && (
        <Button variant="secondary" onClick={() => void retry()} className="!min-h-tap !py-1 !text-xs">
          Retry now
        </Button>
      )}
    </div>
  );
}
