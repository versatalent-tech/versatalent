/**
 * VersaTalent Creative bookings (migration 053).
 *
 * A customer books one session of a published production day. Everything
 * is checked here against the live catalogue (prices never come from the
 * browser), then held in one database transaction: creative_booking_hold
 * locks the session, refuses one that's taken, and holds the chosen models
 * in the central schedule. A partial unique index is the final backstop.
 *
 * Payments go through SumUp Hosted Checkout and count only after we read
 * the checkout back from SumUp (creative_payment_received counts each one
 * once). A day is never confirmed by payments: that's an admin's decision.
 */
import { randomBytes, randomUUID } from 'crypto';
import { sql } from '../client';
import { getPlatformSettings, isFeatureEnabled } from './platform-settings';
import { getSiteContent } from './creative-public';
import { addonBookable, amountDueNow, effectiveDepositBp, newBookingReference, priceBooking } from '../../creative/booking-pricing';
import type { BookingRequest } from '../../creative/booking-schemas';
import { publicDayState, type PublicDayState } from '../../creative/public-status';
import { createHostedCheckout, getCheckout, judgeOnlineCheckout } from '../../services/sumup';
import { notifyCreativeAdmins, notifyCreativeBookingPaid } from '../../notifications/notify';
import { creativeExtraPaid } from '../../notifications/team-messages';
import { checkDayMinimumForBooking } from './creative-production';
import { partnerTerms, type PartnerTerms } from './creative-partnerships';
import { resolveModelDetails } from '@/lib/creative/talent-profile';
import { bookingOpens, partnerPrice } from '../../creative/partnerships';

export type BookingErrorCode =
  | 'NOT_FOUND'
  | 'QUOTE_CLOSED'
  | 'QUOTE_MODEL_UNAVAILABLE'
  | 'REQUEST_CLOSED'
  | 'PACKAGE_UNAVAILABLE'
  | 'METHOD_UNAVAILABLE'
  | 'BOOKING_CLOSED'
  | 'SLOT_TAKEN'
  | 'MODEL_UNAVAILABLE'
  | 'MODELS_REQUIRED'
  | 'ADDON_UNAVAILABLE'
  | 'DEPOSIT_UNAVAILABLE'
  | 'NOT_READY'
  | 'NOTHING_TO_PAY'
  | 'HOLD_LIMIT'
  | 'INVALID_STATUS'
  | 'OFFER_NOT_ALLOWED'
  | 'OFFER_REPLY_BY'
  | 'OFFER_CLOSED'
  | 'REFUND_TOO_MUCH'
  | 'REFUND_DUPLICATE'
  | 'PAYMENT_TOO_MUCH'
  | 'PAYMENT_DUPLICATE'
  | 'BRIEF_UNAVAILABLE'
  | 'BRIEF_LOCKED'
  | 'BRIEF_NOTHING_TO_REVIEW'
  | 'BRIEF_EMPTY'
  | 'FILE_LIMIT'
  | 'FILE_TYPE'
  | 'FILE_TOO_BIG'
  | 'GARMENTS_NOT_REMOTE'
  | 'GARMENTS_LOCKED'
  | 'GARMENTS_NONE'
  | 'GARMENTS_LIMIT'
  | 'GARMENTS_NOT_RECEIVED'
  | 'GARMENTS_NOT_RETURNED'
  | 'ISSUE_INVALID'
  | 'SWAP_UNAVAILABLE'
  | 'GALLERY_NOT_OPEN'
  | 'GALLERY_CANNOT_OPEN'
  | 'PROOF_UPLOAD_INVALID'
  | 'PROOF_LIMIT'
  | 'MEDIA_STORAGE_OFF'
  | 'SELECTION_CLOSED'
  | 'SELECTION_EMPTY'
  | 'SELECTION_VIDEO'
  | 'FINAL_UPLOAD_INVALID'
  | 'FINAL_LIMIT'
  | 'DELIVERY_BLOCKED'
  | 'DELIVERY_NOT_READY'
  | 'REVISION_OPEN'
  | 'REVISION_CLOSED'
  | 'LICENCE_NOT_READY'
  | 'USAGE_OPEN'
  | 'USAGE_CLOSED'
  | 'NO_CREDIT'
  | 'CREDIT_NOT_ELIGIBLE'
  | 'NOT_YET_OPEN';

const MESSAGES: Record<BookingErrorCode, [string, number]> = {
  NOT_FOUND: ['Booking not found', 404],
  PACKAGE_UNAVAILABLE: ['This package can’t be booked online. Choose another, or request a private production.', 400],
  METHOD_UNAVAILABLE: ['That way of taking part isn’t available for this package or date', 400],
  BOOKING_CLOSED: ['This production date is no longer taking bookings', 409],
  SLOT_TAKEN: ['Sorry, someone has just taken that session. Please choose another.', 409],
  MODEL_UNAVAILABLE: ['A model you chose is no longer available for that session. Please choose again.', 409],
  MODELS_REQUIRED: ['Choose your models for this session', 400],
  ADDON_UNAVAILABLE: ['An additional service you chose isn’t available for this booking', 400],
  DEPOSIT_UNAVAILABLE: ['A deposit isn’t available for this booking. Please pay in full.', 400],
  NOT_READY: ['Online booking isn’t ready yet. Please contact us to book.', 503],
  NOTHING_TO_PAY: ['There is nothing to pay on this booking now', 409],
  HOLD_LIMIT: ['This booking has been held several times without payment. Please start a new booking.', 409],
  INVALID_STATUS: ['This booking can’t be changed now', 409],
  OFFER_NOT_ALLOWED: ['Another session can only be offered for a postponed booking, or one that needs sorting out, with no other offer open', 409],
  OFFER_REPLY_BY: ['The reply-by date must be in the future, at least 2 days before the session, and before the day’s booking deadline', 400],
  OFFER_CLOSED: ['This offer is no longer open', 409],
  REFUND_TOO_MUCH: ['That is more than was paid and not yet refunded', 400],
  REFUND_DUPLICATE: ['That SumUp refund reference is already recorded', 409],
  PAYMENT_TOO_MUCH: ['That would be more than the booking total', 400],
  PAYMENT_DUPLICATE: ['That payment reference is already recorded', 409],
  BRIEF_UNAVAILABLE: ['The creative brief opens once your session is reserved', 409],
  BRIEF_LOCKED: ['The deadline for this brief has passed. Send us a change request instead.', 409],
  BRIEF_NOTHING_TO_REVIEW: ['There is no submitted brief waiting for a decision', 409],
  BRIEF_EMPTY: ['Fill in at least your objectives and shot list before you submit', 400],
  FILE_LIMIT: ['You can add up to 10 files to a brief. Remove one first.', 409],
  FILE_TYPE: ['Upload a JPEG, PNG or WebP image, or a PDF', 400],
  FILE_TOO_BIG: ['Files can be up to 5 MB', 400],
  GARMENTS_NOT_REMOTE: ['Garment tracking is for remote productions', 409],
  GARMENTS_LOCKED: ['We’ve received your items, so the list can’t be changed online. Contact us if something’s wrong.', 409],
  GARMENTS_NONE: ['Add the items you’re sending first', 400],
  GARMENTS_LIMIT: ['That’s the most this booking can have', 409],
  GARMENTS_NOT_RECEIVED: ['Record the items as received first', 409],
  GARMENTS_NOT_RETURNED: ['Record the return first', 409],
  ISSUE_INVALID: ['Check the issue details', 400],
  SWAP_UNAVAILABLE: ['This change has already been answered or is no longer open', 409],
  GALLERY_NOT_OPEN: ['Your proof gallery isn’t open at the moment', 409],
  GALLERY_CANNOT_OPEN: ['The proof gallery can’t be opened yet', 409],
  PROOF_UPLOAD_INVALID: ['That file didn’t arrive as expected. Please upload it again.', 400],
  PROOF_LIMIT: ['This gallery already has the most proofs allowed', 409],
  MEDIA_STORAGE_OFF: ['Media storage isn’t set up yet', 503],
  SELECTION_CLOSED: ['Your selection can’t be changed now. Contact us if you need to change it.', 409],
  SELECTION_EMPTY: ['Choose at least one photograph first', 400],
  SELECTION_VIDEO: ['Videos aren’t chosen here: your package’s edited videos come as agreed', 400],
  FINAL_UPLOAD_INVALID: ['That file isn’t what it says it is, or it didn’t finish uploading. Try again.', 400],
  FINAL_LIMIT: ['This booking already has the most final files allowed', 409],
  DELIVERY_BLOCKED: ['The files can’t be delivered yet', 409],
  DELIVERY_NOT_READY: ['Your content isn’t ready yet', 409],
  REVISION_OPEN: ['You already have a change request open. We’ll reply to it first.', 409],
  REVISION_CLOSED: ['That request has already been answered', 409],
  LICENCE_NOT_READY: ['Your licence starts when your content is delivered', 409],
  USAGE_OPEN: ['You already have a usage request with us. We’ll answer it first.', 409],
  USAGE_CLOSED: ['That request has already been answered', 409],
  QUOTE_CLOSED: ['This quotation can no longer be accepted. Please contact us for an updated one.', 409],
  QUOTE_MODEL_UNAVAILABLE: ['A model in this quotation is no longer free on that date. We’ve been told and will send you an updated quotation.', 409],
  REQUEST_CLOSED: ['This payment request has already been paid or cancelled', 409],
  NO_CREDIT: ['You have no partnership credits left to use', 409],
  CREDIT_NOT_ELIGIBLE: ['Your partnership credits can’t pay for this package', 400],
  NOT_YET_OPEN: ['Booking for this date hasn’t opened yet', 409],
};

