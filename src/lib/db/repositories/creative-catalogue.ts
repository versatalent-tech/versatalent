/**
 * VersaTalent Creative catalogue (migration 051): packages and their
 * versions, add-ons, locations, suppliers and their rates, and Creative
 * profiles for existing talents.
 *
 * A package edit never changes a version: it writes a new one and points
 * the package at it, so bookings keep the version they were made with.
 * Nothing is deleted; packages, add-ons, locations and suppliers are archived.
 */
import type { z } from 'zod';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { detailsFromTalent, type InheritedDetails } from '@/lib/creative/talent-profile';
import type {
  addonSchema,
  locationSchema,
  modelProfileSchema,
  packageVersionSchema,
  supplierRateSchema,
  supplierSchema,
} from '../../creative/schemas';

export type CreativeErrorCode =
  | 'NOT_FOUND'
  | 'SLUG_TAKEN'
  | 'SCHEDULE_CONFLICT'
  | 'TALENT_SUSPENDED'
  | 'NOT_ELIGIBLE'
  | 'ALREADY_ON_DAY'
  | 'DAY_CLOSED'
  | 'SLOT_BOOKED'
  | 'SLOT_OUTSIDE_DAY'
  | 'SLOTS_OVERLAP'
  | 'SESSIONS_OUTSIDE'
  | 'INVALID_STATUS'
  | 'MARGIN_REASON_REQUIRED'
  | 'NOT_READY'
  | 'MODEL_UNAVAILABLE'
  | 'SUBSTITUTION_CLOSED'
  | 'TIMES_INVALID'
  | 'FILE_TYPE'
  | 'FILE_TOO_BIG'
  | 'QUOTE_LOCKED'
  | 'QUOTE_CLOSED'
  | 'QUOTE_HOLD_CONFLICT'
  | 'TOTAL_BELOW_PAID'
  | 'REQUEST_CLOSED'
  | 'PAY_ALREADY_PAID'
  | 'NOT_A_MODEL'
  | 'NOT_INVITABLE';

const MESSAGES: Record<CreativeErrorCode, string> = {
  NOT_FOUND: 'Not found',
  SLUG_TAKEN: 'That web address is already used',
  SCHEDULE_CONFLICT: 'This model is not free then (another booking, a hold, time off or a regular restriction)',
  TALENT_SUSPENDED: 'This model is suspended from new bookings',
  NOT_ELIGIBLE: 'This talent is not set up for Creative yet. Turn on "Available for Creative" in their Creative profile.',
  ALREADY_ON_DAY: 'This model is already on the day',
  DAY_CLOSED: 'This day is cancelled or completed, so it can no longer change',
  SLOT_BOOKED: 'Customers have booked or are paying for sessions on this day, so its sessions can no longer be replanned',
  SLOT_OUTSIDE_DAY: 'A session would fall outside the day',
  SLOTS_OVERLAP: 'Sessions overlap',
  SESSIONS_OUTSIDE: 'Booked sessions would fall outside the new times',
  INVALID_STATUS: 'That status change is not allowed',
  MARGIN_REASON_REQUIRED: 'The expected margin is below the warning level (or nothing is paid yet). Give a reason to go ahead.',
  NOT_READY: 'This day is not ready',
  MODEL_UNAVAILABLE: 'That model isn’t free for this session',
  SUBSTITUTION_CLOSED: 'This substitution has already been dealt with',
  TIMES_INVALID: 'The end must be after the start',
  FILE_TYPE: 'Upload a PDF, JPEG, PNG or WebP',
  FILE_TOO_BIG: 'Files can be up to 5 MB',
  QUOTE_LOCKED: 'The date, times, studio, method and models can’t change once the quote is accepted. Change them on the production day instead.',
  QUOTE_CLOSED: 'This quotation can’t be changed or sent now',
  QUOTE_HOLD_CONFLICT: 'A model isn’t free at those times',
  TOTAL_BELOW_PAID: 'The new total is less than the customer has already paid. Record a refund first.',
  REQUEST_CLOSED: 'This payment request has already been paid or cancelled',
  PAY_ALREADY_PAID: 'This pay has been paid out: undo the payment in Payouts first',
  NOT_A_MODEL: 'Only models can be set up for Creative: this talent’s industry isn’t Modelling.',
  NOT_INVITABLE: 'This customer can’t be invited to this day',
};

