/**
 * VersaTalent Creative, step 3d (migration 054): production control.
 *
 * Staff cancel bookings, record refunds made in SumUp and manual payments,
 * and offer postponed bookings another session with a reply-by date. The
 * customer accepts or declines. The team is told when a day reaches its
 * minimum (it is never confirmed automatically), when a day's booking
 * deadline passes short of it, and when offers are answered or lapse.
 */
import { runPartnershipChecks } from './creative-partnerships';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { BookingError, bookingRethrow } from './creative-bookings';
import { getDayDetail } from './creative-days';
import { checkMissingBriefs } from './creative-briefs';
import { checkLateGarments } from './creative-garments';
import { checkCantMakeIt } from './creative-running';
import { expireQuotes } from './creative-quotes';
import { checkSelectionDeadlines, cleanupStaleProofUploads } from './creative-galleries';
import { cleanupStaleFinalUploads } from './creative-finals';
import { runRetentionAndCompletion } from './creative-licences';
import { runWaitlistChecks } from './creative-waitlist';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeDayMinimumReached, creativeDayShort, creativeOfferEnded } from '../../notifications/team-messages';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actorId = (actor: AuditActor) => (actor.userId && UUID.test(actor.userId) ? actor.userId : null);
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

async function run<T>(statement: Promise<T>): Promise<T> {
  try {
    return await statement;
  } catch (error) {
    bookingRethrow(error);
  }
}

async function bookingRef(id: string): Promise<{ id: string; reference: string; dayId: string }> {
  const rows = await sql`SELECT id, reference, day_id FROM creative_bookings WHERE id = ${id}`;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  return { id: rows[0].id, reference: rows[0].reference, dayId: rows[0].day_id };
}

// ---------------------------------------------------------------------------
// Minimums
// ---------------------------------------------------------------------------

/** Tell the admins once when an open day meets every minimum it has (with at least one paid booking) */
export async function checkDayMinimum(dayId: string): Promise<boolean> {
  const detail = await getDayDetail(dayId);
  if (!detail || detail.day.status !== 'open' || !detail.confirmation.met) return false;
  const paid = await sql`SELECT count(*)::int AS n FROM creative_bookings WHERE day_id = ${dayId} AND reservation_status = 'reserved'`;
  if (paid[0].n < 1) return false;
  await notifyCreativeAdmins(creativeDayMinimumReached({ id: dayId, title: detail.day.title, startsAt: detail.day.startsAt, bookings: paid[0].n }));
  return true;
}

export async function checkDayMinimumForBooking(bookingId: string): Promise<void> {
  try {
    const rows = await sql`SELECT day_id FROM creative_bookings WHERE id = ${bookingId}`;
    if (rows[0]) await checkDayMinimum(rows[0].day_id);
  } catch (error) {
    console.error('[creative] Minimum check failed:', error);
  }
}

/**
 * The hourly checks: lapse offers past their reply-by date, tell the team
 * about offers that ended without an answer, and about open days whose
 * booking deadline passed short of their minimum. Quiet before migration 054.
 */
