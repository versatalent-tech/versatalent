import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayModelPay, marginOf, stageTotals, swapNeedsConsent } from './running.ts';

const SPEC_MODEL = { hourlyPence: 3500, commissionBp: 3500, usagePolicy: 'uncommissioned' as const, usagePence: 2500, directEngagement: false, paidMinutes: null, confirmedNetPence: null };

test('spec example: £35/h, 35% commission, 8 paid hours, £25 usage per designer for four designers = £282', () => {
  const pay = dayModelPay(SPEC_MODEL, 480, 4);
  assert.equal(pay.grossPence, 28000);
  assert.equal(pay.commissionPence, 9800);
  assert.equal(pay.usagePence, 10000);
  assert.equal(pay.netPence, 28200);
});

test('direct engagement means no commission; a negotiated usage is one agreed amount; paid minutes override the day', () => {
  assert.equal(dayModelPay({ ...SPEC_MODEL, directEngagement: true }, 480, 4).netPence, 38000);
  assert.equal(dayModelPay({ ...SPEC_MODEL, usagePolicy: 'negotiated', usagePence: 15000 }, 480, 4).netPence, 18200 + 15000);
  const commissioned = dayModelPay({ ...SPEC_MODEL, usagePolicy: 'commissioned' }, 480, 4);
  assert.equal(commissioned.usageCommissionPence, 3500);
  assert.equal(commissioned.netPence, 18200 + 6500);
  assert.equal(dayModelPay({ ...SPEC_MODEL, paidMinutes: 240 }, 480, 0).grossPence, 14000);
});

test('committed counts confirmed or worked-out model pay; actual counts only what is confirmed', () => {
  const t = stageTotals(
    [
      { stage: 'estimated', amountPence: 5_000 },
      { stage: 'committed', amountPence: 30_000 },
      { stage: 'actual', amountPence: 20_000 },
    ],
    [
      { confirmedNetPence: 28_200, workedOutNetPence: 28_000 },
      { confirmedNetPence: null, workedOutNetPence: 18_200 },
    ]
  );
  assert.deepEqual(t.committed, { linesPence: 50_000, modelPence: 46_400, totalPence: 96_400 });
  assert.deepEqual(t.actual, { linesPence: 20_000, modelPence: 28_200, totalPence: 48_200 });
  assert.equal(marginOf(25_000, 100_000), 2500);
  assert.equal(marginOf(5, 0), null);
});

test('only a model chosen by name needs the customer’s approval to swap', () => {
  assert.equal(swapNeedsConsent('chosen'), true);
  assert.equal(swapNeedsConsent('fixed'), false);
  assert.equal(swapNeedsConsent('preferences'), false);
});
