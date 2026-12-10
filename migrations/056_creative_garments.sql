-- VersaTalent Creative, step 4b: garment tracking for remote productions.
--
-- * Customers register the items they send (with declared values and photos)
--   and mark the parcel sent, accepting the garment terms. Staff record what
--   arrived and its condition, items used, the return and its arrival.
-- * Damage, loss and missing items go through a documented issue: kind,
--   what happened, outcome, agreed amount, status open -> agreed -> closed.
-- * Settings (address, instructions, deadline, return charge, liability cap,
--   terms) are site content, edited in admin.
--
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS creative_garments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  sku text,
  size text,
  colour text,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 100),
  declared_value_pence integer NOT NULL DEFAULT 0 CHECK (declared_value_pence >= 0),
  handling_notes text,
  -- Recorded by staff
  received_quantity integer CHECK (received_quantity >= 0),
  condition text CHECK (condition IN ('good', 'marks', 'damaged')),
  condition_notes text,
  storage_location text,
  used_in_production boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creative_garments_booking_idx ON creative_garments (booking_id, position);

CREATE TABLE IF NOT EXISTS creative_garment_shipments (
  booking_id uuid PRIMARY KEY REFERENCES creative_bookings(id) ON DELETE CASCADE,
  inbound_courier text,
  inbound_tracking text,
  sent_at timestamptz,
  terms_text text,
  terms_accepted_at timestamptz,
  expected_on date,
  received_at timestamptz,
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  received_by_name text,
  return_packaging text,
  return_courier text,
  return_tracking text,
  returned_at timestamptz,
  return_confirmed_at timestamptz,
  sent_announced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (sent_at IS NULL OR terms_accepted_at IS NOT NULL),
  CHECK (return_confirmed_at IS NULL OR returned_at IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS creative_garment_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  garment_id uuid REFERENCES creative_garments(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('damaged', 'lost', 'missing', 'other')),
  description text NOT NULL,
  found_at timestamptz NOT NULL DEFAULT now(),
  declared_value_pence integer CHECK (declared_value_pence >= 0),
  outcome text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'repair', 'replace', 'compensate', 'no_action')),
  agreed_pence integer CHECK (agreed_pence >= 0),
  over_value_reason text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'agreed', 'closed')),
  notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by_name text,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'open' OR outcome <> 'pending')
);
CREATE INDEX IF NOT EXISTS creative_garment_issues_booking_idx ON creative_garment_issues (booking_id, created_at);

CREATE TABLE IF NOT EXISTS creative_garment_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  garment_id uuid REFERENCES creative_garments(id) ON DELETE CASCADE,
  issue_id uuid REFERENCES creative_garment_issues(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('product', 'condition', 'issue')),
  filename text NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  blob_key text NOT NULL UNIQUE,
  uploaded_by_customer boolean NOT NULL DEFAULT true,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creative_garment_photos_booking_idx ON creative_garment_photos (booking_id, created_at);

-- When a booking's garments are due: the day's own date, else the configured
-- number of days before the day at the same UK clock time
CREATE OR REPLACE FUNCTION creative_garments_due(p_booking uuid) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    d.garment_deadline,
    ((d.starts_at AT TIME ZONE 'Europe/London')
      - make_interval(days => COALESCE((SELECT (value->>'deadline_days')::int FROM creative_site_content WHERE key = 'garment_terms'), 5))
    ) AT TIME ZONE 'Europe/London')
  FROM creative_bookings b JOIN creative_production_days d ON d.id = b.day_id
  WHERE b.id = p_booking
$$;

-- Settings, edited in admin (Website tab)
ALTER TABLE creative_site_content DROP CONSTRAINT IF EXISTS creative_site_content_key_check;
ALTER TABLE creative_site_content ADD CONSTRAINT creative_site_content_key_check
  CHECK (key IN ('hero', 'intro', 'methods', 'how_it_works', 'private_production', 'contact', 'booking_terms', 'garment_terms'));

INSERT INTO creative_site_content (key, value) VALUES
('garment_terms', jsonb_build_object(
  'address', 'VersaTalent Creative, c/o VersaTalent Management Ltd (address to be confirmed)',
  'instructions', concat_ws(E'\n',
    'Pack each item so it can''t be creased or damaged in transit.',
    'Put your booking reference on the parcel and on a note inside it.',
    'Use a tracked service and keep the tracking number.'),
  'deadline_days', 5,
  'return_charge_pence', 0,
  'liability_cap_pence', 50000,
  'terms', concat_ws(E'\n\n',
    'DRAFT - to be reviewed by VersaTalent before launch.',
    'You send your items at your own risk until they are received by VersaTalent. Please use a tracked and, where appropriate, insured service.',
    'While your items are with us, VersaTalent Management Ltd covers loss or damage caused by us up to the cover limit shown on your booking. Above that limit, you must insure your items yourself.',
    'We check items on arrival and record their condition. If anything is missing or damaged when it reaches us, we will tell you before the production.',
    'We return your items after the production by tracked service. Return postage may be charged as shown on your booking.')
))
ON CONFLICT (key) DO NOTHING;

COMMIT;
