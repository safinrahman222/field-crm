/**
 * Client Visit Screen — VIS-03/04/05/06/08/09/10, TSK-04.
 * States: check-in → in-visit → check-out. Evidence is queued offline.
 * Check-out includes purpose/outcome/next action so the DB trigger creates
 * exactly one follow-up task.
 */
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import { useGeolocation } from '../../hooks/useGeolocation';
import { useAppStore } from '../../store/useAppStore';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Select, Textarea, EvidenceUploader, GeofenceStatus, StatusPill } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import { ErrorMessage } from '../../components/ErrorMessage';
import { get, getContacts } from '../../repositories/customersRepo';
import { evidenceUrl } from '../../repositories/visitsRepo';
import { checkIn, checkOut, getOpenVisit, listEvidence as listVisitEvidence, saveEvidence } from '../../repositories/visitsRepo';
import { listPicklists } from '../../repositories/adminRepo';
import { useBeat } from '../../hooks/useBeat';
import { validateCustomerPin, integritySignals, deviceTzOffsetMinutes, haversine } from '../../services/geo';
import { AppError } from '../../lib/errors';
import { formatDateTime, todayLocal } from '../../lib/format';
import type { GeofenceDecision, GeoPosition } from '../../types/domain';
import type { VisitRow, PicklistRow } from '../../types/database';

