import { z } from 'zod';

/** Request bodies for the Creative admin API. Money is whole pence; percentages are basis points. */

const pence = z.number().int().min(0).max(100_000_000);
const optPence = pence.nullable().optional();
const bp = z.number().int().min(0).max(10000);
const count = z.number().int().min(0).max(10000);
const text = (max = 2000) => z.string().trim().max(max);
const optText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));
const uuid = z.string().uuid();
const slug = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case letters, numbers and dashes');
const url = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => v === '' || v.startsWith('/') || /^https:\/\//.test(v), 'Use an https:// link or a site path')
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));
const instant = z
  .string()
  .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Not a valid date and time')
  .nullable()
  .optional()
  .transform((v) => (v ? new Date(v).toISOString() : null));

export const METHODS = ['in_person', 'remote', 'private'] as const;
export const DAY_METHODS = ['in_person', 'remote'] as const;

export const packageVersionSchema = z
  .object({
    name: text(120).min(2),
    summary: optText(400),
    description: optText(5000),
    pricing: z.enum(['fixed', 'from']),
    price_pence: pence,
    promo_price_pence: optPence,
    promo_starts_at: instant,
    promo_ends_at: instant,
    model_count: count.max(20),
    session_minutes: z.number().int().min(10).max(1440).nullable().optional(),
    outfits: count.max(100).nullable().optional(),
    photos: count,
    videos: count,
    campaign_film: z.boolean(),
    creative_direction: z.boolean(),
    consultation: z.boolean(),
    studio_included: z.boolean(),
    exclusive: z.boolean(),
    licence: optText(500),
    delivery_days: z.number().int().min(1).max(365).nullable().optional(),
    methods: z.array(z.enum(METHODS)).min(1),
    deposit_bp: bp.nullable().optional(),
    vat_treatment: z.enum(['not_registered', 'standard']),
    min_margin_bp: bp.nullable().optional(),
    min_bookings_half_day: z.number().int().min(1).max(100).nullable().optional(),
    min_bookings_full_day: z.number().int().min(1).max(100).nullable().optional(),
    inclusions: z.array(text(200).min(1)).max(30),
    addon_ids: z.array(uuid).max(100),
    image_url: url,
    visibility: z.enum(['public', 'unlisted']),
  })
  .refine((v) => v.promo_price_pence == null || v.promo_price_pence < v.price_pence, {
    message: 'The promotional price must be lower than the price',
    path: ['promo_price_pence'],
  })
  .refine((v) => !v.promo_starts_at || !v.promo_ends_at || v.promo_ends_at > v.promo_starts_at, {
    message: 'The promotion must end after it starts',
    path: ['promo_ends_at'],
  });

export const packageCreateSchema = z.object({ slug, version: packageVersionSchema });

export const packagePatchSchema = z.object({
  status: z.enum(['draft', 'published', 'archived']).optional(),
  featured: z.boolean().optional(),
  display_order: z.number().int().min(0).max(10000).optional(),
});

export const duplicateSchema = z.object({ slug });

export const addonSchema = z
  .object({
    slug,
    name: text(120).min(2),
    description: optText(2000),
    pricing: z.enum(['fixed', 'per_unit', 'from', 'quote']),
    price_pence: optPence,
    supplier_cost_pence: optPence,
    cost_confirmed: z.boolean(),
    max_quantity: z.number().int().min(1).max(100),
    package_ids: z.array(uuid).max(100),
    methods: z.array(z.enum(METHODS)).min(1),
    extra_minutes: count.max(600),
    extra_photos: count.max(1000),
    extra_videos: count.max(100),
    landscape_edits: count.max(100),
    needs_approval: z.boolean(),
    status: z.enum(['active', 'hidden', 'archived']),
    image_url: url,
    display_order: z.number().int().min(0).max(10000),
  })
  .refine((v) => v.pricing === 'quote' || v.price_pence != null, { message: 'Set a price, or choose "on quotation"', path: ['price_pence'] });

export const locationSchema = z.object({
  name: text(120).min(2),
  address: optText(500),
  city: optText(120),
  contact: optText(500),
  hourly_pence: optPence,
  half_day_pence: optPence,
  full_day_pence: optPence,
  full_day_minutes: z.number().int().min(60).max(1440),
  equipment: optText(2000),
  equipment_pence: optPence,
  capacity: z.number().int().min(1).max(1000).nullable().optional(),
  facilities: optText(2000),
  accessibility: optText(2000),
  booking_terms: optText(2000),
  deposit_terms: optText(2000),
  cancellation_terms: optText(2000),
  insurance_requirements: optText(2000),
  costs_confirmed: z.boolean(),
  status: z.enum(['active', 'archived']),
  internal_notes: optText(5000),
});

