/**
 * Tunable constants and configuration (design §6.2, §9).
 * Values that admins can change live in the database (geofences.radius_m,
 * customers.validation_radius_m, shifts, alert_rules); these are the app-side
 * defaults and safety limits used before/without a DB value.
 */
import type { RoleCode } from '../types/database';
import type { MenuEntry } from '../types/domain';

/** GPS accuracy classification thresholds in metres (§6.2). */
export const GPS_GOOD_MAX_M = 30;
export const GPS_WEAK_MAX_M = 75;

/** Default radii in metres when a DB value is absent (§6.2 / Q6). */
export const DEFAULT_OFFICE_RADIUS_M = 100;
export const DEFAULT_CUSTOMER_RADIUS_M = 50;

/** Duplicate visit window — blocks check-in too soon (VIS-03 AC2). */
export const DUPLICATE_VISIT_WINDOW_MIN = 30;

/** Sync retry backoff in milliseconds — capped at 5 attempts (§5.6). */
export const SYNC_BACKOFF_MS = [5000, 25000, 120000, 600000, 600000];
export const SYNC_MAX_ATTEMPTS = 5;

/** File upload constraints (§7.6). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_VISIT = 10;
export const ALLOWED_FILE_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const ALLOWED_FILE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];

/** Default configurable policy values (Q7/Q8) — mirror alert_rules/shifts seeds. */
export const DEFAULT_DSR_CUTOFF_LOCAL = '21:00';
export const DEFAULT_APPROVAL_SLA_HOURS = 24;
export const DEFAULT_FULL_DAY_HOURS = 8;
export const DEFAULT_HALF_DAY_HOURS = 4;
export const DEFAULT_OVERTIME_AFTER_MIN = 480;

/** Consent policy version recorded with each consent event. */
export const CONSENT_POLICY_VERSION = '1.0';

/** Local storage keys for device identity and meta (§7.2, §5.1). */
export const STORAGE_KEY_DEVICE_UID = 'crm.device_uid';
export const STORAGE_KEY_CONSENT = 'crm.consent_flags';

/** Web Locks name for single-flight sync across tabs (§5.4). */
export const SYNC_LOCK_NAME = 'crm-sync';

/** IndexedDB database name and version (Dexie). */
export const LOCAL_DB_NAME = 'field-crm';
export const LOCAL_DB_VERSION = 1;

/** All role codes in display order. */
export const ALL_ROLES: RoleCode[] = ['employee', 'manager', 'admin', 'finance', 'auditor'];

/**
 * Canonical menu catalogue (design §2.3). A user's effective menu is the
 * intersection of these role flags and the roles.menu_keys row from the DB.
 */
export const MENU_CATALOGUE: MenuEntry[] = [
  { key: 'home', label: 'My Day', path: '/', group: 'primary', roles: ['employee', 'manager'] },
  { key: 'beat', label: 'Today\'s Beat', path: '/beat', group: 'primary', roles: ['employee', 'manager'] },
  { key: 'punch', label: 'Punch', path: '/attendance/punch', group: 'primary', roles: ['employee', 'manager'] },
  { key: 'tasks', label: 'Tasks', path: '/tasks', group: 'primary', roles: ['employee', 'manager'] },
  { key: 'team-live', label: 'Team Live', path: '/team-live', group: 'manager', roles: ['manager'] },
  { key: 'approvals', label: 'Approval Inbox', path: '/approvals', group: 'manager', roles: ['manager', 'admin'] },
  { key: 'coverage', label: 'Coverage / Deviation', path: '/coverage', group: 'manager', roles: ['manager'] },
  { key: 'task-assignment', label: 'Task Assignment', path: '/tasks/assign', group: 'manager', roles: ['manager'] },
  { key: 'attendance-calendar', label: 'Attendance Calendar', path: '/attendance/calendar', group: 'field', roles: ['employee', 'manager', 'admin'] },
  { key: 'customers', label: 'Customers', path: '/customers', group: 'field', roles: ['employee', 'manager', 'admin'] },
  { key: 'client-history', label: 'Client History', path: '/customers/history', group: 'field', roles: ['employee', 'manager', 'admin'] },
  { key: 'leads', label: 'Leads', path: '/leads', group: 'field', roles: ['employee', 'manager'] },
  { key: 'activity-log', label: 'Activity Log', path: '/activity', group: 'field', roles: ['employee', 'manager'] },
  { key: 'dsr', label: 'Daily Sales Report', path: '/dsr', group: 'field', roles: ['employee', 'manager'] },
  { key: 'notifications', label: 'Notifications', path: '/notifications', group: 'field', roles: ['employee', 'manager', 'admin', 'finance', 'auditor'] },
  { key: 'profile', label: 'Profile / Digital ID', path: '/profile', group: 'field', roles: ['employee', 'manager', 'admin', 'finance', 'auditor'] },
  { key: 'roster', label: 'Shift & Week-Off Roster', path: '/profile/roster', group: 'field', roles: ['employee', 'manager'] },
  { key: 'consent', label: 'Consent Settings', path: '/profile/consent', group: 'field', roles: ['employee', 'manager', 'admin', 'auditor'] },
  { key: 'sync', label: 'Sync Status', path: '/sync', group: 'system', roles: ['employee', 'manager', 'admin'] },
  { key: 'reports', label: 'Reports & Export', path: '/reports', group: 'system', roles: ['manager', 'admin', 'finance', 'auditor'] },
  { key: 'admin-employees', label: 'Employee & Hierarchy', path: '/admin/employees', group: 'admin', roles: ['admin', 'manager', 'auditor'] },
  { key: 'admin-territory', label: 'Territory & Beat Master', path: '/admin/territory', group: 'admin', roles: ['admin', 'manager', 'auditor'] },
  { key: 'admin-geofence', label: 'Geo-Fence Master', path: '/admin/geofences', group: 'admin', roles: ['admin', 'manager', 'auditor'] },
  { key: 'admin-customers', label: 'Customer Master', path: '/admin/customers', group: 'admin', roles: ['admin', 'manager', 'auditor'] },
  { key: 'admin-policy', label: 'Policy Master', path: '/admin/policy', group: 'admin', roles: ['admin', 'auditor'] },
  { key: 'admin-picklists', label: 'Picklist & Reason Codes', path: '/admin/picklists', group: 'admin', roles: ['admin', 'auditor'] },
  { key: 'admin-roles', label: 'Role & Permission', path: '/admin/roles', group: 'admin', roles: ['admin', 'auditor'] },
  { key: 'admin-audit', label: 'Audit Log & Export', path: '/admin/audit', group: 'admin', roles: ['admin', 'auditor'] },
  { key: 'finance-approved', label: 'Approved Data View', path: '/finance/approved', group: 'admin', roles: ['admin', 'finance', 'auditor'] },
];
