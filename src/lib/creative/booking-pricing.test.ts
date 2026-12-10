import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonBookable, amountDueNow, effectiveDepositBp, newBookingReference, priceBooking } from './booking-pricing.ts';

test('the deposit setting: the day, else the package, else the platform', () => {
  assert.equal(effectiveDepositBp(3000, 4000, 5000), 3000);
  assert.equal(effectiveDepositBp(null, 4000, 5000), 4000);
  assert.equal(effectiveDepositBp(undefined, null, 5000), 5000);
  assert.equal(effectiveDepositBp(0, 4000, 5000), 0); // a day with no deposit
  assert.equal(effectiveDepositBp(12000, null, 5000), 10000);
});

test('a 50% deposit on a package and add-ons, without VAT', () => {
  const p = priceBooking({ lines: [{ unitPence: 39900, quantity: 1 }, { unitPence: 2000, quantity: 3 }], depositBp: 5000, vatRated: false, vatRateBp: 2000 });
  assert.equal(p.subtotalPence, 45900);
  assert.equal(p.vatPence, 0);
  assert.equal(p.totalPence, 45900);
  assert.equal(p.depositPence, 22950);
  assert.equal(p.balancePence, 22950);
  assert.equal(p.depositAllowed, true);
});

test('deposits round to the penny, and the balance makes up the rest', () => {
  const p = priceBooking({ lines: [{ unitPence: 29999, quantity: 1 }], depositBp: 3333, vatRated: false, vatRateBp: 2000 });
  assert.equal(p.depositPence, 9999);
  assert.equal(p.depositPence + p.balancePence, p.totalPence);
});

test('VAT only when VAT-rated (and then on the subtotal)', () => {
  const p = priceBooking({ lines: [{ unitPence: 10000, quantity: 1 }], depositBp: 5000, vatRated: true, vatRateBp: 2000 });
  assert.equal(p.vatPence, 2000);
  assert.equal(p.totalPence, 12000);
  assert.equal(p.depositPence, 6000);
});

test('no deposit option at 0% or 100%', () => {
  assert.equal(priceBooking({ lines: [{ unitPence: 10000, quantity: 1 }], depositBp: 0, vatRated: false, vatRateBp: 0 }).depositAllowed, false);
  assert.equal(priceBooking({ lines: [{ unitPence: 10000, quantity: 1 }], depositBp: 10000, vatRated: false, vatRateBp: 0 }).depositAllowed, false);
});

test('bad lines are refused', () => {
  assert.throws(() => priceBooking({ lines: [{ unitPence: 10.5, quantity: 1 }], depositBp: 5000, vatRated: false, vatRateBp: 0 }));
  assert.throws(() => priceBooking({ lines: [{ unitPence: 100, quantity: 0 }], depositBp: 5000, vatRated: false, vatRateBp: 0 }));
});

test('amount due now takes off what is already paid', () => {
  const price = { totalPence: 40000, depositPence: 20000 };
  assert.equal(amountDueNow('deposit', price, 0), 20000);
  assert.equal(amountDueNow('full', price, 0), 40000);
  assert.equal(amountDueNow('full', price, 20000), 20000);
  assert.equal(amountDueNow('deposit', price, 20000), 0);
});

test('booking references use no look-alike characters', () => {
  const ref = newBookingReference((n) => Uint8Array.from({ length: n }, (_, i) => i * 37));
  assert.match(ref, /^VTC-[A-HJKMNP-Z2-9]{6}$/);
});

test('add-ons sold online: confirmed costs, no extra time, no approval, matching package and method', () => {
  const base = {
    status: 'active', pricing: 'per_unit', pricePence: 2000, supplierCostPence: 800, costConfirmed: true,
    extraMinutes: 0, needsApproval: false, packageIds: [] as string[], methods: ['in_person', 'remote'],
  };
  const ctx = { packageId: 'p1', packageAddonIds: [] as string[], addonId: 'a1', method: 'remote' };
  assert.equal(addonBookable(base, ctx), true);
  assert.equal(addonBookable({ ...base, costConfirmed: false }, ctx), false);
  assert.equal(addonBookable({ ...base, supplierCostPence: null, costConfirmed: false }, ctx), true);
  assert.equal(addonBookable({ ...base, extraMinutes: 15 }, ctx), false);
  assert.equal(addonBookable({ ...base, needsApproval: true }, ctx), false);
  assert.equal(addonBookable({ ...base, pricing: 'quote', pricePence: null }, ctx), false);
  assert.equal(addonBookable({ ...base, pricing: 'from' }, ctx), false);
  assert.equal(addonBookable({ ...base, status: 'hidden' }, ctx), false);
  assert.equal(addonBookable({ ...base, methods: ['in_person'] }, ctx), false);
  assert.equal(addonBookable({ ...base, packageIds: ['p2'] }, ctx), false);
  assert.equal(addonBookable(base, { ...ctx, packageAddonIds: ['a2'] }), false);
  assert.equal(addonBookable(base, { ...ctx, packageAddonIds: ['a1'] }), true);
});
