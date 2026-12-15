-- VersaTalent Creative, step 4c: running the day.
--
-- * Crew assignments (supplier, team member or named person) with a role,
--   times, agreed fee and status. Booking one makes its fee a committed cost.
-- * Expense lines by stage (estimated, committed, actual), with receipts.
-- * Model pay confirmed per day (the figures are kept).
-- * Substitutions: a model who can't do a day, the bookings it affects,
--   the replacement, and the customer's answer where they chose the model.
--
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS creative_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id uuid NOT NULL REFERENCES creative_production_days(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES creative_suppliers(id) ON DELETE RESTRICT,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  role text NOT NULL CHECK (role IN ('photographer', 'videographer', 'editor', 'stylist', 'hair_makeup', 'runner', 'production_manager', 'other')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  fee_pence integer NOT NULL DEFAULT 0 CHECK (fee_pence >= 0),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'booked', 'cancelled')),
  phone text,
  share_phone boolean NOT NULL DEFAULT false,
  notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS creative_assignments_day_idx ON creative_assignments (day_id, starts_at);
CREATE INDEX IF NOT EXISTS creative_assignments_user_idx ON creative_assignments (user_id) WHERE status <> 'cancelled';

CREATE TABLE IF NOT EXISTS creative_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id uuid NOT NULL REFERENCES creative_production_days(id) ON DELETE CASCADE,
  assignment_id uuid UNIQUE REFERENCES creative_assignments(id) ON DELETE SET NULL,
  supplier_id uuid REFERENCES creative_suppliers(id) ON DELETE SET NULL,
  category text NOT NULL CHECK (category IN ('studio', 'photography', 'videography', 'hair_makeup', 'styling', 'equipment',
    'production_management', 'shipping', 'travel', 'catering', 'props', 'payment_fees', 'other')),
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 300),
  amount_pence integer NOT NULL CHECK (amount_pence >= 0),
  stage text NOT NULL CHECK (stage IN ('estimated', 'committed', 'actual')),
  receipt_key text UNIQUE,
  receipt_filename text,
  receipt_type text CHECK (receipt_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  recorded_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creative_expenses_day_idx ON creative_expenses (day_id, created_at);

-- Model pay, confirmed for the day (kept as confirmed)
ALTER TABLE creative_production_roster
  ADD COLUMN IF NOT EXISTS pay_customers integer CHECK (pay_customers >= 0),
  ADD COLUMN IF NOT EXISTS pay_gross_pence integer CHECK (pay_gross_pence >= 0),
  ADD COLUMN IF NOT EXISTS pay_commission_pence integer CHECK (pay_commission_pence >= 0),
  ADD COLUMN IF NOT EXISTS pay_usage_pence integer CHECK (pay_usage_pence >= 0),
  ADD COLUMN IF NOT EXISTS pay_net_pence integer CHECK (pay_net_pence >= 0),
  ADD COLUMN IF NOT EXISTS pay_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS pay_confirmed_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS creative_substitutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id uuid NOT NULL REFERENCES creative_production_days(id) ON DELETE CASCADE,
  roster_id uuid NOT NULL REFERENCES creative_production_roster(id) ON DELETE RESTRICT,
  talent_id uuid NOT NULL REFERENCES talents(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (reason IN ('cant_make_it', 'removed')),
  note text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  replacement_talent_id uuid REFERENCES talents(id) ON DELETE RESTRICT,
  replacement_roster_id uuid REFERENCES creative_production_roster(id) ON DELETE RESTRICT,
  resolution text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  announced_at timestamptz
);
-- One open substitution per model per day
CREATE UNIQUE INDEX IF NOT EXISTS uq_creative_substitutions_open ON creative_substitutions (roster_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS creative_substitution_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  substitution_id uuid NOT NULL REFERENCES creative_substitutions(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  needs_consent boolean NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'asked', 'accepted', 'declined', 'swapped', 'resolved')),
  reply_by timestamptz,
  answered_at timestamptz,
  resolution text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (substitution_id, booking_id),
  CHECK (status <> 'asked' OR reply_by IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS creative_substitution_bookings_booking_idx ON creative_substitution_bookings (booking_id);

-- Swap one model on a booking for another on the same day's roster: frees
-- the outgoing model's session time and reserves the replacement's
-- (MODEL_UNAVAILABLE if they aren't free).
CREATE OR REPLACE FUNCTION creative_booking_swap_model(p_booking uuid, p_old_talent uuid, p_new_roster uuid, p_actor uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  b creative_bookings;
  s creative_time_slots;
  d creative_production_days;
  r creative_production_roster;
  m creative_booking_models;
  v_entry uuid;
BEGIN
  SELECT * INTO b FROM creative_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  SELECT * INTO s FROM creative_time_slots WHERE id = b.slot_id;
  SELECT * INTO d FROM creative_production_days WHERE id = b.day_id;
  SELECT * INTO r FROM creative_production_roster WHERE id = p_new_roster AND day_id = b.day_id AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MODEL_UNAVAILABLE';
  END IF;
  SELECT * INTO m FROM creative_booking_models WHERE booking_id = b.id AND talent_id = p_old_talent;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF EXISTS (SELECT 1 FROM creative_booking_models WHERE booking_id = b.id AND talent_id = r.talent_id) THEN
    RAISE EXCEPTION 'ALREADY_ON_DAY';
  END IF;

  PERFORM creative_release_entry(m.schedule_entry_id);
  IF b.reservation_status IN ('reserved', 'postponed') THEN
    BEGIN
      v_entry := schedule_reserve(
        r.talent_id, s.starts_at, s.ends_at, 'creative_session',
        CASE WHEN d.status = 'confirmed' THEN 'confirmed' ELSE 'provisional' END,
        'creative_session', b.id::text || ':swap:' || gen_random_uuid()::text, r.schedule_entry_id, NULL,
        'Creative session: ' || b.reference, NULL, NULL, p_actor
      );
    EXCEPTION WHEN raise_exception OR exclusion_violation THEN
      RAISE EXCEPTION 'MODEL_UNAVAILABLE';
    END;
  END IF;
  UPDATE creative_booking_models SET talent_id = r.talent_id, roster_id = r.id, schedule_entry_id = v_entry WHERE id = m.id;
  UPDATE creative_bookings
  SET model_talent_ids = array_replace(model_talent_ids, p_old_talent, r.talent_id), updated_at = now()
  WHERE id = b.id;
END $$;

COMMIT;
