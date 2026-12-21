-- One shared portfolio for the whole site.
--
-- Talents' photos and VersaTalent Creative's brand productions used to live
-- apart: in each talent's portfolio (talents.portfolio, a JSON list) and in
-- creative_portfolio_items. Both now live in portfolio_items, and an item can
-- be linked to several talents (portfolio_item_talents), so one Creative
-- production can appear on every model in it.
--
-- talents.portfolio stays, as a read-only copy that the database keeps up to
-- date from the shared table (refresh_talent_portfolio, run by triggers), so
-- every page that reads a talent's portfolio keeps working. Write through
-- save_talent_portfolio, never to the column.
--
-- A talent page shows an item when it came from a talent's own portfolio, or
-- when it is a Creative production published with the brand's consent.

BEGIN;

CREATE TABLE IF NOT EXISTS portfolio_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '',
  description text,
  media_type text NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'video')),
  -- The photo, or the video (with thumbnail_url as its poster)
  url text NOT NULL CHECK (length(trim(url)) > 0),
  thumbnail_url text,
  image_alt text,
  taken_on text,
  category text,
  photographer text,
  location text,
  -- The brand or client
  client text,
  year integer,
  tags text[],
  featured boolean,
  professional boolean,
  -- Where it was added: a talent's portfolio, or the Creative admin
  source text NOT NULL DEFAULT 'talent' CHECK (source IN ('talent', 'creative')),
  -- Shown on the Creative portfolio
  on_creative boolean NOT NULL DEFAULT false,
  creative_published boolean NOT NULL DEFAULT false,
  -- The brand (and models) agreed to the work being shown
  consent_confirmed boolean NOT NULL DEFAULT false,
  creative_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portfolio_creative_consent CHECK (NOT creative_published OR (on_creative AND consent_confirmed))
);

CREATE TABLE IF NOT EXISTS portfolio_item_talents (
  item_id uuid NOT NULL REFERENCES portfolio_items(id) ON DELETE CASCADE,
  talent_id uuid NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
  -- Order on that talent's page
  position integer NOT NULL DEFAULT 0,
  PRIMARY KEY (item_id, talent_id)
);

CREATE INDEX IF NOT EXISTS idx_portfolio_item_talents_talent ON portfolio_item_talents (talent_id, position);
CREATE INDEX IF NOT EXISTS idx_portfolio_items_creative ON portfolio_items (creative_order, created_at) WHERE on_creative;

COMMENT ON COLUMN talents.portfolio IS
  'Read-only copy of the talent''s items in portfolio_items, kept by refresh_talent_portfolio. Save with save_talent_portfolio.';

-- A talent's portfolio in the shape the site has always used
CREATE OR REPLACE FUNCTION talent_portfolio_json(p_talent uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', i.id::text,
           'title', i.title,
           'description', i.description,
           'type', i.media_type,
           'url', i.url,
           'thumbnailUrl', i.thumbnail_url,
           'alt', i.image_alt,
           'date', i.taken_on,
           'category', i.category,
           'photographer', i.photographer,
           'location', i.location,
           'client', i.client,
           'year', i.year,
           'tags', to_jsonb(i.tags),
           'featured', i.featured,
           'professional', i.professional,
           'creative', CASE WHEN i.on_creative AND i.creative_published THEN true END
         )) ORDER BY l.position, i.created_at), '[]'::jsonb)
  FROM portfolio_item_talents l
  JOIN portfolio_items i ON i.id = l.item_id
  WHERE l.talent_id = p_talent
    AND (i.source = 'talent' OR i.creative_published)
$$;

CREATE OR REPLACE FUNCTION refresh_talent_portfolio(p_talent uuid) RETURNS void
LANGUAGE sql AS $$
  UPDATE talents SET portfolio = talent_portfolio_json(id) WHERE id = p_talent
$$;