/** Full visit lifecycle for one client. */
export function VisitScreen() {
  const { customerId = '' } = useParams();
  const navigate = useNavigate();
  const { session } = useAuth();
  const geo = useGeolocation();
  const pushToast = useAppStore((state) => state.pushToast);
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<GeofenceDecision | null>(null);
  const [visit, setVisit] = useState<VisitRow | null>(null);
  const [purpose, setPurpose] = useState('');
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [orderValue, setOrderValue] = useState('');
  const [nextAction, setNextAction] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const customer = useQuery({ queryKey: ['customer', customerId], queryFn: () => get(customerId) });
  const contacts = useQuery({ queryKey: ['contacts', customerId], queryFn: () => getContacts(customerId) });
  const picklists = useQuery({ queryKey: ['picklists'], queryFn: listPicklists });
  const evidence = useQuery({ queryKey: ['visit-evidence', visit?.id], queryFn: () => listVisitEvidence(visit?.id ?? ''), enabled: Boolean(visit?.id) });
  const beat = useBeat(session?.id, todayLocal());

  useEffect(() => {
    if (!customerId || !session?.id) return;
    void getOpenVisit(customerId).then(setVisit).catch(() => undefined);
  }, [customerId, session?.id]);

  /** Acquire GPS and validate against the customer's geo-pin. */
  const capture = async () => {
    setError(null);
    const position: GeoPosition | null = await geo.getPosition();
    if (!position) return;
    const record = customer.data;
    const pin = record?.geo_lat != null && record.geo_lng != null
      ? { lat: record.geo_lat, lng: record.geo_lng, radiusM: record.validation_radius_m ?? 50 }
      : null;
    const result = validateCustomerPin(position, pin);
    setDecision(result);
    if (result.result === 'outside' || result.result === 'weak_accuracy') {
      pushToast('warning', 'Outside the client radius or weak GPS — the visit is still recorded and flagged for review.');
    }
  };

  /** Start a visit session. */
  const doCheckIn = async () => {
    setError(null);
    if (!geo.position || !decision) { await capture(); return; }
    setBusy(true);
    try {
      const beatEntry = beat.data?.entries.find((entry) => entry.customer_id === customerId) ?? null;
      const created = await checkIn({
        employeeId: session?.id ?? '',
        customerId,
        beatEntryId: beatEntry?.id ?? null,
        position: geo.position,
        distanceM: decision.distanceM,
        originalDeviceTs: new Date().toISOString(),
        deviceTzOffset: deviceTzOffsetMinutes(),
        integritySignals: integritySignals(geo.position.accuracy),
      });
      setVisit(created);
      pushToast('success', 'Checked in. Record purpose, evidence and outcome, then check out.');
    } catch (caught) {
      setError(new AppError('VAL_001', { message: (caught as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  /** Queue one visit_evidence row per file already stored in IndexedDB. */
  const queueEvidence = async (refs: { clientId: string; name: string; size: number }[]) => {
    if (!visit || refs.length === 0) return;
    for (const ref of refs) {
      await saveEvidence({
        visitId: visit.id,
        blobRef: ref.clientId, // blob lives in Dexie; sync engine uploads it uid-first
        caption: ref.name,
        evidenceType: /\.pdf$/i.test(ref.name) ? 'pdf' : 'image',
        capturedDeviceTs: new Date().toISOString(),
      });
    }
    pushToast('info', `${refs.length} file(s) queued for this visit.`);
  };

  /** Close the visit with purpose/outcome/next action (fires TSK-04 trigger). */
  const doCheckOut = async () => {
    if (!visit) return;
    setError(null);
    if (!outcome) {
      setError(new AppError('VAL_001', { message: 'Select an outcome before checking out.' }));
      return;
    }
    setBusy(true);
    try {
      const list = picklists.data ?? [];
      const label = (code: string) => list.find((item) => item.value_code === code)?.label ?? code;
      await checkOut({
        visitId: visit.id,
        purposeCode: purpose || null,
        purposeLabelSnapshot: purpose ? label(purpose) : null,
        notes,
        outcomeCode: outcome,
        outcomeLabelSnapshot: label(outcome),
        orderValue: orderValue ? Number(orderValue) : null,
        currencyCode: customer.data?.code ? 'USD' : 'USD',
        remarks: '',
        nextAction: nextAction || null,
        nextActionOwnerId: nextAction ? (session?.id ?? null) : null,
        nextActionDueDate: dueDate || null,
        originalDeviceTs: new Date().toISOString(),
        deviceTzOffset: deviceTzOffsetMinutes(),
      });
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
      pushToast(nextAction ? 'success' : 'info', nextAction ? 'Visit closed and follow-up task created.' : 'Visit closed with no follow-up.');
      navigate('/tasks');
    } catch (caught) {
      setError(caught instanceof AppError ? caught : new AppError('VAL_001', { message: (caught as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  if (customer.isLoading) return <LoadingState />;

  const purposeOptions = (picklists.data ?? []).filter((row) => row.list_name === 'visit_purpose');
  const outcomeOptions = (picklists.data ?? []).filter((row) => row.list_name === 'visit_outcome');
  const toOptions = (rows: PicklistRow[]) => rows.map((row) => ({ value: row.value_code, label: row.label }));

  return (
    <div>
      <PageHeader title={customer.data?.name ?? 'Client visit'}
        subtitle={customer.data?.address ?? 'Visit check-in and evidence'}
        back={() => navigate(-1)}
        actions={<StatusPill status={visit ? 'in_progress' : 'pending'} label={visit ? 'Visit in progress' : 'Not checked in'} />} />

      <ErrorMessage error={error} />

      {!visit ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 text-center">
          <GeofenceStatus position={geo.position} decision={decision} tzOffset={deviceTzOffsetMinutes()} />
          {geo.error && <p className="mt-3 text-sm text-warning">{geo.error}</p>}
          <Button className="mt-4 px-8 py-4 text-lg" loading={busy || geo.loading}
            onClick={() => void (geo.position && decision ? doCheckIn() : capture())}>
            {geo.loading ? 'Getting GPS…' : !decision ? 'Get GPS & verify location' : 'Check in'}
          </Button>
          <p className="mt-2 text-xs text-muted">Distance from the client's geo-pin is validated (VIS-05). Outside visits are recorded and flagged, never blocked.</p>
        </section>
      ) : (
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold text-ink">Visit details</h2>
            <p className="mt-1 text-sm text-muted">Checked in at {formatDateTime(visit.check_in_device_ts)}</p>
            {decision?.distanceM != null && <p className="mt-1 text-xs text-muted">{(decision.distanceM).toFixed(0)} m from pin · {decision.result}</p>}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Select label="Purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)} options={toOptions(purposeOptions)} />
              <Select label="Outcome" value={outcome} onChange={(event) => setOutcome(event.target.value)} options={toOptions(outcomeOptions)} />
              <Input label="Order value (optional)" type="number" min="0" step="0.01" value={orderValue} onChange={(event) => setOrderValue(event.target.value)} />
              <Input label="Next action (optional)" value={nextAction} onChange={(event) => setNextAction(event.target.value)} maxLength={500} />
              <Input label="Follow-up due date" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
            </div>
            <div className="mt-4"><Textarea label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={4000} /></div>
          </section>

          <EvidenceUploader onFilesQueued={(refs) => void queueEvidence(refs)} />

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold text-ink">Contacts</h2>
            {(contacts.data ?? []).length === 0 ? <p className="mt-2 text-sm text-muted">No contacts on file.</p> : (
              <ul className="mt-2 space-y-2 text-sm">
                {contacts.data?.map((contact) => (
                  <li key={contact.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3">
                    <span>{contact.name} {contact.designation && <span className="text-muted">· {contact.designation}</span>}</span>
                    <span className="flex gap-2">
                      {contact.mobile && <a className="min-h-tap rounded-lg bg-brand-600 px-3 py-2 text-white" href={`tel:${contact.mobile}`}>Call</a>}
                      {contact.mobile && <a className="min-h-tap rounded-lg bg-green-700 px-3 py-2 text-white" href={`https://wa.me/${contact.mobile.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a>}
                      {contact.email && <a className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" href={`mailto:${contact.email}`}>Email</a>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {(evidence.data ?? []).length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="font-bold text-ink">Attached evidence</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {evidence.data?.map((row) => <EvidenceThumb key={row.id} path={row.storage_path} caption={row.caption} />)}
              </ul>
            </section>
          )}

          <Button fullWidth className="py-4 text-lg" loading={busy} onClick={() => void doCheckOut()}>Check out of visit</Button>
        </div>
      )}
    </div>
  );
}

/** Load a signed URL for private evidence and render an image thumbnail. */
function EvidenceThumb({ path, caption }: { path: string; caption: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { void evidenceUrl(path).then(setUrl); }, [path]);
  return (
    <li className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
      <span>{caption ?? 'Evidence'}</span>
      {url && /\.(png|jpe?g|webp)$/i.test(path)
        ? <img src={url} alt={caption ?? 'Visit evidence'} className="h-16 w-16 rounded-lg object-cover" />
        : <span className="text-xs text-muted">Document</span>}
    </li>
  );
}

// Haversine is used by the proximity ranking on the beat screen; keep the
// import explicit here for visit distance display in a future map view.
void haversine;
