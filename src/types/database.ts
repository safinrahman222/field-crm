/**
 * Database row types — mirrors the Supabase PostgreSQL schema in design §4.
 *
 * These are the authoritative column names used by every repository. The SQL
 * migrations (in the sibling `supabase/` folder) are the source of truth; this
 * file is the TypeScript mirror. Column names MUST stay in sync — a mismatch
 * here will surface as a runtime PostgREST error, caught and mapped to AppError.
 *
 * Convention: timestamps are ISO-8601 strings (`timestamptz`), dates are
 * `YYYY-MM-DD` strings (`date`), times are `HH:mm:ss` strings (`time`),
 * numeric columns are exposed as `number` (Supabase JS parses numeric).
 */

// ---------------------------------------------------------------------------
// Enums (design §4.1) — string unions keep payloads typed without codegen.
// ---------------------------------------------------------------------------
export type RoleCode = 'employee' | 'manager' | 'admin' | 'finance' | 'auditor';
export type AttendanceStatus =
  | 'present_field' | 'present_office' | 'absent' | 'late' | 'early_out'
  | 'half_day' | 'leave' | 'holiday' | 'week_off';
export type PunchType = 'in' | 'out';
export type PunchSource =
  | 'geofenced' | 'field_reason' | 'exception_approved' | 'offline_synced' | 'regularized';
export type RequestType =
  | 'geofence_exception' | 'field_punch' | 'regularization' | 'new_customer';
export type RequestStatus =
  | 'draft' | 'pending' | 'approved' | 'rejected' | 'sent_back';
export type ApprovalType =
  | 'attendance_exception' | 'regularization' | 'field_punch' | 'new_customer';
export type VisitStatus = 'open' | 'closed' | 'void';
export type TaskStatus = 'open' | 'in_progress' | 'done' | 'deferred';
export type TaskSource = 'manual' | 'from_visit' | 'from_alert';
export type NotificationEvent =
  | 'approval_pending' | 'approval_decided' | 'geofence_breach' | 'missed_punch'
  | 'missed_visit' | 'overdue_task' | 'low_coverage' | 'dsr_cutoff' | 'device_unregistered';
export type AlertRuleType =
  | 'geofence_breach' | 'missed_punch' | 'idle' | 'missed_visit'
  | 'overdue_task' | 'low_coverage' | 'dsr_cutoff';
export type SyncState = 'local_only' | 'pending' | 'synced' | 'conflict' | 'failed';
export type ConsentType = 'location' | 'camera' | 'storage' | 'tracking';
export type EvidenceType = 'image' | 'pdf' | 'other';
export type GeofenceType = 'office' | 'plant' | 'warehouse' | 'customer_site';
export type DataScope = 'own' | 'hierarchy' | 'org' | 'approved_only' | 'org_readonly';

// ---------------------------------------------------------------------------
// Organisation, people and access (§4.2)
// ---------------------------------------------------------------------------
export interface OrganisationRow {
  id: string;
  name: string;
  timezone: string;
  locale: string;
  currency_code: string;
  created_at: string;
  updated_at: string;
}

export interface ProfileRow {
  id: string;
  org_id: string;
  employee_code: string;
  full_name: string;
  photo_path: string | null;
  email: string;
  mobile: string | null;
  designation: string | null;
  department: string | null;
  grade: string | null;
  region: string | null;
  manager_id: string | null;
  shift_id: string | null;
  weekly_off_pattern: number[] | null;
  is_active: boolean;
  account_status: 'active' | 'locked' | 'invited';
  created_at: string;
  updated_at: string;
}

