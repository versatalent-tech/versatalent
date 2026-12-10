-- VersaTalent Creative, step 3c: customer accounts, bookings and payments.
--
-- Customers have their own accounts (creative_customers), apart from team,
-- talent and VIP users: users.email is unique, and a VIP member must be able
-- to book with the same email. Password resets are one-time links an admin
-- creates and sends by hand (only a hash is stored).
--
-- A booking takes one session (time slot) of a published production day.
-- Holds last availability.hold_minutes (15). The slot is locked while it is
-- held, a partial unique index makes a double booking impossible, and the
-- models a customer chose get a creative_session entry inside their day in
-- the central schedule (schedule_reserve), so they can't be double-booked.
--
-- A payment counts once (creative_payments.counted, unique SumUp checkout
-- and reference). A payment that arrives after the hold ran out re-holds
-- the slot if it is still free; otherwise the booking needs an admin
-- (needs_resolution) and nothing clashing is created. A production day is
-- never confirmed by payments.
--
-- Safe to run more than once.

BEGIN;

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text,
  password_hash text NOT NULL,
  brand text,
  website text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  -- Raised by a password reset or change: every older session stops working
  session_version integer NOT NULL DEFAULT 1 CHECK (session_version > 0),
  marketing_consent boolean NOT NULL DEFAULT false,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_creative_customers_email ON creative_customers (email);
CREATE INDEX IF NOT EXISTS idx_creative_customers_created ON creative_customers (created_at DESC);

CREATE TABLE IF NOT EXISTS creative_customer_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES creative_customers(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('reset')),
  token_hash text NOT NULL UNIQUE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_creative_customer_tokens_customer ON creative_customer_tokens (customer_id);

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE CHECK (reference ~ '^VTC-[A-Z0-9]{6}$'),
  customer_id uuid NOT NULL REFERENCES creative_customers(id) ON DELETE RESTRICT,
  day_id uuid NOT NULL REFERENCES creative_production_days(id) ON DELETE RESTRICT,
  -- Set null only if an admin replans the day's sessions after this booking ended
  slot_id uuid REFERENCES creative_time_slots(id) ON DELETE SET NULL,
  session_starts_at timestamptz NOT NULL,
  session_ends_at timestamptz NOT NULL,
  package_version_id uuid NOT NULL REFERENCES creative_package_versions(id) ON DELETE RESTRICT,
  method text NOT NULL CHECK (method IN ('in_person', 'remote')),
  -- held: waiting for payment until hold_expires_at. reserved: paid (a
  -- conditional reservation until the day is confirmed). needs_resolution:
  -- paid, but the slot or a model was lost; an admin decides.
  reservation_status text NOT NULL DEFAULT 'held'
    CHECK (reservation_status IN ('held', 'reserved', 'needs_resolution', 'cancelled', 'expired')),
  payment_status text NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'deposit_paid', 'paid', 'partially_refunded', 'refunded')),
  hold_expires_at timestamptz,
  hold_count integer NOT NULL DEFAULT 0,
  -- Money, in pence, fixed when booked
  currency text NOT NULL DEFAULT 'GBP' CHECK (currency = 'GBP'),
  vat_treatment text NOT NULL CHECK (vat_treatment IN ('not_registered', 'standard')),
  subtotal_pence integer NOT NULL CHECK (subtotal_pence >= 0),
  discount_pence integer NOT NULL DEFAULT 0 CHECK (discount_pence >= 0),
  vat_pence integer NOT NULL DEFAULT 0 CHECK (vat_pence >= 0),
  total_pence integer NOT NULL CHECK (total_pence > 0),
  deposit_bp integer NOT NULL CHECK (deposit_bp BETWEEN 0 AND 10000),
  deposit_pence integer NOT NULL CHECK (deposit_pence >= 0),
  payment_choice text NOT NULL CHECK (payment_choice IN ('deposit', 'full')),
  paid_pence integer NOT NULL DEFAULT 0 CHECK (paid_pence >= 0),
  refunded_pence integer NOT NULL DEFAULT 0 CHECK (refunded_pence >= 0),
  payment_deadline timestamptz,
  -- What the customer told us
  details jsonb NOT NULL DEFAULT '{}',
  casting text NOT NULL CHECK (casting IN ('chosen', 'fixed', 'preferences')),
  model_talent_ids uuid[] NOT NULL DEFAULT '{}',
  model_preferences text,
  terms_text text NOT NULL,
  terms_accepted_at timestamptz NOT NULL,
  resolution_note text, -- why an admin is needed
  payment_attempts integer NOT NULL DEFAULT 0,
  reserved_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (session_ends_at > session_starts_at),
  CHECK (reservation_status <> 'held' OR hold_expires_at IS NOT NULL),
  CHECK (deposit_pence <= total_pence),
  CHECK (subtotal_pence - discount_pence + vat_pence = total_pence)
);
-- One live booking per session: the final backstop against double booking
CREATE UNIQUE INDEX IF NOT EXISTS uq_creative_bookings_live_slot ON creative_bookings (slot_id)
  WHERE reservation_status IN ('held', 'reserved');
