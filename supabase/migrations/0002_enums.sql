-- 0002_enums.sql
-- Purpose: define the stable "closed list" value domains (design section 4.1).
-- Plain English: an enum is a fixed dropdown baked into the database, so a typo
-- like 'presents' cannot be saved. Values that admins must change at runtime
-- (visit purpose, outcome, reasons) are rows in `picklists`, NOT enums.
--
-- Safe to re-run: each type is created only when it does not already exist.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'role_code' AND n.nspname = 'public') THEN
    CREATE TYPE public.role_code AS ENUM ('employee', 'manager', 'admin', 'finance', 'auditor');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'attendance_status' AND n.nspname = 'public') THEN
    CREATE TYPE public.attendance_status AS ENUM (
      'present_field', 'present_office', 'absent', 'late', 'early_out',
      'half_day', 'leave', 'holiday', 'week_off'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'punch_type' AND n.nspname = 'public') THEN
    CREATE TYPE public.punch_type AS ENUM ('in', 'out');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'punch_source' AND n.nspname = 'public') THEN
    CREATE TYPE public.punch_source AS ENUM (
      'geofenced', 'field_reason', 'exception_approved', 'offline_synced', 'regularized'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'request_type' AND n.nspname = 'public') THEN
    CREATE TYPE public.request_type AS ENUM (
      'geofence_exception', 'field_punch', 'regularization', 'new_customer'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'request_status' AND n.nspname = 'public') THEN
    CREATE TYPE public.request_status AS ENUM (
      'draft', 'pending', 'approved', 'rejected', 'sent_back'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'approval_type' AND n.nspname = 'public') THEN
    CREATE TYPE public.approval_type AS ENUM (
      'attendance_exception', 'regularization', 'field_punch', 'new_customer'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'visit_status' AND n.nspname = 'public') THEN
    CREATE TYPE public.visit_status AS ENUM ('open', 'closed', 'void');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'visit_purpose_group' AND n.nspname = 'public') THEN
    CREATE TYPE public.visit_purpose_group AS ENUM (
      'routine_call', 'collection', 'complaint', 'demo', 'installation', 'audit', 'sample'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'task_status' AND n.nspname = 'public') THEN
    CREATE TYPE public.task_status AS ENUM ('open', 'in_progress', 'done', 'deferred');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'task_source' AND n.nspname = 'public') THEN
    CREATE TYPE public.task_source AS ENUM ('manual', 'from_visit', 'from_alert');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'notification_event' AND n.nspname = 'public') THEN
    CREATE TYPE public.notification_event AS ENUM (
      'approval_pending', 'approval_decided', 'geofence_breach', 'missed_punch',
      'missed_visit', 'overdue_task', 'low_coverage', 'dsr_cutoff', 'device_unregistered'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'alert_rule_type' AND n.nspname = 'public') THEN
    CREATE TYPE public.alert_rule_type AS ENUM (
      'geofence_breach', 'missed_punch', 'idle', 'missed_visit',
      'overdue_task', 'low_coverage', 'dsr_cutoff'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'sync_state' AND n.nspname = 'public') THEN
    CREATE TYPE public.sync_state AS ENUM (
      'local_only', 'pending', 'synced', 'conflict', 'failed'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'consent_type' AND n.nspname = 'public') THEN
    CREATE TYPE public.consent_type AS ENUM ('location', 'camera', 'storage', 'tracking');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'evidence_type' AND n.nspname = 'public') THEN
    CREATE TYPE public.evidence_type AS ENUM ('image', 'pdf', 'other');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'geofence_type' AND n.nspname = 'public') THEN
    CREATE TYPE public.geofence_type AS ENUM ('office', 'plant', 'warehouse', 'customer_site');
  END IF;
END
$$;