export interface RoleRow {
  code: RoleCode;
  label: string;
  menu_keys: string[];
  data_scope: DataScope;
  can_export: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserRoleRow {
  user_id: string;
  role_code: RoleCode;
  is_primary: boolean;
  granted_at: string;
  granted_by: string | null;
}

export interface UserTerritoryRow {
  user_id: string;
  territory_id: string;
  assigned_at: string;
}

export interface DeviceRow {
  id: string;
  user_id: string;
  device_uid: string;
  platform: 'ios' | 'android' | 'web' | null;
  user_agent: string | null;
  fingerprint_hash: string | null;
  binding_status: 'pending' | 'approved' | 'blocked' | 'revoked';
  first_seen_at: string | null;
  last_seen_at: string | null;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConsentRow {
  id: string;
  org_id: string;
  user_id: string;
  consent_type: ConsentType;
  granted: boolean;
  tracking_start_local: string | null;
  tracking_end_local: string | null;
  policy_version: string;
  recorded_device_id: string | null;
  recorded_at: string;
}

// ---------------------------------------------------------------------------
// Territory, planning and policy (§4.3)
// ---------------------------------------------------------------------------
export interface TerritoryRow {
  id: string;
  org_id: string;
  code: string;
  name: string;
  region: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ShiftRow {
  id: string;
  org_id: string;
  name: string;
  start_local: string;
  end_local: string;
  grace_minutes: number;
  min_hours_for_full_day: number;
  half_day_hours: number;
  overtime_after_minutes: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface HolidayRow {
  id: string;
  org_id: string;
  holiday_date: string;
  name: string;
  holiday_type: 'public' | 'company' | 'plant_shutdown' | null;
  is_weekly_off: boolean;
  applies_to_region: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeaveTypeRow {
  id: string;
  org_id: string;
  code: string;
  label: string;
  is_paid: boolean;
  is_active: boolean;
}

export interface GeofenceRow {
  id: string;
  org_id: string;
  name: string;
  type: GeofenceType;
  center_lat: number;
  center_lng: number;
  radius_m: number;
  polygon_json: unknown | null;
  address: string | null;
  customer_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface BeatPlanRow {
  id: string;
  org_id: string;
  employee_id: string;
  territory_id: string | null;
  plan_date: string;
  status: 'draft' | 'published' | 'revised';
  published_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface BeatEntryRow {
  id: string;
  plan_id: string;
  customer_id: string;
  sequence: number;
  planned_time_local: string | null;
  address_snapshot: string | null;
  miss_reason_code: string | null;
  created_at: string;
}

export interface PicklistRow {
  id: string;
  org_id: string;
  list_name: string;
  value_code: string;
  label: string;
  sort_order: number;
  is_active: boolean;
  retired_label: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Customers, leads and master data (§4.4)
// ---------------------------------------------------------------------------
export interface CustomerRow {
  id: string;
  org_id: string;
  code: string;
  name: string;
  category: string | null;
  address: string | null;
  geo_lat: number | null;
  geo_lng: number | null;
  validation_radius_m: number | null;
  geo_pinned_at: string | null;
  geo_pinned_by: string | null;
  tax_id: string | null;
  credit_terms: string | null;
  status: 'active' | 'inactive' | 'pending_approval';
  territory_id: string | null;
  owner_id: string | null;
  source: 'master' | 'field_registration' | null;
  registration_status: RequestStatus | null;
  merge_log: unknown | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContactRow {
  id: string;
  org_id: string;
  customer_id: string;
  name: string;
  designation: string | null;
  mobile: string | null;
  email: string | null;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
}

export interface LeadRow {
  id: string;
  org_id: string;
  owner_id: string;
  customer_id: string | null;
  source: string;
  requirement: string | null;
  expected_value: number | null;
  currency_code: string;
  status: string;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Attendance (§4.5)
// ---------------------------------------------------------------------------
export interface AttendanceRow {
  id: string;
  org_id: string;
  employee_id: string;
  att_date: string;
  status: AttendanceStatus;
  total_duty_minutes: number;
  field_minutes: number;
  overtime_minutes: number;
  shortfall_minutes: number;
  is_closed: boolean;
  classification_source: string;
  computed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PunchRow {
  id: string;
  org_id: string;
  employee_id: string;
  attendance_id: string | null;
  punch_type: PunchType;
  source: PunchSource;
  lat: number | null;
  lng: number | null;
  gps_accuracy_m: number | null;
  address_snapshot: string | null;
  geofence_id: string | null;
  geofence_result: 'inside' | 'outside' | 'weak_accuracy' | 'unknown' | null;
  distance_from_center_m: number | null;
  reason_code: string | null;
  reason_label_snapshot: string | null;
  landmark: string | null;
  integrity_signals: Record<string, unknown>;
  device_id: string | null;
  device_ts: string;
  device_tz_offset: number;
  server_ts: string;
  sync_state: SyncState;
  session_seq: number | null;
  created_at: string;
  updated_at: string;
}

export interface PunchExceptionRow {
  id: string;
  org_id: string;
  employee_id: string;
  attendance_id: string | null;
  punch_id: string | null;
  request_type: RequestType;
  att_date: string;
  corrected_time: string | null;
  reason_code: string;
  reason_label_snapshot: string | null;
  landmark: string | null;
  gps_trace: unknown | null;
  photo_paths: string[] | null;
  attachment_paths: string[] | null;
  status: RequestStatus;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Visits (§4.6)
// ---------------------------------------------------------------------------
export interface VisitRow {
  id: string;
  org_id: string;
  employee_id: string;
  customer_id: string;
  beat_entry_id: string | null;
  is_planned: boolean;
  check_in_lat: number | null;
  check_in_lng: number | null;
  check_in_accuracy_m: number | null;
  distance_from_pin_m: number | null;
  check_in_device_ts: string;
  check_in_server_ts: string | null;
  check_out_device_ts: string | null;
  check_out_server_ts: string | null;
  duration_minutes: number | null;
  purpose_code: string | null;
  purpose_label_snapshot: string | null;
  notes: string | null;
  outcome_code: string | null;
  outcome_label_snapshot: string | null;
  order_value: number | null;
  currency_code: string;
  remarks: string | null;
  next_action: string | null;
  next_action_owner_id: string | null;
  next_action_due_date: string | null;
  status: VisitStatus;
  deviation_flag: boolean;
  device_id: string | null;
  integrity_signals: Record<string, unknown>;
  sync_state: SyncState;
  created_at: string;
  updated_at: string;
}

export interface VisitEvidenceRow {
  id: string;
  org_id: string;
  visit_id: string;
  evidence_type: EvidenceType;
  storage_path: string;
  caption: string | null;
  captured_device_ts: string | null;
  lat: number | null;
  lng: number | null;
  sync_state: SyncState;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Work, approval, comms and system (§4.7)
// ---------------------------------------------------------------------------
export interface TaskRow {
  id: string;
  org_id: string;
  title: string;
  instructions: string | null;
  assignee_id: string;
  creator_id: string | null;
  customer_id: string | null;
  visit_id: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent' | null;
  due_at: string | null;
  status: TaskStatus;
  remarks: string | null;
  proof_paths: string[] | null;
  source: TaskSource;
  deferred_reason: string | null;
  reminder_state: string;
  created_at: string;
  updated_at: string;
}

export interface ActivityRow {
  id: string;
  org_id: string;
  customer_id: string | null;
  employee_id: string;
  activity_type: 'call' | 'meeting' | 'visit' | 'email';
  notes: string | null;
  duration_minutes: number | null;
  activity_device_ts: string;
  server_ts: string;
  sync_state: SyncState;
  created_at: string;
  updated_at: string;
}

export interface ApprovalRow {
  id: string;
  org_id: string;
  type: ApprovalType;
  requester_id: string;
  subject_type: string;
  subject_id: string;
  assigned_to: string | null;
  status: RequestStatus;
  sla_due_at: string | null;
  decision: 'approved' | 'rejected' | 'sent_back' | null;
  remarks: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_device_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApprovalAuditRow {
  id: string;
  org_id: string;
  approval_id: string;
  approver_id: string;
  action: string;
  decided_at: string;
  device_id: string | null;
  remarks: string;
  evidence_snapshot: Record<string, unknown> | null;
}

export interface NotificationRow {
  id: string;
  org_id: string;
  recipient_id: string;
  event_type: NotificationEvent;
  title: string;
  body: string | null;
  related_type: string | null;
  related_id: string | null;
  deep_link: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface AlertRuleRow {
  id: string;
  org_id: string;
  rule_type: AlertRuleType;
  condition_json: Record<string, unknown>;
  recipients_role: RoleCode[] | null;
  recipient_user_ids: string[] | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DailySalesReportRow {
  id: string;
  org_id: string;
  employee_id: string;
  report_date: string;
  visit_count: number;
  punch_summary: Record<string, unknown>;
  task_summary: Record<string, unknown>;
  remarks: string | null;
  attachment_paths: string[] | null;
  status: RequestStatus;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogRow {
  id: number;
  org_id: string;
  event_type: string;
  actor_id: string | null;
  actor_role: RoleCode | null;
  device_id: string | null;
  ip: string | null;
  timestamp: string;
  entity_type: string | null;
  entity_id: string | null;
  before_summary: Record<string, unknown> | null;
  after_summary: Record<string, unknown> | null;
  result: 'success' | 'denied' | 'error';
}

export interface SyncQueueRow {
  id: string;
  org_id: string;
  idempotency_key: string;
  employee_id: string | null;
  entity_type: string;
  operation: string;
  device_ts: string;
  received_at: string;
  status: 'applied' | 'rejected' | 'conflict';
  result_entity_id: string | null;
  error_code: string | null;
}

/**
 * Lightweight map used by repositories that need table names at runtime.
 * Supabase JS is left generically typed; individual `.from<T>()` results are
 * cast to the row types above, which keeps the client simple and the data typed.
 */
export interface TableRowMap {
  organisations: OrganisationRow;
  profiles: ProfileRow;
  roles: RoleRow;
  user_roles: UserRoleRow;
  user_territories: UserTerritoryRow;
  devices: DeviceRow;
  consents: ConsentRow;
  territories: TerritoryRow;
  shifts: ShiftRow;
  holidays: HolidayRow;
  leave_types: LeaveTypeRow;
  geofences: GeofenceRow;
  beat_plans: BeatPlanRow;
  beat_entries: BeatEntryRow;
  picklists: PicklistRow;
  customers: CustomerRow;
  contacts: ContactRow;
  leads: LeadRow;
  attendance: AttendanceRow;
  punches: PunchRow;
  punch_exceptions: PunchExceptionRow;
  visits: VisitRow;
  visit_evidence: VisitEvidenceRow;
  tasks: TaskRow;
  activities: ActivityRow;
  approvals: ApprovalRow;
  approval_audit: ApprovalAuditRow;
  notifications: NotificationRow;
  alert_rules: AlertRuleRow;
  daily_sales_reports: DailySalesReportRow;
  audit_log: AuditLogRow;
  sync_queue: SyncQueueRow;
}

export type TableName = keyof TableRowMap;
