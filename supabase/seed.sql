-- seed.sql
-- Idempotent reference data for a fresh Field Employee CRM project.
-- Safe to run again: every INSERT uses ON CONFLICT DO NOTHING.
--
-- WHAT IS SEEDED
--   * one organisation (placeholder identity - change it in the app later)
--   * the five roles and their default menu/data scope
--   * one default shift, three leave types, all dropdown picklists
--   * one default rule per alert type
--
-- WHAT IS NOT SEEDED (deliberately)
--   * no employees, customers, or personal data of any kind
--   * no passwords, no API keys, no service-role key
--   Create the first admin through Supabase Auth (Dashboard -> Authentication),
--   then call the create_employee_profile() RPC from the SQL editor. See README.md.

-- The single organisation has a fixed UUID so re-running the seed is safe.
INSERT INTO public.organisations (id, name, timezone, locale, currency_code)
VALUES ('00000000-0000-4000-8000-000000000001',
        'Default Organisation - please rename in Admin',
        'UTC', 'en', 'USD')
ON CONFLICT (id) DO NOTHING;

-- Roles (ADM-09). data_scope is a label; the real barrier is the RLS policies.
INSERT INTO public.roles (code, label, menu_keys, data_scope, can_export)
VALUES
  ('employee', 'Field Employee / Sales Rep',
   ARRAY['home','beat','punch','tasks','more','attendance_calendar','customers',
         'visits','dsr','leads','activity','notifications','profile','sync'],
   'own', true),
  ('manager', 'Reporting Manager',
   ARRAY['home','beat','punch','tasks','more','attendance_calendar','customers',
         'visits','dsr','leads','activity','notifications','profile','sync',
         'team_live','approval_inbox','coverage','task_assignment'],
   'hierarchy', true),
  ('admin', 'Back Office / Admin',
   ARRAY['admin_employee','admin_territory','admin_geofence','admin_customer',
         'admin_policy','admin_roles','admin_audit','approval_inbox','reports'],
   'org', true),
  ('finance', 'Finance / Accounts',
   ARRAY['finance_approved_data','reports'], 'approved_only', true),
  ('auditor', 'Management / Auditor',
   ARRAY['reports','audit_consent'], 'org_readonly', true)
ON CONFLICT (code) DO NOTHING;

-- Default shift (ADM-06, design Q7): 09:00-18:00, 15 min grace, 8 h full day,
-- 4 h half day, overtime after 480 worked minutes. HR can change all of these.
INSERT INTO public.shifts
  (id, org_id, name, start_local, end_local, grace_minutes,
   min_hours_for_full_day, half_day_hours, overtime_after_minutes)
VALUES
  ('00000000-0000-4000-8000-000000000011',
   '00000000-0000-4000-8000-000000000001',
   'General Shift', time '09:00', time '18:00', 15, 8.00, 4.00, 480)
ON CONFLICT (id) DO NOTHING;

-- Leave categories are a foundation for the P1 leave workflow; no MVP UI edits them.
INSERT INTO public.leave_types (org_id, code, label, is_paid)
SELECT '00000000-0000-4000-8000-000000000001', v.code, v.label, v.paid
FROM (VALUES
  ('casual', 'Casual leave', true),
  ('sick',   'Sick leave',   true),
  ('earned', 'Earned leave', true)
) AS v(code, label, paid)
ON CONFLICT (org_id, code) DO NOTHING;

-- Picklists (ADM-08). Historical records keep their own *_label_snapshot, so
-- retiring a value here never changes what an old visit or punch displays.
INSERT INTO public.picklists (id, org_id, list_name, value_code, label, sort_order)
SELECT gen_random_uuid(), '00000000-0000-4000-8000-000000000001',
       'visit_purpose', v.code, v.label, v.sort_order
FROM (VALUES
  ('routine_call', 'Routine call', 1),
  ('collection',   'Collection',   2),
  ('complaint',    'Complaint',    3),
  ('demo',         'Demo',         4),
  ('installation', 'Installation', 5),
  ('audit',        'Audit',        6),
  ('sample',       'Sample',       7)
) AS v(code, label, sort_order)
ON CONFLICT (org_id, list_name, value_code) DO NOTHING;

INSERT INTO public.picklists (id, org_id, list_name, value_code, label, sort_order)
SELECT gen_random_uuid(), '00000000-0000-4000-8000-000000000001',
       'visit_outcome', v.code, v.label, v.sort_order
FROM (VALUES
  ('order_received',    'Order received',     1),
  ('no_requirement',    'No requirement',     2),
  ('price_issue',       'Price issue',        3),
  ('competitor_present','Competitor present', 4),
  ('decision_pending',  'Decision pending',   5)
) AS v(code, label, sort_order)
ON CONFLICT (org_id, list_name, value_code) DO NOTHING;

INSERT INTO public.picklists (id, org_id, list_name, value_code, label, sort_order)
SELECT gen_random_uuid(), '00000000-0000-4000-8000-000000000001',
       'field_punch_reason', v.code, v.label, v.sort_order
