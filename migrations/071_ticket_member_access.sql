-- 071: Who can buy each ticket type
--
-- member_tiers: the membership tiers that can buy it (empty = everyone).
-- founding_only: the buyer must also have an active Founding membership.
-- Together: {gold} + founding_only = Gold members who are Founding members.
--
-- ticket_order_create() keeps its arguments and is otherwise as in 047; it
-- now refuses these tickets unless p_member (a card tap or member pass)
-- qualifies. Existing tickets stay open to everyone.
--
-- Safe to run more than once.

BEGIN;

ALTER TABLE ticket_types ADD COLUMN IF NOT EXISTS member_tiers text[] NOT NULL DEFAULT '{}'
  CHECK (member_tiers <@ ARRAY['silver', 'gold', 'black']);
ALTER TABLE ticket_types ADD COLUMN IF NOT EXISTS founding_only boolean NOT NULL DEFAULT false;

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

    -- Members' tickets: checked here, so an order sent straight to the API is refused too
    IF cardinality(tt.member_tiers) > 0 AND NOT EXISTS (
      SELECT 1 FROM vip_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.user_id = p_member AND u.is_active AND m.tier::text = ANY (tt.member_tiers)
    ) THEN
      RAISE EXCEPTION 'One of these tickets is for certain members only. Buy it from your member pass or by tapping your membership card.' USING ERRCODE = 'P0001';
    END IF;
    IF tt.founding_only AND NOT EXISTS (
      SELECT 1 FROM paid_memberships p JOIN users u ON u.id = p.user_id
      WHERE p.user_id = p_member AND u.is_active AND p.status = 'active' AND p.starts_at <= now() AND p.ends_at > now()
    ) THEN
      RAISE EXCEPTION 'One of these tickets is for certain members only. Buy it from your member pass or by tapping your membership card.' USING ERRCODE = 'P0001';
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