CREATE INDEX IF NOT EXISTS idx_creative_bookings_customer ON creative_bookings (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creative_bookings_day ON creative_bookings (day_id);
CREATE INDEX IF NOT EXISTS idx_creative_bookings_status ON creative_bookings (reservation_status, created_at DESC);

-- The package and add-ons as bought (later price changes never touch them)
CREATE TABLE IF NOT EXISTS creative_booking_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('package', 'addon')),
  package_version_id uuid REFERENCES creative_package_versions(id) ON DELETE RESTRICT,
  addon_id uuid REFERENCES creative_addons(id) ON DELETE RESTRICT,
  name text NOT NULL,
  unit_pence integer NOT NULL CHECK (unit_pence >= 0),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  total_pence integer NOT NULL CHECK (total_pence >= 0),
  supplier_cost_pence integer CHECK (supplier_cost_pence >= 0), -- per unit, for costing
  snapshot jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (total_pence = unit_pence * quantity),
  CHECK ((kind = 'package') = (package_version_id IS NOT NULL)),
  CHECK ((kind = 'addon') = (addon_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_creative_booking_items_booking ON creative_booking_items (booking_id);

-- Models chosen for the session, each with its entry in the central schedule
CREATE TABLE IF NOT EXISTS creative_booking_models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  talent_id uuid NOT NULL REFERENCES talents(id) ON DELETE RESTRICT,
  roster_id uuid NOT NULL REFERENCES creative_production_roster(id) ON DELETE RESTRICT,
  schedule_entry_id uuid REFERENCES talent_schedule_entries(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_creative_booking_models_booking ON creative_booking_models (booking_id);

-- One row per SumUp payment page
CREATE TABLE IF NOT EXISTS creative_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('deposit', 'full', 'balance')),
  amount_pence integer NOT NULL CHECK (amount_pence > 0),
  currency text NOT NULL DEFAULT 'GBP' CHECK (currency = 'GBP'),
  provider text NOT NULL DEFAULT 'sumup_online' CHECK (provider IN ('sumup_online')),
  checkout_id text NOT NULL UNIQUE,
  reference text NOT NULL UNIQUE,
  outcome text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'paid', 'failed', 'expired')),
  transaction_code text,
  -- Added to the booking exactly once, however many times SumUp tells us
  counted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  CHECK (NOT counted OR outcome = 'paid')
);
CREATE INDEX IF NOT EXISTS idx_creative_payments_booking ON creative_payments (booking_id, created_at DESC);

-- A session with a live booking can't be deleted by replanning the day
CREATE OR REPLACE FUNCTION creative_slot_keep_booked() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM creative_bookings b
    WHERE b.slot_id = OLD.id AND b.reservation_status IN ('reserved', 'needs_resolution')
       OR (b.slot_id = OLD.id AND b.reservation_status = 'held' AND b.hold_expires_at > now())
  ) THEN
    RAISE EXCEPTION 'SLOT_BOOKED';
  END IF;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS creative_slots_keep_booked ON creative_time_slots;