FROM (VALUES
  ('outside_geofence', 'Outside geofence',  1),
  ('weak_gps',         'Weak GPS signal',   2),
  ('site_visit',       'Site visit',        3),
  ('client_meeting',   'Client meeting',    4),
  ('travel_delay',     'Travel delay',      5)
) AS v(code, label, sort_order)
ON CONFLICT (org_id, list_name, value_code) DO NOTHING;

INSERT INTO public.picklists (id, org_id, list_name, value_code, label, sort_order)
SELECT gen_random_uuid(), '00000000-0000-4000-8000-000000000001',
       'objection', v.code, v.label, v.sort_order
FROM (VALUES
  ('price',      'Price',      1),
  ('timing',     'Timing',     2),
  ('competitor', 'Competitor', 3),
  ('no_need',    'No need',    4),
  ('other',      'Other',      5)
) AS v(code, label, sort_order)
ON CONFLICT (org_id, list_name, value_code) DO NOTHING;

INSERT INTO public.picklists (id, org_id, list_name, value_code, label, sort_order)
SELECT gen_random_uuid(), '00000000-0000-4000-8000-000000000001',
       'rejection_reason', v.code, v.label, v.sort_order
FROM (VALUES
  ('insufficient_proof', 'Insufficient proof', 1),
  ('reason_unclear',     'Reason unclear',     2),
  ('duplicate',          'Duplicate request',  3),
  ('out_of_policy',      'Out of policy',      4),
  ('other',              'Other',              5)
) AS v(code, label, sort_order)
ON CONFLICT (org_id, list_name, value_code) DO NOTHING;

INSERT INTO public.picklists (id, org_id, list_name, value_code, label, sort_order)
SELECT gen_random_uuid(), '00000000-0000-4000-8000-000000000001',
       'miss_reason', v.code, v.label, v.sort_order
FROM (VALUES
  ('client_unavailable', 'Client unavailable', 1),
  ('road_blocked',       'Road blocked',       2),
  ('plan_changed',       'Plan changed',       3),
  ('holiday',            'Holiday',            4),
  ('other',              'Other',              5)
) AS v(code, label, sort_order)
ON CONFLICT (org_id, list_name, value_code) DO NOTHING;

INSERT INTO public.picklists (id, org_id, list_name, value_code, label, sort_order)
SELECT gen_random_uuid(), '00000000-0000-4000-8000-000000000001',
       'task_priority', v.code, v.label, v.sort_order
FROM (VALUES
  ('low',    'Low',    1),
  ('medium', 'Medium', 2),
  ('high',   'High',   3),
  ('urgent', 'Urgent', 4)
) AS v(code, label, sort_order)
ON CONFLICT (org_id, list_name, value_code) DO NOTHING;

-- Alert rule defaults (COM-04, design Q8). condition_json is read by
-- evaluate_alert_rules(); all thresholds are configurable by an admin.
-- Recipients are manager/admin: employee-facing reminders are generated by the
-- approval and login flows (and by the PWA) so one employee is not spammed about
-- every other employee's missed punch.
INSERT INTO public.alert_rules
  (id, org_id, rule_type, condition_json, recipients_role, is_active)
VALUES
  ('00000000-0000-4000-9000-000000000001',
   '00000000-0000-4000-8000-000000000001', 'geofence_breach',
   '{"lookback_hours": 24}', ARRAY['manager','admin']::public.role_code[], true),
  ('00000000-0000-4000-9000-000000000002',
   '00000000-0000-4000-8000-000000000001', 'missed_punch',
   '{"check_after_local":"09:15","grace_minutes":15}', ARRAY['manager','admin']::public.role_code[], true),
  ('00000000-0000-4000-9000-000000000003',
   '00000000-0000-4000-8000-000000000001', 'idle',
   '{"idle_minutes":120}', ARRAY['manager']::public.role_code[], true),
  ('00000000-0000-4000-9000-000000000004',
   '00000000-0000-4000-8000-000000000001', 'missed_visit',
   '{"check_after_days":1}', ARRAY['manager','admin']::public.role_code[], true),
  ('00000000-0000-4000-9000-000000000005',
   '00000000-0000-4000-8000-000000000001', 'overdue_task',
   '{"grace_minutes":0}', ARRAY['manager','admin']::public.role_code[], true),
  ('00000000-0000-4000-9000-000000000006',
   '00000000-0000-4000-8000-000000000001', 'low_coverage',
   '{"min_coverage_pct":80}', ARRAY['manager','admin']::public.role_code[], true),
  ('00000000-0000-4000-9000-000000000007',
   '00000000-0000-4000-8000-000000000001', 'dsr_cutoff',
   '{"cutoff_local":"21:00"}', ARRAY['manager','admin']::public.role_code[], true)
ON CONFLICT (id) DO NOTHING;
