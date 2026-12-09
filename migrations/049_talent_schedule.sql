-- 049: central talent schedule
--
-- One authoritative schedule per talent for every kind of commitment
-- (docs/superpowers/specs/2026-12-09-versatalent-creative-assessment.md §3).
--
-- talent_schedule_entries   every commitment or block, with buffers
-- talent_schedule_rules     recurring restrictions (e.g. every Monday)
-- talent_schedule_settings  per-talent buffers and suspension
-- talent_schedule_conflicts clashes found, for an admin to resolve
-- talent_schedule_history   every change to an entry
--
-- Existing data is mirrored in, not moved: triggers on bookings, events and
-- talent_availability keep their entries in step, so every existing screen
-- and API keeps working unchanged. Entries are keyed by their source
-- (source_type, source_id, talent_id), so edits never create duplicates.
--
-- Two kinds of protection:
-- - New work reserved through schedule_reserve() (Creative productions,
--   sessions, checkout holds, manual external bookings) is refused if it
--   clashes with anything. It takes a per-talent lock first, so two
--   simultaneous reservations can't both pass the check, and an exclusion
--   constraint backs it up.
-- - Mirrored bookings keep today's rule: a manager can knowingly save a
--   clash ("save anyway"). Those, and personal blocks added over existing
--   work (a model's emergency, a holiday), are never refused; they create a
--   talent_schedule_conflicts row instead.
--
-- Safe to run twice.

BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS talent_schedule_settings (
  talent_id uuid PRIMARY KEY REFERENCES talents(id) ON DELETE CASCADE,
  prep_minutes integer CHECK (prep_minutes IS NULL OR prep_minutes BETWEEN 0 AND 480),
  travel_before_minutes integer CHECK (travel_before_minutes IS NULL OR travel_before_minutes BETWEEN 0 AND 720),
  travel_after_minutes integer CHECK (travel_after_minutes IS NULL OR travel_after_minutes BETWEEN 0 AND 720),
  suspended boolean NOT NULL DEFAULT false, -- no new bookings
  suspended_reason text,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS talent_schedule_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  talent_id uuid NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'unavailable' CHECK (category IN ('unavailable', 'personal', 'admin_block')),
  weekdays smallint[] NOT NULL CHECK (cardinality(weekdays) > 0 AND weekdays <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[]), -- 0 = Sunday
  start_time time, -- London time; both empty = all day
  end_time time,
  valid_from date NOT NULL,
  valid_until date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_approval', 'rejected', 'ended')),
  internal_note text,
  private_reason text, -- never shown to customers
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((start_time IS NULL) = (end_time IS NULL)),
  CHECK (start_time IS NULL OR end_time > start_time),
  CHECK (valid_until IS NULL OR valid_until >= valid_from)
);
CREATE INDEX IF NOT EXISTS idx_schedule_rules_talent ON talent_schedule_rules (talent_id) WHERE status IN ('active', 'pending_approval');

CREATE TABLE IF NOT EXISTS talent_schedule_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  talent_id uuid NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL, -- when the talent must be there
  ends_at timestamptz NOT NULL,
  all_day boolean NOT NULL DEFAULT false, -- London midnight to midnight
  prep_minutes integer NOT NULL DEFAULT 0 CHECK (prep_minutes >= 0),
  travel_before_minutes integer NOT NULL DEFAULT 0 CHECK (travel_before_minutes >= 0),
  travel_after_minutes integer NOT NULL DEFAULT 0 CHECK (travel_after_minutes >= 0),
  -- The whole committed time, buffers included (set by a trigger)
  blocked_start timestamptz NOT NULL,
  blocked_end timestamptz NOT NULL,
  category text NOT NULL CHECK (category IN (
    -- work
    'creative_production', 'creative_session', 'external_booking', 'event', 'fashion_show', 'rehearsal_fitting', 'travel', 'hold',
    -- not work
    'holiday', 'personal', 'unavailable', 'admin_block'
  )),
  status text NOT NULL CHECK (status IN ('provisional', 'confirmed', 'hold', 'pending_approval', 'rejected', 'released', 'cancelled')),
  hold_expires_at timestamptz,
  enforce_exclusive boolean NOT NULL DEFAULT false, -- reserved through schedule_reserve()
  source_type text NOT NULL CHECK (source_type IN (
    'booking', 'event', 'unavailability', 'manual', 'creative_production', 'creative_session', 'creative_hold', 'portal_request', 'external_calendar'
  )),
  source_id text NOT NULL DEFAULT gen_random_uuid()::text,
  parent_entry_id uuid REFERENCES talent_schedule_entries(id) ON DELETE CASCADE, -- a session inside a production day
  title text, -- internal label; never shown to customers
  location text,
  internal_note text,
  private_reason text, -- never shown to customers
  needs_review boolean NOT NULL DEFAULT false,
  review_reason text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (status <> 'hold' OR hold_expires_at IS NOT NULL),
  UNIQUE (source_type, source_id, talent_id)
);
CREATE INDEX IF NOT EXISTS idx_schedule_entries_talent_range ON talent_schedule_entries USING gist (talent_id, tstzrange(blocked_start, blocked_end));
CREATE INDEX IF NOT EXISTS idx_schedule_entries_range ON talent_schedule_entries USING gist (tstzrange(starts_at, ends_at));
CREATE INDEX IF NOT EXISTS idx_schedule_entries_parent ON talent_schedule_entries (parent_entry_id) WHERE parent_entry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_schedule_entries_review ON talent_schedule_entries (starts_at) WHERE needs_review;
CREATE INDEX IF NOT EXISTS idx_schedule_entries_holds ON talent_schedule_entries (hold_expires_at) WHERE status = 'hold';

