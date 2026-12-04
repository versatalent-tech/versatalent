-- 047: Founding early ticket access, and buyers cancelling an unpaid order
--
-- Active V•PRIVILEGE Founding members can buy a ticket type before its
-- general sale starts: from founding_presale_hours before (0 = off), up to
-- founding_presale_limit early tickets per member per event, and, if a ticket
-- type sets presale_capacity, while that early allocation lasts. Early
-- tickets still count against the ticket type's normal capacity.
--
-- ticket_order_create() gains three optional arguments (the member and the
-- two settings), so calls with the old six arguments keep working.
--
-- A buyer who leaves SumUp without paying can cancel the order, which
-- releases its tickets ('cancelled' already exists as an order status).

BEGIN;

INSERT INTO programme_settings (key, value) VALUES
  ('founding_presale_hours', '48'),
  ('founding_presale_limit', '2')
ON CONFLICT (key) DO NOTHING;

-- How many of this ticket type Founding members can buy early (NULL = no separate limit)
ALTER TABLE ticket_types ADD COLUMN IF NOT EXISTS presale_capacity integer
  CHECK (presale_capacity IS NULL OR presale_capacity >= 0);

-- Bought in the early-access window
ALTER TABLE ticket_order_items ADD COLUMN IF NOT EXISTS presale boolean NOT NULL DEFAULT false;
ALTER TABLE ticket_orders ADD COLUMN IF NOT EXISTS presale boolean NOT NULL DEFAULT false;
ALTER TABLE ticket_orders ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_ticket_orders_member_event ON ticket_orders (member_user_id, event_id) WHERE presale;

DROP FUNCTION IF EXISTS ticket_order_create(uuid, jsonb, jsonb, text, text, integer);

-- ---------------------------------------------------------------------------
-- ticket_order_create: p_items = [{"ticket_type_id": "...", "quantity": 2}, ...]
-- p_buyer = the buyer and tracking fields. p_member = the member buying (card
-- or member pass), already checked by the app; p_presale_hours > 0 only when
-- that member has an active Founding membership. Returns the new order's id,
-- or raises P0001 with a message for the buyer.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ticket_order_create(
  p_event uuid, p_items jsonb, p_buyer jsonb, p_reference text, p_token text, p_hold_minutes integer,
  p_member uuid DEFAULT NULL, p_presale_hours integer DEFAULT 0, p_presale_limit integer DEFAULT 0
) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  ev events%ROWTYPE;
  item jsonb;
  tt ticket_types%ROWTYPE;
  qty integer;
  taken integer;
  early boolean;
  early_ids uuid[] := '{}';
  early_total integer := 0;
  member_early integer;
  total integer := 0;
  count_all integer := 0;
  order_currency text := NULL;
  new_id uuid;
