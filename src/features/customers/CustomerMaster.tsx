/** Customer Master view — CUS-01/02/03. Read-only with click-to-action and geo-pin. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getContacts, geoPin, listMine } from '../../repositories/customersRepo';
import { useRole } from '../../hooks/useRole';
import { PageHeader } from '../../components/PageHeader';
import { Input, Button, StatusPill, GeoPinPicker } from '../../components';
import { LoadingState, EmptyState } from '../../components/LoadingState';
import { formatDate } from '../../lib/format';
import type { CustomerRow } from '../../types/database';

/** Customer directory with detail panel, contacts and admin geo-pin. */
export function CustomerMaster() {
  const navigate = useNavigate();
  const { isReadOnly } = useRole();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<CustomerRow | null>(null);
  const [pinMode, setPinMode] = useState(false);
  const [pin, setPin] = useState({ lat: 0, lng: 0 });

  const customers = useQuery({ queryKey: ['customers-mine'], queryFn: listMine });
  const contacts = useQuery({ queryKey: ['contacts', selected?.id], queryFn: () => getContacts(selected?.id ?? ''), enabled: Boolean(selected?.id) });

  const list = (customers.data ?? []).filter((row) => !keyword
    || row.name.toLowerCase().includes(keyword.toLowerCase())
    || row.code.toLowerCase().includes(keyword.toLowerCase()));

  const savePin = async () => {
    if (!selected) return;
    await geoPin(selected.id, pin.lat, pin.lng, 50);
    await queryClient.invalidateQueries({ queryKey: ['customers-mine'] });
    setPinMode(false);
  };

  return (
    <div>
      <PageHeader title="Customers" subtitle="Client master records in your territory"
        actions={!isReadOnly ? <Button onClick={() => navigate('/customers/register')}>Register new</Button> : undefined} />
      <Input label="Filter customers" placeholder="Search by name or code" value={keyword} onChange={(event) => setKeyword(event.target.value)} />

      {customers.isLoading ? <LoadingState /> : list.length === 0 ? (
        <div className="mt-5"><EmptyState title="No customers found" message="Try a different filter, or register a new prospect." /></div>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <ul className="space-y-2">
            {list.map((row) => (
              <li key={row.id}>
                <button type="button" onClick={() => { setSelected(row); setPin({ lat: row.geo_lat ?? 0, lng: row.geo_lng ?? 0 }); }}
                  className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm
                    ${selected?.id === row.id ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white'}`}>
                  <span><strong className="text-ink">{row.name}</strong><br /><span className="text-muted">{row.code} · {row.category ?? 'No category'}</span></span>
                  <StatusPill status={row.status} />
                </button>
              </li>
            ))}
          </ul>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            {!selected ? <p className="text-sm text-muted">Select a customer to view details.</p> : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div><h2 className="text-lg font-bold text-ink">{selected.name}</h2><p className="text-sm text-muted">{selected.code}</p></div>
                  <Button variant="secondary" onClick={() => navigate(`/visits/${selected.id}`)}>Record visit</Button>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="text-muted">Address</dt><dd className="text-ink">{selected.address ?? '—'}</dd></div>
                  <div><dt className="text-muted">Category</dt><dd className="text-ink">{selected.category ?? '—'}</dd></div>
                  <div><dt className="text-muted">Tax ID</dt><dd className="text-ink">{selected.tax_id ?? '—'}</dd></div>
                  <div><dt className="text-muted">Credit terms</dt><dd className="text-ink">{selected.credit_terms ?? '—'}</dd></div>
                  <div><dt className="text-muted">Geo-pin</dt><dd className="text-ink">{selected.geo_lat != null ? `${selected.geo_lat.toFixed(5)}, ${selected.geo_lng?.toFixed(5)}` : 'Not pinned'}</dd></div>
                  <div><dt className="text-muted">Status</dt><dd><StatusPill status={selected.status} /></dd></div>
                </dl>

                {!isReadOnly && (
                  <div className="mt-4">
                    {pinMode ? (
                      <div className="space-y-3">
                        <GeoPinPicker initialLat={pin.lat} initialLng={pin.lng} onPick={(lat, lng) => setPin({ lat, lng })} />
                        <div className="flex gap-2"><Button onClick={() => void savePin()}>Save pin</Button><Button variant="secondary" onClick={() => setPinMode(false)}>Cancel</Button></div>
                      </div>
                    ) : <Button variant="secondary" onClick={() => setPinMode(true)}>Set / move geo-pin</Button>}
                  </div>
                )}

                <h3 className="mt-5 font-bold text-ink">Contacts</h3>
                {(contacts.data ?? []).length === 0 ? <p className="mt-1 text-sm text-muted">No contacts on file.</p> : (
                  <ul className="mt-2 space-y-2 text-sm">
                    {contacts.data?.map((contact) => (
                      <li key={contact.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3">
                        <span>{contact.name} {contact.is_primary && <StatusPill status="done" label="Primary" />}<br /><span className="text-muted">{contact.designation ?? ''}</span></span>
                        <span className="flex gap-2">
                          {contact.mobile && <a className="min-h-tap rounded-lg bg-brand-600 px-3 py-2 text-white" href={`tel:${contact.mobile}`}>Call</a>}
                          {contact.mobile && <a className="min-h-tap rounded-lg bg-green-700 px-3 py-2 text-white" href={`https://wa.me/${contact.mobile.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a>}
                          {contact.email && <a className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" href={`mailto:${contact.email}`}>Email</a>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <Button variant="secondary" className="mt-3" onClick={() => navigate('/customers/history')}>View visit history</Button>
              </>
            )}
          </section>
        </div>
      )}
      <p className="mt-4 text-xs text-muted">Last sync of customer master: {formatDate(customers.dataUpdatedAt ? new Date(customers.dataUpdatedAt).toISOString().slice(0, 10) : null)}</p>
    </div>
  );
}
