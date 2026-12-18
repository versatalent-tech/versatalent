-- 067: Creative model pay joins Talent Payouts
--
-- A model's pay for a Creative day is confirmed on the day's finance panel
-- (pay_net_pence, pay_confirmed_at, migration 057). Until now nothing
-- recorded that it had been paid out, so it never showed in Admin →
-- Bookings → Payouts or the dashboard's "not paid to the talent yet". This
-- records the payment the same way bookings do (talent_paid_*): when, how
-- much (the confirmed net at that moment) and an optional reference.
--
-- Pay can only be marked paid once confirmed, and confirmed pay that has
-- been paid can't be unconfirmed (the app checks; the constraint backs it).
-- Safe to run twice.

BEGIN;

ALTER TABLE creative_production_roster
  ADD COLUMN IF NOT EXISTS pay_paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS pay_paid_pence integer CHECK (pay_paid_pence >= 0),
  ADD COLUMN IF NOT EXISTS pay_paid_reference text CHECK (length(pay_paid_reference) <= 200),
  ADD COLUMN IF NOT EXISTS pay_paid_by uuid REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE creative_production_roster DROP CONSTRAINT IF EXISTS creative_roster_paid_after_confirmed;
ALTER TABLE creative_production_roster ADD CONSTRAINT creative_roster_paid_after_confirmed
  CHECK (pay_paid_at IS NULL OR (pay_confirmed_at IS NOT NULL AND pay_paid_pence IS NOT NULL));

-- Confirmed pay not yet paid out (Payouts and the dashboard)
CREATE INDEX IF NOT EXISTS idx_creative_roster_pay_owed ON creative_production_roster (talent_id)
  WHERE pay_confirmed_at IS NOT NULL AND pay_paid_at IS NULL;

COMMIT;
