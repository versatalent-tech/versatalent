-- 048: platform settings and feature flags
--
-- Foundation for central talent availability and VersaTalent Creative
-- (docs/superpowers/specs/2026-12-09-versatalent-creative-assessment.md).
-- Additive only: no existing table changes.
--
-- platform_settings holds admin-editable values. What each key means, its
-- limits and its default live in src/lib/platform/settings-catalog.ts; a
-- missing row means "use the default". `confirmed` is false for defaults
-- VersaTalent hasn't agreed yet (shown as "to confirm" in the admin).
--
-- feature_flags switch whole features on. Everything starts off.
--
-- The seeded values must match the catalogue defaults; a unit test checks it.

BEGIN;

CREATE TABLE IF NOT EXISTS platform_settings (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+\.[a-z_]+$'),
  value jsonb NOT NULL,
  confirmed boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS feature_flags (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO platform_settings (key, value, confirmed) VALUES
  ('availability.hold_minutes', '15', true),
  ('availability.default_event_minutes', '240', true),
  ('availability.default_prep_minutes', '30', false),
  ('availability.default_travel_before_minutes', '0', false),
  ('availability.default_travel_after_minutes', '0', false),
  ('availability.holiday_approval', '"when_conflicting"', true),
  ('creative.deposit_bp', '5000', true),
  ('creative.target_margin_bp', '2500', true),
  ('creative.warning_margin_bp', '2000', true),
  ('creative.vat_registered', 'false', true),
  ('creative.vat_rate_bp', '2000', true),
  ('creative.model_hourly_rate_pence', '3500', true),
  ('creative.agency_commission_bp', '3500', true),
  ('creative.model_usage_payment_pence', '2500', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO feature_flags (key, enabled) VALUES
  ('availability_central', false),
  ('availability_portal', false),
  ('creative_admin', false),
  ('creative_public', false),
  ('creative_booking', false),
  ('creative_partnerships', false)
ON CONFLICT (key) DO NOTHING;

COMMIT;