CREATE TABLE IF NOT EXISTS talent_schedule_conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  talent_id uuid NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
  entry_id uuid NOT NULL REFERENCES talent_schedule_entries(id) ON DELETE CASCADE, -- the newer or changed entry
  other_entry_id uuid NOT NULL REFERENCES talent_schedule_entries(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('double_booking', 'unavailable_vs_work')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolution text,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  detected_at timestamptz NOT NULL DEFAULT now(),
  CHECK (entry_id <> other_entry_id)
);
-- One open conflict per pair, whichever way round
CREATE UNIQUE INDEX IF NOT EXISTS uq_schedule_conflicts_open_pair ON talent_schedule_conflicts
  (LEAST(entry_id, other_entry_id), GREATEST(entry_id, other_entry_id)) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_schedule_conflicts_open ON talent_schedule_conflicts (detected_at DESC) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS talent_schedule_history (
  id bigserial PRIMARY KEY,
  entry_id uuid NOT NULL, -- no foreign key: history outlives the entry
  talent_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('created', 'updated', 'deleted')),
  before jsonb,
  after jsonb,
  actor_user_id uuid, -- null = the system (mirrored from a booking or event, or a hold expiring)
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_schedule_history_entry ON talent_schedule_history (entry_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_schedule_history_talent ON talent_schedule_history (talent_id, changed_at DESC);

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION schedule_is_work(p_category text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT p_category IN ('creative_production', 'creative_session', 'external_booking', 'event', 'fashion_show', 'rehearsal_fitting', 'travel', 'hold')
$$;

-- Does this entry make the talent unavailable right now? Pending requests
-- count: unconfirmed availability is never treated as available.
CREATE OR REPLACE FUNCTION schedule_is_blocking(p_status text, p_hold_expires_at timestamptz) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT p_status IN ('confirmed', 'provisional', 'pending_approval') OR (p_status = 'hold' AND p_hold_expires_at > now())
$$;

-- A whole-number platform setting, or the default if missing or unreadable
CREATE OR REPLACE FUNCTION schedule_setting_int(p_key text, p_default integer) RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE v integer;
BEGIN
  SELECT (value #>> '{}')::integer INTO v FROM platform_settings WHERE key = p_key;
  RETURN COALESCE(v, p_default);
EXCEPTION WHEN others THEN
  RETURN p_default;
END $$;

-- Serialises every change to one talent's schedule (held until commit)
CREATE OR REPLACE FUNCTION schedule_lock_talent(p_talent uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('talent_schedule:' || p_talent::text, 0))
$$;

-- Do the talent's recurring rules block any of this time?
CREATE OR REPLACE FUNCTION schedule_rules_block(p_talent uuid, p_from timestamptz, p_to timestamptz) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1
    FROM talent_schedule_rules r
    CROSS JOIN LATERAL generate_series(
      ((p_from AT TIME ZONE 'Europe/London')::date - 1)::timestamp,
      ((p_to AT TIME ZONE 'Europe/London')::date)::timestamp,
      interval '1 day'
    ) AS g(d)
    WHERE r.talent_id = p_talent
      AND r.status IN ('active', 'pending_approval')
      AND g.d::date >= r.valid_from
      AND (r.valid_until IS NULL OR g.d::date <= r.valid_until)
      AND EXTRACT(DOW FROM g.d)::smallint = ANY (r.weekdays)
      AND tstzrange(
        (g.d::date + COALESCE(r.start_time, time '00:00')) AT TIME ZONE 'Europe/London',
        CASE WHEN r.start_time IS NULL
          THEN (g.d::date + 1)::timestamp AT TIME ZONE 'Europe/London'
          ELSE (g.d::date + r.end_time) AT TIME ZONE 'Europe/London'
        END
      ) && tstzrange(p_from, p_to)
  )
$$;

-- ---------------------------------------------------------------------------
-- Entry triggers: blocked range, history
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION schedule_entry_before_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.blocked_start := NEW.starts_at - make_interval(mins => NEW.prep_minutes + NEW.travel_before_minutes);
  NEW.blocked_end := NEW.ends_at + make_interval(mins => NEW.travel_after_minutes);
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_schedule_entry_before_write ON talent_schedule_entries;
CREATE TRIGGER trg_schedule_entry_before_write
  BEFORE INSERT OR UPDATE ON talent_schedule_entries
  FOR EACH ROW EXECUTE FUNCTION schedule_entry_before_write();

-- The app sets versatalent.actor_id in the same transaction as a change
CREATE OR REPLACE FUNCTION schedule_entry_history() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_actor uuid;
BEGIN
  BEGIN
    v_actor := NULLIF(current_setting('versatalent.actor_id', true), '')::uuid;
  EXCEPTION WHEN others THEN
    v_actor := NULL;
  END;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO talent_schedule_history (entry_id, talent_id, action, after, actor_user_id)
    VALUES (NEW.id, NEW.talent_id, 'created', to_jsonb(NEW), v_actor);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(OLD) - 'updated_at') = (to_jsonb(NEW) - 'updated_at') THEN
      RETURN NEW;
    END IF;
    INSERT INTO talent_schedule_history (entry_id, talent_id, action, before, after, actor_user_id)
    VALUES (NEW.id, NEW.talent_id, 'updated', to_jsonb(OLD), to_jsonb(NEW), v_actor);
    RETURN NEW;
  ELSE
    INSERT INTO talent_schedule_history (entry_id, talent_id, action, before, actor_user_id)
    VALUES (OLD.id, OLD.talent_id, 'deleted', to_jsonb(OLD), v_actor);
    RETURN OLD;
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_schedule_entry_history ON talent_schedule_entries;
CREATE TRIGGER trg_schedule_entry_history
  AFTER INSERT OR UPDATE OR DELETE ON talent_schedule_entries
  FOR EACH ROW EXECUTE FUNCTION schedule_entry_history();

-- ---------------------------------------------------------------------------
-- Overlap constraints (the backstop behind schedule_reserve)
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  -- Reserved work never overlaps other reserved work for the same talent
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'talent_schedule_no_double_booking') THEN
    ALTER TABLE talent_schedule_entries ADD CONSTRAINT talent_schedule_no_double_booking
      EXCLUDE USING gist (talent_id WITH =, tstzrange(blocked_start, blocked_end) WITH &&)
      WHERE (enforce_exclusive AND parent_entry_id IS NULL AND status IN ('confirmed', 'provisional', 'hold'));
  END IF;
  -- Sessions inside one production day never overlap each other
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'talent_schedule_no_overlapping_sessions') THEN
    ALTER TABLE talent_schedule_entries ADD CONSTRAINT talent_schedule_no_overlapping_sessions
      EXCLUDE USING gist (parent_entry_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
      WHERE (parent_entry_id IS NOT NULL AND status IN ('confirmed', 'provisional', 'hold'));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Conflict detection
-- ---------------------------------------------------------------------------

-- Re-check one entry: close its open conflicts that no longer apply, and
-- record any new ones. Sessions are skipped: their production day carries
-- any clash. Two personal blocks overlapping isn't a conflict.
CREATE OR REPLACE FUNCTION schedule_detect_conflicts(p_entry uuid) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  e talent_schedule_entries;
  v_new integer := 0;
BEGIN
  SELECT * INTO e FROM talent_schedule_entries WHERE id = p_entry;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  UPDATE talent_schedule_conflicts c
  SET status = 'resolved', resolution = 'Cleared automatically: the times changed or an entry was released', resolved_at = now()
  WHERE c.status = 'open'
    AND (c.entry_id = e.id OR c.other_entry_id = e.id)
    AND NOT EXISTS (
      SELECT 1 FROM talent_schedule_entries a, talent_schedule_entries b
      WHERE a.id = c.entry_id AND b.id = c.other_entry_id
        AND schedule_is_blocking(a.status, a.hold_expires_at)
        AND schedule_is_blocking(b.status, b.hold_expires_at)
        AND tstzrange(a.blocked_start, a.blocked_end) && tstzrange(b.blocked_start, b.blocked_end)
    );

  IF NOT schedule_is_blocking(e.status, e.hold_expires_at) OR e.parent_entry_id IS NOT NULL THEN
    RETURN 0;
  END IF;

  INSERT INTO talent_schedule_conflicts (talent_id, entry_id, other_entry_id, kind)
  SELECT e.talent_id, e.id, o.id,
    CASE WHEN schedule_is_work(e.category) AND schedule_is_work(o.category) THEN 'double_booking' ELSE 'unavailable_vs_work' END
  FROM talent_schedule_entries o
  WHERE o.talent_id = e.talent_id
    AND o.id <> e.id
    AND o.parent_entry_id IS NULL
    AND schedule_is_blocking(o.status, o.hold_expires_at)
    AND tstzrange(o.blocked_start, o.blocked_end) && tstzrange(e.blocked_start, e.blocked_end)
    AND (schedule_is_work(e.category) OR schedule_is_work(o.category))
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_new = ROW_COUNT;
  RETURN v_new;
END $$;

-- Release a source's entries, except for the talents still on it
CREATE OR REPLACE FUNCTION schedule_release(p_source_type text, p_source_id text, p_keep uuid[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT id FROM talent_schedule_entries
    WHERE source_type = p_source_type AND source_id = p_source_id
      AND NOT (talent_id = ANY (p_keep))
      AND status NOT IN ('released', 'cancelled')
  LOOP
    UPDATE talent_schedule_entries SET status = 'released' WHERE id = r.id;
    PERFORM schedule_detect_conflicts(r.id);
  END LOOP;
END $$;

-- Create or update a mirrored entry. Buffers are set when it's first made
-- (from the talent's settings, then the platform defaults; work only) and
-- then left alone, so an admin's adjustment to them sticks.
CREATE OR REPLACE FUNCTION schedule_upsert_mirrored(
  p_source_type text, p_source_id text, p_talent uuid,
  p_starts timestamptz, p_ends timestamptz, p_all_day boolean,
  p_category text, p_status text,
  p_title text, p_location text, p_private_reason text,
  p_needs_review boolean, p_review_reason text
) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  s talent_schedule_settings;
  v_prep integer := 0;
  v_before integer := 0;
  v_after integer := 0;
  v_id uuid;
BEGIN
  PERFORM schedule_lock_talent(p_talent);
  IF schedule_is_work(p_category) THEN
    SELECT * INTO s FROM talent_schedule_settings WHERE talent_id = p_talent;
    v_prep := COALESCE(s.prep_minutes, schedule_setting_int('availability.default_prep_minutes', 30));
    v_before := COALESCE(s.travel_before_minutes, schedule_setting_int('availability.default_travel_before_minutes', 0));
    v_after := COALESCE(s.travel_after_minutes, schedule_setting_int('availability.default_travel_after_minutes', 0));
  END IF;

  INSERT INTO talent_schedule_entries AS t (
    talent_id, starts_at, ends_at, all_day, prep_minutes, travel_before_minutes, travel_after_minutes,
    category, status, source_type, source_id, title, location, private_reason, needs_review, review_reason
  ) VALUES (
    p_talent, p_starts, p_ends, p_all_day, v_prep, v_before, v_after,
    p_category, p_status, p_source_type, p_source_id, p_title, p_location, p_private_reason, p_needs_review, p_review_reason
  )
  ON CONFLICT (source_type, source_id, talent_id) DO UPDATE SET
    starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, all_day = EXCLUDED.all_day,
    category = EXCLUDED.category, status = EXCLUDED.status, title = EXCLUDED.title, location = EXCLUDED.location,
    private_reason = EXCLUDED.private_reason, needs_review = EXCLUDED.needs_review, review_reason = EXCLUDED.review_reason
  WHERE (t.starts_at, t.ends_at, t.all_day, t.category, t.status, t.title, t.location, t.private_reason, t.needs_review, t.review_reason)
    IS DISTINCT FROM
    (EXCLUDED.starts_at, EXCLUDED.ends_at, EXCLUDED.all_day, EXCLUDED.category, EXCLUDED.status, EXCLUDED.title, EXCLUDED.location,
     EXCLUDED.private_reason, EXCLUDED.needs_review, EXCLUDED.review_reason)
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RETURN (SELECT id FROM talent_schedule_entries WHERE source_type = p_source_type AND source_id = p_source_id AND talent_id = p_talent);
  END IF;
  PERFORM schedule_detect_conflicts(v_id);
  RETURN v_id;
END $$;

-- ---------------------------------------------------------------------------
-- Mirroring existing data
-- ---------------------------------------------------------------------------

-- Talent bookings (gigs). Cancelled or deleted: released.
CREATE OR REPLACE FUNCTION schedule_sync_booking(p_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE b bookings;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_id;
  IF NOT FOUND OR b.status = 'cancelled' THEN
    PERFORM schedule_release('booking', p_id::text, ARRAY[]::uuid[]);
    RETURN;
  END IF;
  PERFORM schedule_release('booking', p_id::text, ARRAY[b.talent_id]);
  PERFORM schedule_upsert_mirrored(
    'booking', p_id::text, b.talent_id, b.starts_at, b.ends_at, false,
    CASE WHEN b.event_id IS NULL THEN 'external_booking' ELSE 'event' END,
    CASE WHEN b.status = 'hold' THEN 'provisional' ELSE 'confirmed' END,
    b.title, b.location, NULL, false, NULL
  );
END $$;

-- Events: one entry per talent actually on the event (events.talent_ids).
-- A talent with their own booking for the event is covered by that booking
-- instead. Missing or impossible end times use the default length and are
-- flagged for review. Cancelled or deleted: released.
CREATE OR REPLACE FUNCTION schedule_sync_event(p_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  ev events;
  v_end timestamptz;
  v_review boolean := false;
  v_reason text;
  v_talents uuid[];
  v_talent uuid;
BEGIN
  SELECT * INTO ev FROM events WHERE id = p_id;
  IF NOT FOUND OR ev.status = 'cancelled' THEN
    PERFORM schedule_release('event', p_id::text, ARRAY[]::uuid[]);
    RETURN;
  END IF;

  SELECT COALESCE(array_agg(t.id), ARRAY[]::uuid[]) INTO v_talents
  FROM talents t
  WHERE t.id::text = ANY (COALESCE(ev.talent_ids, ARRAY[]::text[]))
    AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.event_id = ev.id AND b.talent_id = t.id AND b.status <> 'cancelled');

  IF ev.end_time IS NULL THEN
    v_end := ev.start_time + make_interval(mins => schedule_setting_int('availability.default_event_minutes', 240));
    v_review := true;
    v_reason := 'No end time on the event: the default length is assumed';
  ELSIF ev.end_time <= ev.start_time THEN
    v_end := ev.start_time + make_interval(mins => schedule_setting_int('availability.default_event_minutes', 240));
    v_review := true;
    v_reason := 'The event ends before it starts: the default length is assumed';
  ELSE
    v_end := ev.end_time;
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(COALESCE(ev.talent_ids, ARRAY[]::text[])) x
    WHERE NOT EXISTS (SELECT 1 FROM talents t WHERE t.id::text = x)
  ) THEN
    v_review := true;
    v_reason := concat_ws('; ', v_reason, 'Some talent listed on the event no longer exist');
  END IF;

  PERFORM schedule_release('event', p_id::text, v_talents);
  FOREACH v_talent IN ARRAY v_talents LOOP
    PERFORM schedule_upsert_mirrored(
      'event', p_id::text, v_talent, ev.start_time, v_end, false, 'event', 'confirmed',
      ev.title, NULLIF(ev.venue ->> 'name', ''), NULL, v_review, v_reason
    );
  END LOOP;
END $$;

-- Unavailable days (talent_availability): all-day London entries.
-- "Maybe unavailable" (tentative) is provisional, which still blocks.
CREATE OR REPLACE FUNCTION schedule_sync_unavailability(p_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE a talent_availability;
BEGIN
  SELECT * INTO a FROM talent_availability WHERE id = p_id;
  IF NOT FOUND THEN
    PERFORM schedule_release('unavailability', p_id::text, ARRAY[]::uuid[]);
    RETURN;
  END IF;
  PERFORM schedule_release('unavailability', p_id::text, ARRAY[a.talent_id]);
  PERFORM schedule_upsert_mirrored(
    'unavailability', p_id::text, a.talent_id,
    a.starts_on::timestamp AT TIME ZONE 'Europe/London',
    (a.ends_on + 1)::timestamp AT TIME ZONE 'Europe/London',
    true, 'unavailable', CASE WHEN a.kind = 'tentative' THEN 'provisional' ELSE 'confirmed' END,
    NULL, NULL, a.note, false, NULL
  );
END $$;

CREATE OR REPLACE FUNCTION schedule_bookings_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM schedule_sync_booking(OLD.id);
    IF OLD.event_id IS NOT NULL THEN PERFORM schedule_sync_event(OLD.event_id); END IF;
    RETURN OLD;
  END IF;
  PERFORM schedule_sync_booking(NEW.id);
  IF NEW.event_id IS NOT NULL THEN PERFORM schedule_sync_event(NEW.event_id); END IF;
  IF TG_OP = 'UPDATE' AND OLD.event_id IS NOT NULL AND OLD.event_id IS DISTINCT FROM NEW.event_id THEN
    PERFORM schedule_sync_event(OLD.event_id);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_bookings_schedule ON bookings;
CREATE TRIGGER trg_bookings_schedule
  AFTER INSERT OR DELETE OR UPDATE OF talent_id, starts_at, ends_at, status, event_id, title, location ON bookings
  FOR EACH ROW EXECUTE FUNCTION schedule_bookings_changed();

CREATE OR REPLACE FUNCTION schedule_events_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM schedule_sync_event(CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

DROP TRIGGER IF EXISTS trg_events_schedule ON events;
CREATE TRIGGER trg_events_schedule
  AFTER INSERT OR DELETE OR UPDATE OF start_time, end_time, status, talent_ids, title, venue ON events
  FOR EACH ROW EXECUTE FUNCTION schedule_events_changed();

CREATE OR REPLACE FUNCTION schedule_unavailability_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM schedule_sync_unavailability(CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

DROP TRIGGER IF EXISTS trg_talent_availability_schedule ON talent_availability;
CREATE TRIGGER trg_talent_availability_schedule
  AFTER INSERT OR UPDATE OR DELETE ON talent_availability
  FOR EACH ROW EXECUTE FUNCTION schedule_unavailability_changed();

-- ---------------------------------------------------------------------------
-- Reserving new work
-- ---------------------------------------------------------------------------

-- Expired checkout holds stop blocking at once (schedule_is_blocking); this
-- marks them released so they leave the constraint and the admin views.
CREATE OR REPLACE FUNCTION schedule_release_expired_holds() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  r record;
  v_count integer := 0;
BEGIN
  FOR r IN SELECT id FROM talent_schedule_entries WHERE status = 'hold' AND hold_expires_at <= now() FOR UPDATE SKIP LOCKED LOOP
    UPDATE talent_schedule_entries SET status = 'released' WHERE id = r.id;
    PERFORM schedule_detect_conflicts(r.id);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END $$;

-- Reserve time for new work, or raise:
--   SCHEDULE_CONFLICT     something already blocks the time (buffers included)
--   TALENT_SUSPENDED      the talent isn't taking new bookings
--   OUTSIDE_PRODUCTION    a session isn't inside its production day
--   INVALID_RESERVATION   bad arguments
-- With p_parent, it's a session inside that production day entry: it must
-- fit within the day and not overlap the day's other sessions; the day
-- itself already blocks everything else. Buffers default to the talent's,
-- then the platform's; sessions have none (the day carries them).
CREATE OR REPLACE FUNCTION schedule_reserve(
  p_talent uuid,
  p_starts timestamptz,
  p_ends timestamptz,
  p_category text,
  p_status text,
  p_source_type text,
  p_source_id text,
  p_parent uuid,
  p_hold_minutes integer,
  p_title text,
  p_location text,
  p_internal_note text,
  p_created_by uuid,
  p_prep integer DEFAULT NULL,
  p_travel_before integer DEFAULT NULL,
  p_travel_after integer DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  s talent_schedule_settings;
  parent talent_schedule_entries;
  v_prep integer;
  v_before integer;
  v_after integer;
  v_from timestamptz;
  v_to timestamptz;
  v_id uuid;
BEGIN
  IF p_talent IS NULL OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
     OR NOT schedule_is_work(p_category) OR p_status NOT IN ('confirmed', 'provisional', 'hold') THEN
    RAISE EXCEPTION 'INVALID_RESERVATION';
  END IF;

  PERFORM schedule_lock_talent(p_talent);

  -- Holds that have run out no longer count
  UPDATE talent_schedule_entries SET status = 'released'
  WHERE talent_id = p_talent AND status = 'hold' AND hold_expires_at <= now();

  SELECT * INTO s FROM talent_schedule_settings WHERE talent_id = p_talent;
  IF s.suspended THEN
    RAISE EXCEPTION 'TALENT_SUSPENDED';
  END IF;

  IF p_parent IS NOT NULL THEN
    SELECT * INTO parent FROM talent_schedule_entries WHERE id = p_parent;
    IF NOT FOUND OR parent.talent_id <> p_talent OR parent.parent_entry_id IS NOT NULL
       OR NOT schedule_is_blocking(parent.status, parent.hold_expires_at)
       OR p_starts < parent.starts_at OR p_ends > parent.ends_at THEN
      RAISE EXCEPTION 'OUTSIDE_PRODUCTION';
    END IF;
    v_prep := 0;
    v_before := 0;
    v_after := 0;
    IF EXISTS (
      SELECT 1 FROM talent_schedule_entries o
      WHERE o.parent_entry_id = p_parent
        AND schedule_is_blocking(o.status, o.hold_expires_at)
        AND tstzrange(o.starts_at, o.ends_at) && tstzrange(p_starts, p_ends)
    ) THEN
      RAISE EXCEPTION 'SCHEDULE_CONFLICT';
    END IF;
  ELSE
    v_prep := COALESCE(p_prep, s.prep_minutes, schedule_setting_int('availability.default_prep_minutes', 30));
    v_before := COALESCE(p_travel_before, s.travel_before_minutes, schedule_setting_int('availability.default_travel_before_minutes', 0));
    v_after := COALESCE(p_travel_after, s.travel_after_minutes, schedule_setting_int('availability.default_travel_after_minutes', 0));
    v_from := p_starts - make_interval(mins => v_prep + v_before);
    v_to := p_ends + make_interval(mins => v_after);
    IF EXISTS (
      SELECT 1 FROM talent_schedule_entries o
      WHERE o.talent_id = p_talent
        AND schedule_is_blocking(o.status, o.hold_expires_at)
        AND tstzrange(o.blocked_start, o.blocked_end) && tstzrange(v_from, v_to)
    ) OR schedule_rules_block(p_talent, v_from, v_to) THEN
      RAISE EXCEPTION 'SCHEDULE_CONFLICT';
    END IF;
  END IF;

  INSERT INTO talent_schedule_entries (
    talent_id, starts_at, ends_at, prep_minutes, travel_before_minutes, travel_after_minutes,
    category, status, hold_expires_at, enforce_exclusive, source_type, source_id, parent_entry_id,
    title, location, internal_note, created_by
  ) VALUES (
    p_talent, p_starts, p_ends, v_prep, v_before, v_after,
    p_category, p_status,
    CASE WHEN p_status = 'hold'
      THEN now() + make_interval(mins => COALESCE(p_hold_minutes, schedule_setting_int('availability.hold_minutes', 15)))
    END,
    true, p_source_type, COALESCE(p_source_id, gen_random_uuid()::text), p_parent,
    p_title, p_location, p_internal_note, p_created_by
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Holidays, personal time and admin blocks. Never refused (a model must
-- always be able to report they can't work); a clash with existing work
-- becomes a conflict for an admin. Returns the entry.
CREATE OR REPLACE FUNCTION schedule_add_block(
  p_talent uuid,
  p_starts timestamptz,
  p_ends timestamptz,
  p_all_day boolean,
  p_category text,
  p_status text,
  p_source_type text,
  p_title text,
  p_internal_note text,
  p_private_reason text,
  p_created_by uuid
) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_id uuid;
BEGIN
  IF p_talent IS NULL OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
     OR schedule_is_work(p_category) OR p_status NOT IN ('confirmed', 'provisional', 'pending_approval') THEN
    RAISE EXCEPTION 'INVALID_RESERVATION';
  END IF;
  PERFORM schedule_lock_talent(p_talent);
  INSERT INTO talent_schedule_entries (
    talent_id, starts_at, ends_at, all_day, category, status, source_type, title, internal_note, private_reason, created_by
  ) VALUES (
    p_talent, p_starts, p_ends, p_all_day, p_category, p_status, p_source_type, p_title, p_internal_note, p_private_reason, p_created_by
  )
  RETURNING id INTO v_id;
  PERFORM schedule_detect_conflicts(v_id);
  RETURN v_id;
END $$;

-- Change an entry's times or buffers (null = keep). Reserved work is
-- checked like schedule_reserve, ignoring itself and its own sessions, and
-- a production day can't shrink past its booked sessions. Anything else is
-- moved and re-checked for conflicts.
CREATE OR REPLACE FUNCTION schedule_move(
  p_id uuid,
  p_starts timestamptz,
  p_ends timestamptz,
  p_prep integer DEFAULT NULL,
  p_travel_before integer DEFAULT NULL,
  p_travel_after integer DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  e talent_schedule_entries;
  v_prep integer;
  v_before integer;
  v_after integer;
  v_from timestamptz;
  v_to timestamptz;
BEGIN
  SELECT * INTO e FROM talent_schedule_entries WHERE id = p_id;
  IF NOT FOUND OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'INVALID_RESERVATION';
  END IF;
  PERFORM schedule_lock_talent(e.talent_id);
  v_prep := COALESCE(p_prep, e.prep_minutes);
  v_before := COALESCE(p_travel_before, e.travel_before_minutes);
  v_after := COALESCE(p_travel_after, e.travel_after_minutes);

  IF e.enforce_exclusive AND e.parent_entry_id IS NULL AND schedule_is_blocking(e.status, e.hold_expires_at) THEN
    v_from := p_starts - make_interval(mins => v_prep + v_before);
    v_to := p_ends + make_interval(mins => v_after);
    IF EXISTS (
      SELECT 1 FROM talent_schedule_entries o
      WHERE o.talent_id = e.talent_id AND o.id <> e.id
        AND o.parent_entry_id IS DISTINCT FROM e.id
        AND schedule_is_blocking(o.status, o.hold_expires_at)
        AND tstzrange(o.blocked_start, o.blocked_end) && tstzrange(v_from, v_to)
    ) OR schedule_rules_block(e.talent_id, v_from, v_to) THEN
      RAISE EXCEPTION 'SCHEDULE_CONFLICT';
    END IF;
    IF EXISTS (
      SELECT 1 FROM talent_schedule_entries c
      WHERE c.parent_entry_id = e.id AND schedule_is_blocking(c.status, c.hold_expires_at)
        AND (c.starts_at < p_starts OR c.ends_at > p_ends)
    ) THEN
      RAISE EXCEPTION 'SESSIONS_OUTSIDE';
    END IF;
  END IF;

  UPDATE talent_schedule_entries
  SET starts_at = p_starts, ends_at = p_ends, prep_minutes = v_prep, travel_before_minutes = v_before, travel_after_minutes = v_after
  WHERE id = p_id;
  PERFORM schedule_detect_conflicts(p_id);
END $$;

-- Change an entry's status (approve, reject, confirm, cancel, release) and
-- re-check its conflicts. Confirming or re-activating reserved work is
-- checked for clashes first.
CREATE OR REPLACE FUNCTION schedule_set_status(p_id uuid, p_status text, p_approved_by uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE e talent_schedule_entries;
BEGIN
  SELECT * INTO e FROM talent_schedule_entries WHERE id = p_id;
  IF NOT FOUND OR p_status NOT IN ('provisional', 'confirmed', 'pending_approval', 'rejected', 'released', 'cancelled') THEN
    RAISE EXCEPTION 'INVALID_RESERVATION';
  END IF;
  PERFORM schedule_lock_talent(e.talent_id);
  IF e.enforce_exclusive AND e.parent_entry_id IS NULL AND p_status IN ('provisional', 'confirmed')
     AND NOT schedule_is_blocking(e.status, e.hold_expires_at)
     AND (EXISTS (
       SELECT 1 FROM talent_schedule_entries o
       WHERE o.talent_id = e.talent_id AND o.id <> e.id AND o.parent_entry_id IS DISTINCT FROM e.id
         AND schedule_is_blocking(o.status, o.hold_expires_at)
         AND tstzrange(o.blocked_start, o.blocked_end) && tstzrange(e.blocked_start, e.blocked_end)
     ) OR schedule_rules_block(e.talent_id, e.blocked_start, e.blocked_end)) THEN
    RAISE EXCEPTION 'SCHEDULE_CONFLICT';
  END IF;
  UPDATE talent_schedule_entries
  SET status = p_status,
      hold_expires_at = CASE WHEN p_status = 'hold' THEN hold_expires_at ELSE NULL END,
      approved_by = CASE WHEN e.status = 'pending_approval' AND p_status IN ('confirmed', 'provisional') THEN p_approved_by ELSE approved_by END
  WHERE id = p_id;
  PERFORM schedule_detect_conflicts(p_id);
END $$;

-- ---------------------------------------------------------------------------
-- Copy in what exists today
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  PERFORM schedule_sync_booking(id) FROM bookings;
  PERFORM schedule_sync_event(id) FROM events;
  PERFORM schedule_sync_unavailability(id) FROM talent_availability;
END $$;

COMMIT;
