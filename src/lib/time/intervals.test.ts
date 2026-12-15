import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IntervalError, durationMinutes, makeInterval, mergeIntervals, overlaps, withBuffers } from './intervals.ts';

const at = (iso: string) => new Date(iso);
const iv = (a: string, b: string) => makeInterval(at(a), at(b));

test('intervals must end after they start', () => {
  assert.throws(() => iv('2026-06-01T10:00:00Z', '2026-06-01T10:00:00Z'), IntervalError);
  assert.throws(() => iv('2026-06-01T11:00:00Z', '2026-06-01T10:00:00Z'), IntervalError);
  assert.throws(() => makeInterval(new Date('nope'), at('2026-06-01T10:00:00Z')), IntervalError);
});

test('back-to-back intervals do not overlap (half-open)', () => {
  assert.equal(overlaps(iv('2026-06-01T10:00:00Z', '2026-06-01T11:00:00Z'), iv('2026-06-01T11:00:00Z', '2026-06-01T12:00:00Z')), false);
});

test('any shared minute is an overlap, including containment', () => {
  assert.equal(overlaps(iv('2026-06-01T10:00:00Z', '2026-06-01T11:00:00Z'), iv('2026-06-01T10:59:00Z', '2026-06-01T12:00:00Z')), true);
  assert.equal(overlaps(iv('2026-06-01T09:00:00Z', '2026-06-01T17:00:00Z'), iv('2026-06-01T12:00:00Z', '2026-06-01T13:00:00Z')), true);
});

test('buffers widen the time a model is committed', () => {
  const session = iv('2026-06-01T10:00:00Z', '2026-06-01T11:00:00Z');
  const blocked = withBuffers(session, { prepMinutes: 30, travelBeforeMinutes: 60, travelAfterMinutes: 45 });
  assert.equal(blocked.start.toISOString(), '2026-06-01T08:30:00.000Z');
  assert.equal(blocked.end.toISOString(), '2026-06-01T11:45:00.000Z');
});

test('buffers turn a back-to-back pair into a clash', () => {
  const morning = iv('2026-06-01T09:00:00Z', '2026-06-01T11:00:00Z');
  const afternoon = iv('2026-06-01T11:30:00Z', '2026-06-01T13:00:00Z');
  assert.equal(overlaps(morning, afternoon), false);
  assert.equal(overlaps(withBuffers(morning, { travelAfterMinutes: 60 }), afternoon), true);
});

test('negative buffers are refused', () => {
  assert.throws(() => withBuffers(iv('2026-06-01T10:00:00Z', '2026-06-01T11:00:00Z'), { prepMinutes: -5 }), IntervalError);
});

test('duration is measured in real minutes', () => {
  assert.equal(durationMinutes(iv('2026-06-01T10:00:00Z', '2026-06-01T11:15:00Z')), 75);
});

test('merging joins overlapping and touching intervals', () => {
  const merged = mergeIntervals([
    iv('2026-06-01T13:00:00Z', '2026-06-01T14:00:00Z'),
    iv('2026-06-01T09:00:00Z', '2026-06-01T10:00:00Z'),
    iv('2026-06-01T09:30:00Z', '2026-06-01T11:00:00Z'),
    iv('2026-06-01T11:00:00Z', '2026-06-01T12:00:00Z'),
  ]);
  assert.deepEqual(
    merged.map((m) => [m.start.toISOString(), m.end.toISOString()]),
    [
      ['2026-06-01T09:00:00.000Z', '2026-06-01T12:00:00.000Z'],
      ['2026-06-01T13:00:00.000Z', '2026-06-01T14:00:00.000Z'],
    ]
  );
});