export class BookingError extends Error {
  readonly status: number;
  constructor(readonly code: BookingErrorCode, message?: string) {
    super(message ?? MESSAGES[code][0]);
    this.name = 'BookingError';
    this.status = MESSAGES[code][1];
  }
}

/** Database errors from the booking functions, as BookingError; anything else is rethrown */
export function bookingRethrow(error: unknown): never {
  if (error instanceof BookingError) throw error;
  const message = error instanceof Error ? error.message : '';
  for (const code of Object.keys(MESSAGES) as BookingErrorCode[]) {
    if (message === code || message.endsWith(`: ${code}`)) throw new BookingError(code);
  }
  if (/uq_creative_bookings_live_slot/.test(message)) throw new BookingError('SLOT_TAKEN');
  if (/talent_schedule_no_overlapping_sessions|talent_schedule_no_double_booking/.test(message)) throw new BookingError('MODEL_UNAVAILABLE');
  throw error;
}

/** Each payment attempt renews the hold, a few times at most, so nobody can hold a session forever */
const MAX_HOLDS = 4;

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

// ---------------------------------------------------------------------------
// What the booking form offers
// ---------------------------------------------------------------------------

export interface BookablePackage {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  pricePence: number;
  promoPricePence: number | null;
  modelCount: number;
  sessionMinutes: number | null;
  outfits: number | null;
  photos: number;
  videos: number;
  licence: string | null;
  deliveryDays: number | null;
  methods: ('in_person' | 'remote')[];
  inclusions: string[];
  depositBp: number | null;
}

export interface BookableSession {
  id: string;
  startsAt: string;
  endsAt: string;
  free: boolean;
  packageIds: string[];
}

export interface BookableModel {
  id: string;
  name: string;
  imageSrc: string | null;
  categories: string[];
  measurements: Record<string, string>;
  experience: string | null;
  portfolio: string[];
}

export interface BookableDay {
  id: string;
  title: string;
  theme: string | null;
  description: string | null;
  startsAt: string;
  endsAt: string;
  city: string | null;
  locationName: string | null;
  methods: ('in_person' | 'remote')[];
  packageIds: string[];
  castingPolicy: 'fixed' | 'customer_choice' | 'admin_led';
  depositBp: number | null;
  paymentDeadline: string | null;
  bookingDeadline: string | null;
  garmentDeadline: string | null;
  /** Partners only: the day opens to everyone at this time (6c) */
  earlyUntil: string | null;
  state: PublicDayState;
  sessions: BookableSession[];
  models: BookableModel[];
}

export interface BookableAddon {
  id: string;
  name: string;
  description: string | null;
  pricing: 'fixed' | 'per_unit';
  pricePence: number;
  maxQuantity: number;
  /** For each package id, the methods it can be added to */
  eligible: Record<string, ('in_person' | 'remote')[]>;
}

export interface BookingOptions {
  /** The signed-in customer's partnership terms, if they're an active partner (6c) */
  partner: { credits: number; packageIds: string[]; repeatDiscountBp: number } | null;
  packages: BookablePackage[];
  days: BookableDay[];
  addons: BookableAddon[];
  platformDepositBp: number;
  vatRegistered: boolean;
  termsText: string | null;
}

const ONLINE_METHODS = ['in_person', 'remote'] as const;