export async function runCreativeChecks(): Promise<{ waitlistAnnounced?: number; waitlistDeleted?: number; lapsed: number; offersAnnounced: number; daysShort: number; briefsMissing: number; garmentsLate: number; substitutions: number; quotesExpired: number; proofUploadsRemoved: number; selectionsDue: number; finalUploadsRemoved: number; completed: number; proofsRemoved: number; finalsRemoved: number; creditsExpired?: number; paymentsDue?: number; paymentsOverdue?: number }> {
  let lapsed = 0;
  try {
    lapsed = Number((await sql`SELECT creative_offers_lapse() AS n`)[0].n);
  } catch (error: any) {
    if (/does not exist/.test(String(error?.message))) return { lapsed: 0, offersAnnounced: 0, daysShort: 0, briefsMissing: 0, garmentsLate: 0, substitutions: 0, quotesExpired: 0, proofUploadsRemoved: 0, selectionsDue: 0, finalUploadsRemoved: 0, completed: 0, proofsRemoved: 0, finalsRemoved: 0 };
    throw error;
  }

  const ended = await sql`
    SELECT o.id, o.status, o.booking_id, b.reference, c.name, c.brand
    FROM creative_booking_offers o
    JOIN creative_bookings b ON b.id = o.booking_id
    JOIN creative_customers c ON c.id = b.customer_id
    JOIN creative_production_days d ON d.id = o.day_id
    WHERE o.announced_at IS NULL
      AND (o.status = 'lapsed' OR (o.status = 'withdrawn' AND d.status IN ('postponed', 'cancelled')))
  `;
  for (const o of ended) {
    await notifyCreativeAdmins(
      creativeOfferEnded({
        offerId: o.id,
        bookingId: o.booking_id,
        reference: o.reference,
        customer: [o.name, o.brand].filter(Boolean).join(', '),
        outcome: o.status,
      })
    );
    await sql`UPDATE creative_booking_offers SET announced_at = now() WHERE id = ${o.id}`;
  }

  let daysShort = 0;
  const due = await sql`
    SELECT id FROM creative_production_days
    WHERE status = 'open' AND published AND booking_deadline IS NOT NULL AND booking_deadline <= now() AND starts_at > now()
  `;
  for (const d of due) {
    const detail = await getDayDetail(d.id);
    if (detail && !detail.confirmation.met) {
      await notifyCreativeAdmins(
        creativeDayShort({ id: d.id, title: detail.day.title, startsAt: detail.day.startsAt, missing: detail.confirmation.missing })
      );
      daysShort++;
    }
  }
  // Briefs (migration 055) not sent within 3 days of their deadline
  let briefsMissing = 0;
  try {
    briefsMissing = await checkMissingBriefs();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  // Remote garments (migration 056) not received by their deadline
  let garmentsLate = 0;
  try {
    garmentsLate = await checkLateGarments();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  // Models on Creative days who reported they can't make it (migration 057)
  let substitutions = 0;
  try {
    substitutions = await checkCantMakeIt();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  // Quotations past their expiry (migration 058)
  let quotesExpired = 0;
  try {
    quotesExpired = await expireQuotes();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  // Proof uploads never confirmed (migration 059)
  let proofUploadsRemoved = 0;
  try {
    proofUploadsRemoved = await cleanupStaleProofUploads();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  // Photo selections due within a day, or past their deadline (migration 060)
  let selectionsDue = 0;
  try {
    selectionsDue = await checkSelectionDeadlines();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  // Final uploads never confirmed (migration 061)
  let finalUploadsRemoved = 0;
  try {
    finalUploadsRemoved = await cleanupStaleFinalUploads();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  // Completions, and proofs and finals whose time is up (migration 062)
  let retention = { completed: 0, proofsRemoved: 0, finalsRemoved: 0 };
  try {
    retention = await runRetentionAndCompletion();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  // Partnership credits that ran out, and payments due or overdue (migration 065); nothing is charged
  let partnerships = { creditsExpired: 0, paymentsDue: 0, paymentsOverdue: 0 };
  try {
    partnerships = await runPartnershipChecks();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  // Waiting lists (migration 070): a session freed up, and old entries deleted
  let waitlist = { announced: 0, deleted: 0 };
  try {
    waitlist = await runWaitlistChecks();
  } catch (error: any) {
    if (!/does not exist/.test(String(error?.message))) throw error;
  }
  return { waitlistAnnounced: waitlist.announced, waitlistDeleted: waitlist.deleted, lapsed, offersAnnounced: ended.length, daysShort, briefsMissing, garmentsLate, substitutions, quotesExpired, proofUploadsRemoved, selectionsDue, finalUploadsRemoved, ...retention, ...partnerships };
}

// ---------------------------------------------------------------------------
// Staff actions on one booking (admin only, audited)
// ---------------------------------------------------------------------------

export async function cancelBooking(id: string, reason: string, actor: AuditActor): Promise<void> {
  const b = await bookingRef(id);
  await run(sql`SELECT creative_booking_cancel(${id}, ${reason})`);
  await logAudit(actor, 'creative_booking_cancelled', 'creative_booking', id, { after: { reference: b.reference, reason } });
}

/** A refund already made in SumUp, recorded against the booking */
export async function recordRefund(id: string, r: { amountPence: number; reference: string; reason: string }, actor: AuditActor): Promise<void> {
  const b = await bookingRef(id);
  await run(sql`SELECT creative_refund_record(${id}, ${r.amountPence}, ${r.reference}, ${r.reason}, ${actorId(actor)}, ${actor.name ?? null})`);
  await logAudit(actor, 'creative_booking_refund_recorded', 'creative_booking', id, { after: { reference: b.reference, ...r } });
}

/** Money received another way (bank transfer and the like) */
export async function recordManualPayment(
  id: string,
  p: { amountPence: number; reference: string; note: string | null },
  actor: AuditActor
): Promise<void> {
  const b = await bookingRef(id);
  await run(sql`SELECT creative_manual_payment(${id}, ${p.amountPence}, ${p.reference}, ${p.note}, ${actorId(actor)})`);
  await logAudit(actor, 'creative_booking_payment_recorded', 'creative_booking', id, { after: { reference: b.reference, ...p } });
  await checkDayMinimumForBooking(id);
}

// ---------------------------------------------------------------------------
// Offers of another session
// ---------------------------------------------------------------------------

export interface OfferCandidate {
  slotId: string;
  dayId: string;
  dayTitle: string;
  dayStatus: string;
  startsAt: string;
  endsAt: string;
  bookingDeadline: string | null;
  /** The booking's chosen models are all on that day */
  modelsOk: boolean;
}

/** Sessions this booking could be offered: same package and method, free, at least 2 days away */
export async function offerCandidates(bookingId: string): Promise<OfferCandidate[]> {
  const rows = await sql`
    SELECT s.id AS slot_id, s.starts_at, s.ends_at, d.id AS day_id, d.title, d.status, d.booking_deadline,
           (b.casting <> 'chosen' OR NOT EXISTS (
              SELECT 1 FROM unnest(b.model_talent_ids) AS t(id)
              WHERE NOT EXISTS (SELECT 1 FROM creative_production_roster r WHERE r.day_id = d.id AND r.talent_id = t.id AND r.status = 'active')
           )) AS models_ok
    FROM creative_bookings b
    JOIN creative_package_versions v ON v.id = b.package_version_id
    JOIN creative_production_days d ON d.status IN ('open', 'confirmed') AND v.package_id = ANY (d.package_ids) AND b.method = ANY (d.methods)
    JOIN creative_time_slots s ON s.day_id = d.id AND s.kind = 'session' AND s.status = 'open'
    WHERE b.id = ${bookingId}
      AND s.starts_at > now() + interval '2 days'
      AND (d.booking_deadline IS NULL OR d.booking_deadline > now())
      AND s.id IS DISTINCT FROM b.slot_id
      AND NOT creative_slot_taken(s.id, b.id)
    ORDER BY s.starts_at
    LIMIT 200
  `;
  return rows.map((r: any) => ({
    slotId: r.slot_id,
    dayId: r.day_id,
    dayTitle: r.title,
    dayStatus: r.status,
    startsAt: iso(r.starts_at)!,
    endsAt: iso(r.ends_at)!,
    bookingDeadline: iso(r.booking_deadline),
    modelsOk: r.models_ok,
  }));
}

export async function offerSession(
  bookingId: string,
  o: { slotId: string; replyBy: Date; note: string | null },
  actor: AuditActor
): Promise<string> {
  const b = await bookingRef(bookingId);
  const rows = await run(sql`SELECT creative_offer_create(${bookingId}, ${o.slotId}, ${o.replyBy.toISOString()}, ${o.note}, ${actorId(actor)}) AS id`);
  await logAudit(actor, 'creative_booking_offer_made', 'creative_booking', bookingId, {
    after: { reference: b.reference, slot_id: o.slotId, reply_by: o.replyBy.toISOString() },
  });
  return rows[0].id;
}

export async function withdrawOffer(offerId: string, actor: AuditActor): Promise<void> {
  const rows = await sql`SELECT booking_id, status FROM creative_booking_offers WHERE id = ${offerId}`;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  if (rows[0].status !== 'open') throw new BookingError('OFFER_CLOSED');
  await run(sql.transaction([
    sql`SELECT creative_offer_close(${offerId}, 'withdrawn')`,
    sql`UPDATE creative_booking_offers SET announced_at = now() WHERE id = ${offerId}`,
  ]));
  await logAudit(actor, 'creative_booking_offer_withdrawn', 'creative_booking', rows[0].booking_id, { after: { offer_id: offerId } });
}

/** A new reply-by date for an open offer; the session and models stay held until then */
export async function extendOffer(offerId: string, replyBy: Date, actor: AuditActor): Promise<void> {
  const at = replyBy.toISOString();
  const [updated] = await sql.transaction([
    sql`
      UPDATE creative_booking_offers o SET reply_by = ${at}
      FROM creative_production_days d
      WHERE o.id = ${offerId} AND d.id = o.day_id AND o.status = 'open' AND o.reply_by > now()
        AND ${at}::timestamptz > now() AND ${at}::timestamptz <= o.session_starts_at - interval '2 days'
        AND (d.booking_deadline IS NULL OR ${at}::timestamptz <= d.booking_deadline)
      RETURNING o.id, o.booking_id
    `,
    sql`
      UPDATE talent_schedule_entries SET hold_expires_at = ${at}
      WHERE status = 'hold' AND id IN (SELECT schedule_entry_id FROM creative_offer_models WHERE offer_id = ${offerId})
        AND EXISTS (SELECT 1 FROM creative_booking_offers WHERE id = ${offerId} AND status = 'open' AND reply_by = ${at}::timestamptz)
    `,
  ]);
  if (!updated[0]) {
    const open = await sql`SELECT 1 FROM creative_booking_offers WHERE id = ${offerId} AND status = 'open' AND reply_by > now()`;
    throw new BookingError(open[0] ? 'OFFER_REPLY_BY' : 'OFFER_CLOSED');
  }
  await logAudit(actor, 'creative_booking_offer_extended', 'creative_booking', updated[0].booking_id, { after: { offer_id: offerId, reply_by: at } });
}

/** The customer's answer to the open offer on their booking */
export async function answerOffer(customerId: string, reference: string, accept: boolean): Promise<void> {
  const rows = await sql`
    SELECT o.id, b.id AS booking_id, b.reference, c.name, c.brand
    FROM creative_booking_offers o
    JOIN creative_bookings b ON b.id = o.booking_id
    JOIN creative_customers c ON c.id = b.customer_id
    WHERE b.reference = ${reference} AND b.customer_id = ${customerId} AND o.status = 'open'
  `;
  const o = rows[0];
  if (!o) throw new BookingError('OFFER_CLOSED');
  if (accept) await run(sql`SELECT creative_offer_accept(${o.id}, ${customerId})`);
  else await run(sql`SELECT creative_offer_decline(${o.id}, ${customerId})`);
  await logAudit({ name: `Customer: ${reference}` }, accept ? 'creative_booking_offer_accepted' : 'creative_booking_offer_declined', 'creative_booking', o.booking_id, {
    after: { offer_id: o.id },
  });
  await notifyCreativeAdmins(
    creativeOfferEnded({
      offerId: o.id,
      bookingId: o.booking_id,
      reference: o.reference,
      customer: [o.name, o.brand].filter(Boolean).join(', '),
      outcome: accept ? 'accepted' : 'declined',
    })
  );
  if (accept) await checkDayMinimumForBooking(o.booking_id);
}
