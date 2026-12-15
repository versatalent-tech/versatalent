-- 051: VersaTalent Creative catalogue, production days and costing inputs
--
-- Phase 3a of docs/superpowers/specs/2026-12-09-versatalent-creative-assessment.md.
--
-- creative_packages / _package_versions  what customers can book; a version
--                                        is never changed once written, so a
--                                        booking keeps what was agreed
-- creative_addons                        extra services
-- creative_locations                     studios and other places
-- creative_suppliers / _supplier_rates   photographers, videographers...
-- talent_creative_profiles               Creative details for existing talents
-- creative_production_days               days customers book slots on
-- creative_time_slots                    customer sessions and breaks
-- creative_production_roster             models on a day; each one holds a
--                                        creative_production schedule entry,
--                                        reserved through schedule_reserve()
--                                        so nobody is double-booked
--
-- Seed figures come from the spec. Ones the spec calls estimates or
-- unconfirmed are stored with confirmed = false and shown as "to confirm".
-- Everything is behind the creative_admin flag (048). Safe to run twice.

BEGIN;

-- ---------------------------------------------------------------------------
-- Settings used by costing (defaults to confirm)
-- ---------------------------------------------------------------------------

INSERT INTO platform_settings (key, value, confirmed) VALUES
  ('creative.payment_fee_bp', '250', false),
  ('creative.contingency_bp', '0', false)
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Locations and suppliers
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  address text,
  city text,
  contact text,
  hourly_pence integer CHECK (hourly_pence >= 0),
  half_day_pence integer CHECK (half_day_pence >= 0),
  full_day_pence integer CHECK (full_day_pence >= 0),
  full_day_minutes integer NOT NULL DEFAULT 480 CHECK (full_day_minutes > 0),
  equipment text,
  equipment_pence integer CHECK (equipment_pence >= 0),
  capacity integer CHECK (capacity > 0),
  facilities text,
  accessibility text,
  booking_terms text,
  deposit_terms text,
  cancellation_terms text,
  insurance_requirements text,
  costs_confirmed boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  internal_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS creative_suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('photographer', 'videographer', 'makeup', 'hair', 'stylist', 'studio', 'other')),
  contact_name text,
  email text,
  phone text,
  vat_registered boolean,
  payment_terms text,
  cancellation_terms text,
  insurance text,
  turnaround text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  internal_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- A supplier's price for a stretch of work, with what it includes
CREATE TABLE IF NOT EXISTS creative_supplier_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES creative_suppliers(id) ON DELETE CASCADE,
  label text NOT NULL,
  minutes integer NOT NULL CHECK (minutes > 0),
  base_pence integer NOT NULL CHECK (base_pence >= 0),
  included_photos integer NOT NULL DEFAULT 0 CHECK (included_photos >= 0),
  included_videos integer NOT NULL DEFAULT 0 CHECK (included_videos >= 0),
  extra_photo_pence integer CHECK (extra_photo_pence >= 0),
  extra_video_pence integer CHECK (extra_video_pence >= 0), -- null: not confirmed
  landscape_edit_pence integer CHECK (landscape_edit_pence >= 0),
  confirmed boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, label)
);