/** Packages, upcoming bookable days with their sessions and models, and add-ons: public fields only */
export async function getBookingOptions(now: Date = new Date(), customerId: string | null = null): Promise<BookingOptions> {
  const partner = customerId ? await partnerTerms(customerId) : null;
  // Days open to everyone, or to partners this many days earlier (6c)
  const earlyMs = (partner?.earlyBookingDays ?? 0) * 86_400_000;
  const openBy = new Date(now.getTime() + earlyMs).toISOString();
  const [settings, content, pkgRows, dayRows, sessionRows, modelRows, addonRows] = await Promise.all([
    getPlatformSettings(),
    getSiteContent(),
    sql`
      SELECT p.id, p.slug, v.name, v.summary, v.price_pence,
             CASE WHEN v.promo_price_pence IS NOT NULL AND (v.promo_starts_at IS NULL OR v.promo_starts_at <= now())
                       AND (v.promo_ends_at IS NULL OR v.promo_ends_at > now()) THEN v.promo_price_pence END AS promo_price_pence,
             v.model_count, v.session_minutes, v.outfits, v.photos, v.videos, v.licence, v.delivery_days, v.methods,
             v.inclusions, v.deposit_bp, v.addon_ids
      FROM creative_packages p JOIN creative_package_versions v ON v.id = p.current_version_id
      WHERE p.status = 'published' AND v.visibility = 'public' AND v.pricing = 'fixed' AND NOT v.exclusive
        AND v.methods && ARRAY['in_person', 'remote']
      ORDER BY p.display_order, v.price_pence
    `,
    sql`
      SELECT d.id, d.title, d.theme, d.public_description, d.starts_at, d.ends_at, d.status, d.methods, d.package_ids,
             d.casting_policy, d.deposit_bp, d.payment_deadline, d.booking_deadline, d.garment_deadline, d.public_booking_from,
             l.city, l.name AS location_name
      FROM creative_production_days d LEFT JOIN creative_locations l ON l.id = d.location_id
      WHERE d.published AND d.status IN ('open', 'confirmed') AND d.starts_at > ${now.toISOString()}
        AND (d.booking_deadline IS NULL OR d.booking_deadline > ${now.toISOString()})
        AND (d.public_booking_from IS NULL OR d.public_booking_from <= ${openBy})
      ORDER BY d.starts_at
    `,
    sql`
      SELECT s.id, s.day_id, s.starts_at, s.ends_at, s.package_ids, s.status,
             creative_slot_taken(s.id, NULL) AS taken
      FROM creative_time_slots s JOIN creative_production_days d ON d.id = s.day_id
      WHERE s.kind = 'session' AND d.published AND d.status IN ('open', 'confirmed') AND d.starts_at > ${now.toISOString()}
      ORDER BY s.starts_at
    `,
    sql`
      SELECT r.day_id, t.id, t.name, t.image_src, t.bio, t.location, t.industry_details, t.portfolio,
             cp.categories, cp.measurements, cp.experience, cp.portfolio_urls
      FROM creative_production_roster r
      JOIN creative_production_days d ON d.id = r.day_id
      JOIN talents t ON t.id = r.talent_id
      JOIN talent_creative_profiles cp ON cp.talent_id = t.id
      WHERE r.status = 'active' AND cp.eligible AND t.industry = 'modeling' AND t.is_active IS NOT FALSE
        AND d.published AND d.status IN ('open', 'confirmed') AND d.starts_at > ${now.toISOString()}
      ORDER BY t.name
    `,
    sql`
      SELECT id, name, description, pricing, price_pence, supplier_cost_pence, cost_confirmed, max_quantity, extra_minutes,
             needs_approval, package_ids, methods, status
      FROM creative_addons WHERE status = 'active' ORDER BY display_order, name
    `,
  ]);

  const packages: BookablePackage[] = pkgRows.map((r: any) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    summary: r.summary,
    pricePence: r.price_pence,
    promoPricePence: r.promo_price_pence,
    modelCount: r.model_count,
    sessionMinutes: r.session_minutes,
    outfits: r.outfits,
    photos: r.photos,
    videos: r.videos,
    licence: r.licence,
    deliveryDays: r.delivery_days,
    methods: (r.methods as string[]).filter((m): m is 'in_person' | 'remote' => (ONLINE_METHODS as readonly string[]).includes(m)),
    inclusions: r.inclusions ?? [],
    depositBp: r.deposit_bp,
  }));
  const packageAddonIds = new Map<string, string[]>(pkgRows.map((r: any) => [r.id, r.addon_ids ?? []]));

  const days: BookableDay[] = dayRows.map((d: any) => {
    const sessions = sessionRows
      .filter((s: any) => s.day_id === d.id)
      .map((s: any) => ({
        id: s.id,
        startsAt: iso(s.starts_at)!,
        endsAt: iso(s.ends_at)!,
        free: s.status === 'open' && !s.taken && new Date(s.starts_at) > now,
        packageIds: (s.package_ids?.length ? s.package_ids : d.package_ids) as string[],
      }));
    const free = sessions.filter((s: BookableSession) => s.free).length;
    return {
      id: d.id,
      title: d.title,
      theme: d.theme,
      description: d.public_description,
      startsAt: iso(d.starts_at)!,
      endsAt: iso(d.ends_at)!,
      city: d.city,
      locationName: d.location_name,
      methods: d.methods,
      packageIds: d.package_ids,
      castingPolicy: d.casting_policy,
      depositBp: d.deposit_bp,
      paymentDeadline: iso(d.payment_deadline),
      bookingDeadline: iso(d.booking_deadline),
      garmentDeadline: iso(d.garment_deadline),
      earlyUntil: d.public_booking_from && new Date(d.public_booking_from) > now ? iso(d.public_booking_from) : null,
      state: publicDayState(
        { status: d.status, startsAt: iso(d.starts_at)!, bookingDeadline: iso(d.booking_deadline), totalSessions: sessions.length, openSessions: free, bookingOn: true },
        now
      ),
      sessions,
      models: modelRows
        .filter((m: any) => m.day_id === d.id)
        .map((m: any) => {
          const details = resolveModelDetails(m, m);
          return {
            id: m.id,
            name: m.name,
            imageSrc: m.image_src,
            categories: m.categories ?? [],
            measurements: details.measurements,
            experience: m.experience,
            portfolio: details.portfolio,
          };
        }),
    };
  });

  const addons: BookableAddon[] = addonRows
    .map((a: any) => {
      const eligible: Record<string, ('in_person' | 'remote')[]> = {};
      for (const p of packages) {
        const methods = ONLINE_METHODS.filter((method) =>
          addonBookable(addonFacts(a), { packageId: p.id, packageAddonIds: packageAddonIds.get(p.id) ?? [], addonId: a.id, method })
        );
        if (methods.length) eligible[p.id] = [...methods];
      }
      return {
        id: a.id,
        name: a.name,
        description: a.description,
        pricing: a.pricing,
        pricePence: a.price_pence,
        maxQuantity: a.max_quantity,
        eligible,
      };
    })
    .filter((a: BookableAddon) => Object.keys(a.eligible).length > 0);

  return {
    partner: partner ? { credits: partner.credits, packageIds: partner.packageIds, repeatDiscountBp: partner.repeatDiscountBp } : null,
    packages,
    days,
    addons,
    platformDepositBp: Number(settings['creative.deposit_bp'].value),
    vatRegistered: settings['creative.vat_registered'].value === true,
    termsText: content.booking_terms?.text ?? null,
  };
}

function addonFacts(a: any) {
  return {
    status: a.status,
    pricing: a.pricing,
    pricePence: a.price_pence,
    supplierCostPence: a.supplier_cost_pence,
    costConfirmed: a.cost_confirmed,
    extraMinutes: a.extra_minutes,
    needsApproval: a.needs_approval,
    packageIds: a.package_ids ?? [],
    methods: a.methods ?? [],
  };
}

// ---------------------------------------------------------------------------
// Making a booking
// ---------------------------------------------------------------------------

