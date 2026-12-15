-- Behaviour tests for the Creative catalogue and production days (migration 051).
--
-- Runs inside a transaction and rolls back: nothing is kept. Uses two
-- existing talents and dates in 2033, clear of real data. Never run it on
-- the live database; use a branch (the e2e runner does this for you).

BEGIN;

DO $$
DECLARE
  t1 uuid;
  t2 uuid;
  v_pkg uuid;
  v_ver uuid;
  v_loc uuid;
  day1 uuid;
  day2 uuid;
  r1 uuid;
  r2 uuid;
  e1 uuid;
  v_slot uuid;
  v_count integer;
  v_text text;
  v_ok boolean;
  lon text := 'Europe/London';
BEGIN
  SELECT id INTO t1 FROM talents ORDER BY id DESC LIMIT 1;
  SELECT id INTO t2 FROM talents ORDER BY id DESC OFFSET 1 LIMIT 1;
  ASSERT t1 IS NOT NULL AND t2 IS NOT NULL, 'needs two talents';
  DELETE FROM talent_schedule_settings WHERE talent_id IN (t1, t2);
  DELETE FROM talent_creative_profiles WHERE talent_id IN (t1, t2);
  UPDATE platform_settings SET value = '3500' WHERE key IN ('creative.model_hourly_rate_pence', 'creative.agency_commission_bp');
  SELECT id INTO v_loc FROM creative_locations ORDER BY created_at LIMIT 1;

  -- 1. A package version can't be changed or deleted
  SELECT p.id, p.current_version_id INTO v_pkg, v_ver FROM creative_packages p WHERE slug = 'vt-collection';
  v_ok := false;
  BEGIN
    UPDATE creative_package_versions SET price_pence = 1 WHERE id = v_ver;
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'PACKAGE_VERSION_IMMUTABLE';
  END;
  ASSERT v_ok, '1a: versions are immutable';
  v_ok := false;
  BEGIN
    DELETE FROM creative_package_versions WHERE id = v_ver;
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'PACKAGE_VERSION_IMMUTABLE';
  END;
  ASSERT v_ok, '1b: versions can''t be deleted';

  -- 2. A package can only point at its own version
  v_ok := false;
  BEGIN
    UPDATE creative_packages SET current_version_id = v_ver WHERE slug = 'vt-launch';
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'PACKAGE_VERSION_MISMATCH';
  END;
  ASSERT v_ok, '2: version must belong to the package';

  -- Two overlapping days: 12 Jan 2033 10:00-14:00 and 13:00-17:00
  INSERT INTO creative_production_days (title, location_id, starts_at, ends_at, status)
  VALUES ('Test day 1', v_loc, timestamp '2033-01-12 10:00' AT TIME ZONE lon, timestamp '2033-01-12 14:00' AT TIME ZONE lon, 'open')
  RETURNING id INTO day1;
  INSERT INTO creative_production_days (title, location_id, starts_at, ends_at, status)
  VALUES ('Test day 2', v_loc, timestamp '2033-01-12 13:00' AT TIME ZONE lon, timestamp '2033-01-12 17:00' AT TIME ZONE lon, 'open')
  RETURNING id INTO day2;

  -- 3. Only talents set up for Creative can be added
  v_ok := false;
  BEGIN
    PERFORM creative_roster_add(day1, t1, NULL);
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'NOT_ELIGIBLE';
  END;
  ASSERT v_ok, '3: not eligible';

  INSERT INTO talent_creative_profiles (talent_id, eligible) VALUES (t1, true), (t2, true);
  INSERT INTO talent_schedule_settings (talent_id, prep_minutes, travel_before_minutes, travel_after_minutes) VALUES (t1, 0, 0, 0), (t2, 0, 0, 0);

  -- 4. Adding a model reserves a provisional entry and copies the default pay terms
  r1 := creative_roster_add(day1, t1, NULL);
  SELECT schedule_entry_id INTO e1 FROM creative_production_roster WHERE id = r1;
  ASSERT (SELECT status FROM talent_schedule_entries WHERE id = e1) = 'provisional', '4a: provisional entry';
  ASSERT (SELECT category FROM talent_schedule_entries WHERE id = e1) = 'creative_production', '4b: production entry';
  ASSERT (SELECT hourly_pence = 3500 AND commission_bp = 3500 FROM creative_production_roster WHERE id = r1), '4c: default terms copied';

  -- 5. The same model can't be on an overlapping day
  v_ok := false;
  BEGIN
    PERFORM creative_roster_add(day2, t1, NULL);
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'SCHEDULE_CONFLICT';
  END;
  ASSERT v_ok, '5: overlapping days refused';

  -- 6. Nor added twice to the same day
  v_ok := false;
  BEGIN
    PERFORM creative_roster_add(day1, t1, NULL);
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'ALREADY_ON_DAY';
  END;
  ASSERT v_ok, '6: already on the day';

  -- 7. Other work blocks a model too
  PERFORM schedule_reserve(t2, timestamp '2033-01-12 15:00' AT TIME ZONE lon, timestamp '2033-01-12 16:00' AT TIME ZONE lon,
    'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Other job', NULL, NULL, NULL, 0, 0, 0);
  v_ok := false;
  BEGIN
    PERFORM creative_roster_add(day2, t2, NULL);
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'SCHEDULE_CONFLICT';
  END;
  ASSERT v_ok, '7: other work blocks';

  -- 8. A rate change later doesn't touch the day's terms
  UPDATE talent_creative_profiles SET hourly_pence = 5000 WHERE talent_id = t1;
  ASSERT (SELECT hourly_pence FROM creative_production_roster WHERE id = r1) = 3500, '8: terms kept';

  -- 9. Removing a model frees their time
  PERFORM creative_roster_remove(r1);
  ASSERT (SELECT status FROM talent_schedule_entries WHERE id = e1) = 'released', '9a: entry released';
  r2 := creative_roster_add(day2, t1, NULL);
  ASSERT (SELECT hourly_pence FROM creative_production_roster WHERE id = r2) = 5000, '9b: new terms for a new booking';
  r1 := creative_roster_add(day1, t2, NULL);

  -- 10. Slots can't overlap, and must sit inside their day
  INSERT INTO creative_time_slots (day_id, starts_at, ends_at)
  VALUES (day1, timestamp '2033-01-12 10:30' AT TIME ZONE lon, timestamp '2033-01-12 11:15' AT TIME ZONE lon)
  RETURNING id INTO v_slot;
  v_ok := false;
  BEGIN
    INSERT INTO creative_time_slots (day_id, starts_at, ends_at)
    VALUES (day1, timestamp '2033-01-12 11:00' AT TIME ZONE lon, timestamp '2033-01-12 11:45' AT TIME ZONE lon);
  EXCEPTION WHEN exclusion_violation THEN v_ok := true;
  END;
  ASSERT v_ok, '10a: overlapping slots refused';
  v_ok := false;
  BEGIN
    INSERT INTO creative_time_slots (day_id, starts_at, ends_at)
    VALUES (day1, timestamp '2033-01-12 13:30' AT TIME ZONE lon, timestamp '2033-01-12 14:30' AT TIME ZONE lon);
    SET CONSTRAINTS ALL IMMEDIATE;
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'SLOT_OUTSIDE_DAY';
  END;
  SET CONSTRAINTS ALL DEFERRED;
  ASSERT v_ok, '10b: slot outside the day refused';

  -- 11. Moving a day moves its slots and its models
  PERFORM creative_day_reschedule(day1, timestamp '2033-01-19 10:00' AT TIME ZONE lon, timestamp '2033-01-19 14:00' AT TIME ZONE lon);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  ASSERT (SELECT starts_at FROM creative_time_slots WHERE id = v_slot) = timestamp '2033-01-19 10:30' AT TIME ZONE lon, '11a: slot moved';
  ASSERT (SELECT e.starts_at FROM creative_production_roster ro JOIN talent_schedule_entries e ON e.id = ro.schedule_entry_id WHERE ro.id = r1)
    = timestamp '2033-01-19 10:00' AT TIME ZONE lon, '11b: model moved';

  -- 12. A move onto a model's other work fails and changes nothing
  PERFORM schedule_reserve(t2, timestamp '2033-01-26 11:00' AT TIME ZONE lon, timestamp '2033-01-26 12:00' AT TIME ZONE lon,
    'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Clash', NULL, NULL, NULL, 0, 0, 0);
  v_ok := false;
  BEGIN
    PERFORM creative_day_reschedule(day1, timestamp '2033-01-26 10:00' AT TIME ZONE lon, timestamp '2033-01-26 14:00' AT TIME ZONE lon);
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'SCHEDULE_CONFLICT';
  END;
  ASSERT v_ok, '12a: move refused';
  ASSERT (SELECT starts_at FROM creative_production_days WHERE id = day1) = timestamp '2033-01-19 10:00' AT TIME ZONE lon, '12b: day unchanged';
  ASSERT (SELECT starts_at FROM creative_time_slots WHERE id = v_slot) = timestamp '2033-01-19 10:30' AT TIME ZONE lon, '12c: slot unchanged';

  -- 13. Confirming a day confirms its models; cancelling frees them
  PERFORM creative_day_set_status(day1, 'confirmed', NULL);
  ASSERT (SELECT e.status FROM creative_production_roster ro JOIN talent_schedule_entries e ON e.id = ro.schedule_entry_id WHERE ro.id = r1) = 'confirmed', '13a: confirmed';
  ASSERT (SELECT confirmed_at IS NOT NULL FROM creative_production_days WHERE id = day1), '13b: confirmation recorded';
  PERFORM creative_day_set_status(day1, 'cancelled', NULL);
  ASSERT (SELECT e.status FROM creative_production_roster ro JOIN talent_schedule_entries e ON e.id = ro.schedule_entry_id WHERE ro.id = r1) = 'cancelled', '13c: cancelled';
  v_ok := false;
  BEGIN
    PERFORM creative_day_set_status(day1, 'open', NULL);
  EXCEPTION WHEN raise_exception THEN v_ok := SQLERRM = 'DAY_CLOSED';
  END;
  ASSERT v_ok, '13d: a cancelled day stays cancelled';

  -- 14. A day across the clock change: 00:30-03:30 London on 27 Mar 2033 is two real hours
  INSERT INTO creative_production_days (title, starts_at, ends_at)
  VALUES ('Clock change', timestamp '2033-03-27 00:30' AT TIME ZONE lon, timestamp '2033-03-27 03:30' AT TIME ZONE lon)
  RETURNING id INTO day2;
  ASSERT (SELECT ends_at - starts_at FROM creative_production_days WHERE id = day2) = interval '2 hours', '14: clock change';

  RAISE NOTICE 'All Creative catalogue checks passed';
END $$;

ROLLBACK;