export class CreativeError extends Error {
  readonly code: CreativeErrorCode;
  constructor(code: CreativeErrorCode, message?: string) {
    super(message ?? MESSAGES[code]);
    this.name = 'CreativeError';
    this.code = code;
  }
}

/** Database errors raised by the Creative functions, as CreativeError; anything else is rethrown */
export function creativeRethrow(error: unknown): never {
  if (error instanceof CreativeError) throw error;
  const message = error instanceof Error ? error.message : '';
  const code = (Object.keys(MESSAGES) as CreativeErrorCode[]).find((c) => message === c || message.endsWith(`: ${c}`));
  if (code) throw new CreativeError(code);
  if (/creative_slots_no_overlap/.test(message)) throw new CreativeError('SLOTS_OVERLAP');
  if (/talent_schedule_no_double_booking/.test(message)) throw new CreativeError('SCHEDULE_CONFLICT');
  if (/(creative_packages|creative_addons)_slug_key/.test(message)) throw new CreativeError('SLUG_TAKEN');
  if (message === 'INVALID_RESERVATION') throw new CreativeError('NOT_READY', 'Those times are not valid');
  throw error;
}

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

export type PackageVersionInput = z.infer<typeof packageVersionSchema>;

export interface PackageVersion {
  id: string;
  packageId: string;
  version: number;
  name: string;
  summary: string | null;
  description: string | null;
  pricing: 'fixed' | 'from';
  pricePence: number;
  promoPricePence: number | null;
  promoStartsAt: string | null;
  promoEndsAt: string | null;
  modelCount: number;
  sessionMinutes: number | null;
  outfits: number | null;
  photos: number;
  videos: number;
  campaignFilm: boolean;
  creativeDirection: boolean;
  consultation: boolean;
  studioIncluded: boolean;
  exclusive: boolean;
  licence: string | null;
  deliveryDays: number | null;
  methods: string[];
  depositBp: number | null;
  vatTreatment: 'not_registered' | 'standard';
  minMarginBp: number | null;
  minBookingsHalfDay: number | null;
  minBookingsFullDay: number | null;
  inclusions: string[];
  addonIds: string[];
  imageUrl: string | null;
  visibility: 'public' | 'unlisted';
  createdAt: string;
}

export interface CreativePackage {
  id: string;
  slug: string;
  status: 'draft' | 'published' | 'archived';
  featured: boolean;
  displayOrder: number;
  current: PackageVersion;
  versionCount: number;
  updatedAt: string;
}

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

export function mapVersion(r: any): PackageVersion {
  return {
    id: r.id,
    packageId: r.package_id,
    version: r.version,
    name: r.name,
    summary: r.summary,
    description: r.description,
    pricing: r.pricing,
    pricePence: r.price_pence,
    promoPricePence: r.promo_price_pence,
    promoStartsAt: iso(r.promo_starts_at),
    promoEndsAt: iso(r.promo_ends_at),
    modelCount: r.model_count,
    sessionMinutes: r.session_minutes,
    outfits: r.outfits,
    photos: r.photos,
    videos: r.videos,
    campaignFilm: r.campaign_film,
    creativeDirection: r.creative_direction,
    consultation: r.consultation,
    studioIncluded: r.studio_included,
    exclusive: r.exclusive,
    licence: r.licence,
    deliveryDays: r.delivery_days,
    methods: r.methods ?? [],
    depositBp: r.deposit_bp,
    vatTreatment: r.vat_treatment,
    minMarginBp: r.min_margin_bp,
    minBookingsHalfDay: r.min_bookings_half_day,
    minBookingsFullDay: r.min_bookings_full_day,
    inclusions: r.inclusions ?? [],
    addonIds: r.addon_ids ?? [],
    imageUrl: r.image_url,
    visibility: r.visibility,
    createdAt: iso(r.created_at)!,
  };
}

