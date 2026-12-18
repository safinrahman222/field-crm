/**
 * Domain-facing view models. These flatten/compose DB rows into shapes that
 * screens consume, so a schema tweak never ripples through the UI layer.
 */
import type {
  AttendanceStatus,
  GeofenceRow,
  NotificationEvent,
  PunchRow,
  RequestStatus,
  RoleCode,
  TaskStatus,
} from './database';

/** A GPS fix from the browser Geolocation API (design §6). */
export interface GeoPosition {
  lat: number;
  lng: number;
  accuracy: number;
}

/** Result of classifying a GPS fix against accuracy thresholds (§6.2). */
export type AccuracyClass = 'good' | 'weak' | 'unusable';

export interface GeofenceDecision {
  classification: AccuracyClass;
  result: 'inside' | 'outside' | 'weak_accuracy' | 'unknown';
  distanceM: number | null;
  geofenceId: string | null;
}

/** Session data held in Zustand after a successful sign-in. */
export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  employeeCode: string;
  photoPath: string | null;
  roles: RoleCode[];
  primaryRole: RoleCode;
  orgId: string;
  managerId: string | null;
  deviceUid: string;
  menuKeys: string[];
  canExport: boolean;
}

/** Shape of one row in the device-local IndexedDB outbox (design §5.2). */
export interface OutboxItem {
  /** UUID v4, doubled as the server idempotency key. */
  clientId: string;
  entity: string;
  operation: 'insert' | 'update';
  tableName: string;
  payload: Record<string, unknown>;
  /** Original device time — never overwritten by sync (ATT-13 AC2). */
  originalDeviceTs: string;
  deviceTzOffset: number;
  /** Monotonic counter guaranteeing punch-in before punch-out. */
  sequence: number;
  status: 'pending' | 'conflict' | 'failed' | 'syncing';
  retryCount: number;
  lastError: string | null;
  errorCode: string | null;
  blobRefs: string[];
  createdAt: string;
}

/** Cached "day pack" entity stored in IndexedDB (design §5.1). */
export interface CachedDayPack {
  key: string;
  employeeId: string;
  date: string;
  payload: unknown;
  updatedAt: string;
}

/** Aggregated dashboard counters for REP-01. */
export interface MyDaySummary {
  punchStatus: 'not_started' | 'in' | 'out' | 'exception';
  punchesToday: PunchRow[];
  beatTotal: number;
  beatVisited: number;
  tasksDue: number;
  visitsToday: number;
  pendingApprovals: number;
  unreadNotifications: number;
  attendanceStatus: AttendanceStatus | null;
}

/** A row consumed by the report/export layer. */
export interface ReportTable {
  columns: string[];
  rows: Record<string, string | number | boolean | null>[];
  filters: Record<string, string>;
}

/** Toast/notification surfaced inside the app shell. */
export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
  text: string;
}

/** Menu entry used by both the mobile drawer and the desktop sidebar. */
export interface MenuEntry {
  key: string;
  label: string;
  path: string;
  group: 'primary' | 'field' | 'manager' | 'admin' | 'system';
  roles: RoleCode[];
  icon?: string;
}

/** Approval inbox item with human-readable subject details joined in. */
export interface ApprovalInboxItem {
  id: string;
  type: string;
  subjectId: string;
  subjectType: string;
  requesterName: string;
  requesterId: string;
  status: RequestStatus;
  remarks: string;
  createdAt: string;
  slaDueAt: string | null;
  slaAgeHours: number;
  decision: 'approved' | 'rejected' | 'sent_back' | null;
  subjectDetail: Record<string, unknown>;
}

/** Team member row for the REP-02 live board. */
export interface TeamLiveMember {
  id: string;
  name: string;
  employeeCode: string;
  punchStatus: 'not_started' | 'in' | 'out';
  lastPosition: GeoPosition | null;
  visitsDone: number;
  locationConsented: boolean;
}

/** Sync engine status shown on the Sync Status screen. */
export interface SyncStatusSnapshot {
  online: boolean;
  pending: number;
  conflicts: number;
  failed: number;
  syncing: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
}

/** A notification event used by the local rule evaluator (COM-04). */
export interface AlertEvent {
  eventType: NotificationEvent;
  title: string;
  body: string;
  relatedType?: string;
  relatedId?: string;
  deepLink?: string;
  recipientId: string;
}

/** Task list row with customer label resolved. */
export interface TaskListItem {
  id: string;
  title: string;
  customerName: string | null;
  priority: string;
  dueAt: string | null;
  status: TaskStatus;
  isOverdue: boolean;
}

/** Roster day combining shift, holiday and computed attendance. */
export interface RosterDay {
  date: string;
  status: AttendanceStatus;
  isHoliday: boolean;
  isWeeklyOff: boolean;
  holidayName: string | null;
  shiftStart: string | null;
  shiftEnd: string | null;
}

/** A geofence enriched with the decision for the current position. */
export interface GeofenceWithDistance extends GeofenceRow {
  distanceM: number;
  inside: boolean;
}
