import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creativeAttentionItems } from './dashboard.ts';

const none = { payOwed: { count: 0, pence: 0 }, unconfirmedDays: 0, customerOwed: { count: 0, pence: 0, overdue: 0 }, refundsDue: { count: 0, pence: 0 } };

test('nothing owed: no Creative items', () => {
  assert.deepEqual(creativeAttentionItems(none), []);
});

test('each kind of Creative money becomes an item, refunds first', () => {
  const items = creativeAttentionItems({
    payOwed: { count: 2, pence: 33000 },
    unconfirmedDays: 1,
    customerOwed: { count: 3, pence: 45000, overdue: 1 },
    refundsDue: { count: 1, pence: 5000 },
  });
  assert.deepEqual(items.map((i) => [i.key, i.severity]), [
    ['creative-refunds-due', 'high'],
    ['creative-customer-owed', 'high'],
    ['creative-pay-owed', 'medium'],
    ['creative-pay-unconfirmed', 'low'],
  ]);
  assert.equal(items[0].label, '1 Creative refund to make');
  assert.match(items[0].detail, /£50\.00/);
  assert.equal(items[1].label, '£450.00 owed by Creative customers');
  assert.match(items[1].detail, /1 payment overdue of 3/);
  assert.equal(items[2].label, '2 Creative days not paid to the model yet');
  assert.match(items[2].detail, /£330\.00/);
  assert.equal(items[2].href, '/admin/bookings/payouts');
  assert.equal(items[3].label, '1 finished Creative day with model pay to confirm');
});

test('customer balances not yet overdue are medium', () => {
  const [item] = creativeAttentionItems({ ...none, customerOwed: { count: 2, pence: 1000, overdue: 0 } });
  assert.equal(item.severity, 'medium');
  assert.match(item.detail, /2 balances or payment requests, none overdue yet/);
});
