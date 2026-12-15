/**
 * VersaTalent Creative costing: the spec's formulas (§16), in whole pence.
 *
 * - Photography: required = included + authorised extras over all bookings;
 *   extras over the supplier's allowance = max(0, required − allowance);
 *   cost = base fee + extras × the supplier's extra-edit rate. Each photo is
 *   counted once.
 * - Model pay: gross = hourly rate × paid time; commission = gross × rate;
 *   net = gross − commission + usage payment due to the model (after
 *   commission when the usage payment is commissioned).
 * - Contribution = net revenue (excl. VAT, less refunds) − net production
 *   costs. Net model payments are the cost, so retained commission is never
 *   added back on top (it is already the difference). Commission is reported
 *   separately for information only.
 *
 * Contribution is not profit: overheads and corporation tax aren't in it.
 * A cost that isn't confirmed yet (e.g. extra video edits) is reported in
 * `unknownCosts` instead of being guessed.
 *
 * Pure module: imports only the money helpers, so unit tests run directly.
 */

import { applyPercent, marginBasisPoints, vatFromGross, type BasisPoints, type Pence } from '../money/pence.ts';

export interface BookingLine {
  /** What the customer pays for this booking, after discounts (VAT-inclusive if VAT applies) */
  chargedPence: Pence;
  refundedPence?: Pence;
  /** Edited photos included in the package, and extra ones paid for and authorised */
  includedPhotos: number;
  extraPhotos?: number;
  includedVideos: number;
  extraVideos?: number;
  /** Landscape campaign edits sold */
  landscapeEdits?: number;
  /** Add-on share of chargedPence, for reporting */
  addonPence?: Pence;
  discountPence?: Pence;
}

export interface PhotographerTerms {
  basePence: Pence;
  includedPhotos: number;
  extraPhotoPence: Pence;
}

export interface VideographerTerms {
  basePence: Pence;
  includedVideos: number;
  /** null while the supplier hasn't confirmed a price */
  extraVideoPence: Pence | null;
  landscapeEditPence: Pence | null;
}

export type UsagePolicy = 'commissioned' | 'uncommissioned' | 'negotiated';

export interface ModelTerms {
  hourlyPence: Pence;
  /** Paid attendance, in minutes */
  paidMinutes: number;
  commissionBp: BasisPoints;
  /** Direct engagement: no agency commission at all */
  directEngagement?: boolean;
  /** Usage payment per participating customer (designer) */
  usagePerCustomerPence?: Pence;
  usagePolicy?: UsagePolicy;
  /** With a negotiated policy: the agreed usage amount for the day */
  negotiatedUsagePence?: Pence;
  /** Employer costs on top of pay, if any */
  employmentCostPence?: Pence;
}

export interface DayCostInputs {
  bookings: BookingLine[];
  vatRegistered: boolean;
  vatRateBp: BasisPoints;
  studioPence: Pence;
  equipmentPence?: Pence;
  photographer: PhotographerTerms | null;
  videographer: VideographerTerms | null;
  models: ModelTerms[];
  productionManagementPence?: Pence;
  shippingPence?: Pence;
  /** Card processing, as a share of what customers pay */
  paymentFeeBp?: BasisPoints;
  otherPence?: Pence;
  /** Contingency, as a share of all other costs */
  contingencyBp?: BasisPoints;
  targetMarginBp: BasisPoints;
  warningMarginBp: BasisPoints;
}

export interface ModelPay {
  grossPence: Pence;
  commissionPence: Pence;
  usagePence: Pence;
  usageCommissionPence: Pence;
  netPence: Pence;
  employmentCostPence: Pence;
}

export type MarginStatus = 'no_revenue' | 'below_warning' | 'below_target' | 'on_target';

export interface DayCosting {
  packageRevenuePence: Pence;
  addonRevenuePence: Pence;
  discountPence: Pence;
  grossChargedPence: Pence;
  refundsPence: Pence;
  vatPence: Pence;
  netRevenuePence: Pence;

  requiredPhotos: number;
  extraSupplierPhotos: number;
  photographyPence: Pence;
  requiredVideos: number;
  extraSupplierVideos: number;
  videographyPence: Pence;
  studioPence: Pence;
  equipmentPence: Pence;
  productionManagementPence: Pence;
  shippingPence: Pence;
  paymentFeesPence: Pence;
  otherPence: Pence;
  contingencyPence: Pence;

  models: ModelPay[];
  grossModelFeesPence: Pence;
  modelCommissionPence: Pence;
  modelUsagePence: Pence;
  netModelPaymentsPence: Pence;
  employmentCostsPence: Pence;

  nonModelCostsPence: Pence;
  totalCostsPence: Pence;
  contributionPence: Pence;
  marginBp: BasisPoints | null;
  status: MarginStatus;
  /** Costs that couldn't be included because the price isn't confirmed */
  unknownCosts: string[];
}

