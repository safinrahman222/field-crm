-- 0014_rls_policies.sql
-- Purpose: enable RLS on all 32 tables and implement the full per-role matrix.
-- Design reference: section 4.10 (authoritative) and sections 4.2-4.7.
-- Safe to re-run: existing policies on these tables are dropped first.
--
-- Plain English: Row Level Security is the locked glass wall inside the database.
-- A clever user cannot bypass it by changing a URL id, because the rule is applied
-- to every row by PostgreSQL itself. UI menu hiding is only a convenience.
--
-- NOTES
-- * All app users connect as the Postgres role `authenticated`. Role differences
--   are expressed with public.has_role(...), which reads user_roles safely.
-- * "own reports" means direct AND indirect reports via public.get_report_ids().
-- * We intentionally do NOT use FORCE ROW LEVEL SECURITY: the SECURITY DEFINER
--   functions and triggers above are owned by the table owner and must be able to
--   write system tables. FORCE would block them. 【需自行验证 on your Supabase version】
-- * Auditor has SELECT policies only; no INSERT/UPDATE/DELETE policy anywhere.
-- * Finance has NO direct SELECT on raw punches/visits/customers/profiles. It
--   reads approved data only through the three views created in 0013.

-- Drop previously created policies so this migration can be applied twice.
DO $$
DECLARE
  v_policy record;
BEGIN
  FOR v_policy IN
    SELECT schemaname, tablename, policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = ANY (ARRAY[
         'organisations','profiles','roles','user_roles','user_territories',
         'devices','consents','territories','shifts','holidays','leave_types',
         'geofences','picklists','customers','contacts','leads','beat_plans',
         'beat_entries','attendance','punches','punch_exceptions','visits',
         'visit_evidence','tasks','activities','daily_sales_reports','approvals',
         'approval_audit','notifications','alert_rules','audit_log','sync_queue'
       ]::text[])
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I',
                   v_policy.policyname, v_policy.schemaname, v_policy.tablename);
  END LOOP;
END
$$;

-- Enable RLS on every table. Idempotent by design.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'organisations','profiles','roles','user_roles','user_territories',
    'devices','consents','territories','shifts','holidays','leave_types',
    'geofences','picklists','customers','contacts','leads','beat_plans',
    'beat_entries','attendance','punches','punch_exceptions','visits',
    'visit_evidence','tasks','activities','daily_sales_reports','approvals',
    'approval_audit','notifications','alert_rules','audit_log','sync_queue'
  ]::text[]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
  END LOOP;
END
$$;

-- Explicit table privileges. Do NOT use "ON ALL TABLES IN SCHEMA public" here:
-- that would also grant write privileges on the finance views, which run with
-- owner rights. RLS remains the real filter on these grants.
-- Supabase normally supplies equivalent default privileges 【需自行验证】, but
-- stating them makes self-hosted and restored projects behave the same way.
DO $$
DECLARE
  v_table text;
BEGIN
  GRANT USAGE ON SCHEMA public TO authenticated, service_role;
  FOREACH v_table IN ARRAY ARRAY[
    'organisations','profiles','roles','user_roles','user_territories',
    'devices','consents','territories','shifts','holidays','leave_types',
    'geofences','picklists','customers','contacts','leads','beat_plans',
    'beat_entries','attendance','punches','punch_exceptions','visits',
    'visit_evidence','tasks','activities','daily_sales_reports','approvals',
    'approval_audit','notifications','alert_rules','audit_log','sync_queue'
  ]::text[]
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated',
                   v_table);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', v_table);
  END LOOP;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
END
$$;

-- ===========================================================================
-- 1. Organisation, people and access
-- ===========================================================================

CREATE POLICY p_organisations_select ON public.organisations
  FOR SELECT TO authenticated USING (id = public.current_org_id());
-- INSERT/UPDATE/DELETE: admin via SQL only. No app policy by design.

CREATE POLICY p_profiles_select ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid()
         OR id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_profiles_update_self ON public.profiles
  FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
CREATE POLICY p_profiles_update_reports ON public.profiles
  FOR UPDATE TO authenticated
  USING (id IN (SELECT public.get_report_ids(auth.uid())))
  WITH CHECK (id IN (SELECT public.get_report_ids(auth.uid())));