export async function listPackages(): Promise<CreativePackage[]> {
  const rows = await sql`
    SELECT p.id AS pkg_id, p.slug, p.status, p.featured, p.display_order, p.updated_at AS pkg_updated,
           (SELECT count(*) FROM creative_package_versions x WHERE x.package_id = p.id)::int AS version_count,
           v.*
    FROM creative_packages p
    JOIN creative_package_versions v ON v.id = p.current_version_id
    ORDER BY p.status = 'archived', p.display_order, v.name
  `;
  return rows.map((r: any) => ({
    id: r.pkg_id,
    slug: r.slug,
    status: r.status,
    featured: r.featured,
    displayOrder: r.display_order,
    current: mapVersion(r),
    versionCount: r.version_count,
    updatedAt: iso(r.pkg_updated)!,
  }));
}

export async function getPackage(id: string): Promise<(CreativePackage & { versions: PackageVersion[] }) | null> {
  const all = await listPackages();
  const pkg = all.find((p) => p.id === id);
  if (!pkg) return null;
  const versions = await sql`SELECT * FROM creative_package_versions WHERE package_id = ${id} ORDER BY version DESC`;
  return { ...pkg, versions: versions.map(mapVersion) };
}

function insertVersion(packageId: string, v: PackageVersionInput, actorId: string | null) {
  return sql`
    INSERT INTO creative_package_versions (
      package_id, version, name, summary, description, pricing, price_pence, promo_price_pence, promo_starts_at, promo_ends_at,
      model_count, session_minutes, outfits, photos, videos, campaign_film, creative_direction, consultation, studio_included,
      exclusive, licence, delivery_days, methods, deposit_bp, vat_treatment, min_margin_bp, min_bookings_half_day,
      min_bookings_full_day, inclusions, addon_ids, image_url, visibility, created_by
    )
    SELECT ${packageId}, COALESCE(max(version), 0) + 1, ${v.name}, ${v.summary ?? null}, ${v.description ?? null}, ${v.pricing},
      ${v.price_pence}, ${v.promo_price_pence ?? null}, ${v.promo_starts_at ?? null}, ${v.promo_ends_at ?? null},
      ${v.model_count}, ${v.session_minutes ?? null}, ${v.outfits ?? null}, ${v.photos}, ${v.videos}, ${v.campaign_film},
      ${v.creative_direction}, ${v.consultation}, ${v.studio_included}, ${v.exclusive}, ${v.licence ?? null},
      ${v.delivery_days ?? null}, ${v.methods}::text[], ${v.deposit_bp ?? null}, ${v.vat_treatment}, ${v.min_margin_bp ?? null},
      ${v.min_bookings_half_day ?? null}, ${v.min_bookings_full_day ?? null}, ${v.inclusions}::text[], ${v.addon_ids}::uuid[],
      ${v.image_url ?? null}, ${v.visibility}, ${actorId}
    FROM creative_package_versions WHERE package_id = ${packageId}
  `;
}

function pointAtLatest(packageId: string) {
  return sql`
    UPDATE creative_packages
    SET current_version_id = (SELECT id FROM creative_package_versions WHERE package_id = ${packageId} ORDER BY version DESC LIMIT 1)
    WHERE id = ${packageId}
  `;
}

export async function createPackage(slug: string, v: PackageVersionInput, actor: AuditActor): Promise<string> {
  const id = crypto.randomUUID();
  try {
    await sql.transaction([
      sql`INSERT INTO creative_packages (id, slug, status, display_order)
          VALUES (${id}, ${slug}, 'draft', (SELECT COALESCE(max(display_order), 0) + 1 FROM creative_packages))`,
      insertVersion(id, v, actor.userId ?? null),
      pointAtLatest(id),
    ]);
  } catch (error) {
    creativeRethrow(error);
  }
  await logAudit(actor, 'creative_package_created', 'creative_package', id, { after: { slug, ...v } });
  return id;
}

