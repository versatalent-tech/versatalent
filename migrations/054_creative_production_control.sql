-- VersaTalent Creative, step 3d: production control.
--
-- * Postponed bookings, and offers of another session with a reply-by date.
--   While an offer is open its session (and the booking's models) are held
--   for that customer only. Accepting moves the booking with its payment;
--   declining cancels it with a refund due. Lapsed offers free the session.
-- * Refunds are made in SumUp by staff and recorded here (never more than
--   was paid, each SumUp reference once). Manual payments can be recorded.
-- * A day's status reaches its bookings: confirming confirms the models'
--   sessions, postponing postpones paid bookings and lets go of unpaid holds,
--   cancelling cancels every booking (paid ones show a refund due).
--
-- Safe to run more than once.

BEGIN;

-- ---------------------------------------------------------------------------
-- Bookings: postponed, and why a booking was cancelled
-- ---------------------------------------------------------------------------

ALTER TABLE creative_bookings DROP CONSTRAINT IF EXISTS creative_bookings_reservation_status_check;
ALTER TABLE creative_bookings ADD CONSTRAINT creative_bookings_reservation_status_check
  CHECK (reservation_status IN ('held', 'reserved', 'postponed', 'needs_resolution', 'cancelled', 'expired'));
ALTER TABLE creative_bookings ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE creative_bookings ADD COLUMN IF NOT EXISTS postponed_at timestamptz;

-- Manual payments (bank transfer and the like), recorded by staff
ALTER TABLE creative_payments DROP CONSTRAINT IF EXISTS creative_payments_kind_check;
ALTER TABLE creative_payments ADD CONSTRAINT creative_payments_kind_check CHECK (kind IN ('deposit', 'full', 'balance', 'manual'));
ALTER TABLE creative_payments DROP CONSTRAINT IF EXISTS creative_payments_provider_check;
ALTER TABLE creative_payments ADD CONSTRAINT creative_payments_provider_check CHECK (provider IN ('sumup_online', 'manual'));
ALTER TABLE creative_payments ADD COLUMN IF NOT EXISTS recorded_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE creative_payments ADD COLUMN IF NOT EXISTS note text;

-- ---------------------------------------------------------------------------
-- Refunds (made in SumUp, recorded here)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE RESTRICT,
  amount_pence integer NOT NULL CHECK (amount_pence > 0),
  reference text NOT NULL UNIQUE, -- SumUp's refund or transaction reference
  reason text NOT NULL,
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  recorded_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_creative_refunds_booking ON creative_refunds (booking_id, created_at);

-- ---------------------------------------------------------------------------
-- Offers of another session
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_booking_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  day_id uuid NOT NULL REFERENCES creative_production_days(id) ON DELETE RESTRICT,
  slot_id uuid NOT NULL REFERENCES creative_time_slots(id) ON DELETE RESTRICT,
  session_starts_at timestamptz NOT NULL,
  session_ends_at timestamptz NOT NULL,
  reply_by timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'declined', 'lapsed', 'withdrawn')),
  note text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  -- Told the team that it lapsed or was withdrawn by a day change
  announced_at timestamptz
);
-- One open offer per booking, and per session
CREATE UNIQUE INDEX IF NOT EXISTS uq_creative_offers_open_booking ON creative_booking_offers (booking_id) WHERE status = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS uq_creative_offers_open_slot ON creative_booking_offers (slot_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_creative_offers_booking ON creative_booking_offers (booking_id, created_at DESC);

CREATE TABLE IF NOT EXISTS creative_offer_models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES creative_booking_offers(id) ON DELETE CASCADE,
  talent_id uuid NOT NULL REFERENCES talents(id) ON DELETE RESTRICT,
  roster_id uuid NOT NULL REFERENCES creative_production_roster(id) ON DELETE RESTRICT,
  schedule_entry_id uuid REFERENCES talent_schedule_entries(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_creative_offer_models_offer ON creative_offer_models (offer_id);

-- A session is taken by a live booking or an open offer that hasn't lapsed
CREATE OR REPLACE FUNCTION creative_slot_taken(p_slot uuid, p_except_booking uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM creative_bookings b
    WHERE b.slot_id = p_slot AND b.reservation_status IN ('held', 'reserved')
      AND (b.reservation_status = 'reserved' OR b.hold_expires_at > now())
      AND b.id IS DISTINCT FROM p_except_booking
  ) OR EXISTS (
    SELECT 1 FROM creative_booking_offers o
    WHERE o.slot_id = p_slot AND o.status = 'open' AND o.reply_by > now()
      AND o.booking_id IS DISTINCT FROM p_except_booking
  )
$$;

-- ---------------------------------------------------------------------------
-- Letting go of schedule entries
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION creative_release_entry(p_entry uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_status text;
BEGIN
  IF p_entry IS NULL THEN
    RETURN;
  END IF;
  SELECT status INTO v_status FROM talent_schedule_entries WHERE id = p_entry;
  IF v_status = 'hold' THEN
    PERFORM schedule_set_status(p_entry, 'released', NULL);
  ELSIF v_status IN ('provisional', 'confirmed', 'pending_approval') THEN
    PERFORM schedule_set_status(p_entry, 'cancelled', NULL);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION creative_booking_release_models(p_booking uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  e record;
BEGIN
  FOR e IN SELECT schedule_entry_id FROM creative_booking_models WHERE booking_id = p_booking LOOP
    PERFORM creative_release_entry(e.schedule_entry_id);
  END LOOP;
  DELETE FROM creative_booking_models WHERE booking_id = p_booking;
END $$;

-- Close an open offer (withdrawn, lapsed or declined) and free what it held
CREATE OR REPLACE FUNCTION creative_offer_close(p_offer uuid, p_status text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  e record;
BEGIN
  IF p_status NOT IN ('withdrawn', 'lapsed', 'declined') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;
  UPDATE creative_booking_offers SET status = p_status, answered_at = now() WHERE id = p_offer AND status = 'open';
  IF NOT FOUND THEN
    RETURN;
  END IF;
  FOR e IN SELECT schedule_entry_id FROM creative_offer_models WHERE offer_id = p_offer LOOP
    PERFORM creative_release_entry(e.schedule_entry_id);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Holding a session: also refused while another customer has an open offer
-- for it (same as 053 otherwise)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION creative_booking_hold(p_booking uuid, p_minutes integer) RETURNS timestamptz
LANGUAGE plpgsql AS $$
DECLARE
  b creative_bookings;
  s creative_time_slots;
  d creative_production_days;
  r creative_production_roster;
  v_talent uuid;
  v_entry uuid;
  v_minutes integer := COALESCE(p_minutes, schedule_setting_int('availability.hold_minutes', 15));
  v_expires timestamptz;
BEGIN
  SELECT * INTO b FROM creative_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND OR b.reservation_status NOT IN ('held', 'expired') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  -- The session row is the lock every booking and offer for it waits on
  SELECT * INTO s FROM creative_time_slots WHERE id = b.slot_id FOR UPDATE;
  IF NOT FOUND OR s.kind <> 'session' OR s.status <> 'open' THEN
    RAISE EXCEPTION 'SLOT_TAKEN';
  END IF;
  SELECT * INTO d FROM creative_production_days WHERE id = s.day_id;
  IF NOT d.published OR d.status NOT IN ('open', 'confirmed')
     OR (d.booking_deadline IS NOT NULL AND d.booking_deadline <= now())
     OR s.starts_at <= now() OR d.id <> b.day_id
     OR NOT (b.method = ANY (d.methods)) THEN
    RAISE EXCEPTION 'BOOKING_CLOSED';
  END IF;

  -- Holds that ran out free their session
  UPDATE creative_bookings SET reservation_status = 'expired', updated_at = now()
  WHERE slot_id = s.id AND id <> b.id AND reservation_status = 'held' AND hold_expires_at <= now();
  IF EXISTS (
    SELECT 1 FROM creative_bookings o
    WHERE o.slot_id = s.id AND o.id <> b.id AND o.reservation_status IN ('held', 'reserved')
  ) OR EXISTS (
    SELECT 1 FROM creative_booking_offers o WHERE o.slot_id = s.id AND o.status = 'open' AND o.reply_by > now()
  ) THEN
    RAISE EXCEPTION 'SLOT_TAKEN';
  END IF;

  -- Let go of this booking's earlier model holds, then hold them again
  PERFORM creative_booking_release_models(b.id);

  FOREACH v_talent IN ARRAY b.model_talent_ids LOOP
    SELECT * INTO r FROM creative_production_roster
    WHERE day_id = d.id AND talent_id = v_talent AND status = 'active' AND schedule_entry_id IS NOT NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'MODEL_UNAVAILABLE';
    END IF;
    BEGIN
      v_entry := schedule_reserve(
        v_talent, s.starts_at, s.ends_at, 'creative_session', 'hold', 'creative_session',
        b.id::text || ':' || (b.hold_count + 1)::text, r.schedule_entry_id, v_minutes,
        'Creative session: ' || b.reference, NULL, NULL, NULL
      );
    EXCEPTION WHEN raise_exception OR exclusion_violation THEN
      RAISE EXCEPTION 'MODEL_UNAVAILABLE';
    END;
    INSERT INTO creative_booking_models (booking_id, talent_id, roster_id, schedule_entry_id)
    VALUES (b.id, v_talent, r.id, v_entry);
  END LOOP;

  v_expires := now() + make_interval(mins => v_minutes);
  UPDATE creative_bookings
  SET reservation_status = 'held', hold_expires_at = v_expires, hold_count = hold_count + 1, updated_at = now()
  WHERE id = b.id;
  RETURN v_expires;
END $$;

-- ---------------------------------------------------------------------------
-- Cancelling one booking (staff). Paid money stays until a refund is recorded.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION creative_booking_cancel(p_booking uuid, p_reason text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  b creative_bookings;
  o record;
BEGIN
  SELECT * INTO b FROM creative_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF b.reservation_status IN ('cancelled', 'expired') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;
  FOR o IN SELECT id FROM creative_booking_offers WHERE booking_id = b.id AND status = 'open' LOOP
    PERFORM creative_offer_close(o.id, 'withdrawn');
  END LOOP;
  PERFORM creative_booking_release_models(b.id);
  UPDATE creative_bookings
  SET reservation_status = 'cancelled', hold_expires_at = NULL, cancelled_at = now(), cancel_reason = p_reason, updated_at = now()
  WHERE id = b.id;
END $$;

-- ---------------------------------------------------------------------------
-- Offers
-- ---------------------------------------------------------------------------

-- Offer a postponed (or needs-resolution) booking another session until
-- p_reply_by. Holds the session and the booking's models for that long.
-- Raises OFFER_NOT_ALLOWED, OFFER_REPLY_BY, SLOT_TAKEN, BOOKING_CLOSED,
-- PACKAGE_UNAVAILABLE, METHOD_UNAVAILABLE, MODEL_UNAVAILABLE.
CREATE OR REPLACE FUNCTION creative_offer_create(p_booking uuid, p_slot uuid, p_reply_by timestamptz, p_note text, p_actor uuid)
RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  b creative_bookings;
  s creative_time_slots;
  d creative_production_days;
  r record;
  v_package uuid;
  v_offer uuid;
  v_entry uuid;
  v_talents uuid[];
  v_talent uuid;
  v_minutes integer;
BEGIN
  SELECT * INTO b FROM creative_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND OR b.reservation_status NOT IN ('postponed', 'needs_resolution') THEN
    RAISE EXCEPTION 'OFFER_NOT_ALLOWED';
  END IF;
  IF EXISTS (SELECT 1 FROM creative_booking_offers WHERE booking_id = b.id AND status = 'open') THEN
    RAISE EXCEPTION 'OFFER_NOT_ALLOWED';
  END IF;

  SELECT * INTO s FROM creative_time_slots WHERE id = p_slot FOR UPDATE;
  IF NOT FOUND OR s.kind <> 'session' OR s.status <> 'open' THEN
    RAISE EXCEPTION 'SLOT_TAKEN';
  END IF;
  SELECT * INTO d FROM creative_production_days WHERE id = s.day_id;
  IF d.status NOT IN ('open', 'confirmed') OR s.starts_at <= now() THEN
    RAISE EXCEPTION 'BOOKING_CLOSED';
  END IF;
  IF p_reply_by <= now() OR p_reply_by > s.starts_at - interval '2 days'
     OR (d.booking_deadline IS NOT NULL AND p_reply_by > d.booking_deadline) THEN
    RAISE EXCEPTION 'OFFER_REPLY_BY';
  END IF;
  SELECT package_id INTO v_package FROM creative_package_versions WHERE id = b.package_version_id;
  IF NOT (v_package = ANY (d.package_ids)) THEN
    RAISE EXCEPTION 'PACKAGE_UNAVAILABLE';
  END IF;
  IF NOT (b.method = ANY (d.methods)) THEN
    RAISE EXCEPTION 'METHOD_UNAVAILABLE';
  END IF;

  UPDATE creative_bookings SET reservation_status = 'expired', updated_at = now()
  WHERE slot_id = s.id AND reservation_status = 'held' AND hold_expires_at <= now();
  UPDATE creative_booking_offers SET status = 'lapsed', answered_at = now()
  WHERE slot_id = s.id AND status = 'open' AND reply_by <= now();
  IF creative_slot_taken(s.id, NULL) THEN
    RAISE EXCEPTION 'SLOT_TAKEN';
  END IF;

  INSERT INTO creative_booking_offers (booking_id, day_id, slot_id, session_starts_at, session_ends_at, reply_by, note, created_by)
  VALUES (b.id, d.id, s.id, s.starts_at, s.ends_at, p_reply_by, p_note, p_actor)
  RETURNING id INTO v_offer;

  -- The same models (chosen casting), everyone on the new day (fixed), or none (the team casts)
  IF b.casting = 'fixed' THEN
    SELECT COALESCE(array_agg(talent_id), '{}') INTO v_talents FROM creative_production_roster
    WHERE day_id = d.id AND status = 'active' AND schedule_entry_id IS NOT NULL;
  ELSIF b.casting = 'chosen' THEN
    v_talents := b.model_talent_ids;
  ELSE
    v_talents := '{}';
  END IF;
  v_minutes := CEIL(EXTRACT(EPOCH FROM (p_reply_by - now())) / 60)::integer;
  FOREACH v_talent IN ARRAY v_talents LOOP
    SELECT * INTO r FROM creative_production_roster
    WHERE day_id = d.id AND talent_id = v_talent AND status = 'active' AND schedule_entry_id IS NOT NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'MODEL_UNAVAILABLE';
    END IF;
    BEGIN
      v_entry := schedule_reserve(
        v_talent, s.starts_at, s.ends_at, 'creative_session', 'hold', 'creative_hold',
        'offer:' || v_offer::text, r.schedule_entry_id, v_minutes,
        'Creative session offered: ' || b.reference, NULL, NULL, p_actor
      );
    EXCEPTION WHEN raise_exception OR exclusion_violation THEN
      RAISE EXCEPTION 'MODEL_UNAVAILABLE';
    END;
    INSERT INTO creative_offer_models (offer_id, talent_id, roster_id, schedule_entry_id) VALUES (v_offer, v_talent, r.id, v_entry);
  END LOOP;
  RETURN v_offer;
END $$;

-- The customer accepts: the booking moves to the offered session with its
-- payment, and the held models become the booking's (provisional, or
-- confirmed if the new day is). Raises OFFER_CLOSED if it is no longer open.
CREATE OR REPLACE FUNCTION creative_offer_accept(p_offer uuid, p_customer uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  o creative_booking_offers;
  b creative_bookings;
  d creative_production_days;
  m record;
  v_talents uuid[];
BEGIN
  SELECT * INTO o FROM creative_booking_offers WHERE id = p_offer FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  SELECT * INTO b FROM creative_bookings WHERE id = o.booking_id FOR UPDATE;
  IF b.customer_id <> p_customer THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF o.status <> 'open' OR o.reply_by <= now() OR b.reservation_status NOT IN ('postponed', 'needs_resolution') THEN
    RAISE EXCEPTION 'OFFER_CLOSED';
  END IF;
  PERFORM 1 FROM creative_time_slots WHERE id = o.slot_id FOR UPDATE;
  SELECT * INTO d FROM creative_production_days WHERE id = o.day_id;
  IF d.status NOT IN ('open', 'confirmed') OR o.session_starts_at <= now() THEN
    RAISE EXCEPTION 'OFFER_CLOSED';
  END IF;
  IF EXISTS (
    SELECT 1 FROM creative_bookings x WHERE x.slot_id = o.slot_id AND x.id <> b.id
      AND x.reservation_status IN ('held', 'reserved') AND (x.reservation_status = 'reserved' OR x.hold_expires_at > now())
  ) THEN
    RAISE EXCEPTION 'SLOT_TAKEN';
  END IF;

  PERFORM creative_booking_release_models(b.id);
  SELECT COALESCE(array_agg(talent_id), '{}') INTO v_talents FROM creative_offer_models WHERE offer_id = o.id;
  FOR m IN SELECT * FROM creative_offer_models WHERE offer_id = o.id LOOP
    PERFORM schedule_set_status(m.schedule_entry_id, CASE WHEN d.status = 'confirmed' THEN 'confirmed' ELSE 'provisional' END, NULL);
    INSERT INTO creative_booking_models (booking_id, talent_id, roster_id, schedule_entry_id) VALUES (b.id, m.talent_id, m.roster_id, m.schedule_entry_id);
  END LOOP;

  UPDATE creative_bookings
  SET day_id = o.day_id, slot_id = o.slot_id, session_starts_at = o.session_starts_at, session_ends_at = o.session_ends_at,
      model_talent_ids = CASE WHEN casting = 'preferences' THEN model_talent_ids ELSE v_talents END,
      payment_deadline = COALESCE(d.payment_deadline, payment_deadline),
      reservation_status = 'reserved', resolution_note = NULL, hold_expires_at = NULL, updated_at = now()
  WHERE id = b.id;
  UPDATE creative_booking_offers SET status = 'accepted', answered_at = now() WHERE id = o.id;
END $$;

-- The customer declines: the offer closes and the booking is cancelled with
-- whatever was paid due back to them.
CREATE OR REPLACE FUNCTION creative_offer_decline(p_offer uuid, p_customer uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  o creative_booking_offers;
  b creative_bookings;
BEGIN
  SELECT * INTO o FROM creative_booking_offers WHERE id = p_offer FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  SELECT * INTO b FROM creative_bookings WHERE id = o.booking_id FOR UPDATE;
  IF b.customer_id <> p_customer THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF o.status <> 'open' OR o.reply_by <= now() THEN
    RAISE EXCEPTION 'OFFER_CLOSED';
  END IF;
  PERFORM creative_offer_close(o.id, 'declined');
  PERFORM creative_booking_cancel(b.id, 'The customer declined the new date offered');
END $$;

-- Offers whose reply-by has passed: lapse them and free what they held.
-- Returns how many lapsed.
CREATE OR REPLACE FUNCTION creative_offers_lapse() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  o record;
  n integer := 0;
BEGIN
  FOR o IN SELECT id FROM creative_booking_offers WHERE status = 'open' AND reply_by <= now() FOR UPDATE SKIP LOCKED LOOP
    PERFORM creative_offer_close(o.id, 'lapsed');
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- ---------------------------------------------------------------------------
-- Refunds and manual payments
-- ---------------------------------------------------------------------------

-- Raises REFUND_TOO_MUCH (more than was paid and not yet refunded) or
-- REFUND_DUPLICATE (that SumUp reference is already recorded).
CREATE OR REPLACE FUNCTION creative_refund_record(p_booking uuid, p_amount integer, p_reference text, p_reason text, p_actor uuid, p_actor_name text)
RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  b creative_bookings;
  v_refunded integer;
BEGIN
  SELECT * INTO b FROM creative_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF p_amount <= 0 OR p_amount > b.paid_pence - b.refunded_pence THEN
    RAISE EXCEPTION 'REFUND_TOO_MUCH';
  END IF;
  BEGIN
    INSERT INTO creative_refunds (booking_id, amount_pence, reference, reason, recorded_by, recorded_by_name)
    VALUES (b.id, p_amount, p_reference, p_reason, p_actor, p_actor_name);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'REFUND_DUPLICATE';
  END;
  v_refunded := b.refunded_pence + p_amount;
  UPDATE creative_bookings
  SET refunded_pence = v_refunded,
      payment_status = CASE WHEN v_refunded >= paid_pence THEN 'refunded' ELSE 'partially_refunded' END,
      resolution_note = CASE WHEN resolution_note LIKE 'Paid more than the total%' AND paid_pence - v_refunded <= total_pence THEN NULL ELSE resolution_note END,
      updated_at = now()
  WHERE id = b.id;
END $$;

-- Raises INVALID_STATUS (not a current reservation) or PAYMENT_TOO_MUCH.
CREATE OR REPLACE FUNCTION creative_manual_payment(p_booking uuid, p_amount integer, p_reference text, p_note text, p_actor uuid)
RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  b creative_bookings;
  v_paid integer;
BEGIN
  SELECT * INTO b FROM creative_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF b.reservation_status NOT IN ('reserved', 'postponed') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;
  IF p_amount <= 0 OR b.paid_pence - b.refunded_pence + p_amount > b.total_pence THEN
    RAISE EXCEPTION 'PAYMENT_TOO_MUCH';
  END IF;
  BEGIN
    INSERT INTO creative_payments (booking_id, kind, amount_pence, provider, checkout_id, reference, outcome, counted, paid_at, recorded_by, note)
    VALUES (b.id, 'manual', p_amount, 'manual', 'manual:' || gen_random_uuid()::text, 'manual:' || p_reference, 'paid', true, now(), p_actor, p_note);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'PAYMENT_DUPLICATE';
  END;
  v_paid := b.paid_pence + p_amount;
  UPDATE creative_bookings
  SET paid_pence = v_paid,
      payment_status = CASE WHEN v_paid - refunded_pence >= total_pence THEN 'paid' ELSE 'deposit_paid' END,
      updated_at = now()
  WHERE id = b.id;
END $$;

-- ---------------------------------------------------------------------------
-- A day's status reaches its bookings (same as 051 for the roster, plus this)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION creative_day_set_status(p_day uuid, p_status text, p_actor uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d creative_production_days;
  v_entry_status text;
  r record;
BEGIN
  SELECT * INTO d FROM creative_production_days WHERE id = p_day FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF d.status IN ('cancelled', 'completed') AND p_status <> d.status THEN
    RAISE EXCEPTION 'DAY_CLOSED';
  END IF;
  IF p_status NOT IN ('draft', 'open', 'confirmed', 'closed', 'postponed', 'cancelled', 'completed') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  UPDATE creative_production_days
  SET status = p_status,
      published = CASE WHEN p_status = 'draft' THEN false ELSE published END,
      confirmed_at = CASE WHEN p_status = 'confirmed' AND d.status <> 'confirmed' THEN now() ELSE confirmed_at END,
      confirmed_by = CASE WHEN p_status = 'confirmed' AND d.status <> 'confirmed' THEN p_actor ELSE confirmed_by END,
      updated_at = now()
  WHERE id = p_day;

  v_entry_status := CASE p_status
    WHEN 'confirmed' THEN 'confirmed'
    WHEN 'completed' THEN 'confirmed'
    WHEN 'cancelled' THEN 'cancelled'
    ELSE 'provisional'
  END;

  FOR r IN
    SELECT ro.schedule_entry_id, e.status
    FROM creative_production_roster ro
    JOIN talent_schedule_entries e ON e.id = ro.schedule_entry_id
    WHERE ro.day_id = p_day AND ro.status = 'active'
  LOOP
    IF r.status <> v_entry_status THEN
      PERFORM schedule_set_status(r.schedule_entry_id, v_entry_status, p_actor);
    END IF;
  END LOOP;

  -- Offers of a session on this day end if the day is postponed or cancelled
  IF p_status IN ('postponed', 'cancelled') THEN
    FOR r IN SELECT id FROM creative_booking_offers WHERE day_id = p_day AND status = 'open' LOOP
      PERFORM creative_offer_close(r.id, 'withdrawn');
    END LOOP;
  END IF;

  -- Unpaid holds end when the day stops taking bookings
  IF p_status IN ('postponed', 'cancelled', 'closed', 'draft', 'completed') THEN
    FOR r IN SELECT id FROM creative_bookings WHERE day_id = p_day AND reservation_status = 'held' FOR UPDATE LOOP
      PERFORM creative_booking_release_models(r.id);
      UPDATE creative_bookings SET reservation_status = 'expired', hold_expires_at = NULL, updated_at = now() WHERE id = r.id;
    END LOOP;
  END IF;

  IF p_status = 'postponed' THEN
    FOR r IN SELECT id FROM creative_bookings WHERE day_id = p_day AND reservation_status = 'reserved' FOR UPDATE LOOP
      PERFORM creative_booking_release_models(r.id);
      UPDATE creative_bookings SET reservation_status = 'postponed', postponed_at = now(), updated_at = now() WHERE id = r.id;
    END LOOP;
  ELSIF p_status = 'cancelled' THEN
    FOR r IN SELECT id FROM creative_bookings WHERE day_id = p_day AND reservation_status IN ('reserved', 'postponed', 'needs_resolution') LOOP
      PERFORM creative_booking_cancel(r.id, 'VersaTalent cancelled the production day');
    END LOOP;
  ELSIF p_status IN ('confirmed', 'open', 'closed', 'completed') THEN
    -- Booked sessions follow the day: confirmed with it, provisional otherwise
    FOR r IN
      SELECT m.schedule_entry_id, e.status
      FROM creative_bookings b
      JOIN creative_booking_models m ON m.booking_id = b.id
      JOIN talent_schedule_entries e ON e.id = m.schedule_entry_id
      WHERE b.day_id = p_day AND b.reservation_status = 'reserved'
    LOOP
      IF r.status <> v_entry_status AND r.status IN ('provisional', 'confirmed') THEN
        PERFORM schedule_set_status(r.schedule_entry_id, v_entry_status, p_actor);
      END IF;
    END LOOP;
  END IF;
END $$;

COMMIT;
