-- 050: talents manage their own availability (Phase 2)
--
-- Builds on 049. Talents add time off, recurring restrictions and "I can't
-- make it" reports in the portal, and reply to provisional work. Requests
-- that would affect booked work wait for an admin (platform setting
-- availability.holiday_approval, overridable per talent); the rest are
-- confirmed at once. Conflicts are announced once each (notified_at).
--
-- Safe to run twice.

BEGIN;

-- How a talent's portal requests are approved: 'default' follows the
-- platform setting; the others override it for this talent
ALTER TABLE talent_schedule_settings
  ADD COLUMN IF NOT EXISTS request_approval text NOT NULL DEFAULT 'default';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'talent_schedule_settings_request_approval_check') THEN
    ALTER TABLE talent_schedule_settings ADD CONSTRAINT talent_schedule_settings_request_approval_check
      CHECK (request_approval IN ('default', 'always', 'when_conflicting', 'never'));
  END IF;
END $$;

-- A talent's reply to provisional work, and "I can't make it" reports
ALTER TABLE talent_schedule_entries
  ADD COLUMN IF NOT EXISTS talent_response text,
  ADD COLUMN IF NOT EXISTS talent_response_note text,
  ADD COLUMN IF NOT EXISTS talent_responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_emergency boolean NOT NULL DEFAULT false;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'talent_schedule_entries_talent_response_check') THEN
    ALTER TABLE talent_schedule_entries ADD CONSTRAINT talent_schedule_entries_talent_response_check
      CHECK (talent_response IS NULL OR talent_response IN ('accepted', 'declined'));
  END IF;
END $$;

-- Each conflict is announced to the team once. Conflicts found before this
-- migration are already on the conflicts list, so they aren't announced.
ALTER TABLE talent_schedule_conflicts ADD COLUMN IF NOT EXISTS notified_at timestamptz;
UPDATE talent_schedule_conflicts SET notified_at = detected_at WHERE notified_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_schedule_conflicts_unnotified ON talent_schedule_conflicts (detected_at) WHERE notified_at IS NULL;

