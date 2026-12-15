import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentRequestSchema, quoteMargin, quoteTotals, quoteVersionSchema } from './quotes.ts';

test('quote totals: lines, discount, reservation payment and balance', () => {
  const t = quoteTotals(
    [
      { description: 'Half-day production', quantity: 1, unit_pence: 150_000 },
      { description: 'Extra edited images', quantity: 10, unit_pence: 1_500 },
    ],
    5_000,
    3_000
  );
  assert.deepEqual(t, { subtotalPence: 165_000, discountPence: 5_000, totalPence: 160_000, depositPence: 48_000, balancePence: 112_000 });
  // Rounds to the nearest penny, like online bookings
  assert.equal(quoteTotals([{ description: 'x', quantity: 1, unit_pence: 333 }], 0, 3_333).depositPence, 111);
  assert.equal(quoteTotals([{ description: 'x', quantity: 1, unit_pence: 10_000 }], 0, 10_000).balancePence, 0);
});

test('quote margin is staff arithmetic: total less internal costs', () => {
  assert.deepEqual(quoteMargin(160_000, [{ description: 'Photographer', amount_pence: 50_000 }, { description: 'Studio', amount_pence: 30_000 }]), {
    costsPence: 80_000,
    contributionPence: 80_000,
    marginBp: 5_000,
  });
  assert.equal(quoteMargin(0, []).marginBp, null);
});

const version = (over: Record<string, unknown> = {}) => ({
  title: 'Spring lookbook',
  date: '2031-04-10',
  start_time: '09:00',
  end_time: '15:00',
  location_id: null,
  method: 'in_person',
  model_talent_ids: [],
  lines: [{ description: 'Production', quantity: 1, unit_pence: 100_000 }],
  internal_costs: [],
  discount_pence: 0,
  deposit_bp: 3_000,
  expires_date: '2031-03-01',
  terms: 'These are the quotation terms, long enough to pass the minimum length check.',
  ...over,
});

test('a quote needs a line, a positive total and each model once', () => {
  assert.ok(quoteVersionSchema.safeParse(version()).success);
  assert.ok(!quoteVersionSchema.safeParse(version({ lines: [] })).success);
  assert.ok(!quoteVersionSchema.safeParse(version({ discount_pence: 100_000 })).success);
  const id = '6f1c1c2e-8a4e-4c43-9b51-5b8f8f8f8f8f';
  assert.ok(!quoteVersionSchema.safeParse(version({ model_talent_ids: [id, id] })).success);
});

test('extra payment requests need a reason and at least £1', () => {
  assert.ok(paymentRequestSchema.safeParse({ reason: 'Return postage for your garments', amount_pence: 1_200 }).success);
  assert.ok(!paymentRequestSchema.safeParse({ reason: 'x', amount_pence: 1_200 }).success);
  assert.ok(!paymentRequestSchema.safeParse({ reason: 'Postage', amount_pence: 50 }).success);
});
