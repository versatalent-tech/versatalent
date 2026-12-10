-- VersaTalent Creative, step 4a: creative briefs and reference files.
--
-- * One brief per booking (reserved or postponed). The customer edits a
--   working copy; each submission is kept as a numbered version that staff
--   approve or send back. Versions are never edited.
-- * Briefs lock at the day's brief deadline (default 7 days before the day);
--   staff can unlock one until a time they choose.
-- * Reference files live in the private document store; this table only
--   records them.
--
-- Safe to run more than once.

BEGIN;

ALTER TABLE creative_production_days ADD COLUMN IF NOT EXISTS brief_deadline timestamptz;

CREATE TABLE IF NOT EXISTS creative_briefs (
  booking_id uuid PRIMARY KEY REFERENCES creative_bookings(id) ON DELETE CASCADE,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'changes_requested', 'approved')),
  -- The latest decision's comment, shown to the customer
  staff_comment text,
  unlocked_until timestamptz,
  change_request text,
  change_requested_at timestamptz,
  submitted_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS creative_brief_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  content jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  decision text CHECK (decision IN ('approved', 'changes_requested')),
  decision_comment text,
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by_name text,
  announced_at timestamptz,
  UNIQUE (booking_id, version)
);

CREATE TABLE IF NOT EXISTS creative_brief_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  filename text NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  blob_key text NOT NULL UNIQUE,
  caption text,
  uploaded_by_customer boolean NOT NULL DEFAULT true,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creative_brief_files_booking_idx ON creative_brief_files (booking_id, created_at);

-- When a brief is due: the day's own deadline, else 7 days before the day
-- at the same UK clock time (so a clock change in between doesn't shift it)
CREATE OR REPLACE FUNCTION creative_brief_due(p_booking uuid) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(d.brief_deadline, ((d.starts_at AT TIME ZONE 'Europe/London') - interval '7 days') AT TIME ZONE 'Europe/London')
  FROM creative_bookings b JOIN creative_production_days d ON d.id = b.day_id
  WHERE b.id = p_booking
$$;

COMMIT;