/** An edit: a new version becomes current. Earlier bookings keep theirs. */
export async function savePackageVersion(id: string, v: PackageVersionInput, actor: AuditActor): Promise<void> {
  const before = await getPackage(id);
  if (!before) throw new CreativeError('NOT_FOUND');
  try {
    await sql.transaction([insertVersion(id, v, actor.userId ?? null), pointAtLatest(id), sql`UPDATE creative_packages SET updated_at = now() WHERE id = ${id}`]);
  } catch (error) {
    creativeRethrow(error);
  }
  await logAudit(actor, 'creative_package_version_added', 'creative_package', id, { before: before.current, after: v });
}

export async function updatePackageListing(
  id: string,
  patch: { status?: 'draft' | 'published' | 'archived'; featured?: boolean; display_order?: number },
  actor: AuditActor
): Promise<void> {
  const rows = await sql`
    UPDATE creative_packages p
    SET status = COALESCE(${patch.status ?? null}, p.status),
        featured = COALESCE(${patch.featured ?? null}::boolean, p.featured),
        display_order = COALESCE(${patch.display_order ?? null}::int, p.display_order)
    WHERE id = ${id}
    RETURNING (SELECT row_to_json(o) FROM creative_packages o WHERE o.id = p.id) AS before, p.status, p.featured, p.display_order
  `;
  if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  await logAudit(actor, 'creative_package_listing_changed', 'creative_package', id, { before: rows[0].before, after: patch });
}

export async function duplicatePackage(id: string, slug: string, actor: AuditActor): Promise<string> {
  const pkg = await getPackage(id);
  if (!pkg) throw new CreativeError('NOT_FOUND');
  const c = pkg.current;
  return createPackage(
    slug,
    {
      name: `${c.name} (copy)`,
      summary: c.summary,
      description: c.description,
      pricing: c.pricing,
      price_pence: c.pricePence,
      promo_price_pence: null,
      promo_starts_at: null,
      promo_ends_at: null,
      model_count: c.modelCount,
      session_minutes: c.sessionMinutes,
      outfits: c.outfits,
      photos: c.photos,
      videos: c.videos,
      campaign_film: c.campaignFilm,
      creative_direction: c.creativeDirection,
      consultation: c.consultation,
      studio_included: c.studioIncluded,
      exclusive: c.exclusive,
      licence: c.licence,
      delivery_days: c.deliveryDays,
      methods: c.methods as PackageVersionInput['methods'],
      deposit_bp: c.depositBp,
      vat_treatment: c.vatTreatment,
      min_margin_bp: c.minMarginBp,
      min_bookings_half_day: c.minBookingsHalfDay,
      min_bookings_full_day: c.minBookingsFullDay,
      inclusions: c.inclusions,
      addon_ids: c.addonIds,
      image_url: c.imageUrl,
      visibility: c.visibility,
    },
    actor
  );
}

// ---------------------------------------------------------------------------
// Add-ons
// ---------------------------------------------------------------------------

export type AddonInput = z.infer<typeof addonSchema>;

export interface CreativeAddon {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  pricing: 'fixed' | 'per_unit' | 'from' | 'quote';
  pricePence: number | null;
  supplierCostPence: number | null;
  costConfirmed: boolean;
  maxQuantity: number;
  packageIds: string[];
  methods: string[];
  extraMinutes: number;
  extraPhotos: number;
  extraVideos: number;
  landscapeEdits: number;
  needsApproval: boolean;
  status: 'active' | 'hidden' | 'archived';
  imageUrl: string | null;
  displayOrder: number;
}