function count(n: number | undefined, label: string): number {
  const v = n ?? 0;
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError(`${label} must be a whole number, 0 or more`);
  return v;
}

function pence(n: number | undefined | null): Pence {
  const v = n ?? 0;
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError('Amounts must be whole pence, 0 or more');
  return v;
}

/** Gross pay for paid minutes at an hourly rate, to the nearest penny */
export function grossForMinutes(hourlyPence: Pence, minutes: number): Pence {
  pence(hourlyPence);
  count(minutes, 'Paid minutes');
  return Math.round((hourlyPence * minutes) / 60);
}

export function modelPay(model: ModelTerms, customers: number): ModelPay {
  const gross = grossForMinutes(model.hourlyPence, model.paidMinutes);
  const commissionBp = model.directEngagement ? 0 : model.commissionBp;
  const commission = applyPercent(gross, commissionBp);

  const policy = model.usagePolicy ?? 'uncommissioned';
  const usage =
    policy === 'negotiated'
      ? pence(model.negotiatedUsagePence)
      : pence(model.usagePerCustomerPence) * count(customers, 'Customers');
  const usageCommission = policy === 'commissioned' ? applyPercent(usage, commissionBp) : 0;
  const employment = pence(model.employmentCostPence);

  return {
    grossPence: gross,
    commissionPence: commission,
    usagePence: usage,
    usageCommissionPence: usageCommission,
    netPence: gross - commission + usage - usageCommission,
    employmentCostPence: employment,
  };
}

/** Photography cost for a number of edited photos (spec §16) */
export function photographyCost(terms: PhotographerTerms, requiredPhotos: number): { extra: number; pence: Pence } {
  const required = count(requiredPhotos, 'Photos');
  const extra = Math.max(0, required - count(terms.includedPhotos, 'Included photos'));
  return { extra, pence: pence(terms.basePence) + extra * pence(terms.extraPhotoPence) };
}

function marginStatus(marginBp: BasisPoints | null, target: BasisPoints, warning: BasisPoints): MarginStatus {
  if (marginBp === null) return 'no_revenue';
  if (marginBp < warning) return 'below_warning';
  if (marginBp < target) return 'below_target';
  return 'on_target';
}

export function costProductionDay(input: DayCostInputs): DayCosting {
  const unknownCosts: string[] = [];
  const customers = input.bookings.length;

  let grossCharged = 0;
  let refunds = 0;
  let addons = 0;
  let discounts = 0;
  let requiredPhotos = 0;
  let requiredVideos = 0;
  let landscapeEdits = 0;
  for (const b of input.bookings) {
    grossCharged += pence(b.chargedPence);
    refunds += pence(b.refundedPence);
    addons += pence(b.addonPence);
    discounts += pence(b.discountPence);
    requiredPhotos += count(b.includedPhotos, 'Included photos') + count(b.extraPhotos, 'Extra photos');
    requiredVideos += count(b.includedVideos, 'Included videos') + count(b.extraVideos, 'Extra videos');
    landscapeEdits += count(b.landscapeEdits, 'Landscape edits');
  }
  if (refunds > grossCharged) throw new RangeError('Refunds can’t exceed what was charged');

  // VAT is only inside the price when registered; refunds reduce net revenue
  const kept = grossCharged - refunds;
  const vat = input.vatRegistered ? vatFromGross(kept, input.vatRateBp).vat : 0;
  const netRevenue = kept - vat;

  // Photography
  let photography = 0;
  let extraSupplierPhotos = 0;
  if (input.photographer) {
    const p = photographyCost(input.photographer, requiredPhotos);
    photography = p.pence;
    extraSupplierPhotos = p.extra;
  } else if (requiredPhotos > 0) {
    unknownCosts.push('No photographer is set for the day');
  }

  // Videography
  let videography = 0;
  let extraSupplierVideos = 0;
  if (input.videographer) {
    const v = input.videographer;
    videography = pence(v.basePence);
    extraSupplierVideos = Math.max(0, requiredVideos - count(v.includedVideos, 'Included videos'));
    if (extraSupplierVideos > 0) {
      if (v.extraVideoPence === null) unknownCosts.push(`${extraSupplierVideos} extra video edit(s): price not confirmed`);
      else videography += extraSupplierVideos * pence(v.extraVideoPence);
    }
    if (landscapeEdits > 0) {
      if (v.landscapeEditPence === null) unknownCosts.push(`${landscapeEdits} landscape edit(s): price not confirmed`);
      else videography += landscapeEdits * pence(v.landscapeEditPence);
    }
  } else if (requiredVideos > 0 || landscapeEdits > 0) {
    unknownCosts.push('No videographer is set for the day');
  }

  // Models
  const models = input.models.map((m) => modelPay(m, customers));
  const grossModel = models.reduce((a, m) => a + m.grossPence, 0);
  const commission = models.reduce((a, m) => a + m.commissionPence + m.usageCommissionPence, 0);
  const usage = models.reduce((a, m) => a + m.usagePence, 0);
  const netModel = models.reduce((a, m) => a + m.netPence, 0);
  const employment = models.reduce((a, m) => a + m.employmentCostPence, 0);

  const studio = pence(input.studioPence);
  const equipment = pence(input.equipmentPence);
  const management = pence(input.productionManagementPence);
  const shipping = pence(input.shippingPence);
  const other = pence(input.otherPence);
  const paymentFees = applyPercent(grossCharged, input.paymentFeeBp ?? 0);

  const beforeContingency =
    photography + videography + studio + equipment + management + shipping + other + paymentFees + netModel + employment;
  const contingency = applyPercent(beforeContingency, input.contingencyBp ?? 0);

  const nonModel = beforeContingency - netModel - employment + contingency;
  const totalCosts = nonModel + netModel + employment;
  const contribution = netRevenue - totalCosts;
  const marginBp = netRevenue > 0 ? marginBasisPoints(contribution, netRevenue) : null;

  return {
    packageRevenuePence: grossCharged - addons,
    addonRevenuePence: addons,
    discountPence: discounts,
    grossChargedPence: grossCharged,
    refundsPence: refunds,
    vatPence: vat,
    netRevenuePence: netRevenue,
    requiredPhotos,
    extraSupplierPhotos,
    photographyPence: photography,
    requiredVideos,
    extraSupplierVideos,
    videographyPence: videography,
    studioPence: studio,
    equipmentPence: equipment,
    productionManagementPence: management,
    shippingPence: shipping,
    paymentFeesPence: paymentFees,
    otherPence: other,
    contingencyPence: contingency,
    models,
    grossModelFeesPence: grossModel,
    modelCommissionPence: commission,
    modelUsagePence: usage,
    netModelPaymentsPence: netModel,
    employmentCostsPence: employment,
    nonModelCostsPence: nonModel,
    totalCostsPence: totalCosts,
    contributionPence: contribution,
    marginBp,
    status: marginStatus(marginBp, input.targetMarginBp, input.warningMarginBp),
    unknownCosts,
  };
}

