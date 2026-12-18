/** One-shot GPS acquisition with loading/error state (design §6.1). */
import { useCallback, useState } from 'react';
import { getCurrentPosition } from '../services/geo';
import type { GeoPosition } from '../types/domain';

/** Returns a `getPosition` action plus the last fix and any AppError. */
export function useGeolocation(): {
  position: GeoPosition | null;
  loading: boolean;
  error: string | null;
  getPosition: () => Promise<GeoPosition | null>;
} {
  const [position, setPosition] = useState<GeoPosition | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getPosition = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fix = await getCurrentPosition();
      setPosition(fix);
      return fix;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not get your location.');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  return { position, loading, error, getPosition };
}