function mapAddon(r: any): CreativeAddon {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    pricing: r.pricing,
    pricePence: r.price_pence,
    supplierCostPence: r.supplier_cost_pence,
    costConfirmed: r.cost_confirmed,
    maxQuantity: r.max_quantity,
    packageIds: r.package_ids ?? [],
    methods: r.methods ?? [],
    extraMinutes: r.extra_minutes,
    extraPhotos: r.extra_photos,
    extraVideos: r.extra_videos,
    landscapeEdits: r.landscape_edits,
    needsApproval: r.needs_approval,
    status: r.status,
    imageUrl: r.image_url,
    displayOrder: r.display_order,
  };
}

export async function listAddons(): Promise<CreativeAddon[]> {
  const rows = await sql`SELECT * FROM creative_addons ORDER BY status = 'archived', display_order, name`;
  return rows.map(mapAddon);
}

export async function saveAddon(id: string | null, a: AddonInput, actor: AuditActor): Promise<string> {
  try {
    if (id) {
      const rows = await sql`
        UPDATE creative_addons SET
          slug = ${a.slug}, name = ${a.name}, description = ${a.description ?? null}, pricing = ${a.pricing},
          price_pence = ${a.price_pence ?? null}, supplier_cost_pence = ${a.supplier_cost_pence ?? null}, cost_confirmed = ${a.cost_confirmed},
          max_quantity = ${a.max_quantity}, package_ids = ${a.package_ids}::uuid[], methods = ${a.methods}::text[],
          extra_minutes = ${a.extra_minutes}, extra_photos = ${a.extra_photos}, extra_videos = ${a.extra_videos},
          landscape_edits = ${a.landscape_edits}, needs_approval = ${a.needs_approval}, status = ${a.status},
          image_url = ${a.image_url ?? null}, display_order = ${a.display_order}, updated_at = now()
        WHERE id = ${id}
        RETURNING id
      `;
      if (rows.length === 0) throw new CreativeError('NOT_FOUND');
    } else {
      const rows = await sql`
        INSERT INTO creative_addons (
          slug, name, description, pricing, price_pence, supplier_cost_pence, cost_confirmed, max_quantity, package_ids, methods,
          extra_minutes, extra_photos, extra_videos, landscape_edits, needs_approval, status, image_url, display_order
        ) VALUES (
          ${a.slug}, ${a.name}, ${a.description ?? null}, ${a.pricing}, ${a.price_pence ?? null}, ${a.supplier_cost_pence ?? null},
          ${a.cost_confirmed}, ${a.max_quantity}, ${a.package_ids}::uuid[], ${a.methods}::text[], ${a.extra_minutes}, ${a.extra_photos},
          ${a.extra_videos}, ${a.landscape_edits}, ${a.needs_approval}, ${a.status}, ${a.image_url ?? null}, ${a.display_order}
        ) RETURNING id
      `;
      id = rows[0].id as string;
    }
  } catch (error) {
    creativeRethrow(error);
  }
  await logAudit(actor, 'creative_addon_saved', 'creative_addon', id, { after: a });
  return id!;
}

/** Selling price below the supplier cost or the target margin, for the admin warning */
export function addonMarginWarning(a: Pick<CreativeAddon, 'pricing' | 'pricePence' | 'supplierCostPence' | 'costConfirmed'>, targetBp: number): string | null {
  if (a.pricing === 'quote' || a.pricePence == null) return null;
  if (a.supplierCostPence == null) return 'Supplier cost not set';
  if (a.pricePence < a.supplierCostPence) return 'Price is below the supplier cost';
  if (a.pricePence > 0 && (a.pricePence - a.supplierCostPence) * 10000 < targetBp * a.pricePence) return 'Below the target margin';
  if (!a.costConfirmed) return 'Supplier cost not confirmed';
  return null;
}

// ---------------------------------------------------------------------------
// Locations, suppliers and rates
// ---------------------------------------------------------------------------

export type LocationInput = z.infer<typeof locationSchema>;

