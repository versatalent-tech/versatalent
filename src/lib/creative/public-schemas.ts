import { z } from 'zod';
import { acquisitionSourceField } from './analytics';

/**
 * VersaTalent Creative public pages (migration 052): the shape of each
 * editable content block, the admin bodies for FAQs, testimonials and
 * portfolio items, and the two public forms (private production and
 * availability requests).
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
/** A site path or an https link (images and videos uploaded to the site have paths) */
const link = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => v === '' || v.startsWith('/') || /^https:\/\//.test(v), 'Use an https:// link or a site path')
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));
const order = z.number().int().min(0).max(10000).optional().default(0);

// ---------------------------------------------------------------------------
// Page content
// ---------------------------------------------------------------------------

export const CONTENT_KEYS = ['hero', 'intro', 'methods', 'how_it_works', 'private_production', 'contact', 'booking_terms', 'garment_terms'] as const;
export type ContentKey = (typeof CONTENT_KEYS)[number];

export const contentSchemas = {
  hero: z.object({
    headline: text(160).min(2),
    text: text(600),
    image_url: link,
    image_alt: optText(200),
    video_url: link,
  }),
  intro: z.object({ heading: text(160).min(2), text: text(2000) }),
  methods: z.object({
    items: z
      .array(z.object({ key: z.enum(['in_person', 'remote', 'private']), title: text(120).min(2), text: text(1000) }))
      .length(3)
      .refine((items) => new Set(items.map((i) => i.key)).size === 3, 'Each method once'),
  }),
  how_it_works: z.object({ steps: z.array(z.object({ title: text(120).min(2), text: text(600) })).min(1).max(10) }),
  private_production: z.object({ heading: text(160).min(2), text: text(2000) }),
  contact: z.object({
    heading: text(160).min(2),
    text: text(1000),
    email: z.string().trim().max(200).email().nullable().optional().or(z.literal('')).transform((v) => (v ? v : null)),
    phone: optText(40),
  }),
  booking_terms: z.object({ text: text(12000).min(50, 'The terms are too short') }),
  garment_terms: z.object({
    address: text(500).min(5, 'Enter the address customers send items to'),
    instructions: text(3000),
    deadline_days: z.number().int().min(0).max(60),
    return_charge_pence: z.number().int().min(0).max(100_000),
    liability_cap_pence: z.number().int().min(0).max(10_000_000),
    terms: text(8000).min(50, 'The terms are too short'),
  }),
} satisfies Record<ContentKey, z.ZodTypeAny>;

export type SiteContent = { [K in ContentKey]: z.output<(typeof contentSchemas)[K]> };

// ---------------------------------------------------------------------------
// FAQs, testimonials, portfolio
// ---------------------------------------------------------------------------

export const faqSchema = z.object({
  question: text(300).min(3),
  answer: text(4000).min(1),
  published: z.boolean(),
  display_order: order,
});

export const testimonialSchema = z
  .object({
    quote: text(1500).min(3),
    name: text(120).min(1),
    brand: optText(120),
    role: optText(120),
    image_url: link,
    consent_confirmed: z.boolean(),
    published: z.boolean(),
    display_order: order,
  })
  .refine((t) => !t.published || t.consent_confirmed, { message: 'Record the customer’s consent before publishing', path: ['published'] });

export const portfolioSchema = z
  .object({
    title: text(160).min(2),
    brand: optText(120),
    description: optText(2000),
    image_url: z.string().trim().min(1, 'Add an image').max(1000).refine((v) => v.startsWith('/') || /^https:\/\//.test(v), 'Use an https:// link or a site path'),
    image_alt: optText(200),
    video_url: link,
    consent_confirmed: z.boolean(),
    published: z.boolean(),
    display_order: order,
    // The talents in it (shared portfolio: their pages show it once published)
    talent_ids: z.array(z.string().uuid()).max(30).default([]),
  })
  .refine((t) => !t.published || t.consent_confirmed, { message: 'Record the brand’s consent before publishing', path: ['published'] });

export const COLLECTIONS = ['faqs', 'testimonials', 'portfolio'] as const;
export type Collection = (typeof COLLECTIONS)[number];
export const collectionSchemas = { faqs: faqSchema, testimonials: testimonialSchema, portfolio: portfolioSchema } as const;

// ---------------------------------------------------------------------------
// Public forms
// ---------------------------------------------------------------------------

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date').refine((v) => !Number.isNaN(Date.parse(`${v}T12:00:00Z`)), 'Not a valid date');
const optDate = z
  .union([isoDate, z.literal('')])
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));
const optCount = (max: number) => z.number().int().min(0).max(max).nullable().optional().transform((v) => v ?? null);
const list = (max: number, len = 120) => z.array(z.string().trim().min(1).max(len)).max(max).optional().default([]);

