/** My Profile / Digital ID Card — PRO-01, PRO-05. */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getMyProfile } from '../../repositories/profileRepo';
import { useAuth } from '../../hooks/useAuth';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components';
import { LoadingState } from '../../components/LoadingState';
import { formatDate } from '../../lib/format';

/** Digital employee card with photo, code, designation, department and manager. */
export function DigitalId() {
  const { session } = useAuth();
  const profile = useQuery({ queryKey: ['profile', session?.id], queryFn: getMyProfile, enabled: Boolean(session?.id) });

  if (profile.isLoading) return <LoadingState />;
  const data = profile.data;

  return (
    <div>
      <PageHeader title="My Profile / Digital ID" subtitle="Your employee master record, updated by HR."
        actions={<Link to="/profile/consent"><Button variant="secondary">Consent settings</Button></Link>} />
      <div className="mx-auto max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="bg-brand-600 p-6 text-white">
          <p className="text-sm opacity-90">Field Employee CRM</p>
          <p className="mt-1 text-2xl font-bold">Digital ID</p>
        </div>
        <div className="flex flex-wrap items-start gap-6 p-6">
          <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-4xl text-brand-700" aria-label="Profile photo">
            {session?.fullName?.charAt(0) ?? '?'}
          </div>
          <dl className="flex-1 space-y-3 text-sm">
            <div><dt className="text-muted">Full name</dt><dd className="font-semibold text-ink">{data?.full_name ?? session?.fullName ?? '—'}</dd></div>
            <div><dt className="text-muted">Employee code</dt><dd className="font-mono text-ink">{data?.employee_code ?? session?.employeeCode ?? '—'}</dd></div>
            <div className="grid grid-cols-2 gap-3">
              <div><dt className="text-muted">Designation</dt><dd className="text-ink">{data?.designation ?? '—'}</dd></div>
              <div><dt className="text-muted">Department</dt><dd className="text-ink">{data?.department ?? '—'}</dd></div>
              <div><dt className="text-muted">Grade / Region</dt><dd className="text-ink">{data?.grade ?? '—'} / {data?.region ?? '—'}</dd></div>
              <div><dt className="text-muted">Email</dt><dd className="text-ink">{data?.email ?? session?.email ?? '—'}</dd></div>
              <div><dt className="text-muted">Mobile</dt><dd className="text-ink">{data?.mobile ?? '—'}</dd></div>
              <div><dt className="text-muted">Reporting manager</dt><dd className="text-ink">{data?.manager_id?.slice(0, 8) ?? 'Not assigned'}</dd></div>
            </div>
          </dl>
        </div>
        <div className="border-t border-slate-100 px-6 py-4 text-xs text-muted">
          Record last updated {formatDate(data?.updated_at?.slice(0, 10))} · Role: {session?.primaryRole}
        </div>
      </div>
      <div className="mx-auto mt-4 flex max-w-2xl gap-3">
        <Link to="/profile/roster"><Button variant="secondary">Shift & week-off roster</Button></Link>
        <Link to="/profile"><Button variant="secondary">Refresh</Button></Link>
      </div>
    </div>
  );
}
