-- Behaviour tests for the central talent schedule (migration 049).
--
-- Runs inside a transaction and rolls back: nothing is kept. Uses two
-- existing talents and dates in 2031, clear of real data. Never run it on
-- the live database; use a branch (the e2e runner does this for you).
-- Any failed check raises an error naming it.

BEGIN;

DO $$
DECLARE
  t1 uuid;
  t2 uuid;
  day_entry uuid;
  s1 uuid;
  hold1 uuid;
  v_id uuid;
  v_msg text;
  v_count integer;
  v_booking uuid;
  v_event uuid;
  v_unavail uuid;
  v_entry talent_schedule_entries;
  v_tuesday date := date '2031-06-03';
  lon text := 'Europe/London';
BEGIN
  SELECT id INTO t1 FROM talents ORDER BY id LIMIT 1;
  SELECT id INTO t2 FROM talents ORDER BY id OFFSET 1 LIMIT 1;
  ASSERT t1 IS NOT NULL AND t2 IS NOT NULL, 'needs two talents';
  -- Known buffers for these tests
  UPDATE platform_settings SET value = '30' WHERE key = 'availability.default_prep_minutes';
  UPDATE platform_settings SET value = '0' WHERE key IN ('availability.default_travel_before_minutes', 'availability.default_travel_after_minutes');
  DELETE FROM talent_schedule_settings WHERE talent_id IN (t1, t2);

  -- 1. A production day can be reserved
  day_entry := schedule_reserve(t1, timestamp '2031-06-02 09:00' AT TIME ZONE lon, timestamp '2031-06-02 17:00' AT TIME ZONE lon,
    'creative_production', 'provisional', 'creative_production', 'test-day', NULL, NULL, 'Test day', NULL, NULL, NULL, NULL);
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE id = day_entry;
  ASSERT v_entry.blocked_start = timestamp '2031-06-02 08:30' AT TIME ZONE lon, '1: preparation widens the blocked time';

  -- 2. Overlapping work is refused
  BEGIN
    PERFORM schedule_reserve(t1, timestamp '2031-06-02 12:00' AT TIME ZONE lon, timestamp '2031-06-02 13:00' AT TIME ZONE lon,
      'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Clash', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAILED 2: an overlapping booking was accepted';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'SCHEDULE_CONFLICT', '2: expected SCHEDULE_CONFLICT, got ' || v_msg;
  END;

  -- 3. Back-to-back is refused when the preparation time overlaps, allowed without it
  BEGIN
    PERFORM schedule_reserve(t1, timestamp '2031-06-02 17:00' AT TIME ZONE lon, timestamp '2031-06-02 18:00' AT TIME ZONE lon,
      'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Right after', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAILED 3a: preparation time was ignored';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'SCHEDULE_CONFLICT', '3a: got ' || v_msg;
  END;
  v_id := schedule_reserve(t1, timestamp '2031-06-02 17:00' AT TIME ZONE lon, timestamp '2031-06-02 18:00' AT TIME ZONE lon,
    'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Right after, no prep', NULL, NULL, NULL, 0, 0, 0);
  ASSERT v_id IS NOT NULL, '3b: back-to-back without buffers is allowed';

  -- 4. Sessions inside the production day
  s1 := schedule_reserve(t1, timestamp '2031-06-02 10:00' AT TIME ZONE lon, timestamp '2031-06-02 10:45' AT TIME ZONE lon,
    'creative_session', 'provisional', 'creative_session', 'test-s1', day_entry, NULL, 'Brand A', NULL, NULL, NULL, NULL);
  v_id := schedule_reserve(t1, timestamp '2031-06-02 11:00' AT TIME ZONE lon, timestamp '2031-06-02 11:45' AT TIME ZONE lon,
    'creative_session', 'provisional', 'creative_session', 'test-s2', day_entry, NULL, 'Brand B', NULL, NULL, NULL, NULL);
  ASSERT s1 IS NOT NULL AND v_id IS NOT NULL, '4a: two customers book the same model in separate sessions';
  BEGIN
    PERFORM schedule_reserve(t1, timestamp '2031-06-02 10:30' AT TIME ZONE lon, timestamp '2031-06-02 11:15' AT TIME ZONE lon,
      'creative_session', 'provisional', 'creative_session', 'test-s3', day_entry, NULL, 'Brand C', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAILED 4b: overlapping sessions were accepted';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'SCHEDULE_CONFLICT', '4b: got ' || v_msg;
  END;
  BEGIN
    PERFORM schedule_reserve(t1, timestamp '2031-06-02 08:00' AT TIME ZONE lon, timestamp '2031-06-02 09:30' AT TIME ZONE lon,
      'creative_session', 'provisional', 'creative_session', 'test-s4', day_entry, NULL, 'Too early', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAILED 4c: a session outside the day was accepted';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'OUTSIDE_PRODUCTION', '4c: got ' || v_msg;
  END;
  -- The database itself refuses overlapping sessions too (backstop)
  BEGIN
    INSERT INTO talent_schedule_entries (talent_id, starts_at, ends_at, category, status, source_type, parent_entry_id)
    VALUES (t1, timestamp '2031-06-02 10:15' AT TIME ZONE lon, timestamp '2031-06-02 10:30' AT TIME ZONE lon, 'creative_session', 'confirmed', 'manual', day_entry);
    RAISE EXCEPTION 'FAILED 4d: the session constraint let an overlap through';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  -- Sessions don't create conflicts with their own day
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND talent_id = t1;
  ASSERT v_count = 0, '4e: sessions inside their day are not conflicts, found ' || v_count;

  -- 5. The exclusion constraint backs up schedule_reserve for reserved work
  BEGIN
    INSERT INTO talent_schedule_entries (talent_id, starts_at, ends_at, category, status, source_type, enforce_exclusive)
    VALUES (t1, timestamp '2031-06-02 12:00' AT TIME ZONE lon, timestamp '2031-06-02 12:30' AT TIME ZONE lon, 'external_booking', 'confirmed', 'manual', true);
    RAISE EXCEPTION 'FAILED 5: the overlap constraint let a double booking through';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;

  -- 6. Checkout holds block until they expire
  hold1 := schedule_reserve(t2, timestamp '2031-06-05 10:00' AT TIME ZONE lon, timestamp '2031-06-05 11:00' AT TIME ZONE lon,
    'hold', 'hold', 'creative_hold', 'test-hold', NULL, 15, 'Hold', NULL, NULL, NULL, NULL);
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE id = hold1;
  ASSERT v_entry.hold_expires_at BETWEEN now() + interval '14 minutes' AND now() + interval '16 minutes', '6a: hold lasts 15 minutes';
  BEGIN
    PERFORM schedule_reserve(t2, timestamp '2031-06-05 10:30' AT TIME ZONE lon, timestamp '2031-06-05 11:30' AT TIME ZONE lon,
      'hold', 'hold', 'creative_hold', 'test-hold-2', NULL, 15, 'Second hold', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAILED 6b: a live hold was ignored';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'SCHEDULE_CONFLICT', '6b: got ' || v_msg;
  END;
  UPDATE talent_schedule_entries SET hold_expires_at = now() - interval '1 second' WHERE id = hold1;
  v_id := schedule_reserve(t2, timestamp '2031-06-05 10:30' AT TIME ZONE lon, timestamp '2031-06-05 11:30' AT TIME ZONE lon,
    'hold', 'hold', 'creative_hold', 'test-hold-2', NULL, 15, 'Second hold', NULL, NULL, NULL, NULL);
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE id = hold1;
  ASSERT v_entry.status = 'released', '6c: the expired hold was released when the time was reserved again';
  UPDATE talent_schedule_entries SET hold_expires_at = now() - interval '1 second' WHERE id = v_id;
  ASSERT schedule_release_expired_holds() >= 1, '6d: the sweep releases expired holds';

  -- 7. A holiday over existing work is saved and flagged, then cleared when removed
  INSERT INTO talent_availability (talent_id, starts_on, ends_on, kind, note)
  VALUES (t1, date '2031-06-01', date '2031-06-03', 'unavailable', 'Private: family holiday') RETURNING id INTO v_unavail;
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts
  WHERE status = 'open' AND kind = 'unavailable_vs_work' AND talent_id = t1;
  ASSERT v_count = 2, '7a: the holiday clashes with the day and the evening booking, found ' || v_count;
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE source_type = 'unavailability' AND source_id = v_unavail::text;
  ASSERT v_entry.all_day AND v_entry.starts_at = timestamp '2031-06-01 00:00' AT TIME ZONE lon
    AND v_entry.ends_at = timestamp '2031-06-04 00:00' AT TIME ZONE lon, '7b: multi-day holiday covers whole London days';
  BEGIN
    PERFORM schedule_reserve(t1, timestamp '2031-06-03 10:00' AT TIME ZONE lon, timestamp '2031-06-03 11:00' AT TIME ZONE lon,
      'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'On holiday', NULL, NULL, NULL, 0, 0, 0);
    RAISE EXCEPTION 'FAILED 7c: work was booked during a holiday';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'SCHEDULE_CONFLICT', '7c: got ' || v_msg;
  END;
  DELETE FROM talent_availability WHERE id = v_unavail;
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND talent_id = t1;
  ASSERT v_count = 0, '7d: removing the holiday clears its conflicts, found ' || v_count;

  -- 8. A booking saved over a clash ("save anyway") is kept and flagged; cancelling clears it
  INSERT INTO bookings (talent_id, title, status, starts_at, ends_at)
  VALUES (t1, 'Forced booking', 'confirmed', timestamp '2031-06-02 12:00' AT TIME ZONE lon, timestamp '2031-06-02 13:00' AT TIME ZONE lon)
  RETURNING id INTO v_booking;
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND kind = 'double_booking' AND talent_id = t1;
  ASSERT v_count = 1, '8a: the forced booking is flagged, found ' || v_count;
  UPDATE bookings SET starts_at = timestamp '2031-06-09 12:00' AT TIME ZONE lon, ends_at = timestamp '2031-06-09 13:00' AT TIME ZONE lon WHERE id = v_booking;
  SELECT count(*) INTO v_count FROM talent_schedule_entries WHERE source_type = 'booking' AND source_id = v_booking::text;
  ASSERT v_count = 1, '8b: moving the booking updates its entry, no duplicate';
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND talent_id = t1;
  ASSERT v_count = 0, '8c: moving it away clears the conflict';
  UPDATE bookings SET status = 'cancelled' WHERE id = v_booking;
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE source_type = 'booking' AND source_id = v_booking::text;
  ASSERT v_entry.status = 'released', '8d: cancelling releases the time';
  UPDATE bookings SET talent_id = t2, status = 'hold' WHERE id = v_booking;
  SELECT count(*) INTO v_count FROM talent_schedule_entries WHERE source_type = 'booking' AND source_id = v_booking::text AND status = 'provisional' AND talent_id = t2;
  ASSERT v_count = 1, '8e: a hold on a booking is provisional, on the new talent';

  -- 9. Events: assignment from talent_ids, default length, reschedule, removal
  INSERT INTO events (title, description, type, start_time, talent_ids)
  VALUES ('Test show', 'Test', 'performance', timestamp '2031-07-01 19:00' AT TIME ZONE lon, ARRAY[t2::text])
  RETURNING id INTO v_event;
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE source_type = 'event' AND source_id = v_event::text;
  ASSERT v_entry.talent_id = t2 AND v_entry.needs_review AND v_entry.ends_at = v_entry.starts_at + interval '4 hours',
    '9a: an event without an end time gets 4 hours and a review flag';
  SELECT count(*) INTO v_count FROM talent_schedule_entries WHERE source_type = 'event' AND source_id = v_event::text AND talent_id = t1;
  ASSERT v_count = 0, '9b: talent not on the event are not blocked';
  UPDATE events SET start_time = timestamp '2031-07-02 19:00' AT TIME ZONE lon, end_time = timestamp '2031-07-02 22:00' AT TIME ZONE lon WHERE id = v_event;
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE source_type = 'event' AND source_id = v_event::text;
  ASSERT v_entry.starts_at = timestamp '2031-07-02 19:00' AT TIME ZONE lon AND NOT v_entry.needs_review, '9c: rescheduling moves the entry';
  INSERT INTO talent_availability (talent_id, starts_on, ends_on) VALUES (t2, date '2031-07-02', date '2031-07-02');
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND talent_id = t2;
  ASSERT v_count = 1, '9d: unavailability on the event day is flagged';
  UPDATE events SET talent_ids = ARRAY[]::text[] WHERE id = v_event;
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE source_type = 'event' AND source_id = v_event::text;
  ASSERT v_entry.status = 'released', '9e: removing the talent releases them';
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND talent_id = t2;
  ASSERT v_count = 0, '9f: and clears the conflict';

  -- 10. Recurring rules block their weekday only
  INSERT INTO talent_schedule_rules (talent_id, weekdays, start_time, end_time, valid_from)
  VALUES (t2, ARRAY[EXTRACT(DOW FROM v_tuesday)::smallint], time '09:00', time '13:00', date '2031-01-01');
  BEGIN
    PERFORM schedule_reserve(t2, (v_tuesday + time '12:00') AT TIME ZONE lon, (v_tuesday + time '14:00') AT TIME ZONE lon,
      'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Rule clash', NULL, NULL, NULL, 0, 0, 0);
    RAISE EXCEPTION 'FAILED 10a: the recurring rule was ignored';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'SCHEDULE_CONFLICT', '10a: got ' || v_msg;
  END;
  v_id := schedule_reserve(t2, (v_tuesday + time '13:00') AT TIME ZONE lon, (v_tuesday + time '15:00') AT TIME ZONE lon,
    'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'After the rule', NULL, NULL, NULL, 0, 0, 0);
  v_id := schedule_reserve(t2, ((v_tuesday + 1) + time '10:00') AT TIME ZONE lon, ((v_tuesday + 1) + time '11:00') AT TIME ZONE lon,
    'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Next day', NULL, NULL, NULL, 0, 0, 0);
  ASSERT v_id IS NOT NULL, '10b: other days are free';

  -- 11. Across the October clock change (26 October 2031): 00:30 to 03:30 is four real hours
  v_id := schedule_reserve(t2, timestamp '2031-10-26 00:30' AT TIME ZONE lon, timestamp '2031-10-26 03:30' AT TIME ZONE lon,
    'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Overnight', NULL, NULL, NULL, 0, 0, 0);
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE id = v_id;
  ASSERT v_entry.ends_at - v_entry.starts_at = interval '4 hours', '11: the clock change adds an hour';

  -- 12. Suspended talent take no new work
  INSERT INTO talent_schedule_settings (talent_id, suspended) VALUES (t2, true);
  BEGIN
    PERFORM schedule_reserve(t2, timestamp '2031-08-01 10:00' AT TIME ZONE lon, timestamp '2031-08-01 11:00' AT TIME ZONE lon,
      'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Suspended', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAILED 12: a suspended talent was booked';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'TALENT_SUSPENDED', '12: got ' || v_msg;
  END;

  -- 14. Admin blocks are always saved; clashes become conflicts
  UPDATE talent_schedule_settings SET suspended = false WHERE talent_id = t2;
  v_id := schedule_add_block(t1, timestamp '2031-06-02 15:00' AT TIME ZONE lon, timestamp '2031-06-02 16:00' AT TIME ZONE lon,
    false, 'personal', 'confirmed', 'manual', NULL, NULL, 'Dentist', NULL);
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND (entry_id = v_id OR other_entry_id = v_id);
  ASSERT v_count = 1, '14a: a personal block over a production day is flagged, found ' || v_count;
  PERFORM schedule_set_status(v_id, 'cancelled', NULL);
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND (entry_id = v_id OR other_entry_id = v_id);
  ASSERT v_count = 0, '14b: cancelling it clears the conflict';
  BEGIN
    PERFORM schedule_add_block(t1, timestamp '2031-06-02 15:00' AT TIME ZONE lon, timestamp '2031-06-02 16:00' AT TIME ZONE lon,
      false, 'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAILED 14c: work went in as a block, skipping the clash check';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'INVALID_RESERVATION', '14c: got ' || v_msg;
  END;

  -- 15. Moving reserved work is checked like reserving it
  v_id := schedule_reserve(t1, timestamp '2031-06-10 10:00' AT TIME ZONE lon, timestamp '2031-06-10 11:00' AT TIME ZONE lon,
    'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'To move', NULL, NULL, NULL, 0, 0, 0);
  PERFORM schedule_move(v_id, timestamp '2031-06-10 11:00' AT TIME ZONE lon, timestamp '2031-06-10 12:00' AT TIME ZONE lon);
  SELECT * INTO v_entry FROM talent_schedule_entries WHERE id = v_id;
  ASSERT v_entry.starts_at = timestamp '2031-06-10 11:00' AT TIME ZONE lon, '15a: moved, even overlapping its own old time';
  BEGIN
    PERFORM schedule_move(v_id, timestamp '2031-06-02 12:00' AT TIME ZONE lon, timestamp '2031-06-02 13:00' AT TIME ZONE lon);
    RAISE EXCEPTION 'FAILED 15b: moved onto the production day';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'SCHEDULE_CONFLICT', '15b: got ' || v_msg;
  END;
  BEGIN
    PERFORM schedule_move(day_entry, timestamp '2031-06-02 10:30' AT TIME ZONE lon, timestamp '2031-06-02 16:00' AT TIME ZONE lon);
    RAISE EXCEPTION 'FAILED 15c: the day shrank past a booked session';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'SESSIONS_OUTSIDE', '15c: got ' || v_msg;
  END;

  -- 16. Re-confirming released work re-checks for clashes
  PERFORM schedule_set_status(v_id, 'released', NULL);
  PERFORM schedule_reserve(t1, timestamp '2031-06-10 11:00' AT TIME ZONE lon, timestamp '2031-06-10 12:00' AT TIME ZONE lon,
    'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Took the slot', NULL, NULL, NULL, 0, 0, 0);
  BEGIN
    PERFORM schedule_set_status(v_id, 'confirmed', NULL);
    RAISE EXCEPTION 'FAILED 16: re-confirming created a double booking';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'SCHEDULE_CONFLICT', '16: got ' || v_msg;
  END;

  -- 13. Every change is in the history
  SELECT count(*) INTO v_count FROM talent_schedule_history WHERE entry_id = day_entry;
  ASSERT v_count >= 1, '13: history recorded';

  RAISE NOTICE 'All talent schedule checks passed';
END $$;

ROLLBACK;