-- ---------------------------------------------------------------------------
-- Packages
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  featured boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0,
  current_version_id uuid, -- set once the first version exists
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Never updated or deleted: an edit writes a new version
CREATE TABLE IF NOT EXISTS creative_package_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id uuid NOT NULL REFERENCES creative_packages(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  name text NOT NULL,
  summary text,
  description text,
  pricing text NOT NULL CHECK (pricing IN ('fixed', 'from')), -- 'from': quoted individually
  price_pence integer NOT NULL CHECK (price_pence >= 0),
  currency text NOT NULL DEFAULT 'GBP' CHECK (currency = 'GBP'),
  promo_price_pence integer CHECK (promo_price_pence >= 0),
  promo_starts_at timestamptz,
  promo_ends_at timestamptz,
  model_count integer NOT NULL DEFAULT 1 CHECK (model_count >= 0),
  session_minutes integer CHECK (session_minutes > 0),
  outfits integer CHECK (outfits >= 0),
  photos integer NOT NULL DEFAULT 0 CHECK (photos >= 0),
  videos integer NOT NULL DEFAULT 0 CHECK (videos >= 0),
  campaign_film boolean NOT NULL DEFAULT false,
  creative_direction boolean NOT NULL DEFAULT false,
  consultation boolean NOT NULL DEFAULT false,
  studio_included boolean NOT NULL DEFAULT true,
  exclusive boolean NOT NULL DEFAULT false,
  licence text,
  delivery_days integer CHECK (delivery_days > 0),
  methods text[] NOT NULL CHECK (cardinality(methods) > 0 AND methods <@ ARRAY['in_person', 'remote', 'private']),
  deposit_bp integer CHECK (deposit_bp BETWEEN 0 AND 10000), -- null: platform default
  vat_treatment text NOT NULL DEFAULT 'not_registered' CHECK (vat_treatment IN ('not_registered', 'standard')),
  min_margin_bp integer CHECK (min_margin_bp BETWEEN 0 AND 10000),
  min_bookings_half_day integer CHECK (min_bookings_half_day > 0),
  min_bookings_full_day integer CHECK (min_bookings_full_day > 0),
  inclusions text[] NOT NULL DEFAULT '{}',
  addon_ids uuid[] NOT NULL DEFAULT '{}', -- empty: any add-on that allows the package
  image_url text,
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'unlisted')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (package_id, version),
  CHECK (promo_ends_at IS NULL OR promo_starts_at IS NULL OR promo_ends_at > promo_starts_at),
  CHECK (promo_price_pence IS NULL OR promo_price_pence < price_pence)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'creative_packages_current_version_fk') THEN
    ALTER TABLE creative_packages ADD CONSTRAINT creative_packages_current_version_fk
      FOREIGN KEY (current_version_id) REFERENCES creative_package_versions(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION creative_version_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'PACKAGE_VERSION_IMMUTABLE';
END $$;

DROP TRIGGER IF EXISTS creative_package_versions_immutable ON creative_package_versions;
CREATE TRIGGER creative_package_versions_immutable
  BEFORE UPDATE OR DELETE ON creative_package_versions
  FOR EACH ROW EXECUTE FUNCTION creative_version_immutable();

-- A version must belong to its package
CREATE OR REPLACE FUNCTION creative_package_version_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.current_version_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM creative_package_versions v WHERE v.id = NEW.current_version_id AND v.package_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'PACKAGE_VERSION_MISMATCH';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS creative_packages_version_check ON creative_packages;
CREATE TRIGGER creative_packages_version_check
  BEFORE INSERT OR UPDATE ON creative_packages
  FOR EACH ROW EXECUTE FUNCTION creative_package_version_check();

-- ---------------------------------------------------------------------------
-- Add-ons
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text NOT NULL,
  description text,
  pricing text NOT NULL CHECK (pricing IN ('fixed', 'per_unit', 'from', 'quote')),
  price_pence integer CHECK (price_pence >= 0),
  supplier_cost_pence integer CHECK (supplier_cost_pence >= 0),
  cost_confirmed boolean NOT NULL DEFAULT false,
  max_quantity integer NOT NULL DEFAULT 1 CHECK (max_quantity > 0),
  package_ids uuid[] NOT NULL DEFAULT '{}', -- empty: every package
  methods text[] NOT NULL DEFAULT ARRAY['in_person', 'remote', 'private'] CHECK (methods <@ ARRAY['in_person', 'remote', 'private']),
  extra_minutes integer NOT NULL DEFAULT 0 CHECK (extra_minutes >= 0),
  extra_photos integer NOT NULL DEFAULT 0 CHECK (extra_photos >= 0),
  extra_videos integer NOT NULL DEFAULT 0 CHECK (extra_videos >= 0),
  landscape_edits integer NOT NULL DEFAULT 0 CHECK (landscape_edits >= 0),
  needs_approval boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden', 'archived')),
  image_url text,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (pricing = 'quote' OR price_pence IS NOT NULL)
);

