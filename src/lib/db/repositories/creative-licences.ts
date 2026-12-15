/**
 * Licences, extended usage, completion and retention (step 5d, migration 062).
 *
 * A booking's licence is made at its first delivery from the package's
 * licence text: six months from delivery unless staff change it. Customers
 * ask for wider usage; staff price it as a payment request (or grant it
 * free), and once paid it's part of the licence. The hourly job marks
 * bookings completed and removes proofs and finals when their time is up.
 */
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { BookingError } from './creative-bookings';
import { createPaymentRequest } from './creative-quotes';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeUsageRequested } from '../../notifications/team-messages';
import { deleteObjects } from '../../services/media-storage';
import {
  DEFAULT_EXCLUSIONS,
  LICENSOR,
  QUOTED_COVERAGE,
  USAGE_LABELS,
  addMonths,
  isComplete,
  londonDate,
  type UsageKind,
} from '../../creative/licence';

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
/** A DATE column as YYYY-MM-DD. The driver makes dates local midnight, so read the local parts (not UTC, which slips a day in summer). */
const dayOf = (v: unknown) => {
  if (!v) return null;
  if (!(v instanceof Date)) return String(v).slice(0, 10);
  return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
};

export interface UsageRequest {
  id: string;
  kinds: UsageKind[];
  kindLabels: string[];
  details: string;
  status: 'open' | 'quoted' | 'granted' | 'declined' | 'withdrawn';
  pricePence: number | null;
  grantText: string | null;
  grantEndsOn: string | null;
  paymentRequestId: string | null;
  staffNote: string | null;
  decidedBy: string | null;
  createdAt: string;
}

export interface Licence {
  reference: string;
  licensor: string;
  licensee: string;
  coverage: string;
  exclusions: string;
  startsOn: string;
  /** The licence's own end, or a granted extension's if later */
  endsOn: string;
  active: boolean;
  /** Extensions granted (paid, or given free) */
  extensions: { text: string; endsOn: string | null; grantedOn: string }[];
  requests: UsageRequest[];
  canAsk: boolean;
  updatedBy: string | null;
}

function requestOf(r: Record<string, any>): UsageRequest {
  return {
    id: r.id,
    kinds: r.kinds,
    kindLabels: (r.kinds as UsageKind[]).map((k) => USAGE_LABELS[k] ?? k),
    details: r.details,
    status: r.status,
    pricePence: r.price_pence,
    grantText: r.grant_text,
    grantEndsOn: dayOf(r.grant_ends_on),
    paymentRequestId: r.request_id,
    staffNote: r.staff_note,
    decidedBy: r.decided_by,
    createdAt: iso(r.created_at)!,
  };
}

/** Quoted requests whose payment has arrived become granted */
async function promotePaid(bookingId?: string): Promise<void> {
  await sql`
    UPDATE creative_licence_requests l SET status = 'granted', updated_at = now()
    FROM creative_payment_requests p
    WHERE p.id = l.request_id AND l.status = 'quoted' AND p.status = 'paid'
      AND (${bookingId ?? null}::uuid IS NULL OR l.booking_id = ${bookingId ?? null})`;
  // A quote whose payment request staff cancelled is no longer on offer
  await sql`
    UPDATE creative_licence_requests l SET status = 'withdrawn', updated_at = now()
    FROM creative_payment_requests p
    WHERE p.id = l.request_id AND l.status = 'quoted' AND p.status = 'cancelled'
      AND (${bookingId ?? null}::uuid IS NULL OR l.booking_id = ${bookingId ?? null})`;
}

/** Made at the first delivery; does nothing when it exists */
export async function ensureLicence(bookingId: string, deliveredAt: Date): Promise<void> {
  const start = londonDate(deliveredAt);
  const rows = await sql`
    SELECT
      CASE WHEN b.quotation_id IS NOT NULL
        -- A quoted booking: the usage rights of the version the customer accepted
        THEN (SELECT NULLIF(trim(v.usage_rights), '') FROM creative_quotation_versions v
              WHERE v.quotation_id = b.quotation_id AND v.accepted_at IS NOT NULL ORDER BY v.accepted_at DESC LIMIT 1)
        ELSE COALESCE(NULLIF((SELECT snapshot->>'licence' FROM creative_booking_items WHERE booking_id = b.id AND kind = 'package' LIMIT 1), ''), pv.licence)
      END AS coverage,
      concat_ws(', ', c.name, NULLIF(c.brand, '')) AS licensee,
      schedule_setting_int('creative.licence_months', 6) AS months
    FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id
    LEFT JOIN creative_package_versions pv ON pv.id = b.package_version_id
    WHERE b.id = ${bookingId}`;
  const r = rows[0];
  if (!r) return;
  await sql`
    INSERT INTO creative_licences (booking_id, coverage, exclusions, licensee, starts_on, ends_on)
    VALUES (${bookingId}, ${r.coverage ?? QUOTED_COVERAGE}, ${DEFAULT_EXCLUSIONS}, ${r.licensee}, ${start}, ${addMonths(start, Number(r.months))})
    ON CONFLICT (booking_id) DO NOTHING`;
}