CREATE TRIGGER creative_slots_keep_booked
  BEFORE DELETE ON creative_time_slots
  FOR EACH ROW EXECUTE FUNCTION creative_slot_keep_booked();

-- ---------------------------------------------------------------------------
-- Holding a session
-- ---------------------------------------------------------------------------

-- Hold (or hold again) a booking's session and models for p_minutes.
-- Raises BOOKING_CLOSED (the day isn't taking bookings), SLOT_TAKEN (someone
-- else has the session), MODEL_UNAVAILABLE (a chosen model isn't on the day
-- or isn't free), INVALID_STATUS (the booking can't be held).
CREATE OR REPLACE FUNCTION creative_booking_hold(p_booking uuid, p_minutes integer) RETURNS timestamptz
LANGUAGE plpgsql AS $$
DECLARE
  b creative_bookings;
  s creative_time_slots;
  d creative_production_days;
  r creative_production_roster;
  e record;
  v_talent uuid;
  v_entry uuid;
  v_minutes integer := COALESCE(p_minutes, schedule_setting_int('availability.hold_minutes', 15));
  v_expires timestamptz;
BEGIN
  SELECT * INTO b FROM creative_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND OR b.reservation_status NOT IN ('held', 'expired') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  -- The session row is the lock every booking for it waits on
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
  ) THEN
    RAISE EXCEPTION 'SLOT_TAKEN';
  END IF;

  -- Let go of this booking's earlier model holds, then hold them again
  FOR e IN
    SELECT m.id, m.schedule_entry_id FROM creative_booking_models m
    JOIN talent_schedule_entries t ON t.id = m.schedule_entry_id
    WHERE m.booking_id = b.id AND t.status = 'hold'
  LOOP
    PERFORM schedule_set_status(e.schedule_entry_id, 'released', NULL);
  END LOOP;
  DELETE FROM creative_booking_models WHERE booking_id = b.id;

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