CREATE POLICY p_profiles_update_admin ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
-- INSERT goes through create_employee_profile(); DELETE is never granted.

CREATE POLICY p_roles_select ON public.roles
  FOR SELECT TO authenticated USING (true);
CREATE POLICY p_roles_insert_admin ON public.roles
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_roles_update_admin ON public.roles
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
CREATE POLICY p_roles_delete_admin ON public.roles
  FOR DELETE TO authenticated USING (public.has_role('admin'));

CREATE POLICY p_user_roles_select ON public.user_roles
  FOR SELECT TO authenticated
  USING (user_id = auth.uid()
         OR user_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_user_roles_insert_admin ON public.user_roles
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_user_roles_update_admin ON public.user_roles
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
CREATE POLICY p_user_roles_delete_admin ON public.user_roles
  FOR DELETE TO authenticated USING (public.has_role('admin'));

CREATE POLICY p_user_territories_select ON public.user_territories
  FOR SELECT TO authenticated
  USING (user_id = auth.uid()
         OR user_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_user_territories_insert_admin ON public.user_territories
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_user_territories_update_admin ON public.user_territories
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
CREATE POLICY p_user_territories_delete_admin ON public.user_territories
  FOR DELETE TO authenticated USING (public.has_role('admin'));

CREATE POLICY p_devices_select ON public.devices
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role('admin') OR public.has_role('auditor'));
-- Self-registration always starts as pending; only an admin can approve it.
CREATE POLICY p_devices_insert_self ON public.devices
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND binding_status = 'pending');
CREATE POLICY p_devices_update_admin ON public.devices
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
CREATE POLICY p_devices_delete_admin ON public.devices
  FOR DELETE TO authenticated USING (public.has_role('admin'));

CREATE POLICY p_consents_select ON public.consents
  FOR SELECT TO authenticated
  USING (user_id = auth.uid()
         OR user_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_consents_insert ON public.consents
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.has_role('admin'));
-- Append-only: no UPDATE/DELETE policy.

-- ===========================================================================
-- 2. Territory, planning and policy masters
-- ===========================================================================

CREATE POLICY p_territories_select ON public.territories
  FOR SELECT TO authenticated
  USING (id IN (SELECT public.my_territory_ids())
         OR public.has_role('admin')
         OR public.has_role('auditor')
         OR public.has_role('finance')
         OR (public.has_role('manager') AND id IN (
              SELECT ut.territory_id FROM public.user_territories ut
               WHERE ut.user_id IN (SELECT public.get_report_ids(auth.uid())))));
CREATE POLICY p_territories_insert_admin ON public.territories
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_territories_update_admin ON public.territories
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));

CREATE POLICY p_shifts_select ON public.shifts
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
CREATE POLICY p_shifts_insert_admin ON public.shifts
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_shifts_update_admin ON public.shifts
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));

CREATE POLICY p_holidays_select ON public.holidays
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
CREATE POLICY p_holidays_insert_admin ON public.holidays
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_holidays_update_admin ON public.holidays
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));

CREATE POLICY p_leave_types_select ON public.leave_types
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
CREATE POLICY p_leave_types_insert_admin ON public.leave_types
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_leave_types_update_admin ON public.leave_types
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));

CREATE POLICY p_geofences_select ON public.geofences
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
CREATE POLICY p_geofences_insert_admin ON public.geofences
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_geofences_update_admin ON public.geofences
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));

CREATE POLICY p_picklists_select ON public.picklists
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
CREATE POLICY p_picklists_insert_admin ON public.picklists
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_picklists_update_admin ON public.picklists
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));

CREATE POLICY p_beat_plans_select ON public.beat_plans
  FOR SELECT TO authenticated
  USING (employee_id = auth.uid()
         OR employee_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_beat_plans_insert_manager ON public.beat_plans
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role('admin')
              OR (public.has_role('manager')
                  AND employee_id IN (SELECT public.get_report_ids(auth.uid()))));
CREATE POLICY p_beat_plans_update_manager ON public.beat_plans
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')
         OR (public.has_role('manager')
             AND employee_id IN (SELECT public.get_report_ids(auth.uid()))))
  WITH CHECK (public.has_role('admin')
              OR (public.has_role('manager')
                  AND employee_id IN (SELECT public.get_report_ids(auth.uid()))));
