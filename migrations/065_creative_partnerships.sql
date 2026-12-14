-- VersaTalent Creative, step 6c: brand partnerships (Spec A §19).
--
-- creative_partnership_plans           offers staff edit; each edit is a new version
-- creative_partnerships                a customer's agreement, with a snapshot of the plan
-- creative_partnership_periods         one row per period: due date, amount, paid
-- creative_partnership_payments        the SumUp pages for a period (staff request each one)
-- creative_partnership_credits         one row per credit: available, held, used, expired or void
-- creative_partnership_credit_events   every change to a credit, with who and why
-- creative_bookings (+)                credit_id and credit_value_pence: a session paid with a credit
-- creative_production_days (+)         public_booking_from: when everyone can book; partners earlier
--
-- Nothing is charged automatically. A credit is a row, so a balance can't
-- go below zero. Behind the creative_partnerships switch (048), off.
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS creative_partnership_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  description text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  frequency text NOT NULL CHECK (frequency IN ('monthly', 'quarterly', 'seasonal', 'bundle')),
  price_pence integer NOT NULL CHECK (price_pence > 0),
  credits_per_period integer NOT NULL CHECK (credits_per_period > 0),
  package_ids uuid[] NOT NULL CHECK (cardinality(package_ids) > 0),
  deliverables text,
  commitment_periods integer NOT NULL CHECK (commitment_periods > 0),
  renewal_terms text,
  cancellation_terms text NOT NULL,
  cancellation_notice_days integer NOT NULL DEFAULT 14 CHECK (cancellation_notice_days >= 0),
  credit_expiry_months integer NOT NULL DEFAULT 6 CHECK (credit_expiry_months > 0),
  early_booking_days integer NOT NULL DEFAULT 7 CHECK (early_booking_days >= 0),
  repeat_discount_bp integer NOT NULL DEFAULT 0 CHECK (repeat_discount_bp BETWEEN 0 AND 5000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (frequency <> 'bundle' OR commitment_periods = 1)
);

CREATE TABLE IF NOT EXISTS creative_partnerships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE CHECK (reference ~ '^VTP-[A-Z0-9]{6}$'),
  customer_id uuid NOT NULL REFERENCES creative_customers(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES creative_partnership_plans(id) ON DELETE RESTRICT,
  -- What the customer agreed to, copied from the plan's version when offered
  plan jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'offered', 'active', 'ended', 'cancelled')),
  starts_on date NOT NULL,
  offered_at timestamptz,
  accepted_at timestamptz,
  terms_text text,
  ended_at timestamptz,
  end_reason text,
  internal_notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'active' OR accepted_at IS NOT NULL)
);

-- One live agreement per customer
CREATE UNIQUE INDEX IF NOT EXISTS creative_partnerships_live ON creative_partnerships (customer_id) WHERE status IN ('offered', 'active');

CREATE TABLE IF NOT EXISTS creative_partnership_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partnership_id uuid NOT NULL REFERENCES creative_partnerships(id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number > 0),
  starts_on date NOT NULL,
  ends_on date,
  due_on date NOT NULL,
  amount_pence integer NOT NULL CHECK (amount_pence > 0),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'requested', 'paid', 'waived')),
  requested_at timestamptz,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  paid_at timestamptz,
  credits_granted integer NOT NULL DEFAULT 0 CHECK (credits_granted >= 0),
  due_alerted_at timestamptz,
  overdue_alerted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partnership_id, number),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

CREATE INDEX IF NOT EXISTS creative_partnership_periods_due ON creative_partnership_periods (due_on) WHERE status IN ('scheduled', 'requested');

CREATE TABLE IF NOT EXISTS creative_partnership_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id uuid NOT NULL REFERENCES creative_partnership_periods(id) ON DELETE RESTRICT,
  amount_pence integer NOT NULL CHECK (amount_pence > 0),
  currency text NOT NULL DEFAULT 'GBP' CHECK (currency = 'GBP'),
  checkout_id text NOT NULL UNIQUE,
  reference text NOT NULL UNIQUE,
  outcome text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'paid', 'failed', 'expired')),
  counted boolean NOT NULL DEFAULT false,
  transaction_code text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT counted OR outcome = 'paid')
);

