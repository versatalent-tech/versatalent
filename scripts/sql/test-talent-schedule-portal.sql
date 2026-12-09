-- Behaviour tests for talents' own requests (migration 050).
--
-- Runs inside a transaction and rolls back: nothing is kept. Uses one
-- existing talent and dates in 2032, clear of real data. Never run it on
-- the live database; use a branch (the e2e runner does this for you).

BEGIN;

DO $$
DECLARE
  t1 uuid;
  work_id uuid;
  r record;
  v_count integer;
  v_msg text;
  lon text := 'Europe/London';
BEGIN
  SELECT id INTO t1 FROM talents ORDER BY id DESC LIMIT 1;
  ASSERT t1 IS NOT NULL, 'needs a talent';
  DELETE FROM talent_schedule_settings WHERE talent_id = t1;
  UPDATE platform_settings SET value = '"when_conflicting"' WHERE key = 'availability.holiday_approval';

  -- Work on Wednesday 7 July 2032, 10:00-16:00 with no buffers
  work_id := schedule_reserve(t1, timestamp '2032-07-07 10:00' AT TIME ZONE lon, timestamp '2032-07-07 16:00' AT TIME ZONE lon,
    'external_booking', 'confirmed', 'manual', NULL, NULL, NULL, 'Shoot', NULL, NULL, NULL, 0, 0, 0);

  -- 1. Time off clear of work is confirmed at once
  SELECT * INTO r FROM schedule_portal_time_off(t1, date '2032-07-01'::timestamp AT TIME ZONE lon, date '2032-07-03'::timestamp AT TIME ZONE lon,
    true, 'holiday', 'Family', NULL);
  ASSERT r.entry_status = 'confirmed' AND r.affected = 0, '1: clear time off is confirmed';
  ASSERT (SELECT private_reason FROM talent_schedule_entries WHERE id = r.entry_id) = 'Family', '1: the note is kept as a private reason';

  -- 2. Time off over work waits for approval, and the clash is a conflict
  SELECT * INTO r FROM schedule_portal_time_off(t1, date '2032-07-07'::timestamp AT TIME ZONE lon, date '2032-07-08'::timestamp AT TIME ZONE lon,
    true, 'holiday', NULL, NULL);
  ASSERT r.entry_status = 'pending_approval' AND r.affected = 1, '2: time off over work awaits approval';
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND (entry_id = r.entry_id OR other_entry_id = r.entry_id);
  ASSERT v_count = 1, '2: the clash is recorded';

  -- 3. The new conflict is claimed for announcing exactly once
  SELECT count(*) INTO v_count FROM schedule_claim_unnotified_conflicts(1000) c(id)
    JOIN talent_schedule_conflicts k ON k.id = c.id WHERE k.entry_id = r.entry_id OR k.other_entry_id = r.entry_id;
  ASSERT v_count = 1, '3a: claimed once';
  SELECT count(*) INTO v_count FROM schedule_claim_unnotified_conflicts(1000) c(id)
    JOIN talent_schedule_conflicts k ON k.id = c.id WHERE k.entry_id = r.entry_id OR k.other_entry_id = r.entry_id;
  ASSERT v_count = 0, '3b: never claimed twice';

  -- 4. Rejecting the request clears the conflict
  PERFORM schedule_set_status(r.entry_id, 'rejected', NULL);
  SELECT count(*) INTO v_count FROM talent_schedule_conflicts WHERE status = 'open' AND (entry_id = r.entry_id OR other_entry_id = r.entry_id);
  ASSERT v_count = 0, '4: rejecting clears the conflict';

  -- 5. "Can't make it" over work is confirmed straight away
  SELECT * INTO r FROM schedule_portal_time_off(t1, timestamp '2032-07-07 10:00' AT TIME ZONE lon, timestamp '2032-07-07 16:00' AT TIME ZONE lon,
    false, 'unavailable', 'Ill', NULL, true);
  ASSERT r.entry_status = 'confirmed' AND r.affected = 1, '5: an emergency is confirmed';
  ASSERT (SELECT is_emergency FROM talent_schedule_entries WHERE id = r.entry_id), '5: marked as an emergency';
  PERFORM schedule_set_status(r.entry_id, 'cancelled', NULL);

  -- 6. A talent set to "always" waits for approval even when clear
  INSERT INTO talent_schedule_settings (talent_id, request_approval) VALUES (t1, 'always');
  SELECT * INTO r FROM schedule_portal_time_off(t1, date '2032-08-01'::timestamp AT TIME ZONE lon, date '2032-08-02'::timestamp AT TIME ZONE lon,
    true, 'personal', NULL, NULL);
  ASSERT r.entry_status = 'pending_approval', '6a: always needs approval';
  UPDATE talent_schedule_settings SET request_approval = 'never' WHERE talent_id = t1;
  SELECT * INTO r FROM schedule_portal_time_off(t1, date '2032-07-07'::timestamp AT TIME ZONE lon, date '2032-07-08'::timestamp AT TIME ZONE lon,
    true, 'holiday', NULL, NULL);
  ASSERT r.entry_status = 'confirmed' AND r.affected = 1, '6b: never needs approval, even over work';
  PERFORM schedule_set_status(r.entry_id, 'cancelled', NULL);
  UPDATE talent_schedule_settings SET request_approval = 'default' WHERE talent_id = t1;

  -- 7. Platform setting "never" applies when the talent follows the default
  UPDATE platform_settings SET value = '"never"' WHERE key = 'availability.holiday_approval';
  ASSERT schedule_request_policy(t1) = 'never', '7: platform setting followed';
  UPDATE platform_settings SET value = '"when_conflicting"' WHERE key = 'availability.holiday_approval';

  -- 8. Only time off categories are accepted
  BEGIN
    PERFORM schedule_portal_time_off(t1, timestamp '2032-09-01 10:00' AT TIME ZONE lon, timestamp '2032-09-01 11:00' AT TIME ZONE lon,
      false, 'external_booking', NULL, NULL);
    RAISE EXCEPTION 'FAILED 8: work was added as time off';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    ASSERT v_msg = 'INVALID_RESERVATION', '8: got ' || v_msg;
  END;

  -- 9. A recurring restriction finds the work it would cover
  SELECT count(*) INTO v_count FROM schedule_rule_affected_work(t1, ARRAY[3]::smallint[], time '09:00', time '11:00', date '2032-06-01', NULL, 100000);
  ASSERT v_count = 1, '9a: Wednesday mornings cover the shoot';
  SELECT count(*) INTO v_count FROM schedule_rule_affected_work(t1, ARRAY[3]::smallint[], time '17:00', time '19:00', date '2032-06-01', NULL, 100000);
  ASSERT v_count = 0, '9b: Wednesday evenings don''t';
  SELECT count(*) INTO v_count FROM schedule_rule_affected_work(t1, ARRAY[1, 2]::smallint[], NULL, NULL, date '2032-06-01', NULL, 100000);
  ASSERT v_count = 0, '9c: Mondays and Tuesdays don''t';
  SELECT count(*) INTO v_count FROM schedule_rule_affected_work(t1, ARRAY[3]::smallint[], NULL, NULL, date '2032-07-08', NULL, 100000);
  ASSERT v_count = 0, '9d: a rule starting afterwards doesn''t';

  RAISE NOTICE 'All portal schedule checks passed';
END $$;

ROLLBACK;