BEGIN
  SELECT * INTO ev FROM events WHERE id = p_event;
  IF NOT FOUND OR ev.status IN ('cancelled', 'completed') OR COALESCE(ev.is_published, true) = false THEN
    RAISE EXCEPTION 'Tickets for this event aren''t on sale' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Choose at least one ticket' USING ERRCODE = 'P0001';
  END IF;

  -- Lock this event's ticket types in a fixed order so concurrent buyers queue
  PERFORM 1 FROM ticket_types WHERE event_id = p_event ORDER BY id FOR UPDATE;

  FOR item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    qty := (item->>'quantity')::integer;
    SELECT * INTO tt FROM ticket_types WHERE id = (item->>'ticket_type_id')::uuid AND event_id = p_event;
    IF NOT FOUND OR NOT tt.is_active OR COALESCE(tt.sales_end, ev.end_time, ev.start_time) <= now() THEN
      RAISE EXCEPTION 'One of these tickets is no longer on sale' USING ERRCODE = 'P0001';
    END IF;

    -- Before general sale: only Founding members, inside their early window
    early := tt.sales_start IS NOT NULL AND tt.sales_start > now();
    IF early AND NOT (
      p_member IS NOT NULL AND p_presale_hours > 0 AND tt.sales_start - make_interval(hours => p_presale_hours) <= now()
    ) THEN
      RAISE EXCEPTION 'One of these tickets is no longer on sale' USING ERRCODE = 'P0001';
    END IF;

    IF qty < 1 OR qty > tt.max_per_order THEN
      RAISE EXCEPTION 'You can buy up to % "%" tickets per order', tt.max_per_order, tt.name USING ERRCODE = 'P0001';
    END IF;
    IF order_currency IS NOT NULL AND order_currency <> tt.currency THEN
      RAISE EXCEPTION 'These tickets can''t be bought together' USING ERRCODE = 'P0001';
    END IF;
    order_currency := tt.currency;

    IF tt.capacity IS NOT NULL THEN
      SELECT COALESCE(SUM(i.quantity), 0) INTO taken
      FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id
      WHERE i.ticket_type_id = tt.id
        AND (o.status = 'paid' OR (o.status IN ('pending', 'payment_failed') AND o.hold_until > now()));
      IF taken + qty > tt.capacity THEN
        IF tt.capacity - taken <= 0 THEN
          RAISE EXCEPTION '"%" is sold out', tt.name USING ERRCODE = 'P0001';
        END IF;
        RAISE EXCEPTION 'Only % "%" %', tt.capacity - taken, tt.name,
          CASE WHEN tt.capacity - taken = 1 THEN 'ticket left' ELSE 'tickets left' END USING ERRCODE = 'P0001';
      END IF;
    END IF;

    IF early THEN
      IF tt.presale_capacity IS NOT NULL THEN
        SELECT COALESCE(SUM(i.quantity), 0) INTO taken
        FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id
        WHERE i.ticket_type_id = tt.id AND i.presale
          AND (o.status = 'paid' OR (o.status IN ('pending', 'payment_failed') AND o.hold_until > now()));
        IF taken + qty > tt.presale_capacity THEN
          IF tt.presale_capacity - taken <= 0 THEN
            RAISE EXCEPTION 'Founding early access for "%" has sold out. General sale opens soon.', tt.name USING ERRCODE = 'P0001';
          END IF;
          RAISE EXCEPTION 'Only % early-access "%" %', tt.presale_capacity - taken, tt.name,
            CASE WHEN tt.presale_capacity - taken = 1 THEN 'ticket left' ELSE 'tickets left' END USING ERRCODE = 'P0001';
        END IF;
      END IF;
      early_ids := early_ids || tt.id;
      early_total := early_total + qty;
    END IF;

    total := total + tt.price_cents * qty;
    count_all := count_all + qty;
  END LOOP;

  -- Early tickets per member per event, across all their orders
  IF early_total > 0 THEN
    SELECT COALESCE(SUM(i.quantity), 0) INTO member_early
    FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id
    WHERE i.presale AND o.event_id = p_event AND o.member_user_id = p_member
      AND (o.status = 'paid' OR (o.status IN ('pending', 'payment_failed') AND o.hold_until > now()));
    IF member_early + early_total > p_presale_limit THEN
      IF p_presale_limit - member_early <= 0 THEN
        RAISE EXCEPTION 'You''ve had your % Founding early-access tickets for this event. More go on general sale soon.', p_presale_limit USING ERRCODE = 'P0001';
      END IF;
      RAISE EXCEPTION 'Founding early access is up to % tickets per member for this event: you can add % more', p_presale_limit, p_presale_limit - member_early
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO ticket_orders (
    reference, access_token, event_id, event_title, status, quantity, total_cents, currency, hold_until,
    first_name, last_name, email, phone, instagram, city, age_range, heard_from, marketing_consent, terms_accepted_at,
    source, utm_source, utm_medium, utm_campaign, referrer, member_user_id, presale
  ) VALUES (
    p_reference, p_token, p_event, ev.title, 'pending', count_all, total, order_currency,
    now() + make_interval(mins => p_hold_minutes),
    p_buyer->>'first_name', p_buyer->>'last_name', lower(p_buyer->>'email'), p_buyer->>'phone', p_buyer->>'instagram',
    p_buyer->>'city', p_buyer->>'age_range', p_buyer->>'heard_from', COALESCE((p_buyer->>'marketing_consent')::boolean, false), now(),
    COALESCE(p_buyer->>'source', 'website'), p_buyer->>'utm_source', p_buyer->>'utm_medium', p_buyer->>'utm_campaign', p_buyer->>'referrer',
    p_member, early_total > 0
  ) RETURNING id INTO new_id;

  INSERT INTO ticket_order_items (order_id, ticket_type_id, name, unit_price_cents, quantity, presale)
  SELECT new_id, t.id, t.name, t.price_cents, (x->>'quantity')::integer, t.id = ANY (early_ids)
  FROM jsonb_array_elements(p_items) x JOIN ticket_types t ON t.id = (x->>'ticket_type_id')::uuid;

  RETURN new_id;
END;
$$;

COMMIT;
