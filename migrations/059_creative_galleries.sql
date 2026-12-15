-- VersaTalent Creative, step 5a: media storage and proof galleries.
--
-- creative_bookings.editing_status   editing and delivery, separate from payment and reservation
-- creative_galleries                 one proof gallery per booking (draft, open to the customer, closed)
-- creative_proofs                    watermarked previews kept in R2 (the bucket holds the files, not the database)
--
-- Safe to run more than once.

ALTER TABLE creative_bookings ADD COLUMN IF NOT EXISTS editing_status text NOT NULL DEFAULT 'not_started';
DO $$ BEGIN
  ALTER TABLE creative_bookings ADD CONSTRAINT creative_bookings_editing_status_check
    CHECK (editing_status IN ('not_started', 'editing', 'proofs_ready', 'selection_submitted', 'final_review', 'delivered'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS creative_galleries (
  booking_id uuid PRIMARY KEY REFERENCES creative_bookings(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
  opened_at timestamptz,
  opened_by uuid REFERENCES users(id) ON DELETE SET NULL,
  selection_due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'open' OR (opened_at IS NOT NULL AND selection_due_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS creative_proofs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES creative_bookings(id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number BETWEEN 1 AND 9999),
  kind text NOT NULL CHECK (kind IN ('image', 'video')),
  filename text NOT NULL CHECK (length(filename) BETWEEN 1 AND 200),
  content_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  width integer CHECK (width > 0),
  height integer CHECK (height > 0),
  object_key text NOT NULL UNIQUE,
  thumb_key text UNIQUE,
  thumb_size_bytes bigint CHECK (thumb_size_bytes > 0),
  status text NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'ready')),
  hidden boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  favourite boolean NOT NULL DEFAULT false,
  comment text CHECK (length(comment) <= 1000),
  comment_at timestamptz,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, number)
);
CREATE INDEX IF NOT EXISTS creative_proofs_booking ON creative_proofs (booking_id, position, number);
CREATE INDEX IF NOT EXISTS creative_proofs_uploading ON creative_proofs (created_at) WHERE status = 'uploading';
