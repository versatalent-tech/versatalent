/**
 * VersaTalent Creative public pages (migration 052).
 *
 * Public reads select only what customers may see: never rates, costs,
 * commission, internal notes, addresses or contact details of models,
 * suppliers or staff. Admin writes are audited.
 */
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { CreativeError } from './creative-catalogue';
import {
  CONTENT_KEYS,
  contentSchemas,
  type AvailabilityInput,
  type Collection,
  type ContentKey,
  type PrivateProductionInput,
  type SiteContent,
} from '../../creative/public-schemas';
import { resolveModelDetails } from '@/lib/creative/talent-profile';
import { publicDayState, type PublicDayState } from '../../creative/public-status';

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

// ---------------------------------------------------------------------------
// Page content
// ---------------------------------------------------------------------------

/** Every content block, checked against its shape (a block that doesn't fit is left out) */
export async function getSiteContent(): Promise<Partial<SiteContent>> {
  const rows = await sql`SELECT key, value FROM creative_site_content`;
  const out: Partial<SiteContent> = {};
  for (const r of rows as { key: ContentKey; value: unknown }[]) {
    if (!CONTENT_KEYS.includes(r.key)) continue;
    const parsed = contentSchemas[r.key].safeParse(r.value);
    if (parsed.success) (out as Record<string, unknown>)[r.key] = parsed.data;
  }
  return out;
}

export async function saveSiteContent<K extends ContentKey>(key: K, value: SiteContent[K], actor: AuditActor): Promise<void> {
  const before = await sql`SELECT value FROM creative_site_content WHERE key = ${key}`;
  await sql`
    INSERT INTO creative_site_content (key, value, updated_by, updated_at) VALUES (${key}, ${JSON.stringify(value)}::jsonb, ${actor.userId}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()
  `;
  await logAudit(actor, 'creative_content_saved', 'creative_content', null, { before: { key, value: before[0]?.value ?? null }, after: { key, value } });
}

// ---------------------------------------------------------------------------
// FAQs, testimonials, portfolio
// ---------------------------------------------------------------------------

export interface Faq {
  id: string;
  question: string;
  answer: string;
  published: boolean;
  display_order: number;
}
export interface Testimonial {
  id: string;
  quote: string;
  name: string;
  brand: string | null;
  role: string | null;
  image_url: string | null;
  consent_confirmed: boolean;
  published: boolean;
  display_order: number;
}
export interface PortfolioItem {
  id: string;
  title: string;
  brand: string | null;
  description: string | null;
  image_url: string;
  image_alt: string | null;
  video_url: string | null;
  consent_confirmed: boolean;
  published: boolean;
  display_order: number;
}
type CollectionRow = { faqs: Faq; testimonials: Testimonial; portfolio: PortfolioItem };

export async function listCollection<C extends Collection>(collection: C, publishedOnly: boolean): Promise<CollectionRow[C][]> {
  const rows =
    collection === 'faqs'
      ? await sql`SELECT id, question, answer, published, display_order FROM creative_faqs
                  WHERE published OR NOT ${publishedOnly} ORDER BY display_order, created_at`
      : collection === 'testimonials'
        ? await sql`SELECT id, quote, name, brand, role, image_url, consent_confirmed, published, display_order FROM creative_testimonials
                    WHERE (published AND consent_confirmed) OR NOT ${publishedOnly} ORDER BY display_order, created_at`
        : await sql`SELECT id, title, brand, description, image_url, image_alt, video_url, consent_confirmed, published, display_order
                    FROM creative_portfolio_items WHERE (published AND consent_confirmed) OR NOT ${publishedOnly} ORDER BY display_order, created_at DESC`;
  return rows as CollectionRow[C][];
}

