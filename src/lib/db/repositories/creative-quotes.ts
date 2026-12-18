/**
 * VersaTalent Creative, step 4d (migration 058): private quotations and
 * extra payment requests.
 *
 * Staff build a quote (versions are kept as sent), send it with a mailto
 * link, and optionally hold the models until it expires. The customer signs
 * in with the quote's email to see, print, accept or decline it. Accepting
 * creates the booking and a private day in one database step
 * (creative_quote_accept); an amendment after acceptance updates the booking.
 *
 * Relative imports only: the hourly job reaches this file.
 */
import { randomBytes } from 'node:crypto';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { CreativeError, creativeRethrow } from './creative-catalogue';
import { BookingError } from './creative-bookings';
import { londonLocalToInstant } from '../../time/london';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeQuoteAnswered, creativeQuoteModelLost } from '../../notifications/team-messages';
import { newBookingReference } from '../../creative/booking-pricing';
import {
  quoteMargin,
  quoteTotals,
  type InternalCost,
  type QuoteLine,
  type QuoteStatus,
  type QuoteVersionInput,
} from '../../creative/quotes';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actorId = (actor: AuditActor) => (actor.userId && UUID.test(actor.userId) ? actor.userId : null);
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const newQuoteReference = () => newBookingReference((n) => randomBytes(n)).replace('VTC-', 'VTQ-');

export interface QuoteVersion {
  id: string;
  version: number;
  title: string;
  startsAt: string;
  endsAt: string;
  locationId: string | null;
  locationName: string | null;
  method: 'in_person' | 'remote';
  models: { talentId: string; name: string }[];
  requirements: string | null;
  deliverables: string | null;
  usageRights: string | null;
  lines: QuoteLine[];
  subtotalPence: number;
  discountPence: number;
  totalPence: number;
  depositBp: number;
  depositPence: number;
  balancePence: number;
  expiresAt: string;
  terms: string;
  sentAt: string | null;
  acceptedAt: string | null;
  declinedAt: string | null;
  declineReason: string | null;
}

export interface AdminQuoteVersion extends QuoteVersion {
  internalCosts: InternalCost[];
  margin: { costsPence: number; contributionPence: number; marginBp: number | null };
}

export interface AdminQuote {
  id: string;
  reference: string;
  status: QuoteStatus;
  enquiryId: string | null;
  packageId: string;
  packageName: string;
  customerName: string;
  customerEmail: string;
  customerBrand: string | null;
  holdModels: boolean;
  bookingId: string | null;
  bookingReference: string | null;
  dayId: string | null;
  createdAt: string;
  versions: AdminQuoteVersion[];
  /** Models held in the central schedule for the latest sent version */
  holds: { name: string; expiresAt: string }[];
}

export interface QuoteSummary {
  id: string;
  reference: string;
  status: QuoteStatus;
  customer: string;
  email: string;
  startsAt: string | null;
  totalPence: number | null;
  expiresAt: string | null;
  latestVersion: number;
  pendingAmendment: boolean;
  createdAt: string;
}

async function talentNames(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await sql`SELECT id, name FROM talents WHERE id = ANY(${ids})`;
  return new Map(rows.map((r: any) => [r.id as string, r.name as string]));
}

function mapVersion(r: any, names: Map<string, string>): AdminQuoteVersion {
  const lines = (r.lines ?? []) as QuoteLine[];
  const costs = (r.internal_costs ?? []) as InternalCost[];
  return {
    id: r.id,
    version: r.version,
    title: r.title,
    startsAt: iso(r.starts_at)!,
    endsAt: iso(r.ends_at)!,
    locationId: r.location_id,
    locationName: r.location_name ? [r.location_name, r.location_city].filter(Boolean).join(', ') : null,
    method: r.method,
    models: (r.model_talent_ids ?? []).map((id: string) => ({ talentId: id, name: names.get(id) ?? 'Model' })),
    requirements: r.requirements,
    deliverables: r.deliverables,
    usageRights: r.usage_rights,
    lines,
    subtotalPence: r.subtotal_pence,
    discountPence: r.discount_pence,
    totalPence: r.total_pence,
    depositBp: r.deposit_bp,
    depositPence: r.deposit_pence,
    balancePence: r.total_pence - r.deposit_pence,
    expiresAt: iso(r.expires_at)!,
    terms: r.terms,
    sentAt: iso(r.sent_at),
    acceptedAt: iso(r.accepted_at),
    declinedAt: iso(r.declined_at),
    declineReason: r.decline_reason,
    internalCosts: costs,
    margin: quoteMargin(r.total_pence, costs),
  };
}

