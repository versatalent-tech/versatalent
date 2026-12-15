/**
 * VersaTalent Creative, step 6c: brand partnerships (Spec A §19).
 *
 * The rules, kept pure so they can be tested: plans, the payment periods of
 * an agreement, when credits expire, when a cancelled booking gets its credit
 * back, and early booking for partners. Payments are staff-requested SumUp
 * pages; nothing is ever charged automatically.
 */
import { z } from 'zod';

export const FREQUENCIES = ['monthly', 'quarterly', 'seasonal', 'bundle'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  seasonal: 'Seasonal campaign',
  bundle: 'One-off prepaid bundle',
};

/** Months each period covers; a bundle is a single period with no end */
export const PERIOD_MONTHS: Record<Frequency, number> = { monthly: 1, quarterly: 3, seasonal: 3, bundle: 0 };

export const PARTNERSHIP_STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  offered: 'Offered',
  active: 'Active',
  ended: 'Ended',
  cancelled: 'Cancelled',
};

const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));

export const planSchema = z
  .object({
    name: text(120).min(2, 'Give the plan a name'),
    description: optText(2000),
    status: z.enum(['draft', 'active', 'archived']),
    frequency: z.enum(FREQUENCIES),
    price_pence: z.number().int().min(100).max(10_000_000),
    credits_per_period: z.number().int().min(1).max(50),
    package_ids: z.array(z.string().uuid()).min(1, 'Choose at least one package credits can pay for').max(20),
    deliverables: optText(2000),
    commitment_periods: z.number().int().min(1).max(24),
    renewal_terms: optText(2000),
    cancellation_terms: text(4000).min(20, 'Write the cancellation terms'),
    cancellation_notice_days: z.number().int().min(0).max(90),
    credit_expiry_months: z.number().int().min(1).max(36),
    early_booking_days: z.number().int().min(0).max(60),
    repeat_discount_bp: z.number().int().min(0).max(5000),
  })
  .refine((p) => p.frequency !== 'bundle' || p.commitment_periods === 1, { message: 'A prepaid bundle is a single payment', path: ['commitment_periods'] });

export type PlanInput = z.output<typeof planSchema>;

/** What a customer agrees to: copied from the plan when it's offered, so later edits never change it */
export interface PlanSnapshot {
  planId: string;
  version: number;
  name: string;
  description: string | null;
  frequency: Frequency;
  pricePence: number;
  creditsPerPeriod: number;
  packageIds: string[];
  packageNames: string[];
  deliverables: string | null;
  commitmentPeriods: number;
  renewalTerms: string | null;
  cancellationTerms: string;
  cancellationNoticeDays: number;
  creditExpiryMonths: number;
  earlyBookingDays: number;
  repeatDiscountBp: number;
}