/**
 * How many bookings at a given net price a day needs to reach a margin,
 * when each booking adds a variable cost on top of the day's fixed costs.
 * null when no number of bookings gets there.
 */
export function bookingsNeeded(opts: {
  fixedCostPence: Pence;
  netPricePence: Pence;
  variableCostPence: Pence;
  marginBp: BasisPoints;
  max?: number;
}): number | null {
  const max = opts.max ?? 100;
  for (let n = 1; n <= max; n++) {
    const revenue = n * opts.netPricePence;
    const contribution = revenue - opts.fixedCostPence - n * opts.variableCostPence;
    if (contribution >= 0 && contribution * 10000 >= opts.marginBp * revenue) return n;
  }
  return null;
}

/** The lowest net price per booking that reaches a margin with n bookings */
export function minimumPrice(opts: {
  fixedCostPence: Pence;
  variableCostPence: Pence;
  bookings: number;
  marginBp: BasisPoints;
}): Pence | null {
  if (opts.bookings < 1 || opts.marginBp >= 10000) return null;
  // n·p − F − n·v ≥ m·n·p  ⇒  p ≥ (F + n·v) / (n·(1 − m))
  const costs = opts.fixedCostPence + opts.bookings * opts.variableCostPence;
  return Math.ceil((costs * 10000) / (opts.bookings * (10000 - opts.marginBp)));
}

export interface ConfirmationRules {
  minBookings: number | null;
  minRevenuePence: Pence | null;
  minMarginBp: BasisPoints | null;
}

export interface ConfirmationCheck {
  met: boolean;
  missing: string[];
}

/** Whether a day meets every rule set for it (spec §9). Paid bookings only. */
export function checkConfirmationRules(
  rules: ConfirmationRules,
  actual: { paidBookings: number; netRevenuePence: Pence; marginBp: BasisPoints | null; unknownCosts: string[] }
): ConfirmationCheck {
  const missing: string[] = [];
  if (rules.minBookings !== null && actual.paidBookings < rules.minBookings) {
    missing.push(`${rules.minBookings - actual.paidBookings} more paid booking(s)`);
  }
  if (rules.minRevenuePence !== null && actual.netRevenuePence < rules.minRevenuePence) {
    missing.push('Revenue below the minimum');
  }
  if (rules.minMarginBp !== null && (actual.marginBp === null || actual.marginBp < rules.minMarginBp)) {
    missing.push('Margin below the minimum');
  }
  if (actual.unknownCosts.length > 0) missing.push('Some costs are not confirmed');
  return { met: missing.length === 0, missing };
}
