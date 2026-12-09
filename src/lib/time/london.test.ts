import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LondonTimeError,
  addDays,
  londonDayRange,
  londonLocalToInstant,
  londonOffsetMinutes,
  londonParts,
  formatLondon,
} from './london.ts';

// 2026 clock changes in the UK:
// - 29 March: 01:00 GMT becomes 02:00 BST (01:00–01:59 doesn't exist)
// - 25 October: 02:00 BST becomes 01:00 GMT (01:00–01:59 happens twice)

test('winter and summer local times convert to the right instant', () => {
  assert.equal(londonLocalToInstant('2026-01-15', '10:00').toISOString(), '2026-01-15T10:00:00.000Z');
  assert.equal(londonLocalToInstant('2026-07-01', '10:00').toISOString(), '2026-07-01T09:00:00.000Z');
});

test('offset is 0 in winter and 60 minutes in summer', () => {
  assert.equal(londonOffsetMinutes(new Date('2026-01-15T12:00:00Z')), 0);
  assert.equal(londonOffsetMinutes(new Date('2026-07-15T12:00:00Z')), 60);
});

test('a time skipped when the clocks go forward is refused by default', () => {
  assert.throws(() => londonLocalToInstant('2026-03-29', '01:30'), (e: unknown) => e instanceof LondonTimeError && e.code === 'nonexistent_time');
});

test('a skipped time can be moved forward when asked', () => {
  // 01:30 doesn't exist; moving forward by the gap gives 02:30 BST = 01:30 UTC
  assert.equal(londonLocalToInstant('2026-03-29', '01:30', { gap: 'forward' }).toISOString(), '2026-03-29T01:30:00.000Z');
});

test('a time that happens twice when the clocks go back picks the earlier one by default', () => {
  assert.equal(londonLocalToInstant('2026-10-25', '01:30').toISOString(), '2026-10-25T00:30:00.000Z');
  assert.equal(londonLocalToInstant('2026-10-25', '01:30', { ambiguous: 'later' }).toISOString(), '2026-10-25T01:30:00.000Z');
});

test('times either side of the changes are unambiguous', () => {
  assert.equal(londonLocalToInstant('2026-03-29', '00:59').toISOString(), '2026-03-29T00:59:00.000Z');
  assert.equal(londonLocalToInstant('2026-03-29', '02:00').toISOString(), '2026-03-29T01:00:00.000Z');
  assert.equal(londonLocalToInstant('2026-10-25', '02:00').toISOString(), '2026-10-25T02:00:00.000Z');
});

test('the day the clocks go forward is 23 hours long, and the day they go back is 25', () => {
  const spring = londonDayRange('2026-03-29', '2026-03-29');
  const autumn = londonDayRange('2026-10-25', '2026-10-25');
  const normal = londonDayRange('2026-06-10', '2026-06-10');
  const hours = (r: { start: Date; end: Date }) => (r.end.getTime() - r.start.getTime()) / 3_600_000;
  assert.equal(hours(spring), 23);
  assert.equal(hours(autumn), 25);
  assert.equal(hours(normal), 24);
});

test('a multi-day range covers whole London days', () => {
  const range = londonDayRange('2026-10-24', '2026-10-26');
  assert.equal(range.start.toISOString(), '2026-10-23T23:00:00.000Z'); // midnight BST
  assert.equal(range.end.toISOString(), '2026-10-27T00:00:00.000Z'); // midnight GMT
});

test('an overnight production across the autumn change lasts 9 hours, not 8', () => {
  const start = londonLocalToInstant('2026-10-24', '22:00');
  const end = londonLocalToInstant('2026-10-25', '06:00');
  assert.equal((end.getTime() - start.getTime()) / 3_600_000, 9);
});

test('instants read back as London date and time', () => {
  assert.deepEqual(londonParts(new Date('2026-06-30T23:30:00Z')), { date: '2026-07-01', time: '00:30', weekday: 3 });
  assert.deepEqual(londonParts(new Date('2026-12-31T23:30:00Z')), { date: '2026-12-31', time: '23:30', weekday: 4 });
});

test('round trip: local → instant → local', () => {
  for (const [date, time] of [['2026-03-28', '23:15'], ['2026-03-29', '03:00'], ['2026-10-25', '00:45'], ['2026-10-25', '02:30']]) {
    assert.deepEqual(
      { date: londonParts(londonLocalToInstant(date, time)).date, time: londonParts(londonLocalToInstant(date, time)).time },
      { date, time }
    );
  }
});

test('calendar dates add across months, years and leap days', () => {
  assert.equal(addDays('2026-03-28', 1), '2026-03-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('impossible dates and times are refused', () => {
  assert.throws(() => londonLocalToInstant('2026-02-30', '10:00'), (e: unknown) => e instanceof LondonTimeError && e.code === 'invalid_date');
  assert.throws(() => londonLocalToInstant('2026-13-01', '10:00'), (e: unknown) => e instanceof LondonTimeError && e.code === 'invalid_date');
  assert.throws(() => londonLocalToInstant('2026-06-01', '24:00'), (e: unknown) => e instanceof LondonTimeError && e.code === 'invalid_time');
  assert.throws(() => londonLocalToInstant('1 June', '10:00'), (e: unknown) => e instanceof LondonTimeError && e.code === 'invalid_date');
  assert.throws(() => londonDayRange('2026-06-02', '2026-06-01'), (e: unknown) => e instanceof LondonTimeError && e.code === 'invalid_range');
});

test('formatting shows London time with the right zone name', () => {
  assert.equal(formatLondon(new Date('2026-07-01T09:00:00Z')), 'Wed 1 Jul 2026, 10:00 BST');
  assert.equal(formatLondon(new Date('2026-01-15T10:00:00Z')), 'Thu 15 Jan 2026, 10:00 GMT');
});