const noon = (date: string) => new Date(`${date}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Add calendar months; the 31st becomes the last day of a shorter month */
export function addMonths(date: string, months: number): string {
  const d = noon(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return iso(d);
}

export const addDays = (date: string, days: number): string => {
  const d = noon(date);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
};

export interface PeriodPlan {
  number: number;
  startsOn: string;
  /** Null for a bundle */
  endsOn: string | null;
  /** Paid in advance: due when the period starts */
  dueOn: string;
}

/** The periods of an agreement, starting `from` (the first period's number) */
export function periodSchedule(startsOn: string, frequency: Frequency, count: number, from = 1): PeriodPlan[] {
  const months = PERIOD_MONTHS[frequency];
  if (months === 0) return [{ number: from, startsOn, endsOn: null, dueOn: startsOn }];
  return Array.from({ length: count }, (_, i) => {
    const start = addMonths(startsOn, i * months);
    return { number: from + i, startsOn: start, endsOn: addDays(addMonths(startsOn, (i + 1) * months), -1), dueOn: start };
  });
}

/** Credits from a period last this long from when they're granted (or the period starts, if later) */
export function creditExpiry(grantedOn: string, periodStartsOn: string, months: number): string {
  return addMonths(grantedOn > periodStartsOn ? grantedOn : periodStartsOn, months);
}

/**
 * Does a cancelled booking get its credit back? Always when we cancel or
 * postpone the day; otherwise only with at least the plan's notice.
 */
export function creditReturned(c: { sessionStartsAt: Date; cancelledAt: Date; noticeDays: number; byUs: boolean }): boolean {
  if (c.byUs) return true;
  return c.sessionStartsAt.getTime() - c.cancelledAt.getTime() >= c.noticeDays * 86_400_000;
}

/**
 * When may someone book a day? Everyone from `publicFrom` (or as soon as it's
 * published, if not set); partners `earlyDays` before that.
 */
export function bookingOpens(publicFrom: Date | null, earlyDays: number | null): Date | null {
  if (!publicFrom) return null;
  if (!earlyDays) return publicFrom;
  return new Date(publicFrom.getTime() - earlyDays * 86_400_000);
}

export function canBookNow(publicFrom: Date | null, earlyDays: number | null, now: Date): boolean {
  const opens = bookingOpens(publicFrom, earlyDays);
  return !opens || opens <= now;
}

export type PeriodState = 'paid' | 'waived' | 'scheduled' | 'due_soon' | 'requested' | 'overdue';

export const PERIOD_STATE_LABELS: Record<PeriodState, string> = {
  paid: 'Paid',
  waived: 'Waived',
  scheduled: 'Scheduled',
  due_soon: 'Due soon',
  requested: 'Payment requested',
  overdue: 'Overdue',
};

/** A period's state on `today` (London calendar date); due soon is within 7 days */
export function periodState(p: { status: string; dueOn: string }, today: string): PeriodState {
  if (p.status === 'paid' || p.status === 'waived') return p.status;
  if (p.dueOn < today) return 'overdue';
  if (p.status === 'requested') return 'requested';
  return p.dueOn <= addDays(today, 7) ? 'due_soon' : 'scheduled';
}

export interface CreditLike {
  status: 'available' | 'held' | 'used' | 'expired' | 'void';
  expiresAt: string;
}

/** Credits left, and when the soonest of them expires */
export function creditSummary(credits: CreditLike[], now: Date): { available: number; held: number; used: number; expired: number; nextExpiry: string | null } {
  const live = credits.filter((c) => c.status === 'available' && new Date(c.expiresAt) > now);
  return {
    available: live.length,
    held: credits.filter((c) => c.status === 'held').length,
    used: credits.filter((c) => c.status === 'used').length,
    expired: credits.filter((c) => c.status === 'expired' || (c.status === 'available' && new Date(c.expiresAt) <= now)).length,
    nextExpiry: live.map((c) => c.expiresAt).sort()[0] ?? null,
  };
}

/** The partner price of a package paid by card */
export function partnerPrice(pricePence: number, discountBp: number): number {
  return pricePence - Math.round((pricePence * discountBp) / 10_000);
}

/** A reminder email staff send themselves about a period's payment */
export function reminderMailto(r: { email: string; name: string; planName: string; periodNumber: number; amountPence: number; dueOn: string; accountUrl: string }): string {
  const first = r.name.trim().split(/\s+/)[0] || 'there';
  const due = noon(r.dueOn).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  const subject = `Your VersaTalent Creative partnership: payment ${r.periodNumber}`;
  const body = [
    `Hi ${first},`,
    '',
    `Payment ${r.periodNumber} of your ${r.planName} partnership, £${(r.amountPence / 100).toFixed(2)}, is due on ${due}.`,
    `You can pay it securely from your account: ${r.accountUrl}`,
    '',
    'Your credits for the period are added as soon as it is paid. Reply to this email if you have any questions.',
    '',
    'VersaTalent Creative',
  ].join('\n');
  return `mailto:${encodeURIComponent(r.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ---------------------------------------------------------------------------
// Staff requests
// ---------------------------------------------------------------------------

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date');

/** A draft agreement for a customer */
export const agreementSchema = z.object({
  customer_id: z.string().uuid(),
  plan_id: z.string().uuid(),
  starts_on: isoDate,
  internal_notes: z.string().trim().max(2000).nullish().transform((v) => v || null),
});

const reason = z.string().trim().min(3, 'Give a reason').max(500);

/** What staff can do to an agreement */
export const agreementActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('offer') }),
  z.object({ action: z.literal('end'), reason }),
  z.object({ action: z.literal('request_payment'), period_id: z.string().uuid() }),
  z.object({ action: z.literal('add_period') }),
  z.object({ action: z.literal('adjust_credits'), change: z.number().int().min(-20).max(20).refine((n) => n !== 0, 'Add or remove at least one'), reason }),
]);
export type AgreementAction = z.output<typeof agreementActionSchema>;

/** What a customer can do */
export const customerPartnershipSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept'), reference: z.string().regex(/^VTP-[A-Z0-9]{6}$/), accept_terms: z.literal(true, { message: 'Please accept the partnership terms' }) }),
  z.object({ action: z.literal('pay'), period_id: z.string().uuid() }),
]);
