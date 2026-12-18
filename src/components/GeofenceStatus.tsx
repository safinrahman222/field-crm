/** GPS accuracy + geofence decision indicator used on punch and visit screens. */
import type { GeofenceDecision, GeoPosition } from '../types/domain';
import { formatUtcOffset } from '../lib/format';

interface GeofenceStatusProps {
  position: GeoPosition | null;
  decision: GeofenceDecision | null;
  tzOffset?: number;
}

/** Show the current accuracy class, distance and geofence result with icons. */
export function GeofenceStatus({ position, decision, tzOffset }: GeofenceStatusProps) {
  if (!position) {
    return <p className="rounded-xl bg-slate-100 p-3 text-sm text-muted">Waiting for GPS fix…</p>;
  }
  const tone = decision?.result === 'inside'
    ? 'bg-green-100 text-success'
    : decision?.result === 'outside' ? 'bg-red-100 text-danger' : 'bg-amber-100 text-warning';
  const icon = decision?.result === 'inside' ? '✓' : decision?.result === 'outside' ? '⚠' : '◷';

  return (
    <div className={`rounded-xl p-3 text-sm ${tone}`} role="status">
      <p className="font-semibold">
        <span aria-hidden="true">{icon}</span>{' '}
        GPS accuracy: {position.accuracy.toFixed(0)} m
        {decision?.classification === 'weak' && ' (weak — will be flagged for review)'}
        {decision?.classification === 'unusable' && ' (unusable — use exception path)'}
      </p>
      {decision?.distanceM != null && <p>Distance from centre: {decision.distanceM.toFixed(0)} m</p>}
      {decision?.result && <p>Result: {decision.result.replace(/_/g, ' ')}</p>}
      {tzOffset != null && <p>Original device time zone: {formatUtcOffset(tzOffset)}</p>}
    </div>
  );
}
