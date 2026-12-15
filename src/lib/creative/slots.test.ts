import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SlotPlanError, planSlots } from './slots.ts';

const hhmm = (d: Date) => d.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });

test('a half day of 45-minute sessions with setup, changeovers and pack-down', () => {
  const { slots } = planSlots({
    date: '2033-01-12', start: '09:00', end: '13:00',
    setupMinutes: 30, sessionMinutes: 45, changeoverMinutes: 15, packDownMinutes: 30,
  });
  assert.deepEqual(slots.map((s) => `${hhmm(s.startsAt)}-${hhmm(s.endsAt)}`), ['09:30-10:15', '10:30-11:15', '11:30-12:15']);
});

test('sessions skip a break', () => {
  const { slots } = planSlots({
    date: '2033-01-12', start: '09:00', end: '13:00',
    setupMinutes: 0, sessionMinutes: 60, changeoverMinutes: 0, packDownMinutes: 0,
    breaks: [{ start: '10:30', minutes: 30 }],
  });
  assert.deepEqual(
    slots.map((s) => `${s.kind} ${hhmm(s.startsAt)}-${hhmm(s.endsAt)}`),
    ['session 09:00-10:00', 'break 10:30-11:00', 'session 11:00-12:00', 'session 12:00-13:00']
  );
});

test('across the spring clock change, sessions keep their real length', () => {
  const { slots, dayStart, dayEnd } = planSlots({
    date: '2033-03-27', start: '00:00', end: '04:00',
    setupMinutes: 0, sessionMinutes: 60, changeoverMinutes: 0, packDownMinutes: 0,
  });
  assert.equal((dayEnd.getTime() - dayStart.getTime()) / 3_600_000, 3);
  assert.equal(slots.length, 3);
  for (const s of slots) assert.equal(s.endsAt.getTime() - s.startsAt.getTime(), 3_600_000);
});

test('bad plans are refused with a message', () => {
  const base = { date: '2033-01-12', start: '09:00', end: '10:00', setupMinutes: 0, sessionMinutes: 45, changeoverMinutes: 0, packDownMinutes: 0 };
  assert.throws(() => planSlots({ ...base, end: '08:00' }), SlotPlanError);
  assert.throws(() => planSlots({ ...base, sessionMinutes: 90 }), /No sessions fit/);
  assert.throws(() => planSlots({ ...base, breaks: [{ start: '09:50', minutes: 30 }] }), /inside the day/);
});