-- Keep the copies current when links change; drop a talent's own item once
-- nothing uses it
CREATE OR REPLACE FUNCTION portfolio_links_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM refresh_talent_portfolio(OLD.talent_id);
    IF TG_OP = 'DELETE' THEN
      DELETE FROM portfolio_items i
       WHERE i.id = OLD.item_id AND NOT i.on_creative
         AND NOT EXISTS (SELECT 1 FROM portfolio_item_talents l WHERE l.item_id = i.id);
    END IF;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM refresh_talent_portfolio(NEW.talent_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS portfolio_links_changed ON portfolio_item_talents;
CREATE TRIGGER portfolio_links_changed AFTER INSERT OR UPDATE OR DELETE ON portfolio_item_talents
  FOR EACH ROW EXECUTE FUNCTION portfolio_links_changed();

-- ... and when an item changes
CREATE OR REPLACE FUNCTION portfolio_item_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refresh_talent_portfolio(l.talent_id) FROM portfolio_item_talents l WHERE l.item_id = NEW.id;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS portfolio_item_changed ON portfolio_items;
CREATE TRIGGER portfolio_item_changed AFTER UPDATE ON portfolio_items
  FOR EACH ROW EXECUTE FUNCTION portfolio_item_changed();

-- Saves a talent's whole portfolio, as the talent editor sends it: items with
-- a known id are updated (for every talent they're shared with), others are
-- added, and items left out are unlinked from this talent. Creative
-- productions not yet published aren't in the editor, so they stay linked.
CREATE OR REPLACE FUNCTION save_talent_portfolio(p_talent uuid, p_items jsonb) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  r record;
  v_id uuid;
  v_keep uuid[] := '{}';
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'A portfolio must be a list';
  END IF;
  -- One save at a time per talent
  PERFORM 1 FROM talents WHERE id = p_talent FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Talent % not found', p_talent;
  END IF;

  FOR r IN SELECT value AS v, ordinality AS pos FROM jsonb_array_elements(p_items) WITH ORDINALITY LOOP
    CONTINUE WHEN jsonb_typeof(r.v) <> 'object' OR COALESCE(btrim(r.v->>'url'), '') = '';
    v_id := NULL;
    IF (r.v->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      SELECT id INTO v_id FROM portfolio_items WHERE id = (r.v->>'id')::uuid;
    END IF;

    IF v_id IS NOT NULL THEN
      UPDATE portfolio_items SET
        title = COALESCE(r.v->>'title', ''),
        description = r.v->>'description',
        media_type = CASE WHEN r.v->>'type' = 'video' THEN 'video' ELSE 'image' END,
        url = btrim(r.v->>'url'),
        thumbnail_url = r.v->>'thumbnailUrl',
        image_alt = COALESCE(r.v->>'alt', image_alt),
        taken_on = r.v->>'date',
        category = r.v->>'category',
        photographer = r.v->>'photographer',
        location = r.v->>'location',
        client = r.v->>'client',
        year = CASE WHEN (r.v->>'year') ~ '^\d{1,4}$' THEN (r.v->>'year')::int END,
        tags = CASE WHEN jsonb_typeof(r.v->'tags') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(r.v->'tags')) END,
        featured = CASE WHEN jsonb_typeof(r.v->'featured') = 'boolean' THEN (r.v->'featured')::boolean END,
        professional = CASE WHEN jsonb_typeof(r.v->'professional') = 'boolean' THEN (r.v->'professional')::boolean END,
        updated_at = now()
      WHERE id = v_id
        AND (title, description, media_type, url, thumbnail_url, taken_on, category, photographer, location, client, year, tags, featured, professional)
            IS DISTINCT FROM
            (COALESCE(r.v->>'title', ''), r.v->>'description', CASE WHEN r.v->>'type' = 'video' THEN 'video' ELSE 'image' END,
             btrim(r.v->>'url'), r.v->>'thumbnailUrl', r.v->>'date', r.v->>'category', r.v->>'photographer', r.v->>'location',
             r.v->>'client', CASE WHEN (r.v->>'year') ~ '^\d{1,4}$' THEN (r.v->>'year')::int END,
             CASE WHEN jsonb_typeof(r.v->'tags') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(r.v->'tags')) END,
             CASE WHEN jsonb_typeof(r.v->'featured') = 'boolean' THEN (r.v->'featured')::boolean END, CASE WHEN jsonb_typeof(r.v->'professional') = 'boolean' THEN (r.v->'professional')::boolean END);
    ELSE
      INSERT INTO portfolio_items (title, description, media_type, url, thumbnail_url, image_alt, taken_on, category,
                                   photographer, location, client, year, tags, featured, professional, source)
      VALUES (COALESCE(r.v->>'title', ''), r.v->>'description', CASE WHEN r.v->>'type' = 'video' THEN 'video' ELSE 'image' END,
              btrim(r.v->>'url'), r.v->>'thumbnailUrl', r.v->>'alt', r.v->>'date', r.v->>'category',
              r.v->>'photographer', r.v->>'location', r.v->>'client',
              CASE WHEN (r.v->>'year') ~ '^\d{1,4}$' THEN (r.v->>'year')::int END,
              CASE WHEN jsonb_typeof(r.v->'tags') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(r.v->'tags')) END,
              CASE WHEN jsonb_typeof(r.v->'featured') = 'boolean' THEN (r.v->'featured')::boolean END, CASE WHEN jsonb_typeof(r.v->'professional') = 'boolean' THEN (r.v->'professional')::boolean END, 'talent')
      RETURNING id INTO v_id;
    END IF;

    CONTINUE WHEN v_id = ANY(v_keep);
    v_keep := v_keep || v_id;
    INSERT INTO portfolio_item_talents (item_id, talent_id, position) VALUES (v_id, p_talent, r.pos)
    ON CONFLICT (item_id, talent_id) DO UPDATE SET position = EXCLUDED.position
      WHERE portfolio_item_talents.position IS DISTINCT FROM EXCLUDED.position;
  END LOOP;

  DELETE FROM portfolio_item_talents l
   USING portfolio_items i
   WHERE l.talent_id = p_talent AND i.id = l.item_id
     AND NOT (l.item_id = ANY(v_keep))
     AND (i.source = 'talent' OR i.creative_published);

  PERFORM refresh_talent_portfolio(p_talent);
END;
$$;

-- Copy every talent's portfolio across, in order
SELECT save_talent_portfolio(t.id, t.portfolio)
  FROM talents t
 WHERE jsonb_typeof(t.portfolio) = 'array'
   AND NOT EXISTS (SELECT 1 FROM portfolio_item_talents l WHERE l.talent_id = t.id);

-- Move Creative's list across, then retire it
DO $$
BEGIN
  IF to_regclass('public.creative_portfolio_items') IS NOT NULL THEN
    INSERT INTO portfolio_items (id, title, description, media_type, url, thumbnail_url, image_alt, client, source,
                                 on_creative, creative_published, consent_confirmed, creative_order, created_at, updated_at)
    SELECT id, title, description,
           CASE WHEN video_url IS NOT NULL THEN 'video' ELSE 'image' END,
           COALESCE(video_url, image_url),
           CASE WHEN video_url IS NOT NULL THEN image_url END,
           image_alt, brand, 'creative', true, published, consent_confirmed, display_order, created_at, updated_at
      FROM creative_portfolio_items
    ON CONFLICT (id) DO NOTHING;
    DROP TABLE creative_portfolio_items;
  END IF;
END;
$$;

COMMIT;