/** Create (id null) or replace one item; returns its id */
export async function saveCollectionItem(collection: Collection, id: string | null, v: any, actor: AuditActor): Promise<string> {
  let rows;
  if (collection === 'faqs') {
    rows = id
      ? await sql`UPDATE creative_faqs SET question = ${v.question}, answer = ${v.answer}, published = ${v.published}, display_order = ${v.display_order},
                  updated_at = now() WHERE id = ${id} RETURNING id`
      : await sql`INSERT INTO creative_faqs (question, answer, published, display_order) VALUES (${v.question}, ${v.answer}, ${v.published}, ${v.display_order}) RETURNING id`;
  } else if (collection === 'testimonials') {
    rows = id
      ? await sql`UPDATE creative_testimonials SET quote = ${v.quote}, name = ${v.name}, brand = ${v.brand}, role = ${v.role}, image_url = ${v.image_url},
                  consent_confirmed = ${v.consent_confirmed}, published = ${v.published}, display_order = ${v.display_order}, updated_at = now()
                  WHERE id = ${id} RETURNING id`
      : await sql`INSERT INTO creative_testimonials (quote, name, brand, role, image_url, consent_confirmed, published, display_order)
                  VALUES (${v.quote}, ${v.name}, ${v.brand}, ${v.role}, ${v.image_url}, ${v.consent_confirmed}, ${v.published}, ${v.display_order}) RETURNING id`;
  } else {
    rows = id
      ? await sql`UPDATE creative_portfolio_items SET title = ${v.title}, brand = ${v.brand}, description = ${v.description}, image_url = ${v.image_url},
                  image_alt = ${v.image_alt}, video_url = ${v.video_url}, consent_confirmed = ${v.consent_confirmed}, published = ${v.published},
                  display_order = ${v.display_order}, updated_at = now() WHERE id = ${id} RETURNING id`
      : await sql`INSERT INTO creative_portfolio_items (title, brand, description, image_url, image_alt, video_url, consent_confirmed, published, display_order)
                  VALUES (${v.title}, ${v.brand}, ${v.description}, ${v.image_url}, ${v.image_alt}, ${v.video_url}, ${v.consent_confirmed}, ${v.published},
                          ${v.display_order}) RETURNING id`;
  }
  if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  const savedId = rows[0].id as string;
  await logAudit(actor, id ? `creative_${collection}_updated` : `creative_${collection}_created`, `creative_${collection}`, savedId, { after: v });
  return savedId;
}

export async function deleteCollectionItem(collection: Collection, id: string, actor: AuditActor): Promise<void> {
  const rows =
    collection === 'faqs'
      ? await sql`DELETE FROM creative_faqs WHERE id = ${id} RETURNING row_to_json(creative_faqs) AS item`
      : collection === 'testimonials'
        ? await sql`DELETE FROM creative_testimonials WHERE id = ${id} RETURNING row_to_json(creative_testimonials) AS item`
        : await sql`DELETE FROM creative_portfolio_items WHERE id = ${id} RETURNING row_to_json(creative_portfolio_items) AS item`;
  if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  await logAudit(actor, `creative_${collection}_deleted`, `creative_${collection}`, id, { before: rows[0].item });
}

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

export interface PublicPackage {
  id: string;
  slug: string;
  featured: boolean;
  name: string;
  summary: string | null;
  description: string | null;
  pricing: 'fixed' | 'from';
  pricePence: number;
  /** A promotion running now */
  promoPricePence: number | null;
  modelCount: number;
  sessionMinutes: number | null;
  outfits: number | null;
  photos: number;
  videos: number;
  campaignFilm: boolean;
  creativeDirection: boolean;
  consultation: boolean;
  exclusive: boolean;
  licence: string | null;
  deliveryDays: number | null;
  methods: string[];
  inclusions: string[];
  imageUrl: string | null;
  addons: PublicAddon[];
}

export interface PublicAddon {
  slug: string;
  name: string;
  description: string | null;
  pricing: 'fixed' | 'per_unit' | 'from' | 'quote';
  pricePence: number | null;
}