CREATE TABLE IF NOT EXISTS creative_partnership_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partnership_id uuid NOT NULL REFERENCES creative_partnerships(id) ON DELETE CASCADE,
  period_id uuid REFERENCES creative_partnership_periods(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'held', 'used', 'expired', 'void')),
  expires_at timestamptz NOT NULL,
  booking_id uuid REFERENCES creative_bookings(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- A held credit belongs to a booking; a free one to none. A used credit keeps
-- its booking, unless that booking record is ever deleted.
ALTER TABLE creative_partnership_credits DROP CONSTRAINT IF EXISTS creative_partnership_credits_check;
ALTER TABLE creative_partnership_credits DROP CONSTRAINT IF EXISTS creative_partnership_credits_booking;
ALTER TABLE creative_partnership_credits ADD CONSTRAINT creative_partnership_credits_booking
  CHECK (CASE status WHEN 'held' THEN booking_id IS NOT NULL WHEN 'used' THEN true ELSE booking_id IS NULL END);

CREATE INDEX IF NOT EXISTS creative_partnership_credits_open ON creative_partnership_credits (partnership_id, expires_at) WHERE status IN ('available', 'held');

CREATE TABLE IF NOT EXISTS creative_partnership_credit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partnership_id uuid NOT NULL REFERENCES creative_partnerships(id) ON DELETE CASCADE,
  credit_id uuid REFERENCES creative_partnership_credits(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('grant', 'hold', 'release', 'use', 'return', 'forfeit', 'expire', 'adjust_add', 'adjust_remove')),
  booking_id uuid REFERENCES creative_bookings(id) ON DELETE SET NULL,
  reason text,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS creative_partnership_credit_events_by ON creative_partnership_credit_events (partnership_id, created_at);

ALTER TABLE creative_bookings ADD COLUMN IF NOT EXISTS credit_id uuid REFERENCES creative_partnership_credits(id) ON DELETE SET NULL;
-- What the credit is worth (plan price / credits per period), for the day's costing
ALTER TABLE creative_bookings ADD COLUMN IF NOT EXISTS credit_value_pence integer NOT NULL DEFAULT 0 CHECK (credit_value_pence >= 0);
-- A session paid with a credit can have nothing to pay by card. The credit's
-- value is set when the booking is made; the credit is attached just after,
-- in the same transaction (it points back at the booking).
ALTER TABLE creative_bookings DROP CONSTRAINT IF EXISTS creative_bookings_total_pence_check;
ALTER TABLE creative_bookings DROP CONSTRAINT IF EXISTS creative_bookings_total_positive;
ALTER TABLE creative_bookings ADD CONSTRAINT creative_bookings_total_positive CHECK (total_pence > 0 OR (total_pence = 0 AND credit_value_pence > 0));

ALTER TABLE creative_production_days ADD COLUMN IF NOT EXISTS public_booking_from timestamptz;

-- ---------------------------------------------------------------------------
-- A period's payment arrived: mark it paid and grant its credits, once
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION creative_partnership_payment_received(p_checkout text, p_transaction text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  pay creative_partnership_payments;
  per creative_partnership_periods;
  ps creative_partnerships;
  v_months integer;
  v_credits integer;
  v_from date;
  v_expires timestamptz;
  v_credit uuid;
BEGIN
  SELECT * INTO pay FROM creative_partnership_payments WHERE checkout_id = p_checkout FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF pay.counted THEN
    RETURN 'duplicate';
  END IF;
  UPDATE creative_partnership_payments
  SET outcome = 'paid', counted = true, transaction_code = p_transaction, paid_at = now()
  WHERE id = pay.id;

  SELECT * INTO per FROM creative_partnership_periods WHERE id = pay.period_id FOR UPDATE;
  IF per.status IN ('paid', 'waived') THEN
    -- Two payment pages were paid for one period
    RETURN 'overpaid';
  END IF;
  SELECT * INTO ps FROM creative_partnerships WHERE id = per.partnership_id;
  v_months := (ps.plan->>'creditExpiryMonths')::int;
  v_credits := (ps.plan->>'creditsPerPeriod')::int;
  v_from := greatest((now() AT TIME ZONE 'Europe/London')::date, per.starts_on);
  -- Credits expire at the start of the day, London time, that many months on
  v_expires := ((v_from + make_interval(months => v_months))::date)::timestamp AT TIME ZONE 'Europe/London';

  UPDATE creative_partnership_periods SET status = 'paid', paid_at = now(), credits_granted = v_credits WHERE id = per.id;
  FOR i IN 1..v_credits LOOP
    INSERT INTO creative_partnership_credits (partnership_id, period_id, expires_at) VALUES (ps.id, per.id, v_expires) RETURNING id INTO v_credit;
    INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, reason)
    VALUES (ps.id, v_credit, 'grant', 'Payment ' || per.number || ' paid');
  END LOOP;
  RETURN CASE WHEN ps.status = 'active' THEN 'paid' ELSE 'paid_inactive' END;
END $$;

-- ---------------------------------------------------------------------------
-- Hold a credit for a booking: the one that expires soonest. A held credit
-- whose booking is no longer live (the hold ran out) can be taken again.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION creative_credit_take(p_partnership uuid, p_booking uuid) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  c creative_partnership_credits;
BEGIN
  SELECT cr.* INTO c FROM creative_partnership_credits cr
  LEFT JOIN creative_bookings b ON b.id = cr.booking_id
  WHERE cr.partnership_id = p_partnership AND cr.expires_at > now()
    AND (cr.status = 'available'
         OR (cr.status = 'held' AND (b.id IS NULL OR b.reservation_status IN ('expired', 'cancelled')
                                     OR (b.reservation_status = 'held' AND b.hold_expires_at <= now() AND b.paid_pence = 0))))
  ORDER BY cr.expires_at, cr.created_at
  LIMIT 1
  FOR UPDATE OF cr SKIP LOCKED;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_CREDIT';
  END IF;
  IF c.status = 'held' THEN
    INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, booking_id, reason)
    VALUES (p_partnership, c.id, 'release', c.booking_id, 'The hold ran out');
  END IF;
  UPDATE creative_partnership_credits SET status = 'held', booking_id = p_booking, updated_at = now() WHERE id = c.id;
  INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, booking_id) VALUES (p_partnership, c.id, 'hold', p_booking);
  RETURN c.id;
