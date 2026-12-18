-- 0011_comms.sql
-- Purpose: in-app notifications and the configurable rule-based alert thresholds.
-- Design reference: section 4.7. Safe to re-run.
--
-- Plain English: notifications are written by system functions, never freely by a
-- phone. A user may only mark their OWN message as read.

CREATE TABLE IF NOT EXISTS public.notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES public.organisations(id),
  recipient_id uuid NOT NULL REFERENCES public.profiles(id),
  event_type   public.notification_event NOT NULL,
  title        text NOT NULL,
  body         text,
  related_type text,
  related_id   uuid, -- polymorphic deep-link target; no FK by design
  deep_link    text,
  is_read      boolean DEFAULT false,
  read_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_inbox
  ON public.notifications (recipient_id, is_read, created_at DESC);

-- COM-04 thresholds. condition_json is intentionally flexible so thresholds can be
-- tuned without a code deploy (design Q8: DSR cut-off 21:00, approval SLA 24 h).
CREATE TABLE IF NOT EXISTS public.alert_rules (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES public.organisations(id),
  rule_type         public.alert_rule_type NOT NULL,
  condition_json    jsonb NOT NULL DEFAULT '{}',
  recipients_role   public.role_code[],
  recipient_user_ids uuid[],
  is_active         boolean DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_alert_rules_lookup
  ON public.alert_rules (org_id, is_active, rule_type);