/** Published, publicly listed packages with the add-ons customers can choose */
export async function listPublicPackages(): Promise<PublicPackage[]> {
  const [rows, addons] = await Promise.all([
    sql`
      SELECT p.id, p.slug, p.featured, v.name, v.summary, v.description, v.pricing, v.price_pence,
             CASE WHEN v.promo_price_pence IS NOT NULL AND (v.promo_starts_at IS NULL OR v.promo_starts_at <= now())
                       AND (v.promo_ends_at IS NULL OR v.promo_ends_at > now()) THEN v.promo_price_pence END AS promo_price_pence,
             v.model_count, v.session_minutes, v.outfits, v.photos, v.videos, v.campaign_film, v.creative_direction, v.consultation,
             v.exclusive, v.licence, v.delivery_days, v.methods, v.inclusions, v.image_url, v.addon_ids
      FROM creative_packages p
      JOIN creative_package_versions v ON v.id = p.current_version_id
      WHERE p.status = 'published' AND v.visibility = 'public'
      ORDER BY p.display_order, v.price_pence
    `,
    sql`SELECT id, slug, name, description, pricing, price_pence, package_ids FROM creative_addons WHERE status = 'active' ORDER BY display_order, name`,
  ]);
  return rows.map((r: any) => {
    const allowed = (r.addon_ids ?? []) as string[];
    return {
      id: r.id,
      slug: r.slug,
      featured: r.featured,
      name: r.name,
      summary: r.summary,
      description: r.description,
      pricing: r.pricing,
      pricePence: r.price_pence,
      promoPricePence: r.promo_price_pence,
      modelCount: r.model_count,
      sessionMinutes: r.session_minutes,
      outfits: r.outfits,
      photos: r.photos,
      videos: r.videos,
      campaignFilm: r.campaign_film,
      creativeDirection: r.creative_direction,
      consultation: r.consultation,
      exclusive: r.exclusive,
      licence: r.licence,
      deliveryDays: r.delivery_days,
      methods: r.methods ?? [],
      inclusions: r.inclusions ?? [],
      imageUrl: r.image_url,
      addons: addons
        .filter((a: any) => (allowed.length ? allowed.includes(a.id) : (a.package_ids ?? []).length === 0 || a.package_ids.includes(r.id)))
        .map((a: any) => ({ slug: a.slug, name: a.name, description: a.description, pricing: a.pricing, pricePence: a.price_pence })),
    };
  });
}

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

export interface PublicModel {
  id: string;
  name: string;
  imageSrc: string | null;
  categories: string[];
  measurements: Record<string, string>;
  experience: string | null;
  bio: string | null;
  portfolio: string[];
  featured: boolean;
}

