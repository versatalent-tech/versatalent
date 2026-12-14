-- VersaTalent Creative, step 6b: matching suggestions (Spec A §18).
--
-- creative_enquiry_days     availability requests linked to a production day,
--                           and when staff marked the customer invited to it
-- creative_enquiries (+)    matched_day_id, the day a request was last linked to
--
-- Suggestions themselves are worked out when the page is read and never
-- stored. Linking a request reserves nothing. Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS creative_enquiry_days (
  enquiry_id uuid NOT NULL REFERENCES creative_enquiries(id) ON DELETE CASCADE,
  day_id uuid NOT NULL REFERENCES creative_production_days(id) ON DELETE CASCADE,
  linked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  invited_at timestamptz,
  PRIMARY KEY (enquiry_id, day_id)
);

CREATE INDEX IF NOT EXISTS creative_enquiry_days_day ON creative_enquiry_days (day_id);

ALTER TABLE creative_enquiries ADD COLUMN IF NOT EXISTS matched_day_id uuid REFERENCES creative_production_days(id) ON DELETE SET NULL;

COMMIT;