/** Check a booking request against the live catalogue, price it, and hold the session for 15 minutes */
export async function createBooking(customerId: string, req: BookingRequest): Promise<{ id: string; reference: string; holdExpiresAt: string | null; reserved: boolean }> {
  const settings = await getPlatformSettings();
  const content = await getSiteContent();
  const terms = content.booking_terms?.text;
  if (!terms) throw new BookingError('NOT_READY');

  const pkgRows = await sql`
    SELECT p.id AS package_id, v.*,
           CASE WHEN v.promo_price_pence IS NOT NULL AND (v.promo_starts_at IS NULL OR v.promo_starts_at <= now())
                     AND (v.promo_ends_at IS NULL OR v.promo_ends_at > now()) THEN v.promo_price_pence END AS promo_now
    FROM creative_packages p JOIN creative_package_versions v ON v.id = p.current_version_id
    WHERE p.slug = ${req.package_slug} AND p.status = 'published' AND v.visibility = 'public' AND v.pricing = 'fixed' AND NOT v.exclusive
  `;
  const version = pkgRows[0];
  if (!version) throw new BookingError('PACKAGE_UNAVAILABLE');
  if (!version.methods.includes(req.method)) throw new BookingError('METHOD_UNAVAILABLE');

  const slotRows = await sql`
    SELECT s.id, s.starts_at, s.ends_at, s.kind, s.package_ids, d.id AS day_id, d.package_ids AS day_packages, d.methods AS day_methods,
           d.casting_policy, d.deposit_bp, d.payment_deadline, d.published, d.status, d.booking_deadline, d.starts_at AS day_starts,
           d.public_booking_from
    FROM creative_time_slots s JOIN creative_production_days d ON d.id = s.day_id
    WHERE s.id = ${req.slot_id}
  `;
  const slot = slotRows[0];
  if (!slot || slot.kind !== 'session' || !slot.published || !['open', 'confirmed'].includes(slot.status)) throw new BookingError('BOOKING_CLOSED');

  // Partners may book before a day opens to everyone (6c)
  const partner: PartnerTerms | null = (await isFeatureEnabled('creative_partnerships')) ? await partnerTerms(customerId) : null;
  if (slot.public_booking_from) {
    const opens = bookingOpens(new Date(slot.public_booking_from), partner?.earlyBookingDays ?? null)!;
    if (opens > new Date()) {
      throw new BookingError('NOT_YET_OPEN', `Booking for this date opens on ${opens.toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`);
    }
  }
  if (req.use_credit) {
    if (!partner) throw new BookingError('NO_CREDIT');
    if (!partner.packageIds.includes(version.package_id)) throw new BookingError('CREDIT_NOT_ELIGIBLE');
    if (partner.credits < 1) throw new BookingError('NO_CREDIT');
  }
  const slotPackages: string[] = slot.package_ids?.length ? slot.package_ids : slot.day_packages;
  if (!slotPackages.includes(version.package_id)) throw new BookingError('PACKAGE_UNAVAILABLE', 'This package isn’t offered in that session');
  if (!slot.day_methods.includes(req.method)) throw new BookingError('METHOD_UNAVAILABLE');

  // Models: chosen by the customer, everyone on the day (fixed casting), or preferences for the team
  const roster = await sql`
    SELECT t.id, t.name FROM creative_production_roster r
    JOIN talents t ON t.id = r.talent_id JOIN talent_creative_profiles cp ON cp.talent_id = t.id
    WHERE r.day_id = ${slot.day_id} AND r.status = 'active' AND cp.eligible AND t.industry = 'modeling' AND t.is_active IS NOT FALSE
  `;
  const rosterIds = new Set<string>(roster.map((r: any) => r.id as string));
  let casting: 'chosen' | 'fixed' | 'preferences';
  let modelIds: string[] = [];
  let preferredIds: string[] = [];
  if (slot.casting_policy === 'customer_choice') {
    casting = 'chosen';
    modelIds = [...new Set(req.models)];
    const needed = Math.min(version.model_count, rosterIds.size);
    if (version.model_count > 0 && modelIds.length === 0) throw new BookingError('MODELS_REQUIRED');
    if (modelIds.length > Math.max(version.model_count, 0) || modelIds.length < needed) {
      throw new BookingError('MODELS_REQUIRED', `Choose ${version.model_count === 1 ? 'one model' : `${needed} models`} for this package`);
    }
    if (modelIds.some((id) => !rosterIds.has(id))) throw new BookingError('MODEL_UNAVAILABLE');
  } else if (slot.casting_policy === 'fixed') {
    casting = 'fixed';
    modelIds = [...rosterIds] as string[];
  } else {
    casting = 'preferences';
    preferredIds = [...new Set(req.models)].filter((id) => rosterIds.has(id));
  }

  // Add-ons, priced from the catalogue
  const addonRows = req.addons.length
    ? await sql`SELECT * FROM creative_addons WHERE id = ANY(${req.addons.map((a) => a.id)})`
    : [];
  const addonLines = req.addons.map((choice) => {
    const a = addonRows.find((r: any) => r.id === choice.id);
    if (!a || !addonBookable(addonFacts(a), { packageId: version.package_id, packageAddonIds: version.addon_ids ?? [], addonId: a.id, method: req.method })) {
      throw new BookingError('ADDON_UNAVAILABLE');
    }
    const quantity = a.pricing === 'fixed' ? 1 : choice.quantity;
    if (quantity > a.max_quantity) throw new BookingError('ADDON_UNAVAILABLE', `${a.name}: at most ${a.max_quantity}`);
    return { addon: a, quantity };
  });

  // A credit pays for the package; otherwise partners get their discount on it (6c)
  const listPence: number = version.promo_now ?? version.price_pence;
  const useCredit = req.use_credit && !!partner;
  const discountBp = !useCredit && partner ? partner.repeatDiscountBp : 0;
  const packagePence: number = useCredit ? 0 : partnerPrice(listPence, discountBp);
  const price = priceBooking({
    lines: [{ unitPence: packagePence, quantity: 1 }, ...addonLines.map((l) => ({ unitPence: l.addon.price_pence as number, quantity: l.quantity }))],
    depositBp: effectiveDepositBp(slot.deposit_bp, version.deposit_bp, Number(settings['creative.deposit_bp'].value)),
    vatRated: version.vat_treatment === 'standard' && settings['creative.vat_registered'].value === true,
    vatRateBp: Number(settings['creative.vat_rate_bp'].value),
  });
  if (price.totalPence <= 0 && !useCredit) throw new BookingError('PACKAGE_UNAVAILABLE');
  // Nothing to pay by card: reserved as soon as the credit is held
  const creditOnly = useCredit && price.totalPence === 0;
  const paymentChoice = creditOnly ? 'full' : req.payment_choice;
  if (paymentChoice === 'deposit' && !price.depositAllowed) throw new BookingError('DEPOSIT_UNAVAILABLE');

  const details = { ...req.details, preferred_model_ids: preferredIds.length ? preferredIds : undefined };

  for (let attempt = 0; attempt < 3; attempt++) {
    const id = randomUUID();
    const reference = newBookingReference((n) => randomBytes(n));
    try {
      const results = await sql.transaction([
        sql`
          UPDATE creative_bookings SET reservation_status = 'expired', updated_at = now()
          WHERE slot_id = ${slot.id} AND reservation_status = 'held' AND hold_expires_at <= now()
        `,
        sql`
          INSERT INTO creative_bookings (
            id, reference, customer_id, day_id, slot_id, session_starts_at, session_ends_at, package_version_id, method,
            reservation_status, hold_expires_at, vat_treatment, subtotal_pence, vat_pence, total_pence, deposit_bp, deposit_pence,
            payment_choice, payment_deadline, details, casting, model_talent_ids, model_preferences, terms_text, terms_accepted_at, credit_value_pence
          ) VALUES (
            ${id}, ${reference}, ${customerId}, ${slot.day_id}, ${slot.id}, ${slot.starts_at}, ${slot.ends_at}, ${version.id}, ${req.method},
            'held', now() + interval '15 minutes', ${version.vat_treatment}, ${price.subtotalPence}, ${price.vatPence}, ${price.totalPence},
            ${price.depositBp}, ${price.depositPence}, ${paymentChoice}, ${slot.payment_deadline}, ${JSON.stringify(details)}::jsonb,
            ${casting}, ${modelIds}::uuid[], ${req.model_preferences ?? null}, ${terms}, now(), ${useCredit ? partner!.creditValuePence : 0}
          )
        `,
        sql`
          INSERT INTO creative_booking_items (booking_id, kind, package_version_id, name, unit_pence, quantity, total_pence, snapshot)
          VALUES (${id}, 'package', ${version.id}, ${version.name}, ${packagePence}, 1, ${packagePence},
                  ${JSON.stringify({ version: version.version, price_pence: version.price_pence, promo: version.promo_now != null, photos: version.photos, videos: version.videos, licence: version.licence, inclusions: version.inclusions, list_pence: listPence, partnership_credit: useCredit || undefined, partner_discount_bp: discountBp || undefined })}::jsonb)
        `,
        ...addonLines.map(
          (l) => sql`
            INSERT INTO creative_booking_items (booking_id, kind, addon_id, name, unit_pence, quantity, total_pence, supplier_cost_pence, snapshot)
            VALUES (${id}, 'addon', ${l.addon.id}, ${l.addon.name}, ${l.addon.price_pence}, ${l.quantity}, ${l.addon.price_pence * l.quantity},
                    ${l.addon.supplier_cost_pence}, ${JSON.stringify({ slug: l.addon.slug, pricing: l.addon.pricing })}::jsonb)
          `
        ),
        sql`SELECT creative_booking_hold(${id}, NULL) AS expires`,
        ...(useCredit
          ? [
              sql`UPDATE creative_bookings SET credit_id = creative_credit_take(${partner!.partnershipId}, ${id}) WHERE id = ${id}`,
              ...(creditOnly
                ? [sql`UPDATE creative_bookings SET payment_status = 'paid' WHERE id = ${id}`, sql`SELECT creative_booking_make_reserved(${id})`]
                : []),
            ]
          : []),
      ]);
      const holdIndex = 2 + 1 + addonLines.length;
      const expires = (results[holdIndex] as any[])[0].expires;
      if (creditOnly) {
        await tellAdmins(id, 'reserved');
        await checkDayMinimumForBooking(id);
        return { id, reference, holdExpiresAt: null, reserved: true };
      }
      return { id, reference, holdExpiresAt: iso(expires)!, reserved: false };
    } catch (error) {
      if (error instanceof Error && /creative_bookings_reference_key/.test(error.message)) continue;
      bookingRethrow(error);
    }
  }
  throw new Error('Could not create a booking reference');
}