/** Whether this talent appears on the public Creative models page */
export async function isPublicCreativeModel(talentId: string): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM talents t JOIN talent_creative_profiles p ON p.talent_id = t.id
    WHERE t.id = ${talentId} AND p.eligible AND t.industry = 'modeling' AND t.is_active IS NOT FALSE
  `;
  return rows.length > 0;
}

/** Active talents set up for Creative: public profile fields only */
export async function listPublicModels(opts: { featuredOnly?: boolean } = {}): Promise<PublicModel[]> {
  const rows = await sql`
    SELECT t.id, t.name, t.image_src, t.bio, t.location, t.industry_details, t.portfolio,
           p.categories, p.measurements, p.experience, p.public_bio, p.portfolio_urls, p.base_location, p.featured
    FROM talents t
    JOIN talent_creative_profiles p ON p.talent_id = t.id
    WHERE p.eligible AND t.industry = 'modeling' AND t.is_active IS NOT FALSE AND (p.featured OR NOT ${!!opts.featuredOnly})
    ORDER BY p.featured DESC, p.display_order, t.name
  `;
  return rows.map((r: any) => {
    // Blank Creative fields show the talent profile's (one source of truth)
    const d = resolveModelDetails(r, r);
    return {
      id: r.id,
      name: r.name,
      imageSrc: r.image_src,
      categories: r.categories ?? [],
      measurements: d.measurements,
      experience: r.experience,
      bio: d.bio,
      portfolio: d.portfolio,
      featured: r.featured,
    };
  });
}

// ---------------------------------------------------------------------------
// Production calendar
// ---------------------------------------------------------------------------

export interface PublicDay {
  id: string;
  title: string;
  theme: string | null;
  description: string | null;
  startsAt: string;
  endsAt: string;
  city: string | null;
  locationName: string | null;
  methods: string[];
  packages: { slug: string; name: string }[];
  models: { id: string; name: string; imageSrc: string | null }[];
  sessionMinutes: number[];
  totalSessions: number;
  openSessions: number;
  castingPolicy: 'fixed' | 'customer_choice' | 'admin_led';
  bookingDeadline: string | null;
  garmentDeadline: string | null;
  /** Booking opens to everyone later; brand partners can book now (6c) */
  bookingOpensAt: string | null;
  state: PublicDayState;
}

/** Published days from today on (and recently postponed or cancelled ones, so customers see the change) */
export async function listPublicDays(bookingOn: boolean, now: Date = new Date()): Promise<PublicDay[]> {
  const rows = await sql`
    SELECT d.id, d.title, d.theme, d.public_description, d.starts_at, d.ends_at, d.status, d.methods, d.casting_policy,
           d.booking_deadline, d.garment_deadline, l.city, l.name AS location_name,
           to_jsonb(d)->>'public_booking_from' AS public_booking_from,
           (SELECT count(*) FROM creative_time_slots s WHERE s.day_id = d.id AND s.kind = 'session')::int AS total_sessions,
           (SELECT count(*) FROM creative_time_slots s WHERE s.day_id = d.id AND s.kind = 'session' AND s.status = 'open'
              AND NOT creative_slot_taken(s.id, NULL))::int AS open_sessions,
           (SELECT coalesce(array_agg(DISTINCT round(extract(epoch FROM s.ends_at - s.starts_at) / 60)::int), '{}')
              FROM creative_time_slots s WHERE s.day_id = d.id AND s.kind = 'session') AS session_minutes,
           (SELECT coalesce(json_agg(json_build_object('slug', p.slug, 'name', v.name) ORDER BY p.display_order), '[]')
              FROM creative_packages p JOIN creative_package_versions v ON v.id = p.current_version_id
              WHERE p.id = ANY(d.package_ids) AND p.status = 'published' AND v.visibility = 'public') AS packages,
           (SELECT coalesce(json_agg(json_build_object('id', t.id, 'name', t.name, 'imageSrc', t.image_src) ORDER BY t.name), '[]')
              FROM creative_production_roster r JOIN talents t ON t.id = r.talent_id
              JOIN talent_creative_profiles cp ON cp.talent_id = t.id
              WHERE r.day_id = d.id AND r.status = 'active' AND cp.eligible AND t.industry = 'modeling' AND t.is_active IS NOT FALSE) AS models
    FROM creative_production_days d
    LEFT JOIN creative_locations l ON l.id = d.location_id
    WHERE d.published AND d.status <> 'draft' AND d.status <> 'completed'
      AND (d.ends_at > ${now.toISOString()} OR (d.status IN ('postponed', 'cancelled') AND d.updated_at > ${now.toISOString()}::timestamptz - interval '30 days'))
    ORDER BY d.starts_at
  `;
  return rows.map((r: any) => {
    const facts = {
      status: r.status,
      startsAt: iso(r.starts_at)!,
      bookingDeadline: iso(r.booking_deadline),
      totalSessions: r.total_sessions,
      openSessions: r.open_sessions,
      bookingOn,
    };
    return {
      id: r.id,
      title: r.title,
      theme: r.theme,
      description: r.public_description,
      startsAt: facts.startsAt,
      endsAt: iso(r.ends_at)!,
      city: r.city,
      locationName: r.location_name,
      methods: r.methods ?? [],
      packages: r.packages ?? [],
      models: r.models ?? [],
      bookingOpensAt: r.public_booking_from && new Date(r.public_booking_from) > now ? new Date(r.public_booking_from).toISOString() : null,
      sessionMinutes: (r.session_minutes ?? []).map(Number).sort((a: number, b: number) => a - b),
      totalSessions: r.total_sessions,
      openSessions: r.open_sessions,
      castingPolicy: r.casting_policy,
      bookingDeadline: facts.bookingDeadline,
      garmentDeadline: iso(r.garment_deadline),
      state: publicDayState(facts, now),
    };
  });
}

// ---------------------------------------------------------------------------
// Enquiries
// ---------------------------------------------------------------------------

export type EnquiryKind = 'private_production' | 'availability';

export async function countRecentCreativeEnquiries(ip: string): Promise<number> {
  const rows = await sql`SELECT count(*)::int AS n FROM creative_enquiries WHERE ip = ${ip} AND created_at > now() - interval '1 hour'`;
  return rows[0].n;
}

export async function createCreativeEnquiry(
  kind: EnquiryKind,
  v: PrivateProductionInput | AvailabilityInput,
  range: { earliest: string | null; latest: string | null },
  ip: string | null
): Promise<{ id: string }> {
  const { name, email, phone, brand, website, marketing_consent, acquisition_source, company_url: _bot, ...details } = v as PrivateProductionInput & AvailabilityInput;
  void _bot;
  const rows = await sql`
    INSERT INTO creative_enquiries (kind, name, email, phone, brand, website, details, earliest_date, latest_date, marketing_consent, acquisition_source, ip)
    VALUES (${kind}, ${name}, ${email}, ${phone ?? null}, ${brand ?? null}, ${website ?? null}, ${JSON.stringify(details)}::jsonb,
            ${range.earliest}, ${range.latest}, ${!!marketing_consent}, ${acquisition_source ?? null}, ${ip})
    RETURNING id
  `;
  return { id: rows[0].id };
}

export interface CreativeEnquiry {
  id: string;
  kind: EnquiryKind;
  status: string;
  name: string;
  email: string;
  phone: string | null;
  brand: string | null;
  website: string | null;
  details: Record<string, any>;
  earliestDate: string | null;
  latestDate: string | null;
  marketingConsent: boolean;
  internalNotes: string | null;
  handledBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** Other open availability requests whose dates overlap this one's */
  overlaps: number;
  /** The production day it was last linked to (6b) */
  matchedDay: { id: string; title: string } | null;
}

const dateOnly = (v: unknown): string | null => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);

export async function listCreativeEnquiries(filter: { kind?: EnquiryKind; status?: string; from?: string; to?: string } = {}): Promise<CreativeEnquiry[]> {
  const rows = await sql`
    SELECT e.*, u.name AS handled_by_name, md.title AS matched_day_title,
      (SELECT v.name FROM creative_packages p JOIN creative_package_versions v ON v.id = p.current_version_id
        WHERE p.slug = e.details->>'package_slug') AS package_name,
      (SELECT count(*) FROM creative_enquiries o
        WHERE o.id <> e.id AND o.kind = 'availability' AND o.status NOT IN ('closed', 'spam')
          AND e.earliest_date IS NOT NULL AND o.earliest_date IS NOT NULL
          AND daterange(o.earliest_date, coalesce(o.latest_date, o.earliest_date), '[]')
              && daterange(e.earliest_date, coalesce(e.latest_date, e.earliest_date), '[]'))::int AS overlaps
    FROM creative_enquiries e
    LEFT JOIN users u ON u.id = e.handled_by
    LEFT JOIN creative_production_days md ON md.id = e.matched_day_id
    WHERE (${filter.kind ?? null}::text IS NULL OR e.kind = ${filter.kind ?? null})
      AND (${filter.status ?? null}::text IS NULL OR e.status = ${filter.status ?? null}
           OR (${filter.status ?? null} = 'open' AND e.status NOT IN ('closed', 'spam')))
      AND (${filter.from ?? null}::date IS NULL OR coalesce(e.latest_date, e.earliest_date) >= ${filter.from ?? null}::date)
      AND (${filter.to ?? null}::date IS NULL OR e.earliest_date <= ${filter.to ?? null}::date)
    ORDER BY e.created_at DESC
    LIMIT 500
  `;
  return rows.map((r: any) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    name: r.name,
    email: r.email,
    phone: r.phone,
    brand: r.brand,
    website: r.website,
    details: { ...(r.details ?? {}), package_name: r.package_name ?? undefined },
    earliestDate: dateOnly(r.earliest_date),
    latestDate: dateOnly(r.latest_date),
    marketingConsent: r.marketing_consent,
    internalNotes: r.internal_notes,
    handledBy: r.handled_by_name ?? null,
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
    overlaps: r.overlaps,
    matchedDay: r.matched_day_id ? { id: r.matched_day_id, title: r.matched_day_title } : null,
  }));
}

export async function updateCreativeEnquiry(id: string, change: { status?: string; internal_notes?: string | null }, actor: AuditActor): Promise<void> {
  const before = await sql`SELECT status, internal_notes FROM creative_enquiries WHERE id = ${id}`;
  if (before.length === 0) throw new CreativeError('NOT_FOUND');
  await sql`
    UPDATE creative_enquiries SET
      status = coalesce(${change.status ?? null}, status),
      internal_notes = CASE WHEN ${change.internal_notes !== undefined} THEN ${change.internal_notes ?? null} ELSE internal_notes END,
      handled_by = ${actor.userId},
      updated_at = now()
    WHERE id = ${id}
  `;
  await logAudit(actor, 'creative_enquiry_updated', 'creative_enquiry', id, { before: before[0], after: change });
}