CREATE POLICY p_beat_plans_delete_admin ON public.beat_plans
  FOR DELETE TO authenticated USING (public.has_role('admin'));

CREATE POLICY p_beat_entries_select ON public.beat_entries
  FOR SELECT TO authenticated
  USING (plan_id IN (SELECT bp.id FROM public.beat_plans bp));
CREATE POLICY p_beat_entries_insert_manager ON public.beat_entries
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role('admin')
              OR (public.has_role('manager')
                  AND plan_id IN (SELECT bp.id FROM public.beat_plans bp)));
CREATE POLICY p_beat_entries_update_manager ON public.beat_entries
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')
         OR (public.has_role('manager')
             AND plan_id IN (SELECT bp.id FROM public.beat_plans bp)))
  WITH CHECK (public.has_role('admin')
              OR (public.has_role('manager')
                  AND plan_id IN (SELECT bp.id FROM public.beat_plans bp)));
CREATE POLICY p_beat_entries_delete_admin ON public.beat_entries
  FOR DELETE TO authenticated USING (public.has_role('admin'));

-- ===========================================================================
-- 3. Customers, contacts and leads
-- ===========================================================================

CREATE POLICY p_customers_select ON public.customers
  FOR SELECT TO authenticated
  USING (territory_id IN (SELECT public.my_territory_ids())
         OR public.has_role('admin')
         OR public.has_role('auditor')
         OR (public.has_role('manager') AND (
              territory_id IN (
                SELECT ut.territory_id FROM public.user_territories ut
                 WHERE ut.user_id IN (SELECT public.get_report_ids(auth.uid())))
              OR owner_id IN (SELECT public.get_report_ids(auth.uid())))));
CREATE POLICY p_customers_insert ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role('admin') OR (
    source = 'field_registration'
    AND owner_id = auth.uid()
    AND registration_status = 'pending'
    AND status = 'pending_approval'
    AND (territory_id IS NULL OR territory_id IN (SELECT public.my_territory_ids()))));
CREATE POLICY p_customers_update ON public.customers
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')
         OR (owner_id = auth.uid() AND status = 'pending_approval'))
  WITH CHECK (public.has_role('admin')
              OR (owner_id = auth.uid() AND status = 'pending_approval'));

CREATE POLICY p_contacts_select ON public.contacts
  FOR SELECT TO authenticated
  USING (customer_id IN (SELECT c.id FROM public.customers c));
CREATE POLICY p_contacts_insert ON public.contacts
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role('admin')
              OR customer_id IN (SELECT c.id FROM public.customers c
                                  WHERE c.owner_id = auth.uid()
                                    AND c.status = 'pending_approval'));
CREATE POLICY p_contacts_update ON public.contacts
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')
         OR customer_id IN (SELECT c.id FROM public.customers c
                             WHERE c.owner_id = auth.uid()
                               AND c.status = 'pending_approval'))
  WITH CHECK (public.has_role('admin')
              OR customer_id IN (SELECT c.id FROM public.customers c
                                  WHERE c.owner_id = auth.uid()
                                    AND c.status = 'pending_approval'));
CREATE POLICY p_contacts_delete_admin ON public.contacts
  FOR DELETE TO authenticated USING (public.has_role('admin'));

CREATE POLICY p_leads_select ON public.leads
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid()
         OR owner_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_leads_insert ON public.leads
  FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
CREATE POLICY p_leads_update ON public.leads
  FOR UPDATE TO authenticated
  USING (public.has_role('admin') OR (owner_id = auth.uid() AND status = 'new'))
  WITH CHECK (public.has_role('admin') OR (owner_id = auth.uid() AND status = 'new'));

-- ===========================================================================
-- 4. Attendance and punches
-- ===========================================================================