-- ---------------------------------------------------------------------------
-- Creative details for existing talents (no duplicate talent records)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS talent_creative_profiles (
  talent_id uuid PRIMARY KEY REFERENCES talents(id) ON DELETE CASCADE,
  eligible boolean NOT NULL DEFAULT false,
  categories text[] NOT NULL DEFAULT '{}',
  measurements jsonb NOT NULL DEFAULT '{}',
  experience text,
  public_bio text,
  portfolio_urls text[] NOT NULL DEFAULT '{}',
  hourly_pence integer CHECK (hourly_pence >= 0), -- null: platform default
  half_day_pence integer CHECK (half_day_pence >= 0),
  full_day_pence integer CHECK (full_day_pence >= 0),
  overtime_hourly_pence integer CHECK (overtime_hourly_pence >= 0),
  commission_bp integer CHECK (commission_bp BETWEEN 0 AND 10000), -- null: platform default
  usage_policy text NOT NULL DEFAULT 'uncommissioned' CHECK (usage_policy IN ('commissioned', 'uncommissioned', 'negotiated')),
  usage_pence integer CHECK (usage_pence >= 0), -- null: platform default
  direct_engagement boolean NOT NULL DEFAULT false,
  base_location text,
  travel_notes text,
  package_ids uuid[] NOT NULL DEFAULT '{}', -- empty: every package
  internal_notes text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Production days
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_production_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  theme text,
  public_description text,
  internal_notes text,
  location_id uuid REFERENCES creative_locations(id) ON DELETE RESTRICT,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  format text NOT NULL DEFAULT 'half_day' CHECK (format IN ('half_day', 'full_day')),
  setup_minutes integer NOT NULL DEFAULT 30 CHECK (setup_minutes >= 0),
  changeover_minutes integer NOT NULL DEFAULT 15 CHECK (changeover_minutes >= 0),
  pack_down_minutes integer NOT NULL DEFAULT 30 CHECK (pack_down_minutes >= 0),
  -- draft: admins only. open: published, taking conditional reservations.
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'confirmed', 'closed', 'postponed', 'cancelled', 'completed')),
  published boolean NOT NULL DEFAULT false,
  package_ids uuid[] NOT NULL DEFAULT '{}',
  methods text[] NOT NULL DEFAULT ARRAY['in_person', 'remote'] CHECK (methods <@ ARRAY['in_person', 'remote']),
  casting_policy text NOT NULL DEFAULT 'admin_led' CHECK (casting_policy IN ('fixed', 'customer_choice', 'admin_led')),
  capacity integer CHECK (capacity > 0),
  min_bookings integer CHECK (min_bookings > 0),
  min_revenue_pence integer CHECK (min_revenue_pence >= 0),
  min_margin_bp integer CHECK (min_margin_bp BETWEEN 0 AND 10000),
  auto_confirm boolean NOT NULL DEFAULT false, -- never used unless an admin turns it on
  booking_deadline timestamptz,
  payment_deadline timestamptz,
  garment_deadline timestamptz,
  deposit_bp integer CHECK (deposit_bp BETWEEN 0 AND 10000),
  -- Costing inputs (estimates until confirmed)
  photographer_rate_id uuid REFERENCES creative_supplier_rates(id) ON DELETE RESTRICT,
  videographer_rate_id uuid REFERENCES creative_supplier_rates(id) ON DELETE RESTRICT,
  studio_pence integer CHECK (studio_pence >= 0), -- null: from the location
  equipment_pence integer NOT NULL DEFAULT 0 CHECK (equipment_pence >= 0),
  management_pence integer NOT NULL DEFAULT 0 CHECK (management_pence >= 0),
  shipping_pence integer NOT NULL DEFAULT 0 CHECK (shipping_pence >= 0),
  other_pence integer NOT NULL DEFAULT 0 CHECK (other_pence >= 0),
  margin_override_reason text,
  confirmed_at timestamptz,
  confirmed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (ends_at - starts_at <= interval '16 hours'),
  CHECK (NOT published OR status <> 'draft')
);
CREATE INDEX IF NOT EXISTS idx_creative_days_starts ON creative_production_days (starts_at);
CREATE INDEX IF NOT EXISTS idx_creative_days_public ON creative_production_days (starts_at) WHERE published;

CREATE TABLE IF NOT EXISTS creative_time_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id uuid NOT NULL REFERENCES creative_production_days(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  kind text NOT NULL DEFAULT 'session' CHECK (kind IN ('session', 'break')),
  package_ids uuid[] NOT NULL DEFAULT '{}', -- empty: the day's packages
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_creative_slots_day ON creative_time_slots (day_id, starts_at);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'creative_slots_no_overlap') THEN
    ALTER TABLE creative_time_slots ADD CONSTRAINT creative_slots_no_overlap
      EXCLUDE USING gist (day_id WITH =, tstzrange(starts_at, ends_at) WITH &&);
  END IF;
