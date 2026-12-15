import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bookingsNeeded,
  checkConfirmationRules,
  costProductionDay,
  grossForMinutes,
  minimumPrice,
  modelPay,
  photographyCost,
  type DayCostInputs,
} from './finance.ts';

const PHOTO_8H = { basePence: 30000, includedPhotos: 20, extraPhotoPence: 1000 };
const VIDEO_8H = { basePence: 30000, includedVideos: 6, extraVideoPence: null, landscapeEditPence: 7500 };
const MODEL_8H = { hourlyPence: 3500, paidMinutes: 480, commissionBp: 3500, usagePerCustomerPence: 2500 };

function day(over: Partial<DayCostInputs> = {}): DayCostInputs {
  return {
    bookings: [],
    vatRegistered: false,
    vatRateBp: 2000,
    studioPence: 18000,
    photographer: PHOTO_8H,
    videographer: VIDEO_8H,
    models: [],
    targetMarginBp: 2500,
    warningMarginBp: 2000,
    ...over,
  };
}

test('spec example: four VT Collection customers need 20 extra photos, £500 photography', () => {
  const p = photographyCost(PHOTO_8H, 4 * 10);
  assert.equal(p.extra, 20);
  assert.equal(p.pence, 50000);
});

test('photos within the supplier allowance cost only the base fee', () => {
  assert.deepEqual(photographyCost(PHOTO_8H, 15), { extra: 0, pence: 30000 });
});

test('spec example: model pay £280 gross, £98 commission, £282 with £25 usage from four designers', () => {
  const pay = modelPay(MODEL_8H, 4);
  assert.equal(pay.grossPence, 28000);
  assert.equal(pay.commissionPence, 9800);
  assert.equal(pay.usagePence, 10000);
  assert.equal(pay.netPence, 28200);
});

test('commissioned usage pays commission on the usage payment too', () => {
  const pay = modelPay({ ...MODEL_8H, usagePolicy: 'commissioned' }, 4);
  assert.equal(pay.usageCommissionPence, 3500);
  assert.equal(pay.netPence, 28000 - 9800 + 10000 - 3500);
});

test('negotiated usage uses the agreed amount, whatever the number of customers', () => {
  const pay = modelPay({ ...MODEL_8H, usagePolicy: 'negotiated', negotiatedUsagePence: 4000 }, 9);
  assert.equal(pay.usagePence, 4000);
});

test('direct engagement takes no commission', () => {
  const pay = modelPay({ ...MODEL_8H, directEngagement: true }, 0);
  assert.equal(pay.commissionPence, 0);
  assert.equal(pay.netPence, 28000);
});

test('part hours round to the nearest penny', () => {
  assert.equal(grossForMinutes(3500, 45), 2625);
  assert.equal(grossForMinutes(3333, 10), 556);
});

test('mixed packages: revenue, photos, models and contribution add up; commission is not counted twice', () => {
  const c = costProductionDay(
    day({
      bookings: [
        { chargedPence: 69500, includedPhotos: 10, includedVideos: 2 },
        { chargedPence: 69500, includedPhotos: 10, includedVideos: 2 },
        { chargedPence: 39900, includedPhotos: 5, includedVideos: 1 },
        { chargedPence: 39900, includedPhotos: 5, includedVideos: 1 },
      ],
      models: [MODEL_8H, MODEL_8H],
    })
  );
  assert.equal(c.netRevenuePence, 218800);
  assert.equal(c.requiredPhotos, 30);
  assert.equal(c.photographyPence, 40000);
  assert.equal(c.requiredVideos, 6);
  assert.equal(c.videographyPence, 30000);
  assert.equal(c.netModelPaymentsPence, 56400);
  assert.equal(c.modelCommissionPence, 19600);
  assert.equal(c.totalCostsPence, 40000 + 30000 + 18000 + 56400);
  // Contribution uses net model pay; adding the retained commission again would give 94000
  assert.equal(c.contributionPence, 74400);
  assert.equal(c.marginBp, 3400);
  assert.equal(c.status, 'on_target');
  assert.deepEqual(c.unknownCosts, []);
});

