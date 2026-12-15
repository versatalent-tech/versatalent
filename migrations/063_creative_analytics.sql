-- VersaTalent Creative, step 6a: reports and analytics.
--
-- creative_customers (+)   acquisition_source, the optional "How did you hear about us?" answer
-- creative_enquiries (+)   the same, for availability and private-production requests
-- Indexes for the reports' date filters.
--
-- Safe to run more than once.

ALTER TABLE creative_customers ADD COLUMN IF NOT EXISTS acquisition_source text
  CHECK (acquisition_source IN ('instagram', 'tiktok', 'google', 'word_of_mouth', 'model', 'event', 'other'));
ALTER TABLE creative_enquiries ADD COLUMN IF NOT EXISTS acquisition_source text
  CHECK (acquisition_source IN ('instagram', 'tiktok', 'google', 'word_of_mouth', 'model', 'event', 'other'));

CREATE INDEX IF NOT EXISTS creative_bookings_session ON creative_bookings (session_starts_at);
CREATE INDEX IF NOT EXISTS creative_bookings_created ON creative_bookings (created_at);
CREATE INDEX IF NOT EXISTS creative_production_days_starts ON creative_production_days (starts_at);