// ---------------------------------------------------------------------------
// Reading bookings (customers see only their own)
// ---------------------------------------------------------------------------

export interface CustomerBooking {
  id: string;
  reference: string;
  reservationStatus: 'held' | 'reserved' | 'postponed' | 'needs_resolution' | 'cancelled' | 'expired';
  paymentStatus: string;
  holdExpiresAt: string | null;
  holdLive: boolean;
  method: 'in_person' | 'remote';
  packageName: string;
  dayId: string;
  dayTitle: string;
  /** Editing and delivery (Phase 5) */
  editingStatus: string;
  completedAt: string | null;
  dayStatus: string;
  dayStartsAt: string;
  sessionStartsAt: string;
  sessionEndsAt: string;
  location: string | null;
  garmentDeadline: string | null;
  paymentDeadline: string | null;
  items: { kind: string; name: string; unitPence: number; quantity: number; totalPence: number }[];
  subtotalPence: number;
  discountPence: number;
  vatPence: number;
  totalPence: number;
  depositPence: number;
  paymentChoice: 'deposit' | 'full';
  paidPence: number;
  refundedPence: number;
  dueNowPence: number;
  balancePence: number;
  casting: 'chosen' | 'fixed' | 'preferences';
  models: string[];
  modelPreferences: string | null;
  details: Record<string, unknown>;
  termsText: string;
  termsAcceptedAt: string;
  payments: { kind: string; amountPence: number; outcome: string; createdAt: string; paidAt: string | null }[];
  refunds: { amountPence: number; createdAt: string }[];
  /** An open offer of another session, while the reply-by date hasn't passed */
  offer: { dayTitle: string; startsAt: string; endsAt: string; location: string | null; replyBy: string; note: string | null } | null;
  cancelReason: string | null;
  createdAt: string;
}

function mapCustomerBooking(r: any, items: any[], payments: any[], refunds: any[] = [], offer: any = null): CustomerBooking {
  const holdLive = r.reservation_status === 'held' && r.hold_expires_at && new Date(r.hold_expires_at) > new Date();
  const dueNow =
    r.reservation_status === 'held' || r.reservation_status === 'expired'
      ? amountDueNow(r.payment_choice, { totalPence: r.total_pence, depositPence: r.deposit_pence }, r.paid_pence)
      : 0;
  return {
    id: r.id,
    reference: r.reference,
    reservationStatus: r.reservation_status,
    paymentStatus: r.payment_status,
    holdExpiresAt: iso(r.hold_expires_at),
    holdLive: !!holdLive,
    method: r.method,
    packageName: r.package_name,
    dayId: r.day_id,
    dayTitle: r.day_title,
    editingStatus: r.editing_status ?? 'not_started',
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
    dayStatus: r.day_status,
    dayStartsAt: iso(r.day_starts_at)!,
    sessionStartsAt: iso(r.session_starts_at)!,
    sessionEndsAt: iso(r.session_ends_at)!,
    location: r.method === 'in_person' ? [r.location_name, r.city].filter(Boolean).join(', ') || null : null,
    garmentDeadline: iso(r.garment_deadline),
    paymentDeadline: iso(r.payment_deadline),
    items: items.map((i) => ({ kind: i.kind, name: i.name, unitPence: i.unit_pence, quantity: i.quantity, totalPence: i.total_pence })),
    subtotalPence: r.subtotal_pence,
    discountPence: r.discount_pence ?? 0,
    vatPence: r.vat_pence,
    totalPence: r.total_pence,
    depositPence: r.deposit_pence,
    paymentChoice: r.payment_choice,
    paidPence: r.paid_pence,
    refundedPence: r.refunded_pence,
    dueNowPence: dueNow,
    balancePence: Math.max(0, r.total_pence - r.paid_pence),
    casting: r.casting,
    models: r.model_names ?? [],
    modelPreferences: r.model_preferences,
    details: r.details ?? {},
    termsText: r.terms_text,
    termsAcceptedAt: iso(r.terms_accepted_at)!,
    payments: payments.map((p) => ({ kind: p.kind, amountPence: p.amount_pence, outcome: p.outcome, createdAt: iso(p.created_at)!, paidAt: iso(p.paid_at) })),
    refunds: refunds.map((f) => ({ amountPence: f.amount_pence, createdAt: iso(f.created_at)! })),
    offer: offer
      ? {
          dayTitle: offer.title,
          startsAt: iso(offer.session_starts_at)!,
          endsAt: iso(offer.session_ends_at)!,
          location: r.method === 'in_person' ? [offer.location_name, offer.city].filter(Boolean).join(', ') || null : null,
          replyBy: iso(offer.reply_by)!,
          note: offer.note,
        }
      : null,
    cancelReason: r.cancel_reason ?? null,
    createdAt: iso(r.created_at)!,
  };
}


/** One booking, only if it belongs to this customer */
export async function getCustomerBooking(customerId: string, reference: string): Promise<CustomerBooking | null> {
  const rows = await sql`
    SELECT b.*, v.name AS package_name, d.title AS day_title, d.status AS day_status, d.starts_at AS day_starts_at,
           d.garment_deadline, l.name AS location_name, l.city,
           (SELECT array_agg(t.name ORDER BY t.name) FROM talents t WHERE t.id = ANY(b.model_talent_ids)) AS model_names
    FROM creative_bookings b
    JOIN creative_package_versions v ON v.id = b.package_version_id
    JOIN creative_production_days d ON d.id = b.day_id
    LEFT JOIN creative_locations l ON l.id = d.location_id
    WHERE b.reference = ${reference} AND b.customer_id = ${customerId}
  `;
  const r = rows[0];
  if (!r) return null;
  const [items, payments, refunds, offers] = await Promise.all([
    sql`SELECT * FROM creative_booking_items WHERE booking_id = ${r.id} ORDER BY kind DESC, created_at`,
    sql`SELECT kind, amount_pence, outcome, created_at, paid_at FROM creative_payments WHERE booking_id = ${r.id} ORDER BY created_at`,
    sql`SELECT amount_pence, created_at FROM creative_refunds WHERE booking_id = ${r.id} ORDER BY created_at`,
    sql`
      SELECT o.*, d.title, l.name AS location_name, l.city
      FROM creative_booking_offers o
      JOIN creative_production_days d ON d.id = o.day_id
      LEFT JOIN creative_locations l ON l.id = d.location_id
      WHERE o.booking_id = ${r.id} AND o.status = 'open' AND o.reply_by > now()
    `,
  ]);
  return mapCustomerBooking(r, items, payments, refunds, offers[0] ?? null);
}