test('extra video edits without a confirmed price are flagged, not guessed', () => {
  const c = costProductionDay(
    day({ bookings: [{ chargedPence: 69500, includedPhotos: 10, includedVideos: 8 }], models: [MODEL_8H] })
  );
  assert.equal(c.videographyPence, 30000);
  assert.equal(c.extraSupplierVideos, 2);
  assert.equal(c.unknownCosts.length, 1);
  assert.match(c.unknownCosts[0], /not confirmed/);
});

test('landscape edits are costed at the supplier rate', () => {
  const c = costProductionDay(day({ bookings: [{ chargedPence: 50000, includedPhotos: 0, includedVideos: 0, landscapeEdits: 2 }] }));
  assert.equal(c.videographyPence, 30000 + 15000);
});

test('VAT comes out of revenue only when registered', () => {
  const b = [{ chargedPence: 12000, includedPhotos: 0, includedVideos: 0 }];
  assert.equal(costProductionDay(day({ bookings: b })).netRevenuePence, 12000);
  const reg = costProductionDay(day({ bookings: b, vatRegistered: true }));
  assert.equal(reg.vatPence, 2000);
  assert.equal(reg.netRevenuePence, 10000);
});

test('refunds reduce net revenue', () => {
  const c = costProductionDay(day({ bookings: [{ chargedPence: 69500, refundedPence: 34750, includedPhotos: 0, includedVideos: 0 }] }));
  assert.equal(c.netRevenuePence, 34750);
  assert.throws(() => costProductionDay(day({ bookings: [{ chargedPence: 100, refundedPence: 200, includedPhotos: 0, includedVideos: 0 }] })));
});

test('fees and contingency are costs', () => {
  const c = costProductionDay(
    day({
      bookings: [{ chargedPence: 100000, includedPhotos: 0, includedVideos: 0 }],
      photographer: null,
      videographer: null,
      studioPence: 10000,
      paymentFeeBp: 250,
      contingencyBp: 1000,
    })
  );
  assert.equal(c.paymentFeesPence, 2500);
  assert.equal(c.contingencyPence, 1250);
  assert.equal(c.totalCostsPence, 13750);
});

test('margin warnings: below warning, below target, on target, no revenue', () => {
  const at = (charged: number) =>
    costProductionDay(day({ bookings: [{ chargedPence: charged, includedPhotos: 0, includedVideos: 0 }], photographer: null, videographer: null, studioPence: 8000 })).status;
  assert.equal(at(9500), 'below_warning'); // 15.8%
  assert.equal(at(10000), 'below_target'); // exactly 20% is not below the warning line
  assert.equal(at(10500), 'below_target'); // 23.8%
  assert.equal(at(12000), 'on_target'); // 33.3%
  assert.equal(costProductionDay(day({ photographer: null, videographer: null })).status, 'no_revenue');
});

test('break-even and minimum price', () => {
  // £600 fixed, £399 per booking, £100 variable: 3 bookings give 24.8%, so 4 are needed for 25%
  assert.equal(bookingsNeeded({ fixedCostPence: 60000, netPricePence: 39900, variableCostPence: 10000, marginBp: 2500 }), 4);
  assert.equal(bookingsNeeded({ fixedCostPence: 60000, netPricePence: 10000, variableCostPence: 10000, marginBp: 0 }), null);
  const p = minimumPrice({ fixedCostPence: 60000, variableCostPence: 10000, bookings: 3, marginBp: 2500 })!;
  assert.equal(p, 40000);
  assert.equal(bookingsNeeded({ fixedCostPence: 60000, netPricePence: p, variableCostPence: 10000, marginBp: 2500 }), 3);
});

test('confirmation needs every rule, not just the number of bookings', () => {
  const rules = { minBookings: 3, minRevenuePence: 100000, minMarginBp: 2000 };
  assert.deepEqual(checkConfirmationRules(rules, { paidBookings: 3, netRevenuePence: 120000, marginBp: 2500, unknownCosts: [] }), {
    met: true,
    missing: [],
  });
  const short = checkConfirmationRules(rules, { paidBookings: 3, netRevenuePence: 90000, marginBp: 1500, unknownCosts: ['x'] });
  assert.equal(short.met, false);
  assert.equal(short.missing.length, 3);
  assert.equal(checkConfirmationRules(rules, { paidBookings: 1, netRevenuePence: 200000, marginBp: 5000, unknownCosts: [] }).met, false);
});