export interface CreativeLocation extends LocationInput {
  id: string;
}

export async function listLocations(): Promise<CreativeLocation[]> {
  const rows = await sql`SELECT * FROM creative_locations ORDER BY status = 'archived', name`;
  return rows.map((r: any) => ({ ...r, id: r.id }));
}

export async function saveLocation(id: string | null, l: LocationInput, actor: AuditActor): Promise<string> {
  const values = [
    l.name, l.address ?? null, l.city ?? null, l.contact ?? null, l.hourly_pence ?? null, l.half_day_pence ?? null, l.full_day_pence ?? null,
    l.full_day_minutes, l.equipment ?? null, l.equipment_pence ?? null, l.capacity ?? null, l.facilities ?? null, l.accessibility ?? null,
    l.booking_terms ?? null, l.deposit_terms ?? null, l.cancellation_terms ?? null, l.insurance_requirements ?? null, l.costs_confirmed,
    l.status, l.internal_notes ?? null,
  ];
  const [name, address, city, contact, hourly, half, full, fullMinutes, equipment, equipmentPence, capacity, facilities, accessibility,
    bookingTerms, depositTerms, cancellationTerms, insurance, confirmed, status, notes] = values;
  if (id) {
    const rows = await sql`
      UPDATE creative_locations SET
        name = ${name}, address = ${address}, city = ${city}, contact = ${contact}, hourly_pence = ${hourly}, half_day_pence = ${half},
        full_day_pence = ${full}, full_day_minutes = ${fullMinutes}, equipment = ${equipment}, equipment_pence = ${equipmentPence},
        capacity = ${capacity}, facilities = ${facilities}, accessibility = ${accessibility}, booking_terms = ${bookingTerms},
        deposit_terms = ${depositTerms}, cancellation_terms = ${cancellationTerms}, insurance_requirements = ${insurance},
        costs_confirmed = ${confirmed}, status = ${status}, internal_notes = ${notes}, updated_at = now()
      WHERE id = ${id} RETURNING id
    `;
    if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  } else {
    const rows = await sql`
      INSERT INTO creative_locations (
        name, address, city, contact, hourly_pence, half_day_pence, full_day_pence, full_day_minutes, equipment, equipment_pence,
        capacity, facilities, accessibility, booking_terms, deposit_terms, cancellation_terms, insurance_requirements,
        costs_confirmed, status, internal_notes
      ) VALUES (
        ${name}, ${address}, ${city}, ${contact}, ${hourly}, ${half}, ${full}, ${fullMinutes}, ${equipment}, ${equipmentPence},
        ${capacity}, ${facilities}, ${accessibility}, ${bookingTerms}, ${depositTerms}, ${cancellationTerms}, ${insurance},
        ${confirmed}, ${status}, ${notes}
      ) RETURNING id
    `;
    id = rows[0].id as string;
  }
  await logAudit(actor, 'creative_location_saved', 'creative_location', id, { after: l });
  return id!;
}

export type SupplierInput = z.infer<typeof supplierSchema>;
export type SupplierRateInput = z.infer<typeof supplierRateSchema>;

export interface SupplierRate extends SupplierRateInput {
  id: string;
  supplier_id: string;
}

export interface CreativeSupplier extends SupplierInput {
  id: string;
  rates: SupplierRate[];
}

export async function listSuppliers(): Promise<CreativeSupplier[]> {
  const [suppliers, rates] = await Promise.all([
    sql`SELECT * FROM creative_suppliers ORDER BY status = 'archived', category, name`,
    sql`SELECT * FROM creative_supplier_rates ORDER BY status = 'archived', minutes`,
  ]);
  return suppliers.map((s: any) => ({ ...s, rates: rates.filter((r: any) => r.supplier_id === s.id) }));
}

