/** Client Search — VIS-02. Search by name/code/phone or rank by proximity. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { searchCustomers } from '../../repositories/visitsRepo';
import { useGeolocation } from '../../hooks/useGeolocation';
import { PageHeader } from '../../components/PageHeader';
import { Input, Button } from '../../components';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { haversine } from '../../services/geo';
import type { CustomerRow } from '../../types/database';

/** Search UI with optional "near me" ranking using the device GPS fix. */
export function ClientSearch() {
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState('');
  const [submitted, setSubmitted] = useState('');
  const geo = useGeolocation();

  const query = useQuery({
    queryKey: ['customer-search', submitted, geo.position?.lat, geo.position?.lng],
    queryFn: () => searchCustomers(submitted, geo.position ?? undefined),
    enabled: submitted.length >= 1,
  });

  const rows: { customer: CustomerRow; distance: number | null }[] = (query.data ?? []).map((customer) => ({
    customer,
    distance: customer.geo_lat != null && customer.geo_lng != null && geo.position
      ? haversine(geo.position.lat, geo.position.lng, customer.geo_lat, customer.geo_lng)
      : null,
  }));

  return (
    <div>
      <PageHeader title="Find a client" subtitle="Search by name, code or phone — or use your location to rank nearby clients." />
      <form onSubmit={(event) => { event.preventDefault(); setSubmitted(keyword); }} className="flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1"><Input label="Search" placeholder="Name, code or phone" value={keyword} onChange={(event) => setKeyword(event.target.value)} /></div>
        <Button type="submit">Search</Button>
        <Button type="button" variant="secondary" onClick={() => void geo.getPosition()} loading={geo.loading}>Use my location</Button>
      </form>
      {geo.error && <p className="mt-2 text-sm text-warning">{geo.error} You can still search by name.</p>}

      <div className="mt-5">
        {submitted.length === 0 ? (
          <EmptyState title="Start typing" message="Enter at least one character to find clients in your territory." />
        ) : query.isLoading ? <LoadingState /> : rows.length === 0 ? (
          <EmptyState title="No clients found" message="Try a different name, code or phone number." />
        ) : (
          <ul className="space-y-2">
            {rows.map(({ customer, distance }) => (
              <li key={customer.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                <div>
                  <p className="font-semibold text-ink">{customer.name}</p>
                  <p className="text-sm text-muted">{customer.code} · {customer.address ?? 'No address'}</p>
                  {distance != null && <p className="mt-1 text-xs text-brand-700">{(distance / 1000).toFixed(2)} km away</p>}
                </div>
                <Button onClick={() => navigate(`/visits/${customer.id}`)}>Open visit</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