export interface CustomerBookingSummary {
  reference: string;
  reservationStatus: string;
  paymentStatus: string;
  holdLive: boolean;
  packageName: string;
  dayTitle: string;
  dayStatus: string;
  sessionStartsAt: string;
  totalPence: number;
  paidPence: number;
  /** The package was paid with a partnership credit (6c) */
  creditPaid: boolean;
}

export async function listCustomerBookings(customerId: string): Promise<CustomerBookingSummary[]> {
  const rows = await sql`
    SELECT b.reference, b.reservation_status, b.payment_status, b.hold_expires_at, b.session_starts_at, b.total_pence, b.paid_pence,
           v.name AS package_name, d.title AS day_title, d.status AS day_status,
           (to_jsonb(b)->>'credit_id') IS NOT NULL AS credit_paid
    FROM creative_bookings b
    JOIN creative_package_versions v ON v.id = b.package_version_id
    JOIN creative_production_days d ON d.id = b.day_id
    WHERE b.customer_id = ${customerId} AND NOT (b.reservation_status = 'expired' AND b.paid_pence = 0)
    ORDER BY b.session_starts_at DESC
  `;
  return rows.map((r: any) => ({
    reference: r.reference,
    reservationStatus: r.reservation_status,
    paymentStatus: r.payment_status,
    holdLive: r.reservation_status === 'held' && new Date(r.hold_expires_at) > new Date(),
    packageName: r.package_name,
    dayTitle: r.day_title,
    dayStatus: r.day_status,
    sessionStartsAt: iso(r.session_starts_at)!,
    totalPence: r.total_pence,
    paidPence: r.paid_pence,
    creditPaid: !!r.credit_paid,
  }));
}

// ---------------------------------------------------------------------------
// Paying (SumUp Hosted Checkout)
// ---------------------------------------------------------------------------

/**
 * Send the customer to SumUp for what they owe now (their deposit or the
 * full amount). Each attempt holds the session again for 15 minutes, so a
 * slow payment page doesn't lose it, a few times at most.
 */
export async function startBookingPayment(customerId: string, reference: string, origin: string): Promise<{ url: string }> {
  const rows = await sql`SELECT * FROM creative_bookings WHERE reference = ${reference} AND customer_id = ${customerId}`;
  const b = rows[0];
  if (!b) throw new BookingError('NOT_FOUND');
  if (b.reservation_status === 'reserved') return startBalancePayment(b, origin);
  if (!['held', 'expired'].includes(b.reservation_status)) throw new BookingError('INVALID_STATUS');
  const amount = amountDueNow(b.payment_choice, { totalPence: b.total_pence, depositPence: b.deposit_pence }, b.paid_pence);
  if (amount <= 0) throw new BookingError('NOTHING_TO_PAY');
  if (b.hold_count >= MAX_HOLDS) throw new BookingError('HOLD_LIMIT');

  try {
    await sql`SELECT creative_booking_hold(${b.id}, NULL)`;
  } catch (error) {
    bookingRethrow(error);
  }

  const attempt = b.payment_attempts + 1;
  const payRef = `vtc-${b.id}-${attempt}`;
  const kind = b.payment_choice === 'full' ? 'full' : 'deposit';
  const checkout = await createHostedCheckout({
    reference: payRef,
    amountCents: amount,
    currency: b.currency,
    description: `VersaTalent Creative ${b.reference} (${kind === 'full' ? 'payment in full' : 'reservation deposit'})`,
    redirectUrl: `${origin}/creative/bookings/${b.reference}?paid=1`,
    returnUrl: `${origin}/api/webhooks/sumup-online`,
  });
  await sql.transaction([
    sql`
      INSERT INTO creative_payments (booking_id, kind, amount_pence, currency, checkout_id, reference)
      VALUES (${b.id}, ${kind}, ${amount}, ${b.currency}, ${checkout.id}, ${payRef})
    `,
    sql`UPDATE creative_bookings SET payment_attempts = ${attempt}, updated_at = now() WHERE id = ${b.id}`,
  ]);
  return { url: checkout.url };
}

/** The rest of the total for a reservation (the session is already theirs: no hold) */
async function startBalancePayment(b: any, origin: string): Promise<{ url: string }> {
  const day = (await sql`SELECT status FROM creative_production_days WHERE id = ${b.day_id}`)[0];
  if (!day || ['cancelled', 'postponed', 'completed'].includes(day.status)) throw new BookingError('INVALID_STATUS');
  const amount = b.total_pence - b.paid_pence;
  if (amount <= 0) throw new BookingError('NOTHING_TO_PAY');
  const attempt = b.payment_attempts + 1;
  const payRef = `vtc-${b.id}-${attempt}`;
  const checkout = await createHostedCheckout({
    reference: payRef,
    amountCents: amount,
    currency: b.currency,
    description: `VersaTalent Creative ${b.reference} (remaining balance)`,
    redirectUrl: `${origin}/creative/bookings/${b.reference}?paid=1`,
    returnUrl: `${origin}/api/webhooks/sumup-online`,
  });
  await sql.transaction([
    sql`
      INSERT INTO creative_payments (booking_id, kind, amount_pence, currency, checkout_id, reference)
      VALUES (${b.id}, 'balance', ${amount}, ${b.currency}, ${checkout.id}, ${payRef})
    `,
    sql`UPDATE creative_bookings SET payment_attempts = ${attempt}, updated_at = now() WHERE id = ${b.id}`,
  ]);
  return { url: checkout.url };
}

interface PaymentRecord {
  id: string;
  booking_id: string;
  checkout_id: string;
  reference: string;
  amount_pence: number;
  currency: string;
  outcome: string;
  counted: boolean;
}

export type CreativePaymentResult = 'reserved' | 'needs_resolution' | 'overpaid' | 'extra_paid' | 'duplicate' | 'pending' | 'failed' | 'expired';

/** Read one payment page back from SumUp and record what it means (safe to call any number of times) */
export async function confirmCreativeCheckout(record: PaymentRecord): Promise<CreativePaymentResult> {
  if (record.counted) return 'duplicate';
  const checkout = await getCheckout(record.checkout_id);
  if (!checkout) return 'pending';
  const outcome = judgeOnlineCheckout(checkout, { amountCents: record.amount_pence, currency: record.currency, reference: record.reference });

  if (outcome.state === 'paid') {
    const rows = await sql`SELECT creative_payment_received(${record.checkout_id}, ${outcome.transactionCode}) AS result`;
    const result = rows[0].result as CreativePaymentResult;
    if (result === 'extra_paid') {
      await tellAdminsExtraPaid(record.checkout_id);
      return result;
    }
    if (result !== 'duplicate') await tellAdmins(record.booking_id, result as 'reserved' | 'needs_resolution' | 'overpaid');
    if (result === 'reserved') await checkDayMinimumForBooking(record.booking_id);
    return result;
  }
  if (outcome.state === 'failed' || outcome.state === 'expired') {
    console.warn(`[creative] Checkout ${record.checkout_id}: ${outcome.reason}`);
    await sql`UPDATE creative_payments SET outcome = ${outcome.state} WHERE checkout_id = ${record.checkout_id} AND outcome = 'pending'`;
    return outcome.state;
  }
  return 'pending';
}