export async function saveSupplier(id: string | null, s: SupplierInput, actor: AuditActor): Promise<string> {
  if (id) {
    const rows = await sql`
      UPDATE creative_suppliers SET
        name = ${s.name}, category = ${s.category}, contact_name = ${s.contact_name ?? null}, email = ${s.email ?? null},
        phone = ${s.phone ?? null}, vat_registered = ${s.vat_registered ?? null}, payment_terms = ${s.payment_terms ?? null},
        cancellation_terms = ${s.cancellation_terms ?? null}, insurance = ${s.insurance ?? null}, turnaround = ${s.turnaround ?? null},
        status = ${s.status}, internal_notes = ${s.internal_notes ?? null}, updated_at = now()
      WHERE id = ${id} RETURNING id
    `;
    if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  } else {
    const rows = await sql`
      INSERT INTO creative_suppliers (name, category, contact_name, email, phone, vat_registered, payment_terms, cancellation_terms, insurance, turnaround, status, internal_notes)
      VALUES (${s.name}, ${s.category}, ${s.contact_name ?? null}, ${s.email ?? null}, ${s.phone ?? null}, ${s.vat_registered ?? null},
              ${s.payment_terms ?? null}, ${s.cancellation_terms ?? null}, ${s.insurance ?? null}, ${s.turnaround ?? null}, ${s.status},
              ${s.internal_notes ?? null})
      RETURNING id
    `;
    id = rows[0].id as string;
  }
  await logAudit(actor, 'creative_supplier_saved', 'creative_supplier', id, { after: s });
  return id!;
}

export async function saveSupplierRate(supplierId: string, rateId: string | null, r: SupplierRateInput, actor: AuditActor): Promise<string> {
  let id = rateId;
  try {
    if (id) {
      const rows = await sql`
        UPDATE creative_supplier_rates SET
          label = ${r.label}, minutes = ${r.minutes}, base_pence = ${r.base_pence}, included_photos = ${r.included_photos},
          included_videos = ${r.included_videos}, extra_photo_pence = ${r.extra_photo_pence ?? null},
          extra_video_pence = ${r.extra_video_pence ?? null}, landscape_edit_pence = ${r.landscape_edit_pence ?? null},
          confirmed = ${r.confirmed}, status = ${r.status}
        WHERE id = ${id} AND supplier_id = ${supplierId} RETURNING id
      `;
      if (rows.length === 0) throw new CreativeError('NOT_FOUND');
    } else {
      const rows = await sql`
        INSERT INTO creative_supplier_rates (supplier_id, label, minutes, base_pence, included_photos, included_videos, extra_photo_pence, extra_video_pence, landscape_edit_pence, confirmed, status)
        SELECT id, ${r.label}, ${r.minutes}, ${r.base_pence}, ${r.included_photos}, ${r.included_videos}, ${r.extra_photo_pence ?? null},
               ${r.extra_video_pence ?? null}, ${r.landscape_edit_pence ?? null}, ${r.confirmed}, ${r.status}
        FROM creative_suppliers WHERE id = ${supplierId}
        RETURNING id
      `;
      if (rows.length === 0) throw new CreativeError('NOT_FOUND');
      id = rows[0].id as string;
    }
  } catch (error) {
    if (error instanceof Error && /creative_supplier_rates_supplier_id_label_key/.test(error.message)) {
      throw new CreativeError('SLUG_TAKEN', 'This supplier already has a rate with that name');
    }
    creativeRethrow(error);
  }
  await logAudit(actor, 'creative_supplier_rate_saved', 'creative_supplier', supplierId, { after: { id, ...r } });
  return id!;
}

// ---------------------------------------------------------------------------
// Creative profiles for existing talents
// ---------------------------------------------------------------------------

export type ModelProfileInput = z.infer<typeof modelProfileSchema>;

export interface CreativeModel {
  talentId: string;
  name: string;
  imageSrc: string | null;
  isActive: boolean;
  /** Creative is for models only: anyone else is listed only to switch an old profile off */
  isModel: boolean;
  profile: (ModelProfileInput & { updated_at: string }) | null;
  /** What the talent profile supplies where the Creative profile is blank */
  fromTalent: InheritedDetails;
}

