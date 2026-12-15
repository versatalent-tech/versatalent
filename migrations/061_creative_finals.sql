-- VersaTalent Creative, step 5c: final delivery.
--
-- creative_finals              full-resolution files, released to the customer once approved
-- creative_galleries (+)       when the set was sent for review and delivered
-- creative_revision_requests   the customer asks for a change; one open at a time
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS creative_finals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number > 0),
  filename text NOT NULL CHECK (length(filename) BETWEEN 1 AND 200),
  content_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  object_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'ready')),
  proof_id uuid REFERENCES creative_proofs(id) ON DELETE SET NULL,
  replaces_id uuid REFERENCES creative_finals(id) ON DELETE SET NULL,
  approved_at timestamptz,
  approved_by text,
  uploaded_by text,
  first_downloaded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, number),
  CHECK (approved_at IS NULL OR status = 'ready')
);
CREATE INDEX IF NOT EXISTS creative_finals_booking ON creative_finals (booking_id, number);
CREATE INDEX IF NOT EXISTS creative_finals_uploading ON creative_finals (created_at) WHERE status = 'uploading';

ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS review_requested_at timestamptz;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS review_requested_by text;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS delivered_by text;

CREATE TABLE IF NOT EXISTS creative_revision_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  final_id uuid REFERENCES creative_finals(id) ON DELETE SET NULL,
  final_label text,
  comment text NOT NULL CHECK (length(comment) BETWEEN 3 AND 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered')),
  answer text CHECK (answer IS NULL OR length(answer) <= 2000),
  answered_by text,
  answered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'answered') = (answered_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS creative_revision_requests_booking ON creative_revision_requests (booking_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS creative_revision_requests_one_open ON creative_revision_requests (booking_id) WHERE status = 'open';
