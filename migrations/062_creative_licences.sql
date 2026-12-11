-- VersaTalent Creative, step 5d: licences and completion.
--
-- creative_licences           one per booking, made at the first delivery
-- creative_licence_requests   extended usage asked for by the customer; one open or quoted at a time
-- creative_galleries (+)      how long files are kept, and when they were removed
-- creative_bookings (+)       completed_at
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS creative_licences (
  booking_id uuid PRIMARY KEY REFERENCES creative_bookings(id) ON DELETE CASCADE,
  coverage text NOT NULL CHECK (length(coverage) BETWEEN 3 AND 2000),
  exclusions text NOT NULL CHECK (length(exclusions) <= 2000),
  licensee text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS creative_licence_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  kinds text[] NOT NULL CHECK (cardinality(kinds) BETWEEN 1 AND 6),
  details text NOT NULL CHECK (length(details) BETWEEN 3 AND 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'quoted', 'granted', 'declined', 'withdrawn')),
  price_pence integer CHECK (price_pence > 0),
  grant_text text CHECK (grant_text IS NULL OR length(grant_text) BETWEEN 3 AND 2000),
  grant_ends_on date,
  request_id uuid REFERENCES creative_payment_requests(id) ON DELETE SET NULL,
  staff_note text CHECK (staff_note IS NULL OR length(staff_note) <= 2000),
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creative_licence_requests_booking ON creative_licence_requests (booking_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS creative_licence_requests_one_open ON creative_licence_requests (booking_id) WHERE status IN ('open', 'quoted');

ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS keep_until timestamptz;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS proofs_removed_at timestamptz;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS finals_removed_at timestamptz;

ALTER TABLE creative_bookings ADD COLUMN IF NOT EXISTS completed_at timestamptz;