export async function listCreativeModels(): Promise<CreativeModel[]> {
  const rows = await sql`
    SELECT t.id, t.name, t.image_src, t.is_active, t.industry, t.bio, t.location, t.industry_details, t.portfolio, row_to_json(p) AS profile
    FROM talents t
    LEFT JOIN talent_creative_profiles p ON p.talent_id = t.id
    WHERE t.industry = 'modeling' OR p.eligible
    ORDER BY (p.eligible IS TRUE) DESC, t.name
  `;
  return rows.map((r: any) => ({
    talentId: r.id,
    name: r.name,
    imageSrc: r.image_src,
    isActive: r.is_active !== false,
    isModel: r.industry === 'modeling',
    profile: r.profile,
    fromTalent: detailsFromTalent(r),
  }));
}

export async function saveModelProfile(talentId: string, p: ModelProfileInput, actor: AuditActor): Promise<void> {
  // Creative is for models: anyone else can only be switched off
  if (p.eligible) {
    const talent = await sql`SELECT industry FROM talents WHERE id = ${talentId}`;
    if (talent.length === 0) throw new CreativeError('NOT_FOUND');
    if (talent[0].industry !== 'modeling') throw new CreativeError('NOT_A_MODEL');
  }
  const before = await sql`SELECT row_to_json(p) AS profile FROM talent_creative_profiles p WHERE talent_id = ${talentId}`;
  const rows = await sql`
    INSERT INTO talent_creative_profiles (
      talent_id, eligible, categories, measurements, experience, public_bio, portfolio_urls, hourly_pence, half_day_pence,
      full_day_pence, overtime_hourly_pence, commission_bp, usage_policy, usage_pence, direct_engagement, base_location,
      travel_notes, package_ids, internal_notes, featured, display_order, updated_at
    )
    SELECT id, ${p.eligible}, ${p.categories}::text[], ${JSON.stringify(p.measurements)}::jsonb, ${p.experience ?? null},
      ${p.public_bio ?? null}, ${p.portfolio_urls}::text[], ${p.hourly_pence ?? null}, ${p.half_day_pence ?? null},
      ${p.full_day_pence ?? null}, ${p.overtime_hourly_pence ?? null}, ${p.commission_bp ?? null}, ${p.usage_policy},
      ${p.usage_pence ?? null}, ${p.direct_engagement}, ${p.base_location ?? null}, ${p.travel_notes ?? null},
      ${p.package_ids}::uuid[], ${p.internal_notes ?? null}, ${p.featured ?? false}, ${p.display_order ?? 0}, now()
    FROM talents WHERE id = ${talentId}
    ON CONFLICT (talent_id) DO UPDATE SET
      eligible = EXCLUDED.eligible, categories = EXCLUDED.categories, measurements = EXCLUDED.measurements,
      experience = EXCLUDED.experience, public_bio = EXCLUDED.public_bio, portfolio_urls = EXCLUDED.portfolio_urls,
      hourly_pence = EXCLUDED.hourly_pence, half_day_pence = EXCLUDED.half_day_pence, full_day_pence = EXCLUDED.full_day_pence,
      overtime_hourly_pence = EXCLUDED.overtime_hourly_pence, commission_bp = EXCLUDED.commission_bp,
      usage_policy = EXCLUDED.usage_policy, usage_pence = EXCLUDED.usage_pence, direct_engagement = EXCLUDED.direct_engagement,
      base_location = EXCLUDED.base_location, travel_notes = EXCLUDED.travel_notes, package_ids = EXCLUDED.package_ids,
      internal_notes = EXCLUDED.internal_notes, featured = EXCLUDED.featured, display_order = EXCLUDED.display_order, updated_at = now()
    RETURNING talent_id
  `;
  if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  await logAudit(actor, 'creative_profile_saved', 'talent', talentId, { before: before[0]?.profile ?? null, after: p });
}