END $$;

-- Slots stay inside their day. Checked at commit, so a day and its slots
-- can be moved together in one transaction. Reads the slot as it is at
-- commit, not as it was when the change was queued.
CREATE OR REPLACE FUNCTION creative_slot_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  d creative_production_days;
  s creative_time_slots;
BEGIN
  SELECT * INTO s FROM creative_time_slots WHERE id = NEW.id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO d FROM creative_production_days WHERE id = s.day_id;
  IF FOUND AND (s.starts_at < d.starts_at OR s.ends_at > d.ends_at) THEN
    RAISE EXCEPTION 'SLOT_OUTSIDE_DAY';
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS creative_slots_inside_day ON creative_time_slots;
CREATE CONSTRAINT TRIGGER creative_slots_inside_day
  AFTER INSERT OR UPDATE ON creative_time_slots
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION creative_slot_check();

-- A day can't shrink away from its slots
CREATE OR REPLACE FUNCTION creative_day_slots_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM creative_time_slots s
    JOIN creative_production_days d ON d.id = s.day_id
    WHERE s.day_id = NEW.id AND (s.starts_at < d.starts_at OR s.ends_at > d.ends_at)
  ) THEN
    RAISE EXCEPTION 'SLOT_OUTSIDE_DAY';
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS creative_days_keep_slots ON creative_production_days;
CREATE CONSTRAINT TRIGGER creative_days_keep_slots
  AFTER UPDATE OF starts_at, ends_at ON creative_production_days
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION creative_day_slots_check();

