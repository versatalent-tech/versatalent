import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  bookingOpens,
  canBookNow,
  creditExpiry,
  creditReturned,
  creditSummary,
  partnerPrice,
  periodSchedule,
  periodState,
  planSchema,
  reminderMailto,
} from './partnerships.ts';

test('months add up to the end of shorter months', () => {
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2027-11-15', 3), '2028-02-15');
  assert.equal(addMonths('2027-03-01', 6), '2027-09-01');
});

test('periods are paid in advance, one per month, quarter or season', () => {
  assert.deepEqual(periodSchedule('2027-01-15', 'quarterly', 4), [
    { number: 1, startsOn: '2027-01-15', endsOn: '2027-04-14', dueOn: '2027-01-15' },
    { number: 2, startsOn: '2027-04-15', endsOn: '2027-07-14', dueOn: '2027-04-15' },
    { number: 3, startsOn: '2027-07-15', endsOn: '2027-10-14', dueOn: '2027-07-15' },
    { number: 4, startsOn: '2027-10-15', endsOn: '2028-01-14', dueOn: '2027-10-15' },
  ]);
  assert.equal(periodSchedule('2027-01-31', 'monthly', 2)[1].startsOn, '2027-02-28');
  // A renewal continues the numbering
  assert.equal(periodSchedule('2028-01-15', 'quarterly', 1, 5)[0].number, 5);
  // A bundle: one payment, no end
  assert.deepEqual(periodSchedule('2027-01-15', 'bundle', 3), [{ number: 1, startsOn: '2027-01-15', endsOn: null, dueOn: '2027-01-15' }]);
});

test('credits last from when they are granted, or the period start if later', () => {
  assert.equal(creditExpiry('2027-01-20', '2027-01-15', 6), '2027-07-20');
  // Paid early: counted from the start of the period
  assert.equal(creditExpiry('2027-04-01', '2027-04-15', 6), '2027-10-15');
});

test('a cancelled booking gets its credit back with enough notice, or when we cancel', () => {
  const session = new Date('2027-03-10T10:00:00Z');
  assert.equal(creditReturned({ sessionStartsAt: session, cancelledAt: new Date('2027-02-24T10:00:00Z'), noticeDays: 14, byUs: false }), true);
  assert.equal(creditReturned({ sessionStartsAt: session, cancelledAt: new Date('2027-02-24T10:00:01Z'), noticeDays: 14, byUs: false }), false);
  assert.equal(creditReturned({ sessionStartsAt: session, cancelledAt: new Date('2027-03-09T10:00:00Z'), noticeDays: 14, byUs: true }), true);
});

test('partners can book before a day opens to everyone', () => {
  const publicFrom = new Date('2027-03-10T09:00:00Z');
  assert.equal(bookingOpens(publicFrom, 7)!.toISOString(), '2027-03-03T09:00:00.000Z');
  assert.equal(bookingOpens(publicFrom, null), publicFrom);
  assert.equal(bookingOpens(null, 7), null);
  const now = new Date('2027-03-05T00:00:00Z');
  assert.equal(canBookNow(publicFrom, 7, now), true);
  assert.equal(canBookNow(publicFrom, null, now), false);
  assert.equal(canBookNow(publicFrom, 3, now), false);
  assert.equal(canBookNow(null, null, now), true);
});

test('period states on a day', () => {
  assert.equal(periodState({ status: 'paid', dueOn: '2027-01-01' }, '2027-02-01'), 'paid');
  assert.equal(periodState({ status: 'scheduled', dueOn: '2027-03-01' }, '2027-02-01'), 'scheduled');
  assert.equal(periodState({ status: 'scheduled', dueOn: '2027-02-08' }, '2027-02-01'), 'due_soon');
  assert.equal(periodState({ status: 'requested', dueOn: '2027-02-08' }, '2027-02-01'), 'requested');
  assert.equal(periodState({ status: 'requested', dueOn: '2027-01-31' }, '2027-02-01'), 'overdue');
  assert.equal(periodState({ status: 'scheduled', dueOn: '2027-02-01' }, '2027-02-01'), 'due_soon');
});

test('the credit balance leaves out expired credits', () => {
  const now = new Date('2027-05-01T12:00:00Z');
  const s = creditSummary(
    [
      { status: 'available', expiresAt: '2027-07-15T00:00:00Z' },
      { status: 'available', expiresAt: '2027-06-01T00:00:00Z' },
      { status: 'available', expiresAt: '2027-04-30T00:00:00Z' },
      { status: 'held', expiresAt: '2027-07-15T00:00:00Z' },
      { status: 'used', expiresAt: '2027-07-15T00:00:00Z' },
      { status: 'expired', expiresAt: '2027-03-01T00:00:00Z' },
    ],
    now
  );
  assert.deepEqual(s, { available: 2, held: 1, used: 1, expired: 2, nextExpiry: '2027-06-01T00:00:00Z' });
});

test('partner prices and plan checks', () => {
  assert.equal(partnerPrice(69500, 1000), 62550);
  assert.equal(partnerPrice(29900, 0), 29900);
  const base = {
    name: 'Seasonal Brand Partnership',
    status: 'active',
    frequency: 'quarterly',
    price_pence: 69500,
    credits_per_period: 1,
    package_ids: ['7d0c1a3e-1c55-4b8e-9a2f-6b1f3f3f3f3f'],
    commitment_periods: 4,
    cancellation_terms: 'Give 14 days notice to move or cancel a session and keep the credit.',
    cancellation_notice_days: 14,
    credit_expiry_months: 6,
    early_booking_days: 7,
    repeat_discount_bp: 1000,
  };
  assert.equal(planSchema.safeParse(base).success, true);
  assert.equal(planSchema.safeParse({ ...base, frequency: 'bundle' }).success, false);
  assert.equal(planSchema.safeParse({ ...base, frequency: 'bundle', commitment_periods: 1 }).success, true);
  assert.equal(planSchema.safeParse({ ...base, package_ids: [] }).success, false);
});

test('the reminder email', () => {
  const url = reminderMailto({ email: 'a@example.com', name: 'Ana Lima', planName: 'Seasonal Brand Partnership', periodNumber: 2, amountPence: 69500, dueOn: '2027-04-15', accountUrl: 'https://example.com/creative/account' });
  const body = decodeURIComponent(url.split('&body=')[1]);
  assert.match(body, /^Hi Ana,/);
  assert.match(body, /Payment 2 of your Seasonal Brand Partnership partnership, £695\.00, is due on 15 April 2027/);
});
