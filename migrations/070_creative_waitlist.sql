-- VersaTalent Creative: a waiting list for fully booked production days.
--
-- When every session on a published day is taken, customers can join its
-- waiting list. Nothing is reserved and nothing is sent automatically: when
-- a session frees up, the team is told (hourly check) and contacts the
-- people waiting, first come first served, and records what happened.
--
-- Entries are deleted 90 days after their day ends (hourly check).
--
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS creative_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id uuid NOT NULL REFERENCES creative_production_days(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  brand text,
  package_id uuid REFERENCES creative_packages(id) ON DELETE SET NULL,
  method text CHECK (method IN ('in_person', 'remote')),
  note text,
  marketing_consent boolean NOT NULL DEFAULT false,
  -- waiting: in the queue. offered: the team offered them a session.
  -- booked, declined, removed: done (removed: by the team or at their request)
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'offered', 'booked', 'declined', 'removed')),
  offered_at timestamptz,
  offered_by uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at timestamptz,
  staff_note text,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Once per day per email while still in the queue
CREATE UNIQUE INDEX IF NOT EXISTS uq_creative_waitlist_live ON creative_waitlist (day_id, lower(email)) WHERE status IN ('waiting', 'offered');
CREATE INDEX IF NOT EXISTS idx_creative_waitlist_day ON creative_waitlist (day_id, created_at);
CREATE INDEX IF NOT EXISTS idx_creative_waitlist_ip ON creative_waitlist (ip, created_at);

-- When the team was last told a session is free for the people waiting;
-- cleared once the day is full again, so the next free session is announced
ALTER TABLE creative_production_days ADD COLUMN IF NOT EXISTS waitlist_free_announced_at timestamptz;

COMMIT;
