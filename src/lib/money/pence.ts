/**
 * Money in whole pence, percentages in basis points (1% = 100 bp).
 *
 * All Creative prices, costs, payments and refunds are integers of the
 * smallest currency unit, so totals never drift by a fraction of a penny.
 * Rounding happens in exactly one place (applyPercent / VAT), half a penny
 * rounds away from zero, and splits (deposit/balance, allocations) always
 * add back up to the amount they came from.
 *
 * Pure module: no imports, so the unit tests can run it directly.
 */

export type Pence = number;
export type BasisPoints = number;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

export function assertPence(value: number, label = 'Amount'): asserts value is Pence {
  if (!Number.isSafeInteger(value)) throw new MoneyError(`${label} must be a whole number of pence`);
}

function assertBasisPoints(value: number, { max = 10000 }: { max?: number } = {}): void {
  if (!Number.isInteger(value) || value < 0 || value > max) throw new MoneyError('A percentage must be between 0 and 100');
}

/** '£1,050' → 105000. Up to two decimals; commas only as thousands separators. No negatives. */
export function parsePounds(input: string): Pence {
  const cleaned = input.trim().replace(/^£\s*/, '');
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(cleaned)) throw new MoneyError(`Not an amount in pounds: "${input}"`);
  const [whole, fraction = ''] = cleaned.replace(/,/g, '').split('.');
  const pence = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  assertPence(pence);
  return pence;
}

/** '12.5' → 1250 basis points. 0 to 100, up to two decimals. */
export function parsePercent(input: string): BasisPoints {
  const cleaned = input.trim().replace(/%$/, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) throw new MoneyError(`Not a percentage: "${input}"`);
  const [whole, fraction = ''] = cleaned.split('.');
  const bp = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  assertBasisPoints(bp);
  return bp;
}

/** 105000 → '£1,050.00' (or '£1,050' with wholePounds when there are no pence) */
export function formatGBP(pence: Pence, { wholePounds = false }: { wholePounds?: boolean } = {}): string {
  assertPence(pence);
  const sign = pence < 0 ? '-' : '';
  const abs = Math.abs(pence);
  const pounds = Math.floor(abs / 100).toLocaleString('en-GB');
  const rest = abs % 100;
  const decimals = wholePounds && rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`;
  return `${sign}£${pounds}${decimals}`;
}

/** Integer division rounding half away from zero */
function divideRounded(numerator: number, denominator: number): number {
  const sign = Math.sign(numerator) * Math.sign(denominator);
  const n = Math.abs(numerator);
  const d = Math.abs(denominator);
  const result = sign * Math.floor((2 * n + d) / (2 * d));
  return result === 0 ? 0 : result; // never -0
}

/** A percentage of an amount, to the nearest penny */
export function applyPercent(pence: Pence, basisPoints: BasisPoints): Pence {
  assertPence(pence);
  assertBasisPoints(basisPoints, { max: 1_000_000 });
  return divideRounded(pence * basisPoints, 10000);
}

export function sumPence(values: Pence[]): Pence {
  let total = 0;
  for (const value of values) {
    assertPence(value);
    total += value;
  }
  assertPence(total, 'Total');
  return total;
}

/** Reservation payment and remaining balance; they always add up to the total */
export function splitDeposit(total: Pence, depositBasisPoints: BasisPoints): { deposit: Pence; balance: Pence } {
  assertPence(total);
  assertBasisPoints(depositBasisPoints);
  const deposit = applyPercent(total, depositBasisPoints);
  return { deposit, balance: total - deposit };
}

/**
 * Split an amount in proportion to weights (largest remainder method), e.g.
 * spreading a discount or refund over booking lines. The parts always add
 * up to the amount; leftover pennies go to the largest remainders, earlier
 * parts first on ties. All-zero weights split evenly.
 */
export function allocate(amount: Pence, weights: number[]): Pence[] {
  assertPence(amount);
  if (weights.length === 0) throw new MoneyError('Nothing to allocate to');
  for (const w of weights) {
    if (!Number.isSafeInteger(w) || w < 0) throw new MoneyError('Weights must be whole, non-negative numbers');
  }
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const effective = totalWeight === 0 ? weights.map(() => 1) : weights;
  const effectiveTotal = totalWeight === 0 ? weights.length : totalWeight;

  const sign = amount < 0 ? -1 : 1;
  const abs = Math.abs(amount);
  const parts = effective.map((w) => Math.floor((abs * w) / effectiveTotal));
  const remainders = effective.map((w, i) => ({ i, r: (abs * w) % effectiveTotal }));
  let left = abs - parts.reduce((a, b) => a + b, 0);
  remainders.sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of remainders) {
    if (left === 0) break;
    parts[i] += 1;
    left -= 1;
  }
  return parts.map((p) => (p === 0 ? 0 : p * sign));
}

export interface VatSplit {
  net: Pence;
  vat: Pence;
  gross: Pence;
}

/** VAT added on top of a net price */
export function addVat(net: Pence, rateBasisPoints: BasisPoints): VatSplit {
  const vat = applyPercent(net, rateBasisPoints);
  return { net, vat, gross: net + vat };
}

/** The VAT inside a VAT-inclusive price: vat = gross × rate / (1 + rate) */
export function vatFromGross(gross: Pence, rateBasisPoints: BasisPoints): VatSplit {
  assertPence(gross);
  assertBasisPoints(rateBasisPoints);
  const vat = divideRounded(gross * rateBasisPoints, 10000 + rateBasisPoints);
  return { net: gross - vat, vat, gross };
}

/** Contribution as a share of net revenue, in basis points; null when there is no revenue */
export function marginBasisPoints(contribution: Pence, netRevenue: Pence): BasisPoints | null {
  assertPence(contribution);
  assertPence(netRevenue);
  if (netRevenue === 0) return null;
  return divideRounded(contribution * 10000, netRevenue);
}
