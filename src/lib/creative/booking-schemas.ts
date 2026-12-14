import { z } from 'zod';
import { acquisitionSourceField } from './analytics';
import { isValidPassword } from '@/lib/utils/validation';

/**
 * VersaTalent Creative customer accounts and bookings (migration 053): the
 * bodies the customer API accepts. Everything is checked again on the server
 * against the live catalogue; prices and totals never come from the browser.
 */

const text = (max = 2000) => z.string().trim().max(max);
const optText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));
const email = z.string().trim().toLowerCase().max(200).email('Enter a valid email address');
const password = z
  .string()
  .max(200)
  .superRefine((v, ctx) => {
    const check = isValidPassword(v);
    if (!check.valid) ctx.addIssue({ code: 'custom', message: check.errors[0] });
  });

export const registerSchema = z.object({
  name: text(120).min(1, 'Enter your name'),
  email,
  password,
  phone: optText(40),
  brand: optText(160),
  website: optText(300),
  marketing_consent: z.boolean().optional().default(false),
  acquisition_source: acquisitionSourceField,
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password').max(200),
});

export const resetSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, 'This link is not valid'),
  password,
});

export const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(200),
  password,
});

/** Step 5: about the collection (text and links; uploads come with creative briefs) */
export const collectionDetailsSchema = z.object({
  brand: text(160).min(1, 'Enter your brand name'),
  website: optText(300),
  socials: optText(500),
  product_category: optText(200),
  outfits: z.number().int().min(1).max(100).nullable().optional(),
  sizes: optText(500),
  measurements: optText(1000),
  aesthetic: optText(1000),
  audience: optText(1000),
  objectives: optText(2000),
  usage: optText(1000),
  formats: optText(500),
  preferences: optText(2000),
  references: optText(2000),
});

export const bookingRequestSchema = z.object({
  package_slug: z.string().trim().max(100).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Choose a package'),
  method: z.enum(['in_person', 'remote'], { message: 'Choose how you’d like to take part' }),
  slot_id: z.string().uuid('Choose a session'),
  models: z.array(z.string().uuid()).max(10).optional().default([]),
  model_preferences: optText(1000),
  details: collectionDetailsSchema,
  addons: z
    .array(z.object({ id: z.string().uuid(), quantity: z.number().int().min(1).max(100) }))
    .max(30)
    .optional()
    .default([])
    .refine((list) => new Set(list.map((a) => a.id)).size === list.length, 'Each add-on once'),
  payment_choice: z.enum(['deposit', 'full']),
  /** Pay for the package with a partnership credit (6c) */
  use_credit: z.boolean().optional().default(false),
  accept_terms: z.literal(true, { message: 'Please accept the booking terms' }),
});

export type BookingRequest = z.output<typeof bookingRequestSchema>;
export type CollectionDetails = z.output<typeof collectionDetailsSchema>;

export const RESERVATION_LABELS: Record<string, string> = {
  held: 'Waiting for payment',
  reserved: 'Reserved',
  postponed: 'Postponed',
  needs_resolution: 'Needs our attention',
  cancelled: 'Cancelled',
  expired: 'Not completed',
};

export const PAYMENT_LABELS: Record<string, string> = {
  unpaid: 'Not paid',
  deposit_paid: 'Deposit paid',
  paid: 'Paid in full',
  partially_refunded: 'Partly refunded',
  refunded: 'Refunded',
};