async function licenceFor(b: { id: string; reference: string }, now = new Date()): Promise<Licence | null> {
  await promotePaid(b.id);
  const [l, reqs] = await Promise.all([
    sql`SELECT * FROM creative_licences WHERE booking_id = ${b.id}`,
    sql`SELECT * FROM creative_licence_requests WHERE booking_id = ${b.id} ORDER BY created_at DESC`,
  ]);
  if (!l[0]) return null;
  const granted = reqs.filter((r: any) => r.status === 'granted');
  const ends = [dayOf(l[0].ends_on)!, ...granted.map((r: any) => dayOf(r.grant_ends_on)).filter(Boolean)].sort();
  const endsOn = ends[ends.length - 1] as string;
  return {
    reference: b.reference,
    licensor: LICENSOR,
    licensee: l[0].licensee,
    coverage: l[0].coverage,
    exclusions: l[0].exclusions,
    startsOn: dayOf(l[0].starts_on)!,
    endsOn,
    active: londonDate(now) <= endsOn,
    extensions: granted
      .slice()
      .reverse()
      .map((r: any) => ({ text: r.grant_text, endsOn: dayOf(r.grant_ends_on), grantedOn: londonDate(new Date(r.updated_at)) })),
    requests: reqs.map(requestOf),
    canAsk: !reqs.some((r: any) => r.status === 'open' || r.status === 'quoted'),
    updatedBy: l[0].updated_by,
  };
}

async function bookingFor(where: { bookingId: string } | { customerId: string; reference: string }) {
  const rows =
    'bookingId' in where
      ? await sql`SELECT b.id, b.reference, c.name, c.brand FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id WHERE b.id = ${where.bookingId}`
      : await sql`SELECT b.id, b.reference, c.name, c.brand FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id
                  WHERE b.reference = ${where.reference} AND b.customer_id = ${where.customerId}`;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  return rows[0] as { id: string; reference: string; name: string; brand: string | null };
}

export interface StaffLicenceView {
  licence: Licence | null;
  /** Booked from a quotation: the period is in the quote's own words, so staff check the end date */
  fromQuote: boolean;
  completedAt: string | null;
  keepUntil: string | null;
  proofsRemovedAt: string | null;
  finalsRemovedAt: string | null;
}

/** Staff view: the licence (null before the first delivery), completion and how long files are kept */
export async function getStaffLicence(bookingId: string): Promise<StaffLicenceView> {
  const b = await bookingFor({ bookingId });
  const [licence, rows] = await Promise.all([
    licenceFor(b),
    sql`SELECT b.completed_at, b.quotation_id IS NOT NULL AS from_quote, g.keep_until, g.proofs_removed_at, g.finals_removed_at
        FROM creative_bookings b LEFT JOIN creative_galleries g ON g.booking_id = b.id WHERE b.id = ${b.id}`,
  ]);
  const r = rows[0] ?? {};
  return {
    licence,
    fromQuote: !!r.from_quote,
    completedAt: iso(r.completed_at),
    keepUntil: iso(r.keep_until),
    proofsRemovedAt: iso(r.proofs_removed_at),
    finalsRemovedAt: iso(r.finals_removed_at),
  };
}

