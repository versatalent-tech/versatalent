/**
 * VersaTalent Creative booking money, in whole pence. Pure functions, unit
 * tested (booking-pricing.test.ts). Prices are fixed when the customer books
 * and copied onto the booking, so later price changes never touch it.
 */

export interface PricedLine {
  unitPence: number;
  quantity: number;
}

export interface BookingPrice {
  subtotalPence: number;
  vatPence: number;
  totalPence: number;
  depositBp: number;
  depositPence: number;
  /** What's left after the deposit */
  balancePence: number;
  /** A deposit is offered only when it's part of the total */
  depositAllowed: boolean;
}

/** The deposit percentage (basis points) that applies: the day's, else the package's, else the platform's */
export function effectiveDepositBp(dayBp: number | null | undefined, packageBp: number | null | undefined, platformBp: number): number {
  const bp = dayBp ?? packageBp ?? platformBp;
  return Math.min(10000, Math.max(0, Math.round(bp)));
}

/**
 * Price a booking. VAT is added only when the package is VAT-rated and the
 * company is VAT registered (VersaTalent Management Ltd isn't, so it's 0).
 * The deposit rounds to the nearest penny.
 */
export function priceBooking(input: {
  lines: PricedLine[];
  depositBp: number;
  vatRated: boolean;
  vatRateBp: number;
}): BookingPrice {
  for (const l of input.lines) {
    if (!Number.isInteger(l.unitPence) || l.unitPence < 0 || !Number.isInteger(l.quantity) || l.quantity < 1) {
      throw new Error('Invalid price line');
    }
  }
  const subtotalPence = input.lines.reduce((sum, l) => sum + l.unitPence * l.quantity, 0);
  const vatPence = input.vatRated ? Math.round((subtotalPence * input.vatRateBp) / 10000) : 0;
  const totalPence = subtotalPence + vatPence;
  const depositBp = Math.min(10000, Math.max(0, Math.round(input.depositBp)));
  const depositPence = Math.round((totalPence * depositBp) / 10000);
  return {
    subtotalPence,
    vatPence,
    totalPence,
    depositBp,
    depositPence,
    balancePence: totalPence - depositPence,
    depositAllowed: depositPence > 0 && depositPence < totalPence,
  };
}

/** What the customer pays now for their choice, given what they've already paid */
export function amountDueNow(choice: 'deposit' | 'full', price: { totalPence: number; depositPence: number }, paidPence: number): number {
  const target = choice === 'deposit' ? price.depositPence : price.totalPence;
  return Math.max(0, target - paidPence);
}

/** Booking references: VTC- and six characters, without look-alikes (0/O, 1/I/L) */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newBookingReference(random: (n: number) => Uint8Array): string {
  const bytes = random(6);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return `VTC-${out}`;
}

/** Is this add-on one the customer can buy online for this package and method? */
export function addonBookable(
  addon: {
    status: string;
    pricing: string;
    pricePence: number | null;
    supplierCostPence: number | null;
    costConfirmed: boolean;
    extraMinutes: number;
    needsApproval: boolean;
    packageIds: string[];
    methods: string[];
  },
  ctx: { packageId: string; packageAddonIds: string[]; addonId: string; method: string }
): boolean {
  if (addon.status !== 'active') return false;
  if (addon.pricing !== 'fixed' && addon.pricing !== 'per_unit') return false; // "from" and quotes need a person
  if (addon.pricePence == null) return false;
  // Never sold online with an unconfirmed supplier cost, extra production time, or an approval step
  if (addon.supplierCostPence != null && !addon.costConfirmed) return false;
  if (addon.extraMinutes > 0 || addon.needsApproval) return false;
  if (!addon.methods.includes(ctx.method)) return false;
  if (addon.packageIds.length > 0 && !addon.packageIds.includes(ctx.packageId)) return false;
  if (ctx.packageAddonIds.length > 0 && !ctx.packageAddonIds.includes(ctx.addonId)) return false;
  return true;
}
