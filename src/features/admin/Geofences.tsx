/** ADM-03 — Geo-Fence Master with the Leaflet + OSM pin picker. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listGeofences, saveGeofence } from '../../repositories/adminRepo';
import { useRole } from '../../hooks/useRole';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Select, GeoPinPicker, DataTable } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import { StatusPill } from '../../components/StatusPill';
import { DEFAULT_OFFICE_RADIUS_M } from '../../lib/constants';
import type { GeofenceType } from '../../types/database';

/** Create and edit circular geofences used by punch and visit validation. */
export function Geofences() {
  const pushToast = useAppStore((state) => state.pushToast);
  const { isReadOnly } = useRole();
  const queryClient = useQueryClient();
  const fences = useQuery({ queryKey: ['admin-geofences'], queryFn: listGeofences });
  const [name, setName] = useState('');
  const [type, setType] = useState<GeofenceType>('office');
  const [radius, setRadius] = useState(String(DEFAULT_OFFICE_RADIUS_M));
  const [pin, setPin] = useState({ lat: 0, lng: 0 });

  const save = async () => {
    // BUG-010: auditor role is read-only — never fire a write from a stale click.
    if (isReadOnly || !name.trim()) return;
    try {
      await saveGeofence({ name, type, centerLat: pin.lat, centerLng: pin.lng, radiusM: Number(radius) });
      pushToast('success', 'Geofence saved. Attendance validation uses the new boundary immediately.');
      setName('');
      await queryClient.invalidateQueries({ queryKey: ['admin-geofences'] });
    } catch (caught) {
      pushToast('danger', (caught as Error).message || 'Could not save geofence.');
    }
  };

  return (
    <div>
      <PageHeader title="Geo-Fence Master" subtitle="Circular boundaries in metres; office default 100 m, customer site 50 m." />
      {isReadOnly && <p className="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-muted">Read-only access: your role can view geofences but cannot create or edit them.</p>}
      <section className="grid gap-5 lg:grid-cols-2">
        {!isReadOnly && (<div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">Define a geofence</h2>
          <Input label="Name" value={name} onChange={(event) => setName(event.target.value)} />
          <Select label="Type" value={type} onChange={(event) => setType(event.target.value as GeofenceType)} options={[
            { value: 'office', label: 'Office' }, { value: 'plant', label: 'Plant' },
            { value: 'warehouse', label: 'Warehouse' }, { value: 'customer_site', label: 'Customer site' },
          ]} />
          <Input label="Radius (metres)" type="number" min={10} max={5000} value={radius} onChange={(event) => setRadius(event.target.value)} />
          <GeoPinPicker initialLat={pin.lat} initialLng={pin.lng} onPick={(lat, lng) => setPin({ lat, lng })} />
          <Button onClick={() => void save()}>Save geofence</Button>
        </div>)}

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">Configured geofences</h2>
          {fences.isLoading ? <LoadingState /> : (
            <DataTable rows={fences.data ?? []} getKey={(row) => row.id} columns={[
              { key: 'name', header: 'Name' },
              { key: 'type', header: 'Type' },
              { key: 'radius', header: 'Radius', render: (row) => `${row.radius_m} m` },
              { key: 'center', header: 'Centre', render: (row) => `${row.center_lat.toFixed(4)}, ${row.center_lng.toFixed(4)}` },
              { key: 'active', header: 'Status', render: (row) => <StatusPill status={row.is_active ? 'approved' : 'closed'} /> },
            ]} />
          )}
        </div>
      </section>
    </div>
  );
}