-- A held booking becomes a reservation: the hold stops expiring and the
-- models' sessions follow the day (provisional, or confirmed if the day is).
CREATE OR REPLACE FUNCTION creative_booking_make_reserved(p_booking uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d creative_production_days;
  e record;
BEGIN
  SELECT dd.* INTO d FROM creative_production_days dd JOIN creative_bookings b ON b.day_id = dd.id WHERE b.id = p_booking;
  UPDATE creative_bookings
  SET reservation_status = 'reserved', hold_expires_at = NULL, reserved_at = COALESCE(reserved_at, now()), updated_at = now()
  WHERE id = p_booking;
  FOR e IN SELECT schedule_entry_id FROM creative_booking_models WHERE booking_id = p_booking AND schedule_entry_id IS NOT NULL LOOP
    PERFORM schedule_set_status(e.schedule_entry_id, CASE WHEN d.status = 'confirmed' THEN 'confirmed' ELSE 'provisional' END, NULL);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------

-- A checkout we read back from SumUp as PAID (amount, currency, merchant and
-- reference already checked by the app). Counts it once and updates the
-- booking. Returns what happened:
--   duplicate         already counted (a repeated webhook): nothing changes
--   reserved          the booking is now (or still) a reservation
--   needs_resolution  paid, but the session or a model has gone, or the
--                     booking was cancelled: an admin decides (refund or move)
--   overpaid          paid more than the total (a second payment page): refund one
CREATE OR REPLACE FUNCTION creative_payment_received(p_checkout text, p_transaction text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  p creative_payments;
  b creative_bookings;
  v_paid integer;
BEGIN
  SELECT * INTO p FROM creative_payments WHERE checkout_id = p_checkout FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF p.counted THEN
    RETURN 'duplicate';
  END IF;
  UPDATE creative_payments
  SET outcome = 'paid', counted = true, transaction_code = p_transaction, paid_at = now()
  WHERE id = p.id;

  SELECT * INTO b FROM creative_bookings WHERE id = p.booking_id FOR UPDATE;
  v_paid := b.paid_pence + p.amount_pence;
  UPDATE creative_bookings
  SET paid_pence = v_paid,
      payment_status = CASE WHEN v_paid >= total_pence THEN 'paid' WHEN v_paid >= deposit_pence THEN 'deposit_paid' ELSE payment_status END,
      updated_at = now()
  WHERE id = b.id;

  IF v_paid > b.total_pence THEN
    UPDATE creative_bookings SET resolution_note = 'Paid more than the total (two payment pages were paid). Refund the extra payment.'
    WHERE id = b.id;
    RETURN 'overpaid';
  END IF;

  IF b.reservation_status IN ('reserved', 'needs_resolution') THEN
    RETURN b.reservation_status;
  END IF;
  IF b.reservation_status = 'cancelled' THEN
    UPDATE creative_bookings
    SET reservation_status = 'needs_resolution', resolution_note = 'Payment arrived after the booking was cancelled. Refund it or rebook.'
    WHERE id = b.id;
    RETURN 'needs_resolution';
  END IF;

  -- Paid in time, or late but the session and models are still free
  IF NOT (b.reservation_status = 'held' AND b.hold_expires_at > now()) THEN
    BEGIN
      PERFORM creative_booking_hold(b.id, NULL);
    EXCEPTION WHEN raise_exception OR exclusion_violation OR unique_violation THEN
      UPDATE creative_bookings
      SET reservation_status = 'needs_resolution',
          hold_expires_at = NULL,
          resolution_note = 'Payment arrived after the hold ran out and the session or a model is no longer free (' || SQLERRM || '). Offer another session or a refund.',
          updated_at = now()
      WHERE id = b.id;
      RETURN 'needs_resolution';
    END;
  END IF;
  PERFORM creative_booking_make_reserved(b.id);
  RETURN 'reserved';
END $$;

-- ---------------------------------------------------------------------------
-- Booking terms (editable in the admin Website tab; each booking keeps the
-- text the customer accepted). A starting draft for VersaTalent to review.
-- ---------------------------------------------------------------------------

ALTER TABLE creative_site_content DROP CONSTRAINT IF EXISTS creative_site_content_key_check;
ALTER TABLE creative_site_content ADD CONSTRAINT creative_site_content_key_check
  CHECK (key IN ('hero', 'intro', 'methods', 'how_it_works', 'private_production', 'contact', 'booking_terms'));

INSERT INTO creative_site_content (key, value) VALUES
('booking_terms', jsonb_build_object('text', concat_ws(E'\n\n',
  'These terms apply to bookings of VersaTalent Creative shared production sessions. Services are provided by VersaTalent Management Ltd. Prices are shown without VAT: VersaTalent Management Ltd is not VAT registered.',
  'Conditional reservation. A shared production day goes ahead only once it has enough bookings to run. Until VersaTalent confirms the day, your reservation is conditional: your payment holds your session, but the production date is not guaranteed.',
  'If we can''t confirm the day. If VersaTalent cannot confirm the production, you choose between a full refund of everything you have paid, or moving your booking to another production date. We will only offer a credit instead of a refund if you agree to it.',
  'Payment. You pay a reservation deposit, or the full amount, when you book. Any remaining balance is due by the payment deadline shown on your booking.',
  'Cancelling. Please contact us as soon as possible if you need to cancel. Our team will confirm what can be refunded depending on how close the production date is and the costs already committed.',
  'Content usage. Unless agreed otherwise in writing, you may use the delivered content for six months on your own website and organic social media. Paid advertising, extended usage, third-party distribution, print, exclusivity and AI-generated alterations need a separately agreed licence.',
  'Your garments. For remote production, send your products by the garment deadline shown on your booking. We will check them on arrival and arrange their return.'
)))
ON CONFLICT (key) DO NOTHING;

COMMIT;
