import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicDayState, type PublicDayFacts } from './public-status.ts';

const now = new Date('2031-05-01T12:00:00Z');
const day = (over: Partial<PublicDayFacts> = {}): PublicDayFacts => ({
  status: 'open',
  startsAt: '2031-06-01T09:00:00Z',
  bookingDeadline: null,
  totalSessions: 6,
  openSessions: 6,
  bookingOn: true,
  ...over,
});

test('an open day takes reservations, conditionally', () => {
  const s = publicDayState(day(), now);
  assert.equal(s.label, 'Accepting reservations');
  assert.equal(s.bookable, true);
  assert.equal(s.conditional, true);
});

test('with online booking off an open day is awaiting confirmation, not bookable', () => {
  const s = publicDayState(day({ bookingOn: false }), now);
  assert.equal(s.label, 'Awaiting confirmation');
  assert.equal(s.bookable, false);
});

test('a confirmed day is no longer conditional', () => {
  const s = publicDayState(day({ status: 'confirmed' }), now);
  assert.equal(s.label, 'Confirmed');
  assert.equal(s.conditional, false);
  assert.equal(s.bookable, true);
});

test('limited only when few sessions are really left', () => {
  assert.equal(publicDayState(day({ openSessions: 2 }), now).label, 'Limited availability');
  assert.equal(publicDayState(day({ openSessions: 3 }), now).label, 'Accepting reservations');
  // A two-session day with both open isn't "limited"
  assert.equal(publicDayState(day({ totalSessions: 2, openSessions: 2 }), now).label, 'Accepting reservations');
});

test('no sessions left is fully booked', () => {
  const s = publicDayState(day({ openSessions: 0 }), now);
  assert.equal(s.label, 'Fully booked');
  assert.equal(s.bookable, false);
});

test('after the booking deadline, or once the day starts, booking is closed', () => {
  assert.equal(publicDayState(day({ bookingDeadline: '2031-04-30T23:00:00Z' }), now).label, 'Booking closed');
  assert.equal(publicDayState(day({ startsAt: '2031-05-01T09:00:00Z' }), now).label, 'Booking closed');
  assert.equal(publicDayState(day({ status: 'closed' }), now).label, 'Booking closed');
});

test('postponed and cancelled say so', () => {
  assert.equal(publicDayState(day({ status: 'postponed' }), now).label, 'Postponed');
  assert.equal(publicDayState(day({ status: 'cancelled' }), now).label, 'Cancelled');
});
