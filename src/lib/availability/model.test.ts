import { test } from 'node:test';
import assert from 'node:assert/strict';
import { londonDayRange, londonLocalToInstant } from '../time/london.ts';
import { makeInterval } from '../time/intervals.ts';
import {
  checkAvailability,
  expandRule,
  periodState,
  toPublicAvailability,
  type ScheduleEntryLike,
  type ScheduleRuleLike,
  type TalentScheduleData,
} from './model.ts';

const NOW = new Date('2031-05-01T12:00:00Z');
const T = 'talent-1';
const at = (date: string, time: string) => londonLocalToInstant(date, time);
const slot = (date: string, from: string, to: string) => makeInterval(at(date, from), at(date, to));

let seq = 0;
function entry(partial: Partial<ScheduleEntryLike> & { start: Date; end: Date }): ScheduleEntryLike {
  return {
    id: `e${++seq}`,
    talentId: T,
    category: 'external_booking',
    status: 'confirmed',
    holdExpiresAt: null,
    prepMinutes: 0,
    travelBeforeMinutes: 0,
    travelAfterMinutes: 0,
    parentEntryId: null,
    ...partial,
  };
}

function data(entries: ScheduleEntryLike[], rules: ScheduleRuleLike[] = [], suspended = false): TalentScheduleData {
  return { talentId: T, suspended, entries, rules };
}

const noBuffers = { buffers: {} };

test('a talent with nothing booked is available', () => {
  const result = checkAvailability(data([]), { attendance: slot('2031-06-02', '10:00', '11:00'), ...noBuffers }, NOW);
  assert.equal(result.available, true);
});

test('a holiday blocks every hour of every day it covers', () => {
  const range = londonDayRange('2031-06-01', '2031-06-03');
  const holiday = entry({ start: range.start, end: range.end, category: 'holiday' });
  for (const [date, time] of [['2031-06-01', '00:00'], ['2031-06-02', '12:00'], ['2031-06-03', '23:00']]) {
    const r = checkAvailability(data([holiday]), { attendance: makeInterval(at(date, time), new Date(at(date, time).getTime() + 30 * 60_000)), ...noBuffers }, NOW);
    assert.equal(r.available, false, `${date} ${time}`);
  }
  assert.equal(checkAvailability(data([holiday]), { attendance: slot('2031-06-04', '00:00', '01:00'), ...noBuffers }, NOW).available, true);
});

test('a talent at a fashion show cannot be double-booked', () => {
  const show = entry({ start: at('2031-06-02', '18:00'), end: at('2031-06-02', '22:00'), category: 'fashion_show' });
  assert.equal(checkAvailability(data([show]), { attendance: slot('2031-06-02', '20:00', '21:00'), ...noBuffers }, NOW).available, false);
});

test('non-overlapping work on the same day is fine when the buffers allow it', () => {
  const morning = entry({ start: at('2031-06-02', '09:00'), end: at('2031-06-02', '11:00'), travelAfterMinutes: 30 });
  assert.equal(
    checkAvailability(data([morning]), { attendance: slot('2031-06-02', '12:00', '13:00'), buffers: { prepMinutes: 30 } }, NOW).available,
    true
  );
});

test('travel and preparation buffers stop incompatible bookings', () => {
  const morning = entry({ start: at('2031-06-02', '09:00'), end: at('2031-06-02', '11:00'), travelAfterMinutes: 60 });
  // The new booking starts at 11:30 but needs 30 min preparation: 11:00, inside the 60 min travel after
  const r = checkAvailability(data([morning]), { attendance: slot('2031-06-02', '11:30', '12:30'), buffers: { prepMinutes: 30 } }, NOW);
  assert.equal(r.available, false);
  // And the existing entry's own preparation counts too
  const afternoon = entry({ start: at('2031-06-02', '14:00'), end: at('2031-06-02', '16:00'), prepMinutes: 45 });
  assert.equal(checkAvailability(data([afternoon]), { attendance: slot('2031-06-02', '12:30', '13:30'), ...noBuffers }, NOW).available, false);
});