/** The customer's licence; null when the booking isn't theirs, LICENCE_NOT_READY before delivery */
export async function getCustomerLicence(customerId: string, reference: string): Promise<Licence | null> {
  let b;
  try {
    b = await bookingFor({ customerId, reference });
  } catch (error) {
    if (error instanceof BookingError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
  const l = await licenceFor(b);
  if (!l) throw new BookingError('LICENCE_NOT_READY');
  return l;
}

/** Staff change what's covered, the end date, or how long files are kept */
export async function editLicence(bookingId: string, e: { coverage?: string; ends_on?: string; keep_until?: string }, actor: AuditActor): Promise<StaffLicenceView> {
  const b = await bookingFor({ bookingId });
  const l = (await sql`SELECT * FROM creative_licences WHERE booking_id = ${b.id}`)[0];
  if (!l) throw new BookingError('LICENCE_NOT_READY', 'The licence starts at the first delivery');
  if (e.ends_on && e.ends_on < dayOf(l.starts_on)!) throw new BookingError('INVALID_STATUS', 'The licence can’t end before it starts');
  await sql`
    UPDATE creative_licences SET coverage = COALESCE(${e.coverage ?? null}, coverage), ends_on = COALESCE(${e.ends_on ?? null}::date, ends_on),
      updated_by = ${actor.name ?? 'Staff'}, updated_at = now()
    WHERE booking_id = ${b.id}`;
  if (e.keep_until) {
    // Kept until the end of that London day
    const until = new Date(`${e.keep_until}T23:59:59Z`);
    await sql`UPDATE creative_galleries SET keep_until = ${until.toISOString()}, updated_at = now() WHERE booking_id = ${b.id} AND finals_removed_at IS NULL`;
  }
  await logAudit(actor, 'creative.licence_changed', 'creative_booking', b.id, { before: { coverage: l.coverage, ends_on: dayOf(l.ends_on) }, after: e });
  return getStaffLicence(b.id);
}

export async function requestUsage(customerId: string, reference: string, r: { kinds: UsageKind[]; details: string }): Promise<Licence> {
  const b = await bookingFor({ customerId, reference });
  if (!(await sql`SELECT 1 FROM creative_licences WHERE booking_id = ${b.id}`)[0]) throw new BookingError('LICENCE_NOT_READY');
  await promotePaid(b.id);
  let id: string;
  try {
    id = (
      await sql`
        INSERT INTO creative_licence_requests (booking_id, kinds, details) VALUES (${b.id}, ${[...new Set(r.kinds)]}::text[], ${r.details}) RETURNING id`
    )[0].id;
  } catch (error: any) {
    if (error?.code === '23505') throw new BookingError('USAGE_OPEN');
    throw error;
  }
  await logAudit({ name: b.name }, 'creative.usage_requested', 'creative_booking', b.id, { after: r });
  await notifyCreativeAdmins(
    creativeUsageRequested({
      bookingId: b.id,
      reference: b.reference,
      customer: [b.name, b.brand].filter(Boolean).join(', '),
      kinds: r.kinds.map((k) => USAGE_LABELS[k]).join(', '),
      id,
    })
  );
  return (await licenceFor(b))!;
}

/** The customer takes back a request not yet paid for */
export async function withdrawUsage(customerId: string, reference: string, requestId: string): Promise<Licence> {
  const b = await bookingFor({ customerId, reference });
  await promotePaid(b.id);
  const rows = await sql`
    UPDATE creative_licence_requests SET status = 'withdrawn', updated_at = now()
    WHERE id = ${requestId} AND booking_id = ${b.id} AND status IN ('open', 'quoted') RETURNING request_id`;
  if (!rows[0]) throw new BookingError('USAGE_CLOSED');
  if (rows[0].request_id) {
    await sql`UPDATE creative_payment_requests SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = ${rows[0].request_id} AND status = 'open'`;
  }
  await logAudit({ name: b.name }, 'creative.usage_withdrawn', 'creative_booking', b.id, { after: { request: requestId } });
  return (await licenceFor(b))!;
}

/** Staff price a request (a payment request), grant it free, or decline it */
export async function decideUsage(
  bookingId: string,
  requestId: string,
  d: { action: 'quote'; price_pence: number; grant_text: string; grant_ends_on?: string | null } | { action: 'grant'; grant_text: string; grant_ends_on?: string | null } | { action: 'decline'; staff_note: string },
  actor: AuditActor
): Promise<StaffLicenceView> {
  const b = await bookingFor({ bookingId });
  const r = (await sql`SELECT * FROM creative_licence_requests WHERE id = ${requestId} AND booking_id = ${b.id}`)[0];
  if (!r) throw new BookingError('NOT_FOUND');
  if (r.status !== 'open') throw new BookingError('USAGE_CLOSED');
  const by = actor.name ?? 'Staff';
  if (d.action === 'decline') {
    await sql`
      UPDATE creative_licence_requests SET status = 'declined', staff_note = ${d.staff_note}, decided_by = ${by}, decided_at = now(), updated_at = now()
      WHERE id = ${r.id} AND status = 'open'`;
  } else if (d.action === 'grant') {
    await sql`
      UPDATE creative_licence_requests SET status = 'granted', grant_text = ${d.grant_text}, grant_ends_on = ${d.grant_ends_on ?? null},
        decided_by = ${by}, decided_at = now(), updated_at = now()
      WHERE id = ${r.id} AND status = 'open'`;
  } else {
    const paymentId = await createPaymentRequest(b.id, { reason: 'Extended usage licence', amount_pence: d.price_pence }, actor);
    await sql`
      UPDATE creative_licence_requests SET status = 'quoted', price_pence = ${d.price_pence}, grant_text = ${d.grant_text},
        grant_ends_on = ${d.grant_ends_on ?? null}, request_id = ${paymentId}, decided_by = ${by}, decided_at = now(), updated_at = now()
      WHERE id = ${r.id} AND status = 'open'`;
  }
  await logAudit(actor, `creative.usage_${d.action === 'quote' ? 'quoted' : d.action === 'grant' ? 'granted' : 'declined'}`, 'creative_booking', b.id, {
    after: { request: r.id, ...d },
  });
  return getStaffLicence(b.id);
}

// ---------------------------------------------------------------------------
// Completion and retention
// ---------------------------------------------------------------------------

/** Stamp the booking completed when everything is done (once) */
export async function checkCompletion(bookingId: string): Promise<boolean> {
  const rows = await sql`
    SELECT b.completed_at, b.payment_status, b.method,
           (SELECT delivered_at FROM creative_galleries g WHERE g.booking_id = b.id) AS delivered_at,
           (SELECT count(*)::int FROM creative_payment_requests r WHERE r.booking_id = b.id AND r.status = 'open') AS open_requests,
           (SELECT return_confirmed_at FROM creative_garment_shipments s WHERE s.booking_id = b.id) AS returned
    FROM creative_bookings b WHERE b.id = ${bookingId}`;
  const r = rows[0];
  if (!r || r.completed_at) return false;
  const done = isComplete({
    delivered: !!r.delivered_at,
    paymentStatus: r.payment_status,
    openPaymentRequests: r.open_requests,
    remote: r.method === 'remote',
    garmentsReturnConfirmed: !!r.returned,
  });
  if (!done) return false;
  const stamped = await sql`UPDATE creative_bookings SET completed_at = now(), updated_at = now() WHERE id = ${bookingId} AND completed_at IS NULL RETURNING id`;
  if (stamped[0]) await logAudit({ name: 'System' }, 'creative.booking_completed', 'creative_booking', bookingId);
  return !!stamped[0];
}

/** Hourly: completions (payments arrive outside the site's own actions), and files whose time is up */
export async function runRetentionAndCompletion(now = new Date()): Promise<{ completed: number; proofsRemoved: number; finalsRemoved: number }> {
  await promotePaid();
  let completed = 0;
  const candidates = await sql`
    SELECT b.id FROM creative_bookings b JOIN creative_galleries g ON g.booking_id = b.id
    WHERE b.completed_at IS NULL AND g.delivered_at IS NOT NULL AND b.reservation_status = 'reserved'`;
  for (const c of candidates) if (await checkCompletion(c.id)) completed++;

  // Proofs: removed a set time after delivery
  const proofGalleries = await sql`
    SELECT booking_id FROM creative_galleries
    WHERE delivered_at IS NOT NULL AND proofs_removed_at IS NULL
      AND delivered_at < ${now.toISOString()}::timestamptz - make_interval(days => schedule_setting_int('creative.proof_retention_days', 90))`;
  let proofsRemoved = 0;
  for (const g of proofGalleries) {
    const claimed = await sql`
      UPDATE creative_galleries SET proofs_removed_at = now(), status = CASE WHEN status = 'open' THEN 'closed' ELSE status END, updated_at = now()
      WHERE booking_id = ${g.booking_id} AND proofs_removed_at IS NULL RETURNING 1`;
    if (!claimed[0]) continue;
    const gone = await sql`DELETE FROM creative_proofs WHERE booking_id = ${g.booking_id} RETURNING object_key, thumb_key`;
    await deleteObjects(gone.flatMap((r: any) => [r.object_key, r.thumb_key]));
    proofsRemoved += gone.length;
    await logAudit({ name: 'System' }, 'creative.proofs_removed', 'creative_booking', g.booking_id, { after: { proofs: gone.length } });
  }

  // Finals: removed on their keep-until date
  const finalGalleries = await sql`
    SELECT booking_id FROM creative_galleries WHERE keep_until IS NOT NULL AND keep_until <= ${now.toISOString()} AND finals_removed_at IS NULL`;
  let finalsRemoved = 0;
  for (const g of finalGalleries) {
    const claimed = await sql`UPDATE creative_galleries SET finals_removed_at = now(), updated_at = now() WHERE booking_id = ${g.booking_id} AND finals_removed_at IS NULL RETURNING 1`;
    if (!claimed[0]) continue;
    const gone = await sql`DELETE FROM creative_finals WHERE booking_id = ${g.booking_id} RETURNING object_key`;
    await deleteObjects(gone.map((r: any) => r.object_key));
    finalsRemoved += gone.length;
    await logAudit({ name: 'System' }, 'creative.finals_removed', 'creative_booking', g.booking_id, { after: { files: gone.length } });
  }
  return { completed, proofsRemoved, finalsRemoved };
}
