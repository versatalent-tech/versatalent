-- 068: Creative customers join the CRM
--
-- VersaTalent Creative customers (migration 053) had their own list, apart
-- from the CRM's contacts and organisations (migration 025), so a brand that
-- booked through Creative never showed in CRM → Clients. Each customer now
-- links to a CRM contact:
--
--   * an existing contact with the same email is used as it is (nothing in
--     the CRM is changed);
--   * otherwise a contact is made, under the customer's brand as a client
--     (an existing organisation of the same name, or a new one of type
--     'brand' tagged 'VersaTalent Creative'); without a brand, a private
--     individual. Lawful basis: consent if they agreed to marketing,
--     otherwise legitimate interest (an existing customer).
--
-- creative_customer_crm_link() does this for one customer; the app calls it
-- when someone registers, and it runs below for everyone already there.
-- If the contact is deleted in the CRM the link clears (and is remade the
-- next time the function runs for that customer). Safe to run twice.

BEGIN;

ALTER TABLE creative_customers
  ADD COLUMN IF NOT EXISTS crm_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_creative_customers_crm_contact ON creative_customers (crm_contact_id);

CREATE OR REPLACE FUNCTION creative_customer_crm_link(p_customer uuid) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  c creative_customers;
  v_contact uuid;
  v_org uuid;
  v_brand text;
BEGIN
  SELECT * INTO c FROM creative_customers WHERE id = p_customer FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF c.crm_contact_id IS NOT NULL THEN
    RETURN c.crm_contact_id;
  END IF;

  -- One at a time per email, so two calls can't both make a contact
  PERFORM pg_advisory_xact_lock(hashtext('crm-contact:' || c.email));

  SELECT id INTO v_contact FROM contacts WHERE lower(email) = c.email ORDER BY created_at LIMIT 1;

  IF v_contact IS NULL THEN
    v_brand := NULLIF(btrim(c.brand), '');
    IF v_brand IS NOT NULL THEN
      SELECT id INTO v_org FROM organisations WHERE lower(name) = lower(v_brand) ORDER BY created_at LIMIT 1;
      IF v_org IS NULL THEN
        INSERT INTO organisations (name, type, website, tags)
        VALUES (v_brand, 'brand', NULLIF(btrim(c.website), ''), ARRAY['VersaTalent Creative'])
        RETURNING id INTO v_org;
      END IF;
    END IF;

    INSERT INTO contacts (organisation_id, name, email, phone, lawful_basis, do_not_contact, notes)
    VALUES (
      v_org, c.name, c.email, NULLIF(btrim(c.phone), ''),
      CASE WHEN c.marketing_consent THEN 'consent' ELSE 'legitimate_interest' END,
      false,
      'VersaTalent Creative customer since ' || to_char(c.created_at AT TIME ZONE 'Europe/London', 'DD Mon YYYY')
    )
    RETURNING id INTO v_contact;
  END IF;

  UPDATE creative_customers SET crm_contact_id = v_contact WHERE id = c.id;
  RETURN v_contact;
END;
$$;

-- Everyone who already has a Creative account
SELECT creative_customer_crm_link(id) FROM creative_customers WHERE crm_contact_id IS NULL;

COMMIT;