test('released, cancelled and rejected entries do not block', () => {
  for (const status of ['released', 'cancelled', 'rejected'] as const) {
    const e = entry({ start: at('2031-06-02', '09:00'), end: at('2031-06-02', '17:00'), status });
    assert.equal(checkAvailability(data([e]), { attendance: slot('2031-06-02', '10:00', '11:00'), ...noBuffers }, NOW).available, true, status);
  }
});

test('provisional and pending requests block: unconfirmed is not free', () => {
  for (const status of ['provisional', 'pending_approval'] as const) {
    const e = entry({ start: at('2031-06-02', '09:00'), end: at('2031-06-02', '17:00'), status });
    assert.equal(checkAvailability(data([e]), { attendance: slot('2031-06-02', '10:00', '11:00'), ...noBuffers }, NOW).available, false, status);
  }
});

test('a checkout hold blocks until it expires', () => {
  const hold = entry({
    start: at('2031-06-02', '10:00'),
    end: at('2031-06-02', '11:00'),
    category: 'hold',
    status: 'hold',
    holdExpiresAt: new Date(NOW.getTime() + 15 * 60_000),
  });
  const request = { attendance: slot('2031-06-02', '10:00', '11:00'), ...noBuffers };
  assert.equal(checkAvailability(data([hold]), request, NOW).available, false);
  assert.equal(checkAvailability(data([hold]), request, new Date(NOW.getTime() + 16 * 60_000)).available, true);
});

test('sessions inside a production day: the day is not a clash, other sessions are', () => {
  const day = entry({ start: at('2031-06-02', '09:00'), end: at('2031-06-02', '17:00'), category: 'creative_production', prepMinutes: 30 });
  const brandA = entry({ start: at('2031-06-02', '10:00'), end: at('2031-06-02', '10:45'), category: 'creative_session', parentEntryId: day.id });
  const d = data([day, brandA]);
  assert.equal(checkAvailability(d, { attendance: slot('2031-06-02', '11:00', '11:45'), parentEntryId: day.id, ...noBuffers }, NOW).available, true);
  assert.equal(checkAvailability(d, { attendance: slot('2031-06-02', '10:30', '11:15'), parentEntryId: day.id, ...noBuffers }, NOW).available, false);
  // Outside the day's hours
  const outside = checkAvailability(d, { attendance: slot('2031-06-02', '17:00', '17:45'), parentEntryId: day.id, ...noBuffers }, NOW);
  assert.deepEqual(outside.reasons, [{ kind: 'not_in_production' }]);
  // Without the day (a talent not on this production's roster)
  const notOnRoster = checkAvailability(data([]), { attendance: slot('2031-06-02', '11:00', '11:45'), parentEntryId: day.id, ...noBuffers }, NOW);
  assert.equal(notOnRoster.available, false);
  // And the day blocks other work for its whole length
  assert.equal(checkAvailability(d, { attendance: slot('2031-06-02', '15:00', '16:00'), ...noBuffers }, NOW).available, false);
});

test('several talents: each is checked on their own schedule', () => {
  const busy = entry({ start: at('2031-06-02', '09:00'), end: at('2031-06-02', '17:00') });
  const request = { attendance: slot('2031-06-02', '10:00', '11:00'), ...noBuffers };
  const results = [
    checkAvailability({ talentId: T, suspended: false, entries: [busy], rules: [] }, request, NOW),
    checkAvailability({ talentId: 'talent-2', suspended: false, entries: [], rules: [] }, request, NOW),
  ];
  assert.deepEqual(results.map((r) => r.available), [false, true]);
  assert.equal(results.every((r) => r.available), false, 'not every selected talent is free');
});

test('a suspended talent is unavailable', () => {
  const r = checkAvailability(data([], [], true), { attendance: slot('2031-06-02', '10:00', '11:00'), ...noBuffers }, NOW);
  assert.deepEqual(r.reasons, [{ kind: 'suspended' }]);
});

const mondayMornings: ScheduleRuleLike = {
  id: 'r1',
  talentId: T,
  weekdays: [1],
  startTime: '09:00',
  endTime: '13:00',
  validFrom: '2031-01-01',
  validUntil: '2031-12-31',
  status: 'active',
  category: 'unavailable',
};