async function tellAdminsExtraPaid(checkoutId: string): Promise<void> {
  const r = (
    await sql`
      SELECT q.id, q.reason, q.amount_pence, b.id AS booking_id, b.reference
      FROM creative_payments p JOIN creative_payment_requests q ON q.id = p.request_id JOIN creative_bookings b ON b.id = p.booking_id
      WHERE p.checkout_id = ${checkoutId}
    `
  )[0];
  if (r) await notifyCreativeAdmins(creativeExtraPaid({ requestId: r.id, bookingId: r.booking_id, reference: r.reference, reason: r.reason, amountPence: r.amount_pence }));
}

/** Pay an extra payment request (4d): once only; the booking must still be live */
export async function startRequestPayment(customerId: string, reference: string, requestId: string, origin: string): Promise<{ url: string }> {
  const rows = await sql`
    SELECT q.*, b.reference, b.currency, b.payment_attempts, b.reservation_status, b.id AS bid
    FROM creative_payment_requests q JOIN creative_bookings b ON b.id = q.booking_id
    WHERE q.id = ${requestId} AND b.reference = ${reference} AND b.customer_id = ${customerId}
  `;
  const q = rows[0];
  if (!q) throw new BookingError('NOT_FOUND');
  if (q.status !== 'open') throw new BookingError('REQUEST_CLOSED');
  if (!['reserved', 'needs_resolution', 'postponed'].includes(q.reservation_status)) throw new BookingError('INVALID_STATUS');
  const attempt = q.payment_attempts + 1;
  const payRef = `vtc-${q.bid}-${attempt}`;
  const checkout = await createHostedCheckout({
    reference: payRef,
    amountCents: q.amount_pence,
    currency: q.currency,
    description: `VersaTalent Creative ${q.reference} (${q.reason})`.slice(0, 120),
    redirectUrl: `${origin}/creative/bookings/${q.reference}?paid=1`,
    returnUrl: `${origin}/api/webhooks/sumup-online`,
  });
  await sql.transaction([
    sql`
      INSERT INTO creative_payments (booking_id, kind, amount_pence, currency, checkout_id, reference, request_id)
      VALUES (${q.bid}, 'extra', ${q.amount_pence}, ${q.currency}, ${checkout.id}, ${payRef}, ${q.id})
    `,
    sql`UPDATE creative_bookings SET payment_attempts = ${attempt}, updated_at = now() WHERE id = ${q.bid}`,
  ]);
  return { url: checkout.url };
}

async function tellAdmins(bookingId: string, outcome: 'reserved' | 'needs_resolution' | 'overpaid'): Promise<void> {
  const rows = await sql`
    SELECT b.id, b.reference, c.name AS customer, c.brand, d.title, d.starts_at
    FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id JOIN creative_production_days d ON d.id = b.day_id
    WHERE b.id = ${bookingId}
  `;
  const r = rows[0];
  if (!r) return;
  await notifyCreativeBookingPaid({
    id: r.id,
    reference: r.reference,
    outcome,
    customer: [r.customer, r.brand].filter(Boolean).join(', '),
    day: r.title,
    dayStartsAt: iso(r.starts_at)!,
  });
}

/** The webhook: is this one of our payment pages? */
export async function confirmCreativeWebhook(checkoutId: string): Promise<string | null> {
  const rows = await sql`SELECT * FROM creative_payments WHERE checkout_id = ${checkoutId}`;
  const record = rows[0] as PaymentRecord | undefined;
  return record ? `Creative booking ${record.booking_id}: ${await confirmCreativeCheckout(record)}` : null;
}

/** For the booking page after SumUp sends the customer back: check its pending payment pages */
export async function confirmPendingBookingPayments(customerId: string, reference: string): Promise<void> {
  const rows = await sql`
    SELECT p.* FROM creative_payments p JOIN creative_bookings b ON b.id = p.booking_id
    WHERE b.reference = ${reference} AND b.customer_id = ${customerId} AND p.outcome = 'pending' AND NOT p.counted
    ORDER BY p.created_at DESC LIMIT 3
  `;
  for (const record of rows as PaymentRecord[]) {
    try {
      await confirmCreativeCheckout(record);
    } catch (error) {
      console.error(`[creative] Could not check payment ${record.checkout_id}:`, error);
    }
  }
}

