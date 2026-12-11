-- VersaTalent Creative, step 5b: selections and paid extra edits.
--
-- creative_proofs.selected / .complimentary   the customer's choice; complimentary proofs don't count
-- creative_galleries                          the allowance staff set, the sent selection and its extra payment request
--
-- Safe to run more than once.

ALTER TABLE creative_proofs ADD COLUMN IF NOT EXISTS selected boolean NOT NULL DEFAULT false;
ALTER TABLE creative_proofs ADD COLUMN IF NOT EXISTS complimentary boolean NOT NULL DEFAULT false;

ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS allowance_override integer CHECK (allowance_override BETWEEN 0 AND 9999);
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS allowance_set_by text;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS allowance_set_at timestamptz;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS selection_submitted_at timestamptz;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS extra_photos integer NOT NULL DEFAULT 0 CHECK (extra_photos >= 0);
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS extra_pence integer NOT NULL DEFAULT 0 CHECK (extra_pence >= 0);
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES creative_payment_requests(id) ON DELETE SET NULL;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS price_to_confirm boolean NOT NULL DEFAULT false;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS lapsed_alerted_at timestamptz;

-- Paid extras from earlier selections (a reopened selection keeps what was paid)
ALTER TABLE creative_galleries ADD COLUMN IF NOT EXISTS paid_extra_photos integer NOT NULL DEFAULT 0 CHECK (paid_extra_photos >= 0);

CREATE INDEX IF NOT EXISTS creative_galleries_open_due ON creative_galleries (selection_due_at) WHERE status = 'open' AND selection_submitted_at IS NULL;