test('recurring rules block their weekday and hours only', () => {
  // 2 June 2031 is a Monday
  assert.equal(checkAvailability(data([], [mondayMornings]), { attendance: slot('2031-06-02', '12:00', '14:00'), ...noBuffers }, NOW).available, false);
  assert.equal(checkAvailability(data([], [mondayMornings]), { attendance: slot('2031-06-02', '13:00', '14:00'), ...noBuffers }, NOW).available, true);
  assert.equal(checkAvailability(data([], [mondayMornings]), { attendance: slot('2031-06-03', '10:00', '11:00'), ...noBuffers }, NOW).available, true);
  // Outside its dates
  assert.equal(checkAvailability(data([], [mondayMornings]), { attendance: slot('2032-01-05', '10:00', '11:00'), ...noBuffers }, NOW).available, true);
  // Ended rules don't count
  assert.equal(
    checkAvailability(data([], [{ ...mondayMornings, status: 'ended' }]), { attendance: slot('2031-06-02', '10:00', '11:00'), ...noBuffers }, NOW).available,
    true
  );
});

test('a rule keeps London wall-clock hours across the clock change', () => {
  // Mondays 09:00–13:00 London: 08:00 UTC in summer, 09:00 UTC in winter
  const summer = expandRule(mondayMornings, londonDayRange('2031-10-20', '2031-10-20'));
  const winter = expandRule(mondayMornings, londonDayRange('2031-10-27', '2031-10-27'));
  assert.equal(summer[0].start.toISOString(), '2031-10-20T08:00:00.000Z');
  assert.equal(winter[0].start.toISOString(), '2031-10-27T09:00:00.000Z');
});

test('an all-day rule covers the whole London day', () => {
  const sundays: ScheduleRuleLike = { ...mondayMornings, weekdays: [0], startTime: null, endTime: null };
  const [block] = expandRule(sundays, londonDayRange('2031-06-01', '2031-06-01'));
  assert.equal(block.start.toISOString(), '2031-05-31T23:00:00.000Z');
  assert.equal(block.end.toISOString(), '2031-06-01T23:00:00.000Z');
});

test('customers see only available or unavailable, never why', () => {
  const holiday = entry({ start: at('2031-06-02', '00:00'), end: at('2031-06-03', '00:00'), category: 'holiday' });
  const result = checkAvailability(data([holiday]), { attendance: slot('2031-06-02', '10:00', '11:00'), ...noBuffers }, NOW);
  assert.deepEqual(toPublicAvailability(result), { talentId: T, status: 'unavailable' });
  assert.equal(JSON.stringify(toPublicAvailability(result)).includes('holiday'), false);
});

test('roster days take the most significant state', () => {
  const day = londonDayRange('2031-06-02', '2031-06-02');
  const s = (entries: ScheduleEntryLike[], rules: ScheduleRuleLike[] = [], suspended = false) => periodState(data(entries, rules, suspended), day, NOW).state;
  assert.equal(s([]), 'available');
  assert.equal(s([entry({ start: at('2031-06-02', '10:00'), end: at('2031-06-02', '11:00') })]), 'booked');
  assert.equal(s([entry({ start: at('2031-06-02', '10:00'), end: at('2031-06-02', '11:00'), status: 'provisional' })]), 'provisional');
  assert.equal(s([entry({ start: day.start, end: day.end, category: 'holiday' })]), 'away');
  assert.equal(s([entry({ start: day.start, end: day.end, category: 'holiday', status: 'pending_approval' })]), 'provisional');
  assert.equal(s([entry({ start: day.start, end: day.end, category: 'admin_block' })]), 'admin');
  assert.equal(s([], [], true), 'admin');
  assert.equal(s([], [mondayMornings]), 'away');
  assert.equal(
    s([entry({ start: day.start, end: day.end, category: 'holiday' }), entry({ start: at('2031-06-02', '10:00'), end: at('2031-06-02', '11:00') })]),
    'booked'
  );
});