END $$;

-- ---------------------------------------------------------------------------
-- Keep a booking's credit in step with the booking:
--   reserved  -> the credit is used (if it was taken by another booking
--                meanwhile, the booking needs our attention)
--   expired   -> the credit is free again
--   cancelled -> free again if never used; if used, returned when we
--                cancelled or postponed, or with the plan's notice
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION creative_booking_credit_sync() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  c creative_partnership_credits;
  ps creative_partnerships;
  d creative_production_days;
  v_by_us boolean;
BEGIN
  IF NEW.credit_id IS NULL OR NEW.reservation_status = OLD.reservation_status THEN
    RETURN NEW;
  END IF;
  SELECT * INTO c FROM creative_partnership_credits WHERE id = NEW.credit_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.reservation_status = 'reserved' THEN
    IF c.booking_id = NEW.id AND c.status IN ('held', 'used') THEN
      IF c.status = 'held' THEN
        UPDATE creative_partnership_credits SET status = 'used', updated_at = now() WHERE id = c.id;
        INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, booking_id) VALUES (c.partnership_id, c.id, 'use', NEW.id);
      END IF;
    ELSE
      NEW.reservation_status := 'needs_resolution';
      NEW.resolution_note := 'The partnership credit for this session was used for another booking while the hold had run out. Give a credit or ask for payment.';
    END IF;
  ELSIF NEW.reservation_status = 'expired' AND c.booking_id = NEW.id AND c.status = 'held' THEN
    UPDATE creative_partnership_credits SET status = 'available', booking_id = NULL, updated_at = now() WHERE id = c.id;
    INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, booking_id, reason) VALUES (c.partnership_id, c.id, 'release', NEW.id, 'The hold ran out');
  ELSIF NEW.reservation_status = 'cancelled' AND c.booking_id = NEW.id THEN
    IF c.status = 'held' THEN
      UPDATE creative_partnership_credits SET status = 'available', booking_id = NULL, updated_at = now() WHERE id = c.id;
      INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, booking_id, reason) VALUES (c.partnership_id, c.id, 'release', NEW.id, 'Cancelled before it was reserved');
    ELSIF c.status = 'used' THEN
      SELECT * INTO ps FROM creative_partnerships WHERE id = c.partnership_id;
      SELECT * INTO d FROM creative_production_days WHERE id = NEW.day_id;
      v_by_us := d.status IN ('cancelled', 'postponed') OR OLD.reservation_status = 'postponed';
      IF v_by_us OR NEW.session_starts_at - now() >= make_interval(days => COALESCE((ps.plan->>'cancellationNoticeDays')::int, 0)) THEN
        -- Back in the balance, with at least 30 days left to use it
        UPDATE creative_partnership_credits
        SET status = 'available', booking_id = NULL, expires_at = greatest(expires_at, now() + interval '30 days'), updated_at = now()
        WHERE id = c.id;
        INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, booking_id, reason)
        VALUES (c.partnership_id, c.id, 'return', NEW.id, CASE WHEN v_by_us THEN 'We cancelled or postponed the day' ELSE 'Cancelled with enough notice' END);
      ELSE
        INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, booking_id, reason)
        VALUES (c.partnership_id, c.id, 'forfeit', NEW.id, 'Cancelled with less notice than the plan allows');
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS creative_booking_credit_sync ON creative_bookings;
CREATE TRIGGER creative_booking_credit_sync BEFORE UPDATE OF reservation_status ON creative_bookings
  FOR EACH ROW EXECUTE FUNCTION creative_booking_credit_sync();

COMMIT;