CREATE POLICY p_attendance_select ON public.attendance
  FOR SELECT TO authenticated
  USING (employee_id = auth.uid()
         OR employee_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
-- Calculated rows are written by recompute_attendance (definer). Admin may
-- correct them via admin_recompute_attendance(), which writes an audit entry.

CREATE POLICY p_punches_select ON public.punches
  FOR SELECT TO authenticated
  USING (employee_id = auth.uid()
         OR employee_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_punches_insert_self ON public.punches
  FOR INSERT TO authenticated
  WITH CHECK (employee_id = auth.uid() AND sync_state IN ('pending','synced'));
CREATE POLICY p_punches_update ON public.punches
  FOR UPDATE TO authenticated
  USING (public.has_role('admin') OR (
    employee_id = auth.uid()
    AND sync_state = 'pending'
    AND NOT EXISTS (
      SELECT 1 FROM public.punch_exceptions pe
       WHERE pe.punch_id = punches.id AND pe.status <> 'pending')))
  WITH CHECK (public.has_role('admin') OR (
    employee_id = auth.uid()
    AND sync_state = 'pending'
    AND NOT EXISTS (
      SELECT 1 FROM public.punch_exceptions pe
       WHERE pe.punch_id = punches.id AND pe.status <> 'pending')));

CREATE POLICY p_punch_exceptions_select ON public.punch_exceptions
  FOR SELECT TO authenticated
  USING (employee_id = auth.uid()
         OR employee_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_punch_exceptions_insert ON public.punch_exceptions
  FOR INSERT TO authenticated
  WITH CHECK (employee_id = auth.uid()
              AND reason_code IS NOT NULL
              AND btrim(reason_code) <> '');
CREATE POLICY p_punch_exceptions_update ON public.punch_exceptions
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')
         OR (employee_id = auth.uid() AND status = 'pending'))
  WITH CHECK (public.has_role('admin')
              OR (employee_id = auth.uid() AND status = 'pending'));
-- Managers deliberately have NO update policy: a decision lives in approvals.

-- ===========================================================================
-- 5. Visits and evidence
-- ===========================================================================

CREATE POLICY p_visits_select ON public.visits
  FOR SELECT TO authenticated
  USING (employee_id = auth.uid()
         OR employee_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_visits_insert_self ON public.visits
  FOR INSERT TO authenticated WITH CHECK (employee_id = auth.uid());
CREATE POLICY p_visits_update ON public.visits
  FOR UPDATE TO authenticated
  USING (public.has_role('admin') OR (employee_id = auth.uid() AND status = 'open'))
  WITH CHECK (public.has_role('admin')
              OR (employee_id = auth.uid() AND status IN ('open','closed')));

CREATE POLICY p_visit_evidence_select ON public.visit_evidence
  FOR SELECT TO authenticated
  USING (visit_id IN (SELECT v.id FROM public.visits v));
CREATE POLICY p_visit_evidence_insert ON public.visit_evidence
  FOR INSERT TO authenticated
  WITH CHECK (
    visit_id IN (SELECT v.id FROM public.visits v
                  WHERE v.employee_id = auth.uid() AND v.status = 'open')
    AND (storage_path LIKE auth.uid()::text || '/%'
         OR storage_path LIKE public.current_org_id()::text || '/' || auth.uid()::text || '/%'));
CREATE POLICY p_visit_evidence_update ON public.visit_evidence
  FOR UPDATE TO authenticated
  USING (visit_id IN (SELECT v.id FROM public.visits v
                       WHERE v.employee_id = auth.uid() AND v.status = 'open'))
  WITH CHECK (visit_id IN (SELECT v.id FROM public.visits v
                            WHERE v.employee_id = auth.uid() AND v.status = 'open'));

-- ===========================================================================
-- 6. Work: tasks, activities, daily sales reports
-- ===========================================================================

CREATE POLICY p_tasks_select ON public.tasks
  FOR SELECT TO authenticated
  USING (assignee_id = auth.uid()
         OR creator_id = auth.uid()
         OR assignee_id IN (SELECT public.get_report_ids(auth.uid()))
         OR creator_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_tasks_insert ON public.tasks
  FOR INSERT TO authenticated
  -- The follow-up task trigger is SECURITY DEFINER and bypasses RLS, so clients
  -- do not need a 'from_visit' exception here (it would let them spoof an assignee).
  WITH CHECK (public.has_role('admin')
              OR (creator_id = auth.uid()
                  AND (assignee_id = auth.uid()
                       OR public.is_direct_report(assignee_id))));
CREATE POLICY p_tasks_update ON public.tasks
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')
         OR assignee_id = auth.uid()
         OR creator_id = auth.uid())
  WITH CHECK (public.has_role('admin')
              OR assignee_id = auth.uid()
              OR creator_id = auth.uid());

CREATE POLICY p_activities_select ON public.activities
  FOR SELECT TO authenticated
  USING (employee_id = auth.uid()
         OR employee_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_activities_insert ON public.activities
  FOR INSERT TO authenticated WITH CHECK (employee_id = auth.uid());
CREATE POLICY p_activities_update ON public.activities
  FOR UPDATE TO authenticated
  USING (employee_id = auth.uid()) WITH CHECK (employee_id = auth.uid());

CREATE POLICY p_dsr_select ON public.daily_sales_reports
  FOR SELECT TO authenticated
  USING (employee_id = auth.uid()
         OR employee_id IN (SELECT public.get_report_ids(auth.uid()))
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_dsr_insert ON public.daily_sales_reports
  FOR INSERT TO authenticated WITH CHECK (employee_id = auth.uid());
CREATE POLICY p_dsr_update ON public.daily_sales_reports
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')
         OR (employee_id = auth.uid() AND status IN ('draft','sent_back'))
         OR (public.has_role('manager')
             AND employee_id IN (SELECT public.get_report_ids(auth.uid()))))
  WITH CHECK (public.has_role('admin')
              OR (employee_id = auth.uid() AND status IN ('draft','sent_back','pending'))
              OR (public.has_role('manager')
                  AND employee_id IN (SELECT public.get_report_ids(auth.uid()))
                  AND status = 'sent_back'
                  AND remarks IS NOT NULL
                  AND btrim(remarks) <> ''));

-- ===========================================================================
-- 7. Approvals and audit of approvals
-- ===========================================================================

CREATE POLICY p_approvals_select ON public.approvals
  FOR SELECT TO authenticated
  USING (requester_id = auth.uid()
         OR assigned_to = auth.uid()
         OR public.has_role('admin')
         OR public.has_role('auditor'));
CREATE POLICY p_approvals_update ON public.approvals
  FOR UPDATE TO authenticated
  USING (public.has_role('admin') OR assigned_to = auth.uid())
  WITH CHECK (public.has_role('admin') OR assigned_to = auth.uid());
-- INSERT only via raise_approval(); DELETE never granted.

CREATE POLICY p_approval_audit_select ON public.approval_audit
  FOR SELECT TO authenticated
  USING (approver_id = auth.uid()
         OR approval_id IN (
           SELECT a.id FROM public.approvals a
            WHERE a.requester_id = auth.uid() OR a.assigned_to = auth.uid())
         OR public.has_role('admin')
         OR public.has_role('auditor'));
-- INSERT only by the decision trigger; UPDATE/DELETE blocked by trigger + no policy.

-- ===========================================================================
-- 8. Communications, system tables
-- ===========================================================================

CREATE POLICY p_notifications_select ON public.notifications
  FOR SELECT TO authenticated USING (recipient_id = auth.uid());
CREATE POLICY p_notifications_update ON public.notifications
  FOR UPDATE TO authenticated
  USING (recipient_id = auth.uid()) WITH CHECK (recipient_id = auth.uid());
-- INSERT is system-only (raise_notification / triggers / Edge Functions).

CREATE POLICY p_alert_rules_select ON public.alert_rules
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
CREATE POLICY p_alert_rules_insert_admin ON public.alert_rules
  FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
CREATE POLICY p_alert_rules_update_admin ON public.alert_rules
  FOR UPDATE TO authenticated
  USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));

CREATE POLICY p_dsr_audit_select ON public.audit_log
  FOR SELECT TO authenticated
  USING (public.has_role('admin') OR public.has_role('auditor'));

CREATE POLICY p_sync_queue_select ON public.sync_queue
  FOR SELECT TO authenticated
  USING (employee_id = auth.uid() OR public.has_role('admin'));
CREATE POLICY p_sync_queue_insert ON public.sync_queue
  FOR INSERT TO authenticated WITH CHECK (employee_id = auth.uid());
-- UPDATE/DELETE: service role only (it bypasses RLS); no app policy.