/** Bookings this customer started in the last hour (to stop anyone holding every session) */
export async function countRecentBookings(customerId: string): Promise<number> {
  const rows = await sql`SELECT count(*)::int AS n FROM creative_bookings WHERE customer_id = ${customerId} AND created_at > now() - interval '1 hour'`;
  return rows[0].n;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export interface AdminBooking {
  id: string;
  reference: string;
  reservationStatus: string;
  paymentStatus: string;
  holdLive: boolean;
  holdExpiresAt: string | null;
  customer: { id: string; name: string; email: string; phone: string | null; brand: string | null };
  packageName: string;
  method: 'in_person' | 'remote';
  dayId: string;
  dayTitle: string;
  dayStatus: string;
  sessionStartsAt: string;
  sessionEndsAt: string;
  discountPence: number;
  totalPence: number;
  depositPence: number;
  paidPence: number;
  refundedPence: number;
  paymentChoice: string;
  casting: string;
  models: string[];
  modelPreferences: string | null;
  details: Record<string, unknown>;
  resolutionNote: string | null;
  cancelReason: string | null;
  paymentDeadline: string | null;
  /** Paid and not yet refunded on a cancelled booking (or one that needs sorting out) */
  refundDuePence: number;
  balanceDuePence: number;
  balanceOverdue: boolean;
  openOffer: { id: string; replyBy: string; dayTitle: string; startsAt: string } | null;
  createdAt: string;
  offers?: { id: string; status: string; dayTitle: string; startsAt: string; replyBy: string; createdAt: string; answeredAt: string | null }[];
  refunds?: { amountPence: number; reference: string; reason: string; recordedBy: string | null; createdAt: string }[];
  items?: { kind: string; name: string; unitPence: number; quantity: number; totalPence: number }[];
  payments?: { kind: string; amountPence: number; outcome: string; checkoutId: string; transactionCode: string | null; createdAt: string; paidAt: string | null }[];
}

function mapAdminBooking(r: any): AdminBooking {
  return {
    id: r.id,
    reference: r.reference,
    reservationStatus: r.reservation_status,
    paymentStatus: r.payment_status,
    holdLive: r.reservation_status === 'held' && new Date(r.hold_expires_at) > new Date(),
    holdExpiresAt: iso(r.hold_expires_at),
    customer: { id: r.customer_id, name: r.customer_name, email: r.customer_email, phone: r.customer_phone, brand: r.customer_brand },
    packageName: r.package_name,
    method: r.method,
    dayId: r.day_id,
    dayTitle: r.day_title,
    dayStatus: r.day_status,
    sessionStartsAt: iso(r.session_starts_at)!,
    sessionEndsAt: iso(r.session_ends_at)!,
    discountPence: r.discount_pence ?? 0,
    totalPence: r.total_pence,
    depositPence: r.deposit_pence,
    paidPence: r.paid_pence,
    refundedPence: r.refunded_pence,
    paymentChoice: r.payment_choice,
    casting: r.casting,
    models: r.model_names ?? [],
    modelPreferences: r.model_preferences,
    details: r.details ?? {},
    resolutionNote: r.resolution_note,
    cancelReason: r.cancel_reason ?? null,
    paymentDeadline: iso(r.payment_deadline),
    refundDuePence: ['cancelled', 'needs_resolution'].includes(r.reservation_status) ? Math.max(0, r.paid_pence - r.refunded_pence) : 0,
    balanceDuePence: r.reservation_status === 'reserved' ? Math.max(0, r.total_pence - r.paid_pence) : 0,
    balanceOverdue:
      r.reservation_status === 'reserved' && r.total_pence > r.paid_pence && !!r.payment_deadline && new Date(r.payment_deadline) < new Date(),
    openOffer: r.offer_id
      ? { id: r.offer_id, replyBy: iso(r.offer_reply_by)!, dayTitle: r.offer_day_title, startsAt: iso(r.offer_starts_at)! }
      : null,
    createdAt: iso(r.created_at)!,
  };
}

/**
 * Bookings for admins, newest first. "active" (the default) leaves out holds
 * that ran out unpaid. needs_resolution comes first: it needs someone.
 */
export async function listAdminBookings(filter: { status?: string; dayId?: string; customerId?: string } = {}): Promise<AdminBooking[]> {
  const status = filter.status ?? 'active';
  const rows = await sql`
    SELECT b.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone, c.brand AS customer_brand,
           v.name AS package_name, d.title AS day_title, d.status AS day_status,
           (SELECT array_agg(t.name ORDER BY t.name) FROM talents t WHERE t.id = ANY(b.model_talent_ids)) AS model_names,
           o.id AS offer_id, o.reply_by AS offer_reply_by, o.session_starts_at AS offer_starts_at, od.title AS offer_day_title
    FROM creative_bookings b
    JOIN creative_customers c ON c.id = b.customer_id
    JOIN creative_package_versions v ON v.id = b.package_version_id
    JOIN creative_production_days d ON d.id = b.day_id
    LEFT JOIN creative_booking_offers o ON o.booking_id = b.id AND o.status = 'open' AND o.reply_by > now()
    LEFT JOIN creative_production_days od ON od.id = o.day_id
    WHERE (${filter.dayId ?? null}::uuid IS NULL OR b.day_id = ${filter.dayId ?? null}::uuid)
      AND (${filter.customerId ?? null}::uuid IS NULL OR b.customer_id = ${filter.customerId ?? null}::uuid)
      AND CASE ${status}
            WHEN 'all' THEN true
            WHEN 'active' THEN NOT (b.reservation_status = 'expired' AND b.paid_pence = 0)
                               AND NOT (b.reservation_status = 'held' AND b.hold_expires_at <= now() AND b.paid_pence = 0)
            WHEN 'refund_due' THEN b.reservation_status IN ('cancelled', 'needs_resolution') AND b.paid_pence > b.refunded_pence
            WHEN 'awaiting_reply' THEN o.id IS NOT NULL
            WHEN 'balance_due' THEN b.reservation_status = 'reserved' AND b.total_pence > b.paid_pence
            WHEN 'brief_review' THEN EXISTS (SELECT 1 FROM creative_briefs br WHERE br.booking_id = b.id AND br.status = 'submitted')
            WHEN 'brief_missing' THEN b.reservation_status = 'reserved'
                                      AND NOT EXISTS (SELECT 1 FROM creative_brief_versions bv WHERE bv.booking_id = b.id)
            WHEN 'garments_due' THEN b.method = 'remote' AND b.reservation_status = 'reserved'
                                     AND NOT EXISTS (SELECT 1 FROM creative_garment_shipments gs WHERE gs.booking_id = b.id AND gs.received_at IS NOT NULL)
            WHEN 'garments_held' THEN EXISTS (SELECT 1 FROM creative_garment_shipments gs WHERE gs.booking_id = b.id
                                              AND gs.received_at IS NOT NULL AND gs.return_confirmed_at IS NULL)
            WHEN 'garment_issues' THEN EXISTS (SELECT 1 FROM creative_garment_issues gi WHERE gi.booking_id = b.id AND gi.status <> 'closed')
            ELSE b.reservation_status = ${status}
          END
    ORDER BY (b.reservation_status = 'needs_resolution') DESC,
             (b.reservation_status = 'cancelled' AND b.paid_pence > b.refunded_pence) DESC,
             b.created_at DESC
    LIMIT 300
  `;
  return rows.map(mapAdminBooking);
}

export async function getAdminBooking(id: string): Promise<AdminBooking | null> {
  const rows = await sql`
    SELECT b.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone, c.brand AS customer_brand,
           v.name AS package_name, d.title AS day_title, d.status AS day_status,
           (SELECT array_agg(t.name ORDER BY t.name) FROM talents t WHERE t.id = ANY(b.model_talent_ids)) AS model_names,
           o.id AS offer_id, o.reply_by AS offer_reply_by, o.session_starts_at AS offer_starts_at, od.title AS offer_day_title
    FROM creative_bookings b
    JOIN creative_customers c ON c.id = b.customer_id
    JOIN creative_package_versions v ON v.id = b.package_version_id
    JOIN creative_production_days d ON d.id = b.day_id
    LEFT JOIN creative_booking_offers o ON o.booking_id = b.id AND o.status = 'open' AND o.reply_by > now()
    LEFT JOIN creative_production_days od ON od.id = o.day_id
    WHERE b.id = ${id}
  `;
  if (!rows[0]) return null;
  const [items, payments, offers, refunds] = await Promise.all([
    sql`SELECT * FROM creative_booking_items WHERE booking_id = ${id} ORDER BY kind DESC, created_at`,
    sql`SELECT * FROM creative_payments WHERE booking_id = ${id} ORDER BY created_at`,
    sql`SELECT o.*, d.title FROM creative_booking_offers o JOIN creative_production_days d ON d.id = o.day_id WHERE o.booking_id = ${id} ORDER BY o.created_at DESC`,
    sql`SELECT * FROM creative_refunds WHERE booking_id = ${id} ORDER BY created_at`,
  ]);
  return {
    ...mapAdminBooking(rows[0]),
    offers: offers.map((o: any) => ({
      id: o.id,
      status: o.status === 'open' && new Date(o.reply_by) <= new Date() ? 'lapsed' : o.status,
      dayTitle: o.title,
      startsAt: iso(o.session_starts_at)!,
      replyBy: iso(o.reply_by)!,
      createdAt: iso(o.created_at)!,
      answeredAt: iso(o.answered_at),
    })),
    refunds: refunds.map((f: any) => ({ amountPence: f.amount_pence, reference: f.reference, reason: f.reason, recordedBy: f.recorded_by_name, createdAt: iso(f.created_at)! })),
    items: items.map((i: any) => ({ kind: i.kind, name: i.name, unitPence: i.unit_pence, quantity: i.quantity, totalPence: i.total_pence })),
    payments: payments.map((p: any) => ({
      kind: p.kind,
      amountPence: p.amount_pence,
      outcome: p.outcome,
      checkoutId: p.checkout_id,
      transactionCode: p.transaction_code ?? (p.provider === 'manual' ? p.reference.replace(/^manual:/, '') : null),
      createdAt: iso(p.created_at)!,
      paidAt: iso(p.paid_at),
    })),
  };
}