const contact = {
  name: text(120).min(2, 'Enter your name'),
  email: z.string().trim().toLowerCase().max(200).email('Enter a valid email address'),
  phone: optText(40),
  brand: optText(160),
  website: optText(300),
  marketing_consent: z.boolean().optional().default(false),
  acquisition_source: acquisitionSourceField,
  // Bots fill this hidden field; people never see it
  company_url: z.string().max(500).optional(),
};

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const TIMES = ['morning', 'afternoon', 'evening', 'any'] as const;
export const PRODUCTION_METHODS = ['in_person', 'remote', 'private'] as const;

export const privateProductionSchema = z
  .object({
    ...contact,
    preferred_date: optDate,
    alternative_dates: z.array(isoDate).max(5).optional().default([]),
    location: optText(200),
    model_count: optCount(20),
    preferred_models: list(10),
    photography: optText(1000),
    videography: optText(1000),
    product_count: optCount(500),
    deliverables: optText(1500),
    objectives: optText(2000),
    usage: optText(1000),
    budget: optText(120),
    references: optText(2000),
    social: optText(300),
  })
  .refine((v) => v.preferred_date || v.alternative_dates.length > 0 || v.objectives, {
    message: 'Tell us a preferred date or what the campaign is for',
    path: ['objectives'],
  });

export const availabilitySchema = z
  .object({
    ...contact,
    preferred_dates: z.array(isoDate).max(10).optional().default([]),
    from_date: optDate,
    to_date: optDate,
    weekdays: z.array(z.enum(WEEKDAYS)).max(7).optional().default([]),
    times: z.array(z.enum(TIMES)).max(4).optional().default([]),
    method: z.enum(PRODUCTION_METHODS).nullable().optional().transform((v) => v ?? null),
    package_slug: optText(60),
    preferred_models: list(10),
    budget: optText(120),
    location: optText(200),
    content_deadline: optDate,
    remote_ok: z.boolean().optional().default(false),
    notes: optText(2000),
  })
  .refine((v) => v.preferred_dates.length > 0 || v.from_date || v.weekdays.length > 0, {
    message: 'Tell us at least one date, a date range or the weekdays that suit you',
    path: ['preferred_dates'],
  })
  .refine((v) => !v.from_date || !v.to_date || v.from_date <= v.to_date, { message: 'The range ends before it starts', path: ['to_date'] });

export type PrivateProductionInput = z.output<typeof privateProductionSchema>;
export type AvailabilityInput = z.output<typeof availabilitySchema>;

/** The earliest and latest date an enquiry names, for filtering and matching */
export function enquiryDateRange(kind: 'private_production' | 'availability', v: PrivateProductionInput | AvailabilityInput): { earliest: string | null; latest: string | null } {
  const dates =
    kind === 'private_production'
      ? [(v as PrivateProductionInput).preferred_date, ...(v as PrivateProductionInput).alternative_dates]
      : [...(v as AvailabilityInput).preferred_dates, (v as AvailabilityInput).from_date, (v as AvailabilityInput).to_date];
  const known = dates.filter((d): d is string => !!d).sort();
  return { earliest: known[0] ?? null, latest: known[known.length - 1] ?? null };
}

export const enquiryUpdateSchema = z.object({
  status: z.enum(['new', 'in_review', 'quoted', 'invited', 'closed', 'spam']).optional(),
  internal_notes: optText(5000),
});

export const ENQUIRY_STATUS_LABELS: Record<string, string> = {
  new: 'New',
  in_review: 'In review',
  quoted: 'Quoted',
  invited: 'Invited to a date',
  closed: 'Closed',
  spam: 'Spam',
};
export const WEEKDAY_LABELS: Record<(typeof WEEKDAYS)[number], string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
export const TIME_LABELS: Record<(typeof TIMES)[number], string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', any: 'Any time' };
export { WEEKDAYS, TIMES };
