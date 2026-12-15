-- 066: talents' own calendars (6d, Spec B §13)
--
-- A talent pastes the private iCal link of their own calendar (Google,
-- Outlook, Apple...). Every hour it's read and each busy time becomes a
-- "Busy (own calendar)" entry in the central schedule (source_type
-- external_calendar, category personal), so it blocks bookings and a clash
-- with work raises a conflict like time off does. Only times are kept:
-- never the events' titles, places or notes.
--
-- The link works like a password, so it's stored encrypted by the app; the
-- database only ever sees the ciphertext and a short hint (the host).
--
-- Behind the availability_external_calendars switch (off), which also needs
-- availability_central. Safe to run twice.

BEGIN;

CREATE TABLE IF NOT EXISTS talent_external_calendars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  talent_id uuid NOT NULL UNIQUE REFERENCES talents(id) ON DELETE CASCADE,
  url_encrypted text NOT NULL,
  url_hint text NOT NULL, -- e.g. "calendar.google.com"; the link itself is never shown back
  last_attempt_at timestamptz,
  last_synced_at timestamptz,
  last_error text,
  failures integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
  busy_count integer NOT NULL DEFAULT 0 CHECK (busy_count >= 0),
  warnings text[] NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_external_calendars_due ON talent_external_calendars (last_attempt_at NULLS FIRST);

-- Apply one read of a calendar: add or update each busy time, and release the
-- ones that are no longer there (from p_from on: earlier ones are history).
-- Each busy time is keyed by the calendar and the occurrence, so a moved event
-- updates in place. Conflicts are found by schedule_upsert_mirrored and
-- schedule_release as for every other source. Returns the busy times kept.
CREATE OR REPLACE FUNCTION external_calendar_apply(
  p_calendar uuid, p_keys text[], p_starts timestamptz[], p_ends timestamptz[], p_all_day boolean[], p_from timestamptz
) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  c talent_external_calendars;
  v_ids text[];
  r record;
BEGIN
  SELECT * INTO c FROM talent_external_calendars WHERE id = p_calendar FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF cardinality(p_keys) IS DISTINCT FROM cardinality(p_starts) OR cardinality(p_keys) IS DISTINCT FROM cardinality(p_ends)
     OR cardinality(p_keys) IS DISTINCT FROM cardinality(p_all_day) THEN
    RAISE EXCEPTION 'BAD_INPUT';
  END IF;

  SELECT coalesce(array_agg(c.id::text || ':' || md5(k)), '{}') INTO v_ids FROM unnest(p_keys) AS k;

  FOR r IN SELECT * FROM unnest(p_keys, p_starts, p_ends, p_all_day) AS x(k, s, e, a) LOOP
    PERFORM schedule_upsert_mirrored(
      'external_calendar', c.id::text || ':' || md5(r.k), c.talent_id, r.s, r.e, r.a,
      'personal', 'confirmed', 'Busy (own calendar)', NULL, NULL, false, NULL
    );
  END LOOP;

  FOR r IN
    SELECT source_id FROM talent_schedule_entries
    WHERE source_type = 'external_calendar' AND talent_id = c.talent_id
      AND source_id LIKE c.id::text || ':%'
      AND status NOT IN ('released', 'cancelled')
      AND ends_at > p_from
      AND NOT (source_id = ANY (v_ids))
  LOOP
    PERFORM schedule_release('external_calendar', r.source_id, '{}');
  END LOOP;

  RETURN cardinality(p_keys);
END $$;

-- Disconnecting: release every busy time it made, then forget the link
CREATE OR REPLACE FUNCTION external_calendar_remove(p_calendar uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  c talent_external_calendars;
  r record;
BEGIN
  SELECT * INTO c FROM talent_external_calendars WHERE id = p_calendar FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  FOR r IN
    SELECT source_id FROM talent_schedule_entries
    WHERE source_type = 'external_calendar' AND talent_id = c.talent_id
      AND source_id LIKE c.id::text || ':%' AND status NOT IN ('released', 'cancelled')
  LOOP
    PERFORM schedule_release('external_calendar', r.source_id, '{}');
  END LOOP;
  DELETE FROM talent_external_calendars WHERE id = p_calendar;
END $$;

INSERT INTO feature_flags (key, enabled) VALUES ('availability_external_calendars', false) ON CONFLICT (key) DO NOTHING;

COMMIT;