-- A text platform setting (JSON string), or the default
CREATE OR REPLACE FUNCTION schedule_setting_text(p_key text, p_default text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE v text;
BEGIN
  SELECT value #>> '{}' INTO v FROM platform_settings WHERE key = p_key;
  RETURN COALESCE(v, p_default);
EXCEPTION WHEN others THEN
  RETURN p_default;
END $$;

-- The approval rule for a talent's requests: always, when_conflicting or never
CREATE OR REPLACE FUNCTION schedule_request_policy(p_talent uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN s.request_approval IN ('always', 'when_conflicting', 'never') THEN s.request_approval
    ELSE COALESCE(NULLIF(schedule_setting_text('availability.holiday_approval', 'when_conflicting'), ''), 'when_conflicting')
  END
  FROM (SELECT 1) one
  LEFT JOIN talent_schedule_settings s ON s.talent_id = p_talent
$$;

-- Work (blocking, not a session) overlapping a time
CREATE OR REPLACE FUNCTION schedule_work_overlapping(p_talent uuid, p_from timestamptz, p_to timestamptz) RETURNS SETOF uuid
LANGUAGE sql STABLE AS $$
  SELECT id FROM talent_schedule_entries
  WHERE talent_id = p_talent
    AND parent_entry_id IS NULL
    AND schedule_is_work(category)
    AND schedule_is_blocking(status, hold_expires_at)
    AND tstzrange(blocked_start, blocked_end) && tstzrange(p_from, p_to)
$$;

-- Time off from the portal. Takes the talent's lock, counts the work it
-- would affect, and saves it as confirmed or awaiting approval by the
-- talent's rule. A report that they can't make it ("emergency") is always
-- saved as confirmed: the work is affected either way and the team needs
-- to act. Never refused; any clash becomes a conflict.
CREATE OR REPLACE FUNCTION schedule_portal_time_off(
  p_talent uuid,
  p_starts timestamptz,
  p_ends timestamptz,
  p_all_day boolean,
  p_category text,
  p_note text,
  p_created_by uuid,
  p_emergency boolean DEFAULT false
) RETURNS TABLE (entry_id uuid, entry_status text, affected integer)
LANGUAGE plpgsql AS $$
DECLARE
  v_affected integer;
  v_policy text;
  v_status text;
  v_id uuid;
BEGIN
  IF p_talent IS NULL OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
     OR p_category NOT IN ('holiday', 'personal', 'unavailable') THEN
    RAISE EXCEPTION 'INVALID_RESERVATION';
  END IF;
  PERFORM schedule_lock_talent(p_talent);
  SELECT count(*) INTO v_affected FROM schedule_work_overlapping(p_talent, p_starts, p_ends);
  v_policy := schedule_request_policy(p_talent);
  v_status := CASE
    WHEN p_emergency THEN 'confirmed'
    WHEN v_policy = 'always' THEN 'pending_approval'
    WHEN v_policy = 'when_conflicting' AND v_affected > 0 THEN 'pending_approval'
    ELSE 'confirmed'
  END;
  INSERT INTO talent_schedule_entries (
    talent_id, starts_at, ends_at, all_day, category, status, source_type, private_reason, is_emergency, created_by
  ) VALUES (
    p_talent, p_starts, p_ends, p_all_day, p_category, v_status, 'portal_request', NULLIF(p_note, ''), p_emergency, p_created_by
  )
  RETURNING id INTO v_id;
  PERFORM schedule_detect_conflicts(v_id);
  RETURN QUERY SELECT v_id, v_status, v_affected;
END $$;

-- Upcoming work (next p_days days) that a recurring restriction would
-- cover: shown before it's approved, and decides whether a talent's rule
-- needs approval
CREATE OR REPLACE FUNCTION schedule_rule_affected_work(
  p_talent uuid,
  p_weekdays smallint[],
  p_start_time time,
  p_end_time time,
  p_valid_from date,
  p_valid_until date,
  p_days integer DEFAULT 365
) RETURNS SETOF uuid
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT e.id
  FROM talent_schedule_entries e
  CROSS JOIN LATERAL generate_series(
    ((e.blocked_start AT TIME ZONE 'Europe/London')::date - 1)::timestamp,
    ((e.blocked_end AT TIME ZONE 'Europe/London')::date)::timestamp,
    interval '1 day'
  ) AS g(d)
  WHERE e.talent_id = p_talent
    AND e.parent_entry_id IS NULL
    AND schedule_is_work(e.category)
    AND schedule_is_blocking(e.status, e.hold_expires_at)
    AND e.blocked_end > now()
    AND e.blocked_start < now() + make_interval(days => p_days)
    AND g.d::date >= p_valid_from
    AND (p_valid_until IS NULL OR g.d::date <= p_valid_until)
    AND EXTRACT(DOW FROM g.d)::smallint = ANY (p_weekdays)
    AND tstzrange(
      (g.d::date + COALESCE(p_start_time, time '00:00')) AT TIME ZONE 'Europe/London',
      CASE WHEN p_start_time IS NULL
        THEN (g.d::date + 1)::timestamp AT TIME ZONE 'Europe/London'
        ELSE (g.d::date + p_end_time) AT TIME ZONE 'Europe/London'
      END
    ) && tstzrange(e.blocked_start, e.blocked_end)
$$;

-- Claim the conflicts not yet announced (each is returned once, ever)
CREATE OR REPLACE FUNCTION schedule_claim_unnotified_conflicts(p_limit integer DEFAULT 100) RETURNS SETOF uuid
LANGUAGE sql AS $$
  UPDATE talent_schedule_conflicts SET notified_at = now()
  WHERE id IN (
    SELECT id FROM talent_schedule_conflicts
    WHERE notified_at IS NULL AND status = 'open'
    ORDER BY detected_at
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  RETURNING id
$$;

COMMIT;
