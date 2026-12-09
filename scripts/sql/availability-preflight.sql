-- Availability pre-flight (read-only)
--
-- Run before the central talent schedule migration (roadmap step 1.1) to find
-- data that would clash with the new overlap rules. It only reads: safe to
-- run against the live database or a branch of it.
--
-- Events without an end time, or ending before they start, are counted as
-- lasting 4 hours (the agreed default, platform setting
-- availability.default_event_minutes). Every count should be 0 except the
-- totals and the "needs review" rows, which become admin review flags.

WITH ev AS (
  SELECT e.id, t AS talent, e.start_time AS s,
    CASE WHEN e.end_time IS NULL OR e.end_time <= e.start_time
      THEN e.start_time + interval '4 hours' ELSE e.end_time END AS f
  FROM events e CROSS JOIN LATERAL unnest(e.talent_ids) t
)
SELECT 'bookings_active' AS check_name, count(*) AS n FROM bookings WHERE status <> 'cancelled'
UNION ALL
SELECT 'events_with_talent', count(*) FROM events WHERE cardinality(talent_ids) > 0
UNION ALL
SELECT 'talent_availability_rows', count(*) FROM talent_availability
UNION ALL
-- Needs review: no usable end time
SELECT 'review_events_no_end_time', count(*) FROM events WHERE cardinality(talent_ids) > 0 AND end_time IS NULL
UNION ALL
SELECT 'review_events_end_before_start', count(*) FROM events WHERE end_time IS NOT NULL AND end_time <= start_time
UNION ALL
-- Needs review: talent ids on events that match no talent
SELECT 'review_event_talent_ids_unknown', count(*) FROM events e CROSS JOIN LATERAL unnest(e.talent_ids) t
  WHERE NOT EXISTS (SELECT 1 FROM talents x WHERE x.id::text = t)
UNION ALL
-- Clashes: must be resolved before overlap constraints are switched on
SELECT 'clash_booking_vs_booking', count(*) FROM bookings a JOIN bookings b ON a.talent_id = b.talent_id AND a.id < b.id
  WHERE a.status <> 'cancelled' AND b.status <> 'cancelled'
    AND tstzrange(a.starts_at, a.ends_at) && tstzrange(b.starts_at, b.ends_at)
UNION ALL
SELECT 'clash_event_vs_booking', count(*) FROM ev JOIN bookings b
    ON b.talent_id::text = ev.talent AND b.status <> 'cancelled' AND b.event_id IS DISTINCT FROM ev.id
  WHERE tstzrange(ev.s, ev.f) && tstzrange(b.starts_at, b.ends_at)
UNION ALL
SELECT 'clash_event_vs_event', count(*) FROM ev a JOIN ev b ON a.talent = b.talent AND a.id < b.id
  WHERE tstzrange(a.s, a.f) && tstzrange(b.s, b.f)
UNION ALL
SELECT 'clash_unavailable_vs_booking', count(*) FROM talent_availability a JOIN bookings b
    ON b.talent_id = a.talent_id AND b.status <> 'cancelled'
  WHERE daterange(a.starts_on, a.ends_on, '[]')
    && daterange((b.starts_at AT TIME ZONE 'Europe/London')::date, (b.ends_at AT TIME ZONE 'Europe/London')::date, '[]')
UNION ALL
SELECT 'clash_unavailable_vs_event', count(*) FROM talent_availability a JOIN ev ON ev.talent = a.talent_id::text
  WHERE daterange(a.starts_on, a.ends_on, '[]') @> (ev.s AT TIME ZONE 'Europe/London')::date
UNION ALL
-- Needed for the exclusion constraints
SELECT 'btree_gist_available', count(*) FROM pg_available_extensions WHERE name = 'btree_gist';
