/** New Customer / prospect registration — CUS-06. Geo-pin + contact + photo, sent for approval. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { registerNew } from '../../repositories/customersRepo';
import { useGeolocation } from '../../hooks/useGeolocation';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Textarea, EvidenceUploader, GeoPinPicker, GeofenceStatus } from '../../components';
import { ErrorMessage } from '../../components/ErrorMessage';
import { AppError } from '../../lib/errors';
import { DEFAULT_CUSTOMER_RADIUS_M } from '../../lib/constants';
import type { GeoPosition } from '../../types/domain';

/** Field registration form with mandatory geo-pin and contact (CUS-06 AC2). */
export function CustomerRegistration() {
  const navigate = useNavigate();
  const geo = useGeolocation();
  const pushToast = useAppStore((state) => state.pushToast);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [address, setAddress] = useState('');
  const [pin, setPin] = useState<GeoPosition | null>(null);
  const [contactName, setContactName] = useState('');
  const [contactMobile, setContactMobile] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [requirement, setRequirement] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!pin) {
      setError(new AppError('VAL_001', { message: 'A GPS geo-pin is required before submitting.' }));
      return;
    }
    if (!contactName.trim()) {
      setError(new AppError('VAL_001', { message: 'A contact name is required before submitting.' }));
      return;
    }
    setBusy(true);
    try {
      await registerNew({
        name, category: category || undefined, address: address || undefined,
        geoLat: pin.lat, geoLng: pin.lng, validationRadiusM: DEFAULT_CUSTOMER_RADIUS_M,
        contactName, contactMobile: contactMobile || undefined, contactEmail: contactEmail || undefined,
        requirement: requirement || undefined,
      });
      pushToast('success', 'Prospect registered and sent for approval.');
      navigate('/customers');
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('VAL_001', { message: (caught as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Register a new customer" subtitle="Capture the site, a contact and the requirement — submitted for manager approval." back={() => navigate(-1)} />
      <form onSubmit={(event) => void submit(event)} className="space-y-5">
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">Business details</h2>
          <Input label="Customer name" required value={name} onChange={(event) => setName(event.target.value)} maxLength={200} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Category" value={category} onChange={(event) => setCategory(event.target.value)} />
            <Input label="Address" value={address} onChange={(event) => setAddress(event.target.value)} />
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">Geo-pin (required)</h2>
          <p className="mt-1 text-sm text-muted">Use your current GPS location or move the pin on the map.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button type="button" variant="secondary" onClick={() => void geo.getPosition().then((position) => position && setPin(position))} loading={geo.loading}>Use my GPS</Button>
            <GeofenceStatus position={pin} decision={null} />
          </div>
          <div className="mt-4">
            <GeoPinPicker initialLat={pin?.lat ?? 0} initialLng={pin?.lng ?? 0} onPick={(lat, lng) => setPin({ lat, lng, accuracy: 0 })} />
          </div>
          {geo.error && <p className="mt-2 text-sm text-warning">{geo.error}</p>}
        </section>

        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-ink">Primary contact (required)</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Contact name" required value={contactName} onChange={(event) => setContactName(event.target.value)} />
            <Input label="Mobile" value={contactMobile} onChange={(event) => setContactMobile(event.target.value)} />
            <Input label="Email" type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} />
          </div>
          <Textarea label="Requirement / notes" value={requirement} onChange={(event) => setRequirement(event.target.value)} />
          <EvidenceUploader onFilesQueued={() => undefined} maxFiles={5} />
        </section>

        <ErrorMessage error={error} />
        <Button type="submit" fullWidth loading={busy} className="py-4 text-lg">Submit for approval</Button>
      </form>
    </div>
  );
}