export const supplierSchema = z.object({
  name: text(120).min(2),
  category: z.enum(['photographer', 'videographer', 'makeup', 'hair', 'stylist', 'studio', 'other']),
  contact_name: optText(120),
  email: z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === '' || z.string().email().safeParse(v).success, 'Not a valid email')
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  phone: optText(40),
  vat_registered: z.boolean().nullable().optional(),
  payment_terms: optText(1000),
  cancellation_terms: optText(1000),
  insurance: optText(1000),
  turnaround: optText(500),
  status: z.enum(['active', 'archived']),
  internal_notes: optText(5000),
});

export const supplierRateSchema = z.object({
  label: text(80).min(1),
  minutes: z.number().int().min(15).max(1440),
  base_pence: pence,
  included_photos: count,
  included_videos: count,
  extra_photo_pence: optPence,
  extra_video_pence: optPence,
  landscape_edit_pence: optPence,
  confirmed: z.boolean(),
  status: z.enum(['active', 'archived']),
});

export const modelProfileSchema = z.object({
  eligible: z.boolean(),
  categories: z.array(text(60).min(1)).max(30),
  measurements: z.record(z.string().max(40), z.string().trim().max(40)).refine((m) => Object.keys(m).length <= 20, 'Too many measurements'),
  experience: optText(2000),
  public_bio: optText(2000),
  portfolio_urls: z.array(z.string().trim().max(1000).refine((v) => v.startsWith('/') || /^https:\/\//.test(v), 'Use https:// links')).max(30),
  hourly_pence: optPence,
  half_day_pence: optPence,
  full_day_pence: optPence,
  overtime_hourly_pence: optPence,
  commission_bp: bp.nullable().optional(),
  usage_policy: z.enum(['commissioned', 'uncommissioned', 'negotiated']),
  usage_pence: optPence,
  direct_engagement: z.boolean(),
  base_location: optText(120),
  travel_notes: optText(1000),
  package_ids: z.array(uuid).max(100),
  internal_notes: optText(5000),
  // Shown on the /creative landing page (eligible models only)
  featured: z.boolean().optional().default(false),
  display_order: z.number().int().min(0).max(10000).optional().default(0),
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** Fields of a day that don't move it in time */
export const dayDetailsSchema = z.object({
  title: text(120).min(2),
  theme: optText(120),
  public_description: optText(3000),
  internal_notes: optText(5000),
  location_id: uuid.nullable().optional(),
  format: z.enum(['half_day', 'full_day']),
  setup_minutes: count.max(600),
  changeover_minutes: count.max(600),
  pack_down_minutes: count.max(600),
  package_ids: z.array(uuid).max(50),
  methods: z.array(z.enum(DAY_METHODS)).min(1),
  casting_policy: z.enum(['fixed', 'customer_choice', 'admin_led']),
  capacity: z.number().int().min(1).max(100).nullable().optional(),
  min_bookings: z.number().int().min(1).max(100).nullable().optional(),
  min_revenue_pence: optPence,
  min_margin_bp: bp.nullable().optional(),
  auto_confirm: z.boolean(),
  booking_deadline: instant,
  payment_deadline: instant,
  garment_deadline: instant,
  brief_deadline: instant,
  /** When everyone can book; partners earlier (6c). Left out: unchanged */
  public_booking_from: instant,
  deposit_bp: bp.nullable().optional(),
  photographer_rate_id: uuid.nullable().optional(),
  videographer_rate_id: uuid.nullable().optional(),
  studio_pence: optPence,
  equipment_pence: pence,
  management_pence: pence,
  shipping_pence: pence,
  other_pence: pence,
  margin_override_reason: optText(1000),
});

export const dayWhenSchema = z.object({ date, start: time, end: time });

export const dayCreateSchema = dayDetailsSchema.extend({ when: dayWhenSchema });

export const dayUpdateSchema = dayDetailsSchema.extend({ when: dayWhenSchema.optional() });

export const dayStatusSchema = z.object({
  status: z.enum(['draft', 'open', 'confirmed', 'closed', 'postponed', 'cancelled', 'completed']).optional(),
  published: z.boolean().optional(),
  /** Needed to confirm a day below the warning margin */
  override_reason: optText(1000),
});

export const slotPlanSchema = z.object({
  session_minutes: z.number().int().min(10).max(600),
  breaks: z.array(z.object({ start: time, minutes: z.number().int().min(5).max(240) })).max(6),
});

export const rosterAddSchema = z.object({ talent_id: uuid });

export const rosterTermsSchema = z.object({ paid_minutes: z.number().int().min(0).max(1440).nullable() });

export const dayDuplicateSchema = z.object({ date });

/** A draft day from a matching suggestion (6b) */
export const draftDaySchema = z.object({
  date,
  start: time,
  end: time,
  format: z.enum(['half_day', 'full_day']),
  methods: z.array(z.enum(DAY_METHODS)).min(1),
  package_id: uuid.nullable(),
  talent_ids: z.array(uuid).max(20),
  enquiry_ids: z.array(uuid).min(1).max(50),
});

export const linkRequestsSchema = z.object({ enquiry_ids: z.array(uuid).min(1).max(50) });
