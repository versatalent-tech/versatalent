-- VersaTalent Creative, step 3b: public pages.
--
-- Editable page content, FAQs, testimonials and portfolio for /creative,
-- private-production enquiries and availability (waiting-list) requests,
-- and "featured" models for the landing page.
--
-- Testimonials and portfolio items can't be published without a recorded
-- consent, and nothing in them is seeded: the spec forbids made-up ones.
-- Page text is seeded from the spec's own copy and is editable.
-- Safe to run more than once.

BEGIN;

-- ---------------------------------------------------------------------------
-- Page content (one row per block; the shape is checked in the app)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_site_content (
  key text PRIMARY KEY CHECK (key IN ('hero', 'intro', 'methods', 'how_it_works', 'private_production', 'contact')),
  value jsonb NOT NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO creative_site_content (key, value) VALUES
('hero', jsonb_build_object(
  'headline', 'Your collection. Our talent. One complete production.',
  'text', 'Professional models, photography, videography and studio production — everything your brand needs to bring its collection to life.',
  'image_url', NULL,
  'video_url', NULL,
  'image_alt', NULL
)),
('intro', jsonb_build_object(
  'heading', 'From collection to campaign.',
  'text', 'VersaTalent Creative brings together professional VersaTalent models, photographers, videographers and a studio, so your brand gets campaign-ready content without organising every supplier yourself.'
)),
('methods', jsonb_build_object('items', jsonb_build_array(
  jsonb_build_object('key', 'in_person', 'title', 'Shared content days — attend in person',
    'text', 'Brands share the cost of models, studio, photographer and videographer on a production day. You reserve your own time slot and have exclusive use of it.'),
  jsonb_build_object('key', 'remote', 'title', 'Remote content production',
    'text', 'Book a session on a shared production day without attending. Send us your garments or products and we produce your content to an agreed creative brief, anywhere in the UK.'),
  jsonb_build_object('key', 'private', 'title', 'Private production',
    'text', 'For exclusive access, a date of your choosing or a custom campaign. Tell us what you need and we will prepare a quotation.')
))),
('how_it_works', jsonb_build_object('steps', jsonb_build_array(
  jsonb_build_object('title', 'Choose a package', 'text', 'Compare what each package includes: models, session length, photos and videos.'),
  jsonb_build_object('title', 'Choose how you take part', 'text', 'Attend in person, send your collection for remote production, or ask for a private production.'),
  jsonb_build_object('title', 'Pick a production date', 'text', 'Choose a published production day and theme. If none suits you, tell us when you are available.'),
  jsonb_build_object('title', 'Reserve your place', 'text', 'A production day goes ahead once enough brands have booked. We tell you as soon as it is confirmed.'),
  jsonb_build_object('title', 'Production day', 'text', 'Our team runs the shoot with your chosen models, following your creative brief.'),
  jsonb_build_object('title', 'Receive your content', 'text', 'Review your photos and videos and receive the edited files digitally.')
))),
('private_production', jsonb_build_object(
  'heading', 'Request a private production',
  'text', 'Tell us about your campaign. Private productions are reviewed by our team: we check the studio, suppliers and models before we send a quotation. Nothing is booked until you accept it.'
)),
('contact', jsonb_build_object(
  'heading', 'Talk to us',
  'text', 'Questions about a production, a package or a partnership? Get in touch.',
  'email', 'versatalent.management@gmail.com',
  'phone', '+44 7714 688007'
))
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- FAQs, testimonials, portfolio
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_faqs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question text NOT NULL CHECK (length(trim(question)) > 0),
  answer text NOT NULL CHECK (length(trim(answer)) > 0),
  published boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS creative_testimonials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote text NOT NULL CHECK (length(trim(quote)) > 0),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  brand text,
  role text,
  image_url text,
  -- The customer agreed to be quoted on the website
  consent_confirmed boolean NOT NULL DEFAULT false,
  published boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT creative_testimonials_consent CHECK (NOT published OR consent_confirmed)
);

CREATE TABLE IF NOT EXISTS creative_portfolio_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) > 0),
  brand text,
  description text,
  image_url text NOT NULL,
  image_alt text,
  video_url text,
  -- The brand (and models) agreed to the work being shown
  consent_confirmed boolean NOT NULL DEFAULT false,
  published boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT creative_portfolio_consent CHECK (NOT published OR consent_confirmed)
);

-- ---------------------------------------------------------------------------
-- Enquiries: private productions and availability requests (waiting list).
-- An availability request never reserves a studio or a model.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS creative_enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('private_production', 'availability')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_review', 'quoted', 'invited', 'closed', 'spam')),
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  brand text,
  website text,
  -- Everything else from the form (dates, package, models, budget...), checked by the app
  details jsonb NOT NULL DEFAULT '{}',
  -- Earliest and latest date the customer named, for filtering and matching
  earliest_date date,
  latest_date date,
  marketing_consent boolean NOT NULL DEFAULT false,
  ip text,
  internal_notes text,
  handled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (earliest_date IS NULL OR latest_date IS NULL OR earliest_date <= latest_date)
);

CREATE INDEX IF NOT EXISTS creative_enquiries_recent ON creative_enquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS creative_enquiries_ip ON creative_enquiries (ip, created_at);
CREATE INDEX IF NOT EXISTS creative_enquiries_dates ON creative_enquiries (earliest_date, latest_date) WHERE status NOT IN ('closed', 'spam');

-- ---------------------------------------------------------------------------
-- Featured models on the landing page
-- ---------------------------------------------------------------------------

ALTER TABLE talent_creative_profiles ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false;
ALTER TABLE talent_creative_profiles ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0;

COMMIT;
