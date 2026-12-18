/**
 * Admin-only map pin picker using Leaflet + OpenStreetMap tiles (design §1.2).
 * No paid map key. OSM tile usage policy must be respected in production.
 * Uses a divIcon to avoid the classic bundler "marker icon not found" issue.
 */
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface GeoPinPickerProps {
  initialLat?: number;
  initialLng?: number;
  onPick: (lat: number, lng: number) => void;
}

/** Click-to-place map marker; reports lat/lng to the parent form. */
export function GeoPinPicker({ initialLat = 0, initialLng = 0, onPick }: GeoPinPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onPickRef = useRef(onPick);
  const [position, setPosition] = useState({ lat: initialLat, lng: initialLng });

  onPickRef.current = onPick;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { center: [initialLat, initialLng], zoom: initialLat === 0 ? 2 : 15 });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const icon = L.divIcon({
      className: 'crm-map-pin',
      html: '<div style="width:24px;height:24px;border-radius:50%;background:#1d4ed8;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4)"></div>',
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
    markerRef.current = L.marker([initialLat, initialLng], { icon }).addTo(map);

    map.on('click', (event: L.LeafletMouseEvent) => {
      const next = { lat: event.latlng.lat, lng: event.latlng.lng };
      setPosition(next);
      markerRef.current?.setLatLng([next.lat, next.lng]);
      onPickRef.current(next.lat, next.lng);
    });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
    // Initial coordinates are intentionally read once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <div ref={containerRef} style={{ height: 280 }} className="rounded-xl border border-slate-300" aria-label="Customer location map" />
      <p className="mt-2 text-sm text-muted">
        Selected: {position.lat.toFixed(6)}, {position.lng.toFixed(6)} — click the map to move the pin.
      </p>
    </div>
  );
}
