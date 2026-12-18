/**
 * Central router. All routes are wrapped by <ProtectedRoute> except auth pages.
 * Route-to-function traceability is documented in README.md.
 */
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { ProtectedRoute } from './ProtectedRoute';
import { SignIn } from '../features/auth/SignIn';
import { ResetPassword } from '../features/auth/ResetPassword';
import { SetPassword } from '../features/auth/SetPassword';
import { DeviceRegistration } from '../features/auth/DeviceRegistration';
import { MyDay } from '../features/dashboard/MyDay';
import { TeamLive } from '../features/dashboard/TeamLive';
import { TodayBeat } from '../features/beat/TodayBeat';
import { ClientSearch } from '../features/beat/ClientSearch';
import { PunchScreen } from '../features/attendance/Punch';
import { AttendanceCalendar } from '../features/attendance/AttendanceCalendar';
import { ExceptionRequest } from '../features/attendance/ExceptionRequest';
import { Regularization } from '../features/attendance/Regularization';
import { WorkingHours } from '../features/attendance/WorkingHours';
import { VisitScreen } from '../features/visits/VisitScreen';
import { ClientTimeline } from '../features/visits/ClientTimeline';
import { Coverage } from '../features/visits/Coverage';
import { CustomerMaster } from '../features/customers/CustomerMaster';
import { CustomerRegistration } from '../features/customers/CustomerRegistration';
import { LeadCapture } from '../features/leads/LeadCapture';
import { TaskList } from '../features/tasks/TaskList';
import { TaskAssign } from '../features/tasks/TaskAssign';
import { ActivityLog } from '../features/tasks/ActivityLog';
import { DailySalesReport } from '../features/tasks/DailySalesReport';
import { ApprovalInbox } from '../features/approvals/ApprovalInbox';
import { ApprovalAudit } from '../features/approvals/ApprovalAudit';
import { Reports } from '../features/reports/Reports';
import { ApprovedData } from '../features/reports/ApprovedData';
import { NotificationCenter } from '../features/notifications/NotificationCenter';
import { Employees } from '../features/admin/Employees';
import { TerritoryBeat } from '../features/admin/TerritoryBeat';
import { Geofences } from '../features/admin/Geofences';
import { CustomerAdmin } from '../features/admin/CustomerAdmin';
import { PolicyMaster } from '../features/admin/PolicyMaster';
import { Picklists } from '../features/admin/Picklists';
import { RolesPermissions } from '../features/admin/RolesPermissions';
import { AuditExport } from '../features/admin/AuditExport';
import { DigitalId } from '../features/profile/DigitalId';
import { Roster } from '../features/profile/Roster';
import { ConsentSettings } from '../features/profile/ConsentSettings';
import { SyncStatusScreen } from '../features/sync/SyncStatus';
import { Forbidden } from './Forbidden';

/** Wrap an element in the auth/role guard. */
const guard = (element: React.ReactNode, menuKey?: string) => (
  <ProtectedRoute menuKey={menuKey}>{element}</ProtectedRoute>
);

/** The application's route table. */
export const router = createBrowserRouter([
  { path: '/login', element: <SignIn /> },
  { path: '/reset-password', element: <ResetPassword /> },
  { path: '/set-password', element: <SetPassword /> },
  { path: '/forbidden', element: <Forbidden /> },
  {
    path: '/',
    element: guard(<AppShell />),
    children: [
      { index: true, element: guard(<MyDay />, 'home') },
      { path: 'register-device', element: <DeviceRegistration /> },
      { path: 'beat', element: guard(<TodayBeat />, 'beat') },
      { path: 'beat/search', element: guard(<ClientSearch />, 'beat') },
      { path: 'attendance/punch', element: guard(<PunchScreen />, 'punch') },
      { path: 'attendance/calendar', element: guard(<AttendanceCalendar />, 'attendance-calendar') },
      { path: 'attendance/exception', element: guard(<ExceptionRequest />, 'attendance-calendar') },
      { path: 'attendance/regularization', element: guard(<Regularization />, 'attendance-calendar') },
      { path: 'attendance/hours', element: guard(<WorkingHours />, 'attendance-calendar') },
      { path: 'visits/:customerId', element: guard(<VisitScreen />, 'beat') },
      { path: 'customers', element: guard(<CustomerMaster />, 'customers') },
      { path: 'customers/register', element: guard(<CustomerRegistration />, 'customers') },
      { path: 'customers/history', element: guard(<ClientTimeline />, 'client-history') },
      { path: 'leads', element: guard(<LeadCapture />, 'leads') },
      { path: 'tasks', element: guard(<TaskList />, 'tasks') },
      { path: 'tasks/assign', element: guard(<TaskAssign />, 'task-assignment') },
      { path: 'activity', element: guard(<ActivityLog />, 'activity-log') },
      { path: 'dsr', element: guard(<DailySalesReport />, 'dsr') },
      { path: 'approvals', element: guard(<ApprovalInbox />, 'approvals') },
      { path: 'approvals/:id/audit', element: guard(<ApprovalAudit />, 'approvals') },
      { path: 'reports', element: guard(<Reports />, 'reports') },
      { path: 'finance/approved', element: guard(<ApprovedData />, 'finance-approved') },
      { path: 'notifications', element: guard(<NotificationCenter />, 'notifications') },
      { path: 'team-live', element: guard(<TeamLive />, 'team-live') },
      { path: 'coverage', element: guard(<Coverage />, 'coverage') },
      { path: 'profile', element: guard(<DigitalId />, 'profile') },
      { path: 'profile/roster', element: guard(<Roster />, 'roster') },
      { path: 'profile/consent', element: guard(<ConsentSettings />, 'consent') },
      { path: 'sync', element: guard(<SyncStatusScreen />, 'sync') },
      { path: 'admin/employees', element: guard(<Employees />, 'admin-employees') },
      { path: 'admin/territory', element: guard(<TerritoryBeat />, 'admin-territory') },
      { path: 'admin/geofences', element: guard(<Geofences />, 'admin-geofence') },
      { path: 'admin/customers', element: guard(<CustomerAdmin />, 'admin-customers') },
      { path: 'admin/policy', element: guard(<PolicyMaster />, 'admin-policy') },
      { path: 'admin/picklists', element: guard(<Picklists />, 'admin-picklists') },
      { path: 'admin/roles', element: guard(<RolesPermissions />, 'admin-roles') },
      { path: 'admin/audit', element: guard(<AuditExport />, 'admin-audit') },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
