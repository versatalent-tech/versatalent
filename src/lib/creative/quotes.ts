/**
 * VersaTalent Creative, step 4d: private quotations and extra payment requests.
 * Pure rules (totals, margin, request shapes); the database work is in
 * src/lib/db/repositories/creative-quotes.ts.
 */
import { z } from 'zod';

export const QUOTE_STATUS_LABELS = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
  withdrawn: 'Withdrawn',
} as const;
export type QuoteStatus = keyof typeof QUOTE_STATUS_LABELS;

export const NOT_VAT_REGISTERED = 'VersaTalent Management Ltd is not VAT registered. No VAT is charged.';

export interface QuoteLine {
  description: string;
  quantity: number;
  unit_pence: number;
}
export interface InternalCost {
  description: string;
  amount_pence: number;
}

export interface QuoteTotals {
  subtotalPence: number;
  discountPence: number;
  totalPence: number;
  depositPence: number;
  balancePence: number;
}

/** Lines, less the discount; the reservation payment is the same rounding as online bookings */
export function quoteTotals(lines: QuoteLine[], discountPence: number, depositBp: number): QuoteTotals {
  const subtotalPence = lines.reduce((a, l) => a + l.quantity * l.unit_pence, 0);
  const totalPence = subtotalPence - discountPence;
  const depositPence = Math.round((totalPence * depositBp) / 10000);
  return { subtotalPence, discountPence, totalPence, depositPence, balancePence: totalPence - depositPence };
}

/** What the quote leaves after its internal costs, staff only. Margin in basis points, null with no revenue. */
export function quoteMargin(totalPence: number, costs: InternalCost[]): { costsPence: number; contributionPence: number; marginBp: number | null } {
  const costsPence = costs.reduce((a, c) => a + c.amount_pence, 0);
  const contributionPence = totalPence - costsPence;
  return { costsPence, contributionPence, marginBp: totalPence > 0 ? Math.round((contributionPence * 10000) / totalPence) : null };
}

// ---------------------------------------------------------------------------
// Request shapes
// ---------------------------------------------------------------------------

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
const time = z.string().regex(/^\d{2}:\d{2}$/, 'Choose a time');
const pence = z.number().int().min(0).max(100_000_000);

export const quoteLineSchema = z.object({
  description: z.string().trim().min(1, 'Describe the line').max(300),
  quantity: z.number().int().min(1).max(1000),
  unit_pence: pence,
});
export const internalCostSchema = z.object({
  description: z.string().trim().min(1).max(300),
  amount_pence: pence,
});

/** The customer, and the package the quote is based on */
export const quoteCreateSchema = z.object({
  enquiry_id: z.string().uuid().nullable().optional(),
  package_id: z.string().uuid(),
  customer_name: z.string().trim().min(1, 'Enter the customer’s name').max(120),
  customer_email: z.string().trim().toLowerCase().email('Enter a valid email').max(200),
  customer_brand: opt(120),
  hold_models: z.boolean().default(true),
});

/** One version's content */
export const quoteVersionSchema = z
  .object({
    title: z.string().trim().min(1, 'Give the production a title').max(200),
    date,
    start_time: time,
    end_time: time,
    location_id: z.string().uuid().nullable(),
    method: z.enum(['in_person', 'remote']),
    model_talent_ids: z.array(z.string().uuid()).max(20),
    requirements: opt(4000),
    deliverables: opt(4000),
    usage_rights: opt(4000),
    lines: z.array(quoteLineSchema).min(1, 'Add at least one line').max(50),
    internal_costs: z.array(internalCostSchema).max(50),
    discount_pence: pence,
    deposit_bp: z.number().int().min(0).max(10000),
    expires_date: date,
    terms: z.string().trim().min(50, 'The terms are too short').max(12000),
  })
  .superRefine((v, ctx) => {
    const t = quoteTotals(v.lines, v.discount_pence, v.deposit_bp);
    if (t.totalPence <= 0) ctx.addIssue({ code: 'custom', path: ['discount_pence'], message: 'The discount can’t be the whole price' });
    if (new Set(v.model_talent_ids).size !== v.model_talent_ids.length) ctx.addIssue({ code: 'custom', path: ['model_talent_ids'], message: 'A model is listed twice' });
  });
export type QuoteVersionInput = z.infer<typeof quoteVersionSchema>;

export const quoteAnswerSchema = z.discriminatedUnion('accept', [
  z.object({ accept: z.literal(true), accept_terms: z.literal(true, { message: 'Please accept the terms' }) }),
  z.object({ accept: z.literal(false), reason: opt(1000) }),
]);

export const PAYMENT_REQUEST_PRESETS = ['Return postage for your garments', 'Additional edit'] as const;

export const paymentRequestSchema = z.object({
  reason: z.string().trim().min(3, 'Say what it’s for').max(200),
  amount_pence: z.number().int().min(100, 'At least £1').max(10_000_000),
  due_date: date.nullable().optional(),
});