CREATE TABLE IF NOT EXISTS creative_production_roster (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id uuid NOT NULL REFERENCES creative_production_days(id) ON DELETE RESTRICT,
  talent_id uuid NOT NULL REFERENCES talents(id) ON DELETE RESTRICT,
  schedule_entry_id uuid REFERENCES talent_schedule_entries(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released')),
  -- Pay terms for this day, copied when added (later rate changes don't touch it)
  hourly_pence integer NOT NULL CHECK (hourly_pence >= 0),
  commission_bp integer NOT NULL CHECK (commission_bp BETWEEN 0 AND 10000),
  usage_policy text NOT NULL CHECK (usage_policy IN ('commissioned', 'uncommissioned', 'negotiated')),
  usage_pence integer NOT NULL DEFAULT 0 CHECK (usage_pence >= 0),
  direct_engagement boolean NOT NULL DEFAULT false,
  paid_minutes integer CHECK (paid_minutes >= 0), -- null: the whole day
  added_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_creative_roster_active ON creative_production_roster (day_id, talent_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_creative_roster_talent ON creative_production_roster (talent_id) WHERE status = 'active';

-- ---------------------------------------------------------------------------
-- Roster and day changes, through the central schedule
-- ---------------------------------------------------------------------------

-- Add a model to a day. Raises SCHEDULE_CONFLICT / TALENT_SUSPENDED from
-- schedule_reserve, DAY_CLOSED for a cancelled or finished day,
-- NOT_ELIGIBLE for a talent who isn't set up for Creative.
CREATE OR REPLACE FUNCTION creative_roster_add(p_day uuid, p_talent uuid, p_actor uuid) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  d creative_production_days;
  p talent_creative_profiles;
  l creative_locations;
  v_roster uuid := gen_random_uuid();
  v_entry uuid;
BEGIN
  SELECT * INTO d FROM creative_production_days WHERE id = p_day FOR UPDATE;
  IF NOT FOUND OR d.status IN ('cancelled', 'completed') THEN
    RAISE EXCEPTION 'DAY_CLOSED';
  END IF;
  SELECT * INTO p FROM talent_creative_profiles WHERE talent_id = p_talent;
  IF NOT FOUND OR NOT p.eligible THEN
    RAISE EXCEPTION 'NOT_ELIGIBLE';
  END IF;
  IF EXISTS (SELECT 1 FROM creative_production_roster WHERE day_id = p_day AND talent_id = p_talent AND status = 'active') THEN
    RAISE EXCEPTION 'ALREADY_ON_DAY';
  END IF;
  SELECT * INTO l FROM creative_locations WHERE id = d.location_id;

  v_entry := schedule_reserve(
    p_talent, d.starts_at, d.ends_at, 'creative_production',
    CASE WHEN d.status = 'confirmed' THEN 'confirmed' ELSE 'provisional' END,
    'creative_production', v_roster::text, NULL, NULL,
    'Creative: ' || d.title, NULLIF(concat_ws(', ', l.name, l.city), ''), NULL, p_actor
  );

  INSERT INTO creative_production_roster (
    id, day_id, talent_id, schedule_entry_id, hourly_pence, commission_bp, usage_policy, usage_pence, direct_engagement, added_by
  ) VALUES (
    v_roster, p_day, p_talent, v_entry,
    COALESCE(p.hourly_pence, schedule_setting_int('creative.model_hourly_rate_pence', 3500)),
    CASE WHEN p.direct_engagement THEN 0 ELSE COALESCE(p.commission_bp, schedule_setting_int('creative.agency_commission_bp', 3500)) END,
    p.usage_policy,
    COALESCE(p.usage_pence, schedule_setting_int('creative.model_usage_payment_pence', 2500)),
    p.direct_engagement, p_actor
  );
  RETURN v_roster;
END $$;

-- Take a model off a day and free their time
CREATE OR REPLACE FUNCTION creative_roster_remove(p_roster uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r creative_production_roster;
BEGIN
  SELECT * INTO r FROM creative_production_roster WHERE id = p_roster FOR UPDATE;
  IF NOT FOUND OR r.status <> 'active' THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  UPDATE creative_production_roster SET status = 'released', updated_at = now() WHERE id = p_roster;
  IF r.schedule_entry_id IS NOT NULL THEN
    PERFORM schedule_set_status(r.schedule_entry_id, 'released', NULL);
  END IF;
END $$;

-- Move a day. Its slots keep their place in the day; every model on it is
-- moved in the central schedule, and the whole move fails (SCHEDULE_CONFLICT)
-- if any of them isn't free. SLOT_OUTSIDE_DAY if a shorter day would cut
-- off a slot.
CREATE OR REPLACE FUNCTION creative_day_reschedule(p_day uuid, p_starts timestamptz, p_ends timestamptz) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d creative_production_days;
  v_shift interval;
  r record;
BEGIN
  SELECT * INTO d FROM creative_production_days WHERE id = p_day FOR UPDATE;
  IF NOT FOUND OR d.status IN ('cancelled', 'completed') THEN
    RAISE EXCEPTION 'DAY_CLOSED';
  END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'INVALID_RESERVATION';
  END IF;
  v_shift := p_starts - d.starts_at;

  -- Slots move with the start; check them against the new end first
  IF EXISTS (SELECT 1 FROM creative_time_slots WHERE day_id = p_day AND ends_at + v_shift > p_ends) THEN
    RAISE EXCEPTION 'SLOT_OUTSIDE_DAY';
  END IF;

  UPDATE creative_production_days SET starts_at = p_starts, ends_at = p_ends, updated_at = now() WHERE id = p_day;
  -- Shift in an order that never overlaps the not-yet-moved slots (the
  -- inside-the-day check runs at commit)
  IF v_shift > interval '0' THEN
    FOR r IN SELECT id FROM creative_time_slots WHERE day_id = p_day ORDER BY starts_at DESC LOOP
      UPDATE creative_time_slots SET starts_at = starts_at + v_shift, ends_at = ends_at + v_shift WHERE id = r.id;
    END LOOP;
  ELSIF v_shift < interval '0' THEN
    FOR r IN SELECT id FROM creative_time_slots WHERE day_id = p_day ORDER BY starts_at LOOP
      UPDATE creative_time_slots SET starts_at = starts_at + v_shift, ends_at = ends_at + v_shift WHERE id = r.id;
    END LOOP;
  END IF;

  FOR r IN
    SELECT schedule_entry_id FROM creative_production_roster
    WHERE day_id = p_day AND status = 'active' AND schedule_entry_id IS NOT NULL
  LOOP
    PERFORM schedule_move(r.schedule_entry_id, p_starts, p_ends);
  END LOOP;
END $$;

-- Change a day's status and keep its models' schedule entries in step:
-- confirmed → confirmed entries (SCHEDULE_CONFLICT if one can't be);
-- cancelled → entries cancelled; reopening → provisional again.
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
END $$;

-- ---------------------------------------------------------------------------
-- Seed data from the spec (prices are launch proposals; editable)
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  v_photo uuid;
  v_video uuid;
  v_pkg uuid;
  v_ver uuid;
  p record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM creative_locations) THEN
    INSERT INTO creative_locations (name, city, full_day_pence, full_day_minutes, booking_terms, costs_confirmed, internal_notes)
    VALUES ('Emma Stone Photo Studio', 'Leeds', 18000, 480, 'Studio only', false,
            'Spec budget: £180 for eight hours, studio only. Half-day and equipment costs are estimates until confirmed.');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM creative_suppliers) THEN
    INSERT INTO creative_suppliers (name, category, turnaround, internal_notes)
    VALUES ('Photographer (to be named)', 'photographer', NULL, 'Rates from the spec.')
    RETURNING id INTO v_photo;
    INSERT INTO creative_supplier_rates (supplier_id, label, minutes, base_pence, included_photos, extra_photo_pence, confirmed) VALUES
      (v_photo, 'Four hours', 240, 17500, 10, 1000, true),
      (v_photo, 'Eight hours', 480, 30000, 20, 1000, true);

    INSERT INTO creative_suppliers (name, category, turnaround, internal_notes)
    VALUES ('Videographer (to be named)', 'videographer', 'Standard 5–7 days; faster 3–5 days; express under 48 hours',
            'Rates from the spec. Extra video edits, delivery surcharges and licensing are not confirmed yet.')
    RETURNING id INTO v_video;
    INSERT INTO creative_supplier_rates (supplier_id, label, minutes, base_pence, included_videos, extra_video_pence, landscape_edit_pence, confirmed) VALUES
      (v_video, 'Four hours', 240, 17500, 3, NULL, 7500, true),
      (v_video, 'Eight hours', 480, 30000, 6, NULL, 7500, true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM creative_packages) THEN
    FOR p IN SELECT * FROM (VALUES
      ('vt-launch', 1, true, 'VT Launch', 'Photography only. One model, a 45-minute shared studio session and five edited photographs.',
       'fixed', 29900, 1, 45, 2, 5, 0, false, false, false, false, ARRAY['in_person', 'remote'], 3, NULL::int,
       ARRAY['One professional VersaTalent model', '45-minute shared studio session', 'Professional photography', 'Five edited photographs', 'Up to two outfits', 'Standard commercial digital usage licence']),
      ('vt-social', 2, true, 'VT Social', 'Photos and a vertical video. One model, a 45-minute shared studio session.',
       'fixed', 39900, 1, 45, 2, 5, 1, false, false, false, false, ARRAY['in_person', 'remote'], 3, NULL,
       ARRAY['One professional VersaTalent model', '45-minute shared studio session', 'Professional photography', 'Professional videography', 'Five edited photographs', 'One edited vertical video', 'Up to two outfits', 'Standard commercial digital usage licence']),
      ('vt-collection', 3, true, 'VT Collection', 'Two models, a 75-minute shared session, creative direction and a pre-production consultation.',
       'fixed', 69500, 2, 75, 3, 10, 2, false, true, true, false, ARRAY['in_person', 'remote'], 2, 4,
       ARRAY['Two professional VersaTalent models', '75-minute shared studio session', 'Professional photography', 'Professional videography', 'Ten edited photographs', 'Two edited vertical videos', 'Up to three looks in total', 'Creative direction', 'Pre-production consultation', 'Standard commercial digital usage licence']),
      ('private-social', 4, false, 'Private Social', 'An exclusive production with one model, photography and videography, on a date that suits you.',
       'from', 105000, 1, NULL, NULL, 0, 0, false, false, false, true, ARRAY['private'], NULL, NULL,
       ARRAY['Exclusive production', 'One professional model', 'Studio booking', 'Photography and videography', 'Bespoke production requirements', 'Preferred production date, subject to availability', 'Individually quoted deliverables']),
      ('private-collection', 5, false, 'Private Collection', 'An exclusive production with two models and personalised creative direction.',
       'from', 119500, 2, NULL, NULL, 0, 0, false, true, false, true, ARRAY['private'], NULL, NULL,
       ARRAY['Exclusive production', 'Two professional models', 'Studio booking', 'Photography and videography', 'Personalised creative direction', 'Individually quoted deliverables']),
      ('vt-campaign', 6, false, 'VT Campaign', 'A premium campaign with planning, bespoke creative direction and a campaign film where agreed.',
       'from', 169500, 2, NULL, NULL, 0, 0, true, true, true, true, ARRAY['private'], NULL, NULL,
       ARRAY['Exclusive premium production', 'Professional models', 'Photography and videography', 'Campaign planning', 'Bespoke creative direction', 'Campaign film where agreed', 'Custom deliverables', 'Individually negotiated licensing'])
    ) AS t(slug, ord, featured, name, summary, pricing, price, models, minutes, outfits, photos, videos, film, direction, consultation, exclusive, methods, min_half, min_full, inclusions)
    LOOP
      INSERT INTO creative_packages (slug, status, featured, display_order) VALUES (p.slug, 'draft', p.featured, p.ord) RETURNING id INTO v_pkg;
      INSERT INTO creative_package_versions (
        package_id, version, name, summary, pricing, price_pence, model_count, session_minutes, outfits, photos, videos,
        campaign_film, creative_direction, consultation, exclusive, methods, min_bookings_half_day, min_bookings_full_day,
        inclusions, licence
      ) VALUES (
        v_pkg, 1, p.name, p.summary, p.pricing, p.price, p.models, p.minutes, p.outfits, p.photos, p.videos,
        p.film, p.direction, p.consultation, p.exclusive, p.methods, p.min_half, p.min_full,
        p.inclusions,
        CASE WHEN p.exclusive AND p.slug = 'vt-campaign' THEN 'Individually negotiated'
             ELSE 'Standard commercial digital usage: six months on your own website and organic social media' END
      ) RETURNING id INTO v_ver;
      UPDATE creative_packages SET current_version_id = v_ver WHERE id = v_pkg;
    END LOOP;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM creative_addons) THEN
    INSERT INTO creative_addons (slug, name, pricing, price_pence, supplier_cost_pence, cost_confirmed, extra_photos, display_order, methods) VALUES
      ('photos-1', 'One additional edited photograph', 'fixed', 2000, 1000, true, 1, 1, ARRAY['in_person', 'remote']),
      ('photos-5', 'Five additional photographs', 'fixed', 8500, 5000, true, 5, 2, ARRAY['in_person', 'remote']),
      ('photos-10', 'Ten additional photographs', 'fixed', 16000, 10000, true, 10, 3, ARRAY['in_person', 'remote']),
      ('photos-15', 'Fifteen additional photographs', 'fixed', 22500, 15000, true, 15, 4, ARRAY['in_person', 'remote']),
      ('photos-20', 'Twenty additional photographs', 'fixed', 28000, 20000, true, 20, 5, ARRAY['in_person', 'remote']),
      ('photos-30', 'Thirty additional photographs', 'fixed', 40000, 30000, true, 30, 6, ARRAY['in_person', 'remote']);
    INSERT INTO creative_addons (slug, name, pricing, price_pence, supplier_cost_pence, cost_confirmed, landscape_edits, needs_approval, display_order) VALUES
      ('landscape-film', 'Landscape campaign film edit', 'from', 15000, 7500, true, 1, true, 10);
    INSERT INTO creative_addons (slug, name, pricing, needs_approval, status, display_order) VALUES
      ('extra-video', 'Additional edited video', 'quote', true, 'active', 11),
      ('extra-model', 'Additional model', 'quote', true, 'active', 12),
      ('makeup', 'Professional makeup artist', 'quote', true, 'active', 13),
      ('hair', 'Hairstylist', 'quote', true, 'active', 14),
      ('stylist', 'Fashion stylist', 'quote', true, 'active', 15),
      ('extra-outfit', 'Additional outfit', 'quote', true, 'active', 16),
      ('extra-time', 'Additional production time', 'quote', true, 'active', 17),
      ('express-delivery', 'Express delivery', 'quote', true, 'active', 18),
      ('faster-delivery', 'Faster delivery', 'quote', true, 'active', 19),
      ('garment-return', 'Garment collection and return', 'quote', true, 'active', 20),
      ('extended-usage', 'Extended image usage', 'quote', true, 'active', 21),
      ('paid-ads-usage', 'Paid advertising usage', 'quote', true, 'active', 22),
      ('bespoke-retouching', 'Bespoke editing and retouching', 'quote', true, 'active', 23);
  END IF;
END $$;

COMMIT;
