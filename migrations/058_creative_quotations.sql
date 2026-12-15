-- VersaTalent Creative, step 4d: private quotations and extra payment requests.
--
-- creative_quotations / creative_quotation_versions   quotes built by staff; every sent version kept
-- creative_production_days.quotation_id               the private (never published) day an accepted quote creates
-- creative_payment_requests                           extra amounts asked of a customer, paid through SumUp
-- creative_booking_hold                               also holds sessions on a quote's private day
-- creative_payment_received                           counts extra payments
-- creative_quote_accept                               accepting a quote (or an amendment) in one locked step
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS creative_quotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE CHECK (reference ~ '^VTQ-[A-Z0-9]{6}$'),
  enquiry_id uuid REFERENCES creative_enquiries(id) ON DELETE SET NULL,
  package_id uuid NOT NULL REFERENCES creative_packages(id) ON DELETE RESTRICT,
  customer_name text NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 120),
  customer_email text NOT NULL CHECK (customer_email = lower(customer_email) AND customer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  customer_brand text,
  customer_id uuid REFERENCES creative_customers(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'declined', 'expired', 'withdrawn')),
  hold_models boolean NOT NULL DEFAULT true,
  booking_id uuid REFERENCES creative_bookings(id) ON DELETE SET NULL,
  day_id uuid REFERENCES creative_production_days(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creative_quotations_status ON creative_quotations (status, created_at DESC);
CREATE INDEX IF NOT EXISTS creative_quotations_email ON creative_quotations (customer_email);

CREATE TABLE IF NOT EXISTS creative_quotation_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_id uuid NOT NULL REFERENCES creative_quotations(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  location_id uuid REFERENCES creative_locations(id) ON DELETE RESTRICT,
  method text NOT NULL CHECK (method IN ('in_person', 'remote')),
  model_talent_ids uuid[] NOT NULL DEFAULT '{}',
  requirements text,  -- photography and video
  deliverables text,
  usage_rights text,
  lines jsonb NOT NULL DEFAULT '[]',            -- [{description, quantity, unit_pence}]
  internal_costs jsonb NOT NULL DEFAULT '[]',   -- [{description, amount_pence}], staff only
  subtotal_pence integer NOT NULL CHECK (subtotal_pence >= 0),
  discount_pence integer NOT NULL DEFAULT 0 CHECK (discount_pence >= 0),
  total_pence integer NOT NULL CHECK (total_pence > 0),
  deposit_bp integer NOT NULL CHECK (deposit_bp BETWEEN 0 AND 10000),
  deposit_pence integer NOT NULL CHECK (deposit_pence >= 0),
  expires_at timestamptz NOT NULL,
  terms text NOT NULL,
  sent_at timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  decline_reason text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (quotation_id, version),
  CHECK (ends_at > starts_at),
  CHECK (subtotal_pence - discount_pence = total_pence),
  CHECK (deposit_pence <= total_pence)
);

ALTER TABLE creative_production_days ADD COLUMN IF NOT EXISTS quotation_id uuid REFERENCES creative_quotations(id) ON DELETE SET NULL;
ALTER TABLE creative_bookings ADD COLUMN IF NOT EXISTS quotation_id uuid REFERENCES creative_quotations(id) ON DELETE SET NULL;

-- Extra payment requests
CREATE TABLE IF NOT EXISTS creative_payment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (length(reason) BETWEEN 3 AND 200),
  amount_pence integer NOT NULL CHECK (amount_pence > 0),
  due_date date,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'cancelled')),
  payment_id uuid,
  paid_at timestamptz,
  cancelled_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'paid') = (paid_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS creative_payment_requests_booking ON creative_payment_requests (booking_id, created_at);
CREATE INDEX IF NOT EXISTS creative_payment_requests_open ON creative_payment_requests (due_date) WHERE status = 'open';

ALTER TABLE creative_payments ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES creative_payment_requests(id) ON DELETE RESTRICT;
ALTER TABLE creative_payments DROP CONSTRAINT IF EXISTS creative_payments_kind_check;
ALTER TABLE creative_payments ADD CONSTRAINT creative_payments_kind_check CHECK (kind IN ('deposit', 'full', 'balance', 'manual', 'extra'));
ALTER TABLE creative_payments DROP CONSTRAINT IF EXISTS creative_payments_request_check;
ALTER TABLE creative_payments ADD CONSTRAINT creative_payments_request_check CHECK ((kind = 'extra') = (request_id IS NOT NULL));

ALTER TABLE creative_booking_items DROP CONSTRAINT IF EXISTS creative_booking_items_kind_check;
ALTER TABLE creative_booking_items ADD CONSTRAINT creative_booking_items_kind_check CHECK (kind IN ('package', 'addon', 'quote_line', 'extra'));

-- ---------------------------------------------------------------------------
-- Holding a session: a quote's private day counts as open though unpublished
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
  IF (NOT d.published AND d.quotation_id IS NULL) OR d.status NOT IN ('open', 'confirmed')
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
-- A SumUp payment received (now also extra payment requests)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION creative_payment_received(p_checkout text, p_transaction text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  p creative_payments;
  b creative_bookings;
  v_paid integer;
  r creative_payment_requests;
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

  -- An extra payment request (4d): added to the booking as a line, its total and what's been paid
  IF p.kind = 'extra' THEN
    SELECT * INTO r FROM creative_payment_requests WHERE id = p.request_id FOR UPDATE;
    v_paid := b.paid_pence + p.amount_pence;
    IF NOT FOUND OR r.status <> 'open' THEN
      UPDATE creative_bookings
      SET paid_pence = v_paid,
          resolution_note = 'An extra payment arrived for a request that was already paid or cancelled. Refund it.',
          updated_at = now()
      WHERE id = b.id;
      RETURN 'overpaid';
    END IF;
    UPDATE creative_payment_requests SET status = 'paid', payment_id = p.id, paid_at = now(), updated_at = now() WHERE id = r.id;
    INSERT INTO creative_booking_items (booking_id, kind, name, unit_pence, quantity, total_pence, snapshot)
    VALUES (b.id, 'extra', r.reason, r.amount_pence, 1, r.amount_pence, jsonb_build_object('request_id', r.id));
    UPDATE creative_bookings
    SET subtotal_pence = subtotal_pence + r.amount_pence,
        total_pence = total_pence + r.amount_pence,
        paid_pence = v_paid,
        payment_status = CASE WHEN v_paid >= total_pence + r.amount_pence THEN 'paid' ELSE payment_status END,
        updated_at = now()
    WHERE id = b.id;
    RETURN 'extra_paid';
  END IF;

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
-- Accepting a quote
-- ---------------------------------------------------------------------------

-- Accept version p_version of a quote for customer p_customer.
-- First acceptance: releases the quote's model holds, creates the private day
-- (one session), adds the models (reserving them provisionally), and creates
-- the booking held for payment. Returns the booking id.
-- An amendment (the quote already has a booking): replaces the booking's quote
-- lines and amounts; the total can't go below what's been paid.
-- Raises NOT_FOUND, QUOTE_CLOSED (not sent, not the latest, expired or
-- already answered), MODEL_UNAVAILABLE, TOTAL_BELOW_PAID.
CREATE OR REPLACE FUNCTION creative_quote_accept(p_version uuid, p_customer uuid, p_reference text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v creative_quotation_versions;
  q creative_quotations;
  b creative_bookings;
  v_day uuid;
  v_slot uuid;
  v_booking uuid;
  v_package_version uuid;
  v_talent uuid;
  v_line jsonb;
  e record;
BEGIN
  SELECT * INTO v FROM creative_quotation_versions WHERE id = p_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  SELECT * INTO q FROM creative_quotations WHERE id = v.quotation_id FOR UPDATE;
  IF v.sent_at IS NULL OR v.accepted_at IS NOT NULL OR v.declined_at IS NOT NULL OR v.expires_at <= now()
     OR v.version <> (SELECT max(version) FROM creative_quotation_versions x WHERE x.quotation_id = q.id AND x.sent_at IS NOT NULL)
     OR q.status NOT IN ('sent', 'accepted') THEN
    RAISE EXCEPTION 'QUOTE_CLOSED';
  END IF;

  -- An amendment to an accepted quote
  IF q.booking_id IS NOT NULL THEN
    SELECT * INTO b FROM creative_bookings WHERE id = q.booking_id FOR UPDATE;
    IF v.total_pence < b.paid_pence - b.refunded_pence THEN
      RAISE EXCEPTION 'TOTAL_BELOW_PAID';
    END IF;
    DELETE FROM creative_booking_items WHERE booking_id = b.id AND kind = 'quote_line';
    FOR v_line IN SELECT * FROM jsonb_array_elements(v.lines) LOOP
      INSERT INTO creative_booking_items (booking_id, kind, name, unit_pence, quantity, total_pence, snapshot)
      VALUES (b.id, 'quote_line', v_line->>'description', (v_line->>'unit_pence')::int, (v_line->>'quantity')::int,
              (v_line->>'unit_pence')::int * (v_line->>'quantity')::int, jsonb_build_object('quote_version', v.version));
    END LOOP;
    -- Extras already paid stay on top of the quoted amount
    UPDATE creative_bookings
    SET subtotal_pence = v.subtotal_pence + COALESCE((SELECT sum(total_pence) FROM creative_booking_items i WHERE i.booking_id = b.id AND i.kind = 'extra'), 0),
        discount_pence = v.discount_pence,
        total_pence = v.total_pence + COALESCE((SELECT sum(total_pence) FROM creative_booking_items i WHERE i.booking_id = b.id AND i.kind = 'extra'), 0),
        deposit_bp = v.deposit_bp,
        deposit_pence = v.deposit_pence,
        terms_text = v.terms,
        terms_accepted_at = now(),
        updated_at = now()
    WHERE id = b.id;
    UPDATE creative_bookings
    SET payment_status = CASE
          WHEN paid_pence = 0 THEN 'unpaid'
          WHEN paid_pence >= total_pence THEN 'paid'
          WHEN paid_pence >= deposit_pence THEN 'deposit_paid'
          ELSE payment_status END
    WHERE id = b.id AND payment_status NOT IN ('partially_refunded', 'refunded');
    UPDATE creative_quotation_versions SET accepted_at = now(), updated_at = now() WHERE id = v.id;
    UPDATE creative_quotations SET status = 'accepted', updated_at = now() WHERE id = q.id;
    RETURN b.id;
  END IF;

  IF q.status <> 'sent' THEN
    RAISE EXCEPTION 'QUOTE_CLOSED';
  END IF;

  -- The quote's own holds make way for the day's reservations
  FOR e IN SELECT id FROM talent_schedule_entries WHERE source_type = 'creative_hold' AND source_id LIKE q.id::text || ':%' AND status = 'hold' LOOP
    PERFORM creative_release_entry(e.id);
  END LOOP;

  SELECT pv.id INTO v_package_version FROM creative_package_versions pv WHERE pv.package_id = q.package_id ORDER BY pv.version DESC LIMIT 1;

  v_day := gen_random_uuid();
  INSERT INTO creative_production_days (
    id, title, starts_at, ends_at, location_id, format, setup_minutes, changeover_minutes, pack_down_minutes,
    status, published, package_ids, methods, casting_policy, auto_confirm, quotation_id
  ) VALUES (
    v_day, 'Private: ' || COALESCE(NULLIF(q.customer_brand, ''), q.customer_name) || ' (' || q.reference || ')',
    v.starts_at, v.ends_at, v.location_id,
    CASE WHEN v.ends_at - v.starts_at > interval '5 hours' THEN 'full_day' ELSE 'half_day' END,
    0, 0, 0, 'open', false, ARRAY[q.package_id], ARRAY[v.method], 'fixed', false, q.id
  );
  INSERT INTO creative_time_slots (day_id, starts_at, ends_at, kind, package_ids, status)
  VALUES (v_day, v.starts_at, v.ends_at, 'session', ARRAY[q.package_id], 'open')
  RETURNING id INTO v_slot;

  FOREACH v_talent IN ARRAY v.model_talent_ids LOOP
    BEGIN
      PERFORM creative_roster_add(v_day, v_talent, NULL);
    EXCEPTION WHEN raise_exception OR exclusion_violation THEN
      RAISE EXCEPTION 'MODEL_UNAVAILABLE';
    END;
  END LOOP;

  v_booking := gen_random_uuid();
  INSERT INTO creative_bookings (
    id, reference, customer_id, day_id, slot_id, session_starts_at, session_ends_at, package_version_id, method,
    reservation_status, hold_expires_at, vat_treatment, subtotal_pence, discount_pence, vat_pence, total_pence,
    deposit_bp, deposit_pence, payment_choice, details, casting, model_talent_ids, terms_text, terms_accepted_at, quotation_id
  ) VALUES (
    v_booking, p_reference, p_customer, v_day, v_slot, v.starts_at, v.ends_at, v_package_version, v.method,
    'expired', now(), 'not_registered', v.subtotal_pence, v.discount_pence, 0, v.total_pence,
    v.deposit_bp, v.deposit_pence, CASE WHEN v.deposit_pence < v.total_pence THEN 'deposit' ELSE 'full' END,
    jsonb_build_object('brand', q.customer_brand, 'quotation', q.reference),
    'fixed', v.model_talent_ids, v.terms, now(), q.id
  );
  FOR v_line IN SELECT * FROM jsonb_array_elements(v.lines) LOOP
    INSERT INTO creative_booking_items (booking_id, kind, name, unit_pence, quantity, total_pence, snapshot)
    VALUES (v_booking, 'quote_line', v_line->>'description', (v_line->>'unit_pence')::int, (v_line->>'quantity')::int,
            (v_line->>'unit_pence')::int * (v_line->>'quantity')::int, jsonb_build_object('quote_version', v.version));
  END LOOP;

  -- Held for payment, like a booking from the website
  BEGIN
    PERFORM creative_booking_hold(v_booking, NULL);
  EXCEPTION WHEN raise_exception OR exclusion_violation OR unique_violation THEN
    RAISE EXCEPTION 'MODEL_UNAVAILABLE';
  END;

  UPDATE creative_quotation_versions SET accepted_at = now(), updated_at = now() WHERE id = v.id;
  UPDATE creative_quotations
  SET status = 'accepted', customer_id = p_customer, booking_id = v_booking, day_id = v_day, updated_at = now()
  WHERE id = q.id;
  RETURN v_booking;
END $$;
