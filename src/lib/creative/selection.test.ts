import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowance, customerCanChoose, customerCanReopen, extraReason, priceExtras, type PhotoPack } from './selection.ts';

// The launch add-ons
const PACKS: PhotoPack[] = [
  { addonId: 'a1', name: 'One additional edited photograph', photos: 1, pence: 2000 },
  { addonId: 'a5', name: 'Five additional photographs', photos: 5, pence: 8500 },
  { addonId: 'a10', name: 'Ten additional photographs', photos: 10, pence: 16000 },
  { addonId: 'a15', name: 'Fifteen additional photographs', photos: 15, pence: 22500 },
  { addonId: 'a20', name: 'Twenty additional photographs', photos: 20, pence: 28000 },
  { addonId: 'a30', name: 'Thirty additional photographs', photos: 30, pence: 40000 },
];

test('extra photographs cost the cheapest mix (Spec A test 23)', () => {
  assert.deepEqual(priceExtras(7, PACKS), {
    photos: 7,
    pence: 12500,
    lines: [
      { addonId: 'a5', name: 'Five additional photographs', quantity: 1, pence: 8500 },
      { addonId: 'a1', name: 'One additional edited photograph', quantity: 2, pence: 4000 },
    ],
  });
  assert.equal(priceExtras(4, PACKS)!.pence, 8000);
  assert.equal(priceExtras(1, PACKS)!.pence, 2000);
  assert.equal(priceExtras(5, PACKS)!.pence, 8500);
  // 9 photographs: the 10-pack (£160) is cheaper than 5 + 4 × 1 (£165), and covers one more
  assert.deepEqual([priceExtras(9, PACKS)!.photos, priceExtras(9, PACKS)!.pence], [10, 16000]);
  assert.deepEqual([priceExtras(30, PACKS)!.photos, priceExtras(30, PACKS)!.pence], [30, 40000]);
  assert.equal(priceExtras(31, PACKS)!.pence, 42000);
});

test('no extra, no packs', () => {
  assert.deepEqual(priceExtras(0, PACKS), { photos: 0, pence: 0, lines: [] });
  assert.equal(priceExtras(3, []), null);
  assert.equal(priceExtras(3, [{ addonId: 'x', name: 'x', photos: 0, pence: 100 }]), null);
});

test('reasons read naturally', () => {
  assert.equal(extraReason(1), '1 additional edited photograph');
  assert.equal(extraReason(3), '3 additional edited photographs');
});

test('the allowance: what staff set replaces the booking’s, paid extras are added', () => {
  assert.deepEqual(allowance({ fromBooking: 10, override: null, paidExtras: 0 }), { included: 10, paidExtras: 0, total: 10 });
  assert.deepEqual(allowance({ fromBooking: 10, override: 12, paidExtras: 3 }), { included: 12, paidExtras: 3, total: 15 });
  assert.equal(allowance({ fromBooking: 10, override: 0, paidExtras: 0 }).total, 0);
});

test('when the customer can choose, and take a selection back', () => {
  const now = new Date('2027-01-10T12:00:00Z');
  const open = { status: 'open', dueAt: '2027-01-17T12:00:00Z', submittedAt: null, requestStatus: null, priceToConfirm: false };
  assert.equal(customerCanChoose(open, now), true);
  assert.equal(customerCanChoose({ ...open, dueAt: '2027-01-10T11:59:00Z' }, now), false);
  assert.equal(customerCanChoose({ ...open, status: 'closed' }, now), false);
  const sent = { ...open, submittedAt: '2027-01-11T09:00:00Z' };
  assert.equal(customerCanChoose(sent, now), false);
  assert.equal(customerCanReopen(sent, now), false);
  assert.equal(customerCanReopen({ ...sent, requestStatus: 'open' }, now), true);
  assert.equal(customerCanReopen({ ...sent, requestStatus: 'paid' }, now), false);
  assert.equal(customerCanReopen({ ...sent, priceToConfirm: true }, now), true);
  assert.equal(customerCanReopen({ ...sent, requestStatus: 'open', dueAt: '2027-01-09T00:00:00Z' }, now), false);
});
