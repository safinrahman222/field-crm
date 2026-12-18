/** Reactive online/offline state with automatic outbox drain on reconnect. */
import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import { drainOutbox } from '../sync/engine';

/** Keep the global online flag in sync and drain queued work when back online. */
export function useOnline(): boolean {
  const online = useAppStore((state) => state.online);
  const setOnline = useAppStore((state) => state.setOnline);

  useEffect(() => {
    const goOnline = () => { setOnline(true); void drainOutbox(); };
    const goOffline = () => setOnline(false);
    setOnline(navigator.onLine);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [setOnline]);

  return online;
}
