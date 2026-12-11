import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, isComplete, londonDate, retentionWarning, usageDecisionSchema, usageRequestSchema } from './licence.ts';

test('a licence runs whole months, ending on the month’s last day when it must', () => {
  assert.equal(addMonths('2026-12-11', 6), '2027-06-11');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonths('2027-08-31', 6), '2028-02-29');
  assert.equal(addMonths('2026-01-15', 12), '2027-01-15');
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
});

test('dates are London dates', () => {
  // 11:30 pm UTC on 31 May is already 1 June in London (summer time)
  assert.equal(londonDate(new Date('2026-05-31T23:30:00Z')), '2026-06-01');
  assert.equal(londonDate(new Date('2026-12-31T23:30:00Z')), '2026-12-31');
});

test('a booking is complete only when everything is done', () => {
  const done = { delivered: true, paymentStatus: 'paid', openPaymentRequests: 0, remote: false, garmentsReturnConfirmed: false };
  assert.equal(isComplete(done), true);
  assert.equal(isComplete({ ...done, paymentStatus: 'partially_refunded' }), true);
  assert.equal(isComplete({ ...done, delivered: false }), false);
  assert.equal(isComplete({ ...done, paymentStatus: 'deposit_paid' }), false);
  assert.equal(isComplete({ ...done, openPaymentRequests: 1 }), false);
  assert.equal(isComplete({ ...done, remote: true }), false);
  assert.equal(isComplete({ ...done, remote: true, garmentsReturnConfirmed: true }), true);
});

test('customers are warned in the 30 days before their files go', () => {
  const now = new Date('2027-11-01T12:00:00Z');
  assert.equal(retentionWarning('2027-11-20T12:00:00Z', false, now), true);
  assert.equal(retentionWarning('2027-12-20T12:00:00Z', false, now), false);
  assert.equal(retentionWarning('2027-10-31T12:00:00Z', false, now), false);
  assert.equal(retentionWarning('2027-11-20T12:00:00Z', true, now), false);
  assert.equal(retentionWarning(null, false, now), false);
});

test('requests and decisions are checked', () => {
  assert.equal(usageRequestSchema.safeParse({ kinds: ['paid_ads'], details: 'Instagram ads for 3 months' }).success, true);
  assert.equal(usageRequestSchema.safeParse({ kinds: [], details: 'x x x' }).success, false);
  assert.equal(usageRequestSchema.safeParse({ kinds: ['billboards'], details: 'x x x' }).success, false);
  assert.equal(usageDecisionSchema.safeParse({ action: 'quote', price_pence: 15000, grant_text: 'Paid social ads in the UK', grant_ends_on: '2027-12-11' }).success, true);
  assert.equal(usageDecisionSchema.safeParse({ action: 'quote', price_pence: 50, grant_text: 'Paid social ads' }).success, false);
  assert.equal(usageDecisionSchema.safeParse({ action: 'decline', staff_note: 'We can’t offer exclusivity here' }).success, true);
});
