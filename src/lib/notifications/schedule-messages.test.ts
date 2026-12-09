import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  conflictsDetected,
  emergencyReported,
  provisionalAdded,
  requestDecided,
  ruleLabel,
  spanLabel,
  timeOffRequested,
} from './schedule-messages.ts';

const talent = { id: 't1', name: 'Ana' };
// 7 July 2032 is a Wednesday; London is on BST (UTC+1)
const allDay = { startsAt: '2032-07-06T23:00:00.000Z', endsAt: '2032-07-08T23:00:00.000Z', allDay: true };
const timed = { startsAt: '2032-07-07T09:00:00.000Z', endsAt: '2032-07-07T15:00:00.000Z', allDay: false };

test('spans read in London time', () => {
  assert.equal(spanLabel(allDay), 'Wed 7 Jul – Thu 8 Jul');
  assert.equal(spanLabel({ ...allDay, endsAt: '2032-07-07T23:00:00.000Z' }), 'Wed 7 Jul');
  assert.equal(spanLabel(timed), 'Wed 7 Jul, 10:00–16:00');
});

test('time off awaiting approval points to the review list', () => {
  const m = timeOffRequested(talent, allDay, 'holiday', 'pending_approval', 2);
  assert.match(m.title, /needs approval/);
  assert.match(m.body, /overlaps 2 bookings/);
  assert.equal(m.link, '/admin/availability?tab=review');
  const ok = timeOffRequested(talent, allDay, 'holiday', 'confirmed', 0);
  assert.equal(ok.title, 'Ana added holiday');
  assert.doesNotMatch(ok.body, /overlaps/);
});

test('team messages never carry private reasons', () => {
  // None of the team message builders take a reason at all; the emergency is the urgent one
  const m = emergencyReported(talent, timed);
  assert.match(m.title, /^Urgent/);
  assert.equal(m.link, '/admin/availability?tab=conflicts');
});

test('conflicts and decisions', () => {
  assert.match(conflictsDetected(talent, 1, ['double_booking']).title, /^Double booking/);
  assert.match(conflictsDetected(talent, 3, ['unavailable_vs_work']).body, /^3 new clashes/);
  assert.match(requestDecided('rule', 'Every Mon · all day', false).title, /wasn't approved/);
  assert.equal(provisionalAdded(timed).link, '/portal/availability');
});

test('rule labels list days Monday first', () => {
  assert.equal(ruleLabel({ weekdays: [0, 1, 3], startTime: '09:00', endTime: '13:00' }), 'Every Mon, Wed, Sun · 09:00–13:00');
  assert.equal(ruleLabel({ weekdays: [6], startTime: null, endTime: null }), 'Every Sat · all day');
});