async function versionsOf(quoteId: string): Promise<AdminQuoteVersion[]> {
  const rows = await sql`
    SELECT v.*, l.name AS location_name, l.city AS location_city FROM creative_quotation_versions v
    LEFT JOIN creative_locations l ON l.id = v.location_id
    WHERE v.quotation_id = ${quoteId} ORDER BY v.version DESC
  `;
  const names = await talentNames([...new Set<string>(rows.flatMap((r: any) => r.model_talent_ids as string[]))]);
  return rows.map((r: any) => mapVersion(r, names));
}

/** Customers only ever see versions as they were sent: never internal costs or the margin */
function customerVersion(v: AdminQuoteVersion): QuoteVersion {
  const { internalCosts: _c, margin: _m, ...rest } = v;
  void _c;
  void _m;
  return rest;
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

export async function listQuotes(status?: string): Promise<QuoteSummary[]> {
  const rows = await sql`
    SELECT q.*, v.starts_at, v.total_pence, v.expires_at, v.version AS latest_version, v.sent_at AS latest_sent,
      (SELECT max(version) FROM creative_quotation_versions x WHERE x.quotation_id = q.id AND x.accepted_at IS NOT NULL) AS accepted_version
    FROM creative_quotations q
    LEFT JOIN LATERAL (SELECT * FROM creative_quotation_versions x WHERE x.quotation_id = q.id ORDER BY version DESC LIMIT 1) v ON true
    WHERE ${status ?? null}::text IS NULL OR q.status = ${status ?? null}
    ORDER BY q.created_at DESC LIMIT 500
  `;
  return rows.map((r: any) => ({
    id: r.id,
    reference: r.reference,
    status: r.status,
    customer: [r.customer_name, r.customer_brand].filter(Boolean).join(', '),
    email: r.customer_email,
    startsAt: iso(r.starts_at),
    totalPence: r.total_pence ?? null,
    expiresAt: iso(r.expires_at),
    latestVersion: r.latest_version ?? 0,
    pendingAmendment: r.status === 'accepted' && r.latest_version > (r.accepted_version ?? 0),
    createdAt: iso(r.created_at)!,
  }));
}

export async function getQuote(id: string): Promise<AdminQuote | null> {
  const q = (
    await sql`
      SELECT q.*, pv.name AS package_name, b.reference AS booking_reference FROM creative_quotations q
      JOIN creative_packages p ON p.id = q.package_id JOIN creative_package_versions pv ON pv.id = p.current_version_id LEFT JOIN creative_bookings b ON b.id = q.booking_id
      WHERE q.id = ${id}
    `
  )[0];
  if (!q) return null;
  const [versions, holds] = await Promise.all([
    versionsOf(id),
    sql`
      SELECT t.name, e.hold_expires_at FROM talent_schedule_entries e JOIN talents t ON t.id = e.talent_id
      WHERE e.source_type = 'creative_hold' AND e.source_id LIKE ${id + ':%'} AND e.status = 'hold' AND e.hold_expires_at > now()
      ORDER BY t.name
    `,
  ]);
  return {
    id: q.id,
    reference: q.reference,
    status: q.status,
    enquiryId: q.enquiry_id,
    packageId: q.package_id,
    packageName: q.package_name,
    customerName: q.customer_name,
    customerEmail: q.customer_email,
    customerBrand: q.customer_brand,
    holdModels: q.hold_models,
    bookingId: q.booking_id,
    bookingReference: q.booking_reference,
    dayId: q.day_id,
    createdAt: iso(q.created_at)!,
    versions,
    holds: holds.map((h: any) => ({ name: h.name, expiresAt: iso(h.hold_expires_at)! })),
  };
}

export interface QuoteCreateInput {
  enquiry_id?: string | null;
  package_id: string;
  customer_name: string;
  customer_email: string;
  customer_brand: string | null;
  hold_models: boolean;
}

/** A new quote (no versions yet). From an enquiry, its details are the starting point. */
export async function createQuote(input: QuoteCreateInput, actor: AuditActor): Promise<string> {
  if (!(await sql`SELECT 1 FROM creative_packages WHERE id = ${input.package_id}`)[0]) throw new CreativeError('NOT_FOUND', 'Package not found');
  if (input.enquiry_id && !(await sql`SELECT 1 FROM creative_enquiries WHERE id = ${input.enquiry_id}`)[0]) throw new CreativeError('NOT_FOUND', 'Enquiry not found');
  for (let attempt = 0; ; attempt++) {
    try {
      const rows = await sql`
        INSERT INTO creative_quotations (reference, enquiry_id, package_id, customer_name, customer_email, customer_brand, hold_models, created_by)
        VALUES (${newQuoteReference()}, ${input.enquiry_id ?? null}, ${input.package_id}, ${input.customer_name}, ${input.customer_email},
          ${input.customer_brand}, ${input.hold_models}, ${actorId(actor)})
        RETURNING id, reference
      `;
      await logAudit(actor, 'creative_quote_created', 'creative_quote', rows[0].id, { after: { reference: rows[0].reference, ...input } });
      return rows[0].id as string;
    } catch (error) {
      if (attempt < 3 && error instanceof Error && /creative_quotations_reference_key/.test(error.message)) continue;
      throw error;
    }
  }
}

/** Change the customer details or the hold choice (not once accepted) */
export async function updateQuoteCustomer(id: string, input: Omit<QuoteCreateInput, 'enquiry_id'>, actor: AuditActor): Promise<void> {
  const rows = await sql`
    UPDATE creative_quotations SET package_id = ${input.package_id}, customer_name = ${input.customer_name}, customer_email = ${input.customer_email},
      customer_brand = ${input.customer_brand}, hold_models = ${input.hold_models}, updated_at = now()
    WHERE id = ${id} AND status IN ('draft', 'sent', 'declined', 'expired') AND booking_id IS NULL
    RETURNING id
  `;
  if (!rows[0]) throw new CreativeError('QUOTE_CLOSED');
  await logAudit(actor, 'creative_quote_changed', 'creative_quote', id, { after: input });
}

/**
 * Save the working version. An unsent version is changed in place; once the
 * latest was sent, this makes the next version. After acceptance the date,
 * times, studio, method and models can't change.
 */
export async function saveQuoteVersion(id: string, v: QuoteVersionInput, actor: AuditActor): Promise<number> {
  const q = (await sql`SELECT * FROM creative_quotations WHERE id = ${id}`)[0];
  if (!q) throw new CreativeError('NOT_FOUND');
  if (q.status === 'withdrawn') throw new CreativeError('QUOTE_CLOSED');
  const starts = londonLocalToInstant(v.date, v.start_time, { gap: 'forward' });
  const ends = londonLocalToInstant(v.date, v.end_time, { gap: 'forward' });
  if (ends <= starts) throw new CreativeError('TIMES_INVALID');
  const expires = londonLocalToInstant(v.expires_date, '23:59', { gap: 'forward' });
  if (expires > starts) throw new CreativeError('TIMES_INVALID', 'The quote must expire before the production date');
  if (v.location_id && !(await sql`SELECT 1 FROM creative_locations WHERE id = ${v.location_id}`)[0]) throw new CreativeError('NOT_FOUND', 'Studio not found');
  if (v.model_talent_ids.length) {
    const ok = await sql`
      SELECT t.id FROM talents t JOIN talent_creative_profiles cp ON cp.talent_id = t.id
      WHERE t.id = ANY(${v.model_talent_ids}) AND cp.eligible AND t.industry = 'modeling' AND t.is_active IS NOT FALSE
    `;
    if (ok.length !== v.model_talent_ids.length) throw new CreativeError('NOT_FOUND', 'A model isn’t available for Creative');
  }
  if (q.booking_id) {
    const accepted = (await sql`SELECT * FROM creative_quotation_versions WHERE quotation_id = ${id} AND accepted_at IS NOT NULL ORDER BY version DESC LIMIT 1`)[0];
    const sameModels = [...accepted.model_talent_ids].sort().join() === [...v.model_talent_ids].sort().join();
    if (
      new Date(accepted.starts_at).getTime() !== starts.getTime() ||
      new Date(accepted.ends_at).getTime() !== ends.getTime() ||
      (accepted.location_id ?? null) !== (v.location_id ?? null) ||
      accepted.method !== v.method ||
      !sameModels
    ) {
      throw new CreativeError('QUOTE_LOCKED');
    }
  }
  const t = quoteTotals(v.lines, v.discount_pence, v.deposit_bp);
  const latest = (await sql`SELECT id, version, sent_at FROM creative_quotation_versions WHERE quotation_id = ${id} ORDER BY version DESC LIMIT 1`)[0];
  const values = {
    title: v.title,
    starts: starts.toISOString(),
    ends: ends.toISOString(),
    lines: JSON.stringify(v.lines),
    costs: JSON.stringify(v.internal_costs),
    expires: expires.toISOString(),
  };
  let version: number;
  if (latest && !latest.sent_at) {
    version = latest.version;
    await sql`
      UPDATE creative_quotation_versions SET title = ${values.title}, starts_at = ${values.starts}, ends_at = ${values.ends},
        location_id = ${v.location_id}, method = ${v.method}, model_talent_ids = ${v.model_talent_ids}, requirements = ${v.requirements ?? null},
        deliverables = ${v.deliverables ?? null}, usage_rights = ${v.usage_rights ?? null}, lines = ${values.lines}::jsonb,
        internal_costs = ${values.costs}::jsonb, subtotal_pence = ${t.subtotalPence}, discount_pence = ${t.discountPence},
        total_pence = ${t.totalPence}, deposit_bp = ${v.deposit_bp}, deposit_pence = ${t.depositPence}, expires_at = ${values.expires},
        terms = ${v.terms}, updated_at = now()
      WHERE id = ${latest.id}
    `;
  } else {
    version = (latest?.version ?? 0) + 1;
    await sql`
      INSERT INTO creative_quotation_versions (
        quotation_id, version, title, starts_at, ends_at, location_id, method, model_talent_ids, requirements, deliverables, usage_rights,
        lines, internal_costs, subtotal_pence, discount_pence, total_pence, deposit_bp, deposit_pence, expires_at, terms, created_by
      ) VALUES (
        ${id}, ${version}, ${values.title}, ${values.starts}, ${values.ends}, ${v.location_id}, ${v.method}, ${v.model_talent_ids},
        ${v.requirements ?? null}, ${v.deliverables ?? null}, ${v.usage_rights ?? null}, ${values.lines}::jsonb, ${values.costs}::jsonb,
        ${t.subtotalPence}, ${t.discountPence}, ${t.totalPence}, ${v.deposit_bp}, ${t.depositPence}, ${values.expires}, ${v.terms}, ${actorId(actor)}
      )
    `;
  }
  await sql`UPDATE creative_quotations SET updated_at = now() WHERE id = ${id}`;
  await logAudit(actor, 'creative_quote_saved', 'creative_quote', id, { after: { version, total_pence: t.totalPence } });
  return version;
}

async function releaseHolds(quoteId: string): Promise<void> {
  const rows = await sql`
    SELECT id FROM talent_schedule_entries WHERE source_type = 'creative_hold' AND source_id LIKE ${quoteId + ':%'} AND status = 'hold'
  `;
  for (const r of rows) await sql`SELECT creative_release_entry(${r.id})`;
}

/**
 * Send the latest (unsent) version. With "hold models", each quoted model is
 * held at the quoted times until the expiry; if one isn't free, nothing is
 * sent and the error names them. Earlier holds are released.
 */
export async function sendQuote(id: string, actor: AuditActor): Promise<{ email: string; reference: string; version: number }> {
  const q = (await sql`SELECT * FROM creative_quotations WHERE id = ${id}`)[0];
  if (!q) throw new CreativeError('NOT_FOUND');
  if (q.status === 'withdrawn') throw new CreativeError('QUOTE_CLOSED');
  const v = (await sql`SELECT * FROM creative_quotation_versions WHERE quotation_id = ${id} ORDER BY version DESC LIMIT 1`)[0];
  if (!v || v.sent_at) throw new CreativeError('QUOTE_CLOSED', 'Save a new version before sending');
  if (new Date(v.expires_at) <= new Date()) throw new CreativeError('TIMES_INVALID', 'The expiry date has passed: choose a later one');

  await releaseHolds(id);
  const accepted = !!q.booking_id;
  if (q.hold_models && !accepted && v.model_talent_ids.length) {
    const minutes = Math.max(1, Math.ceil((new Date(v.expires_at).getTime() - Date.now()) / 60000));
    try {
      await sql.transaction(
        (v.model_talent_ids as string[]).map(
          (talent) => sql`
            SELECT schedule_reserve(${talent}, ${iso(v.starts_at)}, ${iso(v.ends_at)}, 'creative_production', 'hold', 'creative_hold',
              ${`${id}:${v.version}`}, NULL, ${minutes}, ${`Creative quotation ${q.reference}`}, NULL, NULL, ${actorId(actor)})
          `
        )
      );
    } catch (error) {
      if (error instanceof Error && /SCHEDULE_CONFLICT|TALENT_SUSPENDED|no_double_booking|exclusion/.test(error.message)) {
        const busy = await sql`
          SELECT DISTINCT t.name FROM talents t JOIN talent_schedule_entries e ON e.talent_id = t.id
          WHERE t.id = ANY(${v.model_talent_ids}) AND schedule_is_blocking(e.status, e.hold_expires_at)
            AND tstzrange(e.blocked_start, e.blocked_end) && tstzrange(${iso(v.starts_at)}::timestamptz, ${iso(v.ends_at)}::timestamptz)
        `;
        throw new CreativeError('QUOTE_HOLD_CONFLICT', `Not free at those times: ${busy.map((b: any) => b.name).join(', ') || 'a quoted model'}. Choose others, or untick “Hold models”.`);
      }
      creativeRethrow(error);
    }
  }
  await sql.transaction([
    sql`UPDATE creative_quotation_versions SET sent_at = now(), updated_at = now() WHERE id = ${v.id}`,
    sql`UPDATE creative_quotations SET status = ${accepted ? 'accepted' : 'sent'}, updated_at = now() WHERE id = ${id}`,
    sql`UPDATE creative_enquiries SET status = 'quoted', updated_at = now() WHERE id = ${q.enquiry_id} AND status IN ('new', 'in_review')`,
  ]);
  await logAudit(actor, 'creative_quote_sent', 'creative_quote', id, { after: { version: v.version, hold_models: q.hold_models } });
  return { email: q.customer_email, reference: q.reference, version: v.version };
}

/** Withdraw a quote that hasn't been accepted: the customer can no longer accept it, and holds are released */
export async function withdrawQuote(id: string, actor: AuditActor): Promise<void> {
  const rows = await sql`
    UPDATE creative_quotations SET status = 'withdrawn', updated_at = now()
    WHERE id = ${id} AND status IN ('draft', 'sent', 'declined', 'expired') RETURNING id
  `;
  if (!rows[0]) throw new CreativeError('QUOTE_CLOSED');
  await releaseHolds(id);
  await logAudit(actor, 'creative_quote_withdrawn', 'creative_quote', id, {});
}

/** Hourly: sent quotes past their expiry (the holds have run out on their own) */
export async function expireQuotes(now = new Date()): Promise<number> {
  const rows = await sql`
    UPDATE creative_quotations q SET status = 'expired', updated_at = now()
    WHERE q.status = 'sent' AND (
      SELECT v.expires_at FROM creative_quotation_versions v WHERE v.quotation_id = q.id AND v.sent_at IS NOT NULL ORDER BY v.version DESC LIMIT 1
    ) <= ${now.toISOString()}
    RETURNING q.id
  `;
  for (const r of rows) await releaseHolds(r.id);
  return rows.length;
}

// ---------------------------------------------------------------------------
/** The internal costs of a quote's latest version (kept when someone who can't see them saves) */
export async function latestInternalCosts(id: string): Promise<InternalCost[]> {
  const rows = await sql`SELECT internal_costs FROM creative_quotation_versions WHERE quotation_id = ${id} ORDER BY version DESC LIMIT 1`;
  return (rows[0]?.internal_costs as InternalCost[] | undefined) ?? [];
}

// Customer
// ---------------------------------------------------------------------------

export interface CustomerQuote {
  reference: string;
  status: QuoteStatus;
  customerName: string;
  customerBrand: string | null;
  packageName: string;
  bookingReference: string | null;
  version: QuoteVersion;
  /** The customer can answer this version now */
  open: boolean;
  /** An amendment to an accepted quote */
  amendment: boolean;
}

async function quoteForCustomer(customerId: string, reference: string): Promise<any | null> {
  const rows = await sql`
    SELECT q.*, pv.name AS package_name, b.reference AS booking_reference FROM creative_quotations q
    JOIN creative_packages p ON p.id = q.package_id
    JOIN creative_package_versions pv ON pv.id = p.current_version_id
    JOIN creative_customers c ON c.id = ${customerId}
    LEFT JOIN creative_bookings b ON b.id = q.booking_id
    WHERE q.reference = ${reference} AND q.status <> 'draft' AND q.customer_email = lower(c.email)
      AND (q.customer_id IS NULL OR q.customer_id = c.id)
  `;
  return rows[0] ?? null;
}

/** The latest sent version, for a customer signed in with the quote's email; null for anyone else */
export async function getCustomerQuote(customerId: string, reference: string): Promise<CustomerQuote | null> {
  const q = await quoteForCustomer(customerId, reference);
  if (!q) return null;
  const sent = (await versionsOf(q.id)).filter((v) => v.sentAt);
  if (!sent.length) return null;
  const v = sent[0];
  const answered = !!(v.acceptedAt || v.declinedAt);
  const open = !answered && new Date(v.expiresAt) > new Date() && ['sent', 'accepted'].includes(q.status);
  return {
    reference: q.reference,
    status: q.status,
    customerName: q.customer_name,
    customerBrand: q.customer_brand,
    packageName: q.package_name,
    bookingReference: q.booking_reference,
    version: customerVersion(v),
    open,
    amendment: !!q.booking_id && !v.acceptedAt,
  };
}

/** The customer's answer. Accepting returns the booking's reference. */
export async function answerQuote(customerId: string, reference: string, accept: boolean, reason: string | null): Promise<{ bookingReference: string | null }> {
  const q = await quoteForCustomer(customerId, reference);
  if (!q) throw new BookingError('NOT_FOUND');
  const v = (
    await sql`SELECT * FROM creative_quotation_versions WHERE quotation_id = ${q.id} AND sent_at IS NOT NULL ORDER BY version DESC LIMIT 1`
  )[0];
  if (!v || v.accepted_at || v.declined_at || new Date(v.expires_at) <= new Date() || !['sent', 'accepted'].includes(q.status)) {
    throw new BookingError('QUOTE_CLOSED');
  }
  const customer = [q.customer_name, q.customer_brand].filter(Boolean).join(', ');

  if (!accept) {
    await sql`UPDATE creative_quotation_versions SET declined_at = now(), decline_reason = ${reason}, updated_at = now() WHERE id = ${v.id} AND declined_at IS NULL`;
    if (!q.booking_id) {
      await sql`UPDATE creative_quotations SET status = 'declined', customer_id = ${customerId}, updated_at = now() WHERE id = ${q.id}`;
      await releaseHolds(q.id);
    }
    await logAudit({ name: `Customer: ${q.customer_email}` }, 'creative_quote_declined', 'creative_quote', q.id, { after: { version: v.version, reason } });
    await notifyCreativeAdmins(creativeQuoteAnswered({ quoteId: q.id, reference: q.reference, version: v.version, accepted: false, customer, reason }));
    return { bookingReference: q.booking_reference ?? null };
  }

  let bookingId: string | null = null;
  for (let attempt = 0; attempt < 4 && !bookingId; attempt++) {
    try {
      bookingId = (await sql`SELECT creative_quote_accept(${v.id}, ${customerId}, ${newBookingReference((n) => randomBytes(n))}) AS id`)[0].id as string;
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (/creative_bookings_reference_key/.test(message)) continue;
      if (/QUOTE_CLOSED/.test(message)) throw new BookingError('QUOTE_CLOSED');
      if (/MODEL_UNAVAILABLE|SCHEDULE_CONFLICT|NOT_ELIGIBLE|TALENT_SUSPENDED|no_double_booking|exclusion/.test(message)) {
        await notifyCreativeAdmins(creativeQuoteModelLost({ quoteId: q.id, reference: q.reference, version: v.version }));
        throw new BookingError('QUOTE_MODEL_UNAVAILABLE');
      }
      if (/TOTAL_BELOW_PAID/.test(message)) throw new BookingError('QUOTE_CLOSED', 'Please contact us about this change');
      throw error;
    }
  }
  if (!bookingId) throw new Error('Could not create a booking reference');
  const ref = (await sql`SELECT reference FROM creative_bookings WHERE id = ${bookingId}`)[0].reference as string;
  await logAudit({ name: `Customer: ${q.customer_email}` }, 'creative_quote_accepted', 'creative_quote', q.id, {
    after: { version: v.version, booking: ref, amendment: !!q.booking_id },
  });
  await notifyCreativeAdmins(creativeQuoteAnswered({ quoteId: q.id, reference: q.reference, version: v.version, accepted: true, customer, reason: null }));
  return { bookingReference: ref };
}

/** Quotes waiting for this customer (signed in with the quote's email) */
export async function listCustomerQuotes(customerId: string): Promise<{ reference: string; title: string; status: QuoteStatus; open: boolean }[]> {
  const rows = await sql`
    SELECT q.reference, q.status, v.title, v.expires_at, v.accepted_at, v.declined_at FROM creative_quotations q
    JOIN creative_customers c ON c.id = ${customerId}
    JOIN LATERAL (SELECT * FROM creative_quotation_versions x WHERE x.quotation_id = q.id AND x.sent_at IS NOT NULL ORDER BY version DESC LIMIT 1) v ON true
    WHERE q.customer_email = lower(c.email) AND (q.customer_id IS NULL OR q.customer_id = c.id) AND q.status <> 'draft'
    ORDER BY q.created_at DESC
  `;
  return rows.map((r: any) => ({
    reference: r.reference,
    title: r.title,
    status: r.status,
    open: !r.accepted_at && !r.declined_at && new Date(r.expires_at) > new Date() && ['sent', 'accepted'].includes(r.status),
  }));
}

// ---------------------------------------------------------------------------
// Extra payment requests
// ---------------------------------------------------------------------------

export interface PaymentRequest {
  id: string;
  reason: string;
  amountPence: number;
  dueDate: string | null;
  status: 'open' | 'paid' | 'cancelled';
  paidAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

const mapRequest = (r: any): PaymentRequest => ({
  id: r.id,
  reason: r.reason,
  amountPence: r.amount_pence,
  dueDate: r.due_date ? new Date(r.due_date).toISOString().slice(0, 10) : null,
  status: r.status,
  paidAt: iso(r.paid_at),
  createdBy: r.created_by_name,
  createdAt: iso(r.created_at)!,
});

export async function listPaymentRequests(bookingId: string): Promise<PaymentRequest[]> {
  const rows = await sql`SELECT * FROM creative_payment_requests WHERE booking_id = ${bookingId} ORDER BY created_at`;
  return rows.map(mapRequest);
}

export async function createPaymentRequest(
  bookingId: string,
  r: { reason: string; amount_pence: number; due_date?: string | null },
  actor: AuditActor
): Promise<string> {
  const b = (await sql`SELECT reservation_status FROM creative_bookings WHERE id = ${bookingId}`)[0];
  if (!b) throw new CreativeError('NOT_FOUND');
  if (!['reserved', 'needs_resolution', 'postponed'].includes(b.reservation_status)) {
    throw new CreativeError('QUOTE_CLOSED', 'Extra payments can be requested on reserved bookings');
  }
  const rows = await sql`
    INSERT INTO creative_payment_requests (booking_id, reason, amount_pence, due_date, created_by, created_by_name)
    VALUES (${bookingId}, ${r.reason}, ${r.amount_pence}, ${r.due_date ?? null}, ${actorId(actor)}, ${actor.name ?? null})
    RETURNING id
  `;
  await logAudit(actor, 'creative_payment_requested', 'creative_booking', bookingId, { after: { id: rows[0].id, ...r } });
  return rows[0].id as string;
}

export async function cancelPaymentRequest(bookingId: string, requestId: string, actor: AuditActor): Promise<void> {
  const rows = await sql`
    UPDATE creative_payment_requests SET status = 'cancelled', cancelled_at = now(), updated_at = now()
    WHERE id = ${requestId} AND booking_id = ${bookingId} AND status = 'open' RETURNING reason, amount_pence
  `;
  if (!rows[0]) throw new CreativeError('REQUEST_CLOSED');
  await logAudit(actor, 'creative_payment_request_cancelled', 'creative_booking', bookingId, { before: { id: requestId, ...rows[0] } });
}

/** What the customer sees on their booking page */
export async function customerPaymentRequests(customerId: string, reference: string): Promise<PaymentRequest[]> {
  const rows = await sql`
    SELECT q.* FROM creative_payment_requests q JOIN creative_bookings b ON b.id = q.booking_id
    WHERE b.reference = ${reference} AND b.customer_id = ${customerId} AND q.status <> 'cancelled'
    ORDER BY q.created_at
  `;
  return rows.map(mapRequest);
}
