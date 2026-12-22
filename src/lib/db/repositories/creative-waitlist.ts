import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { CreativeError } from './creative-catalogue';
import type { PublicDay } from './creative-public';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeWaitlistJoined, creativeWaitlistSessionFree } from '../../notifications/team-messages';
import { SITE_URL } from '../../site-url';
import {
  LIVE_STATUSES,
  WAITLIST_KEEP_DAYS,
  nextWaitlistStatus,
  queuePlace,
  sessionFreeMailto,
  type WaitlistAction,
  type WaitlistJoinInput,
  type WaitlistStatus,
} from '../../creative/waitlist';

/**
 * The waiting list for fully booked Creative days (migration 070). Joining
 * reserves nothing; the team offers free sessions by hand, in queue order.
 */

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** Sessions on the day that are open and not taken by a booking or an open offer */
const FREE_SESSIONS = (dayId: string) => sql`
  SELECT count(*)::int AS n FROM creative_time_slots s
  WHERE s.day_id = ${dayId} AND s.kind = 'session' AND s.status = 'open' AND NOT creative_slot_taken(s.id, NULL)
`;

export async function countRecentWaitlistJoins(ip: string): Promise<number> {
  const rows = await sql`SELECT count(*)::int AS n FROM creative_waitlist WHERE ip = ${ip} AND created_at > now() - interval '1 hour'`;
  return rows[0].n;
}

/**
 * Join a day's waiting list. Only a published day that is fully booked has
 * one; a day with a free session should be booked instead. Joining twice
 * with the same email keeps the first place.
 */
export async function joinWaitlist(
  v: WaitlistJoinInput,
  ip: string | null,
  /** The day as the public calendar shows it (listPublicDays), if it is there */
  day: PublicDay | undefined
): Promise<{ id: string; place: number; already: boolean; dayTitle: string; dayStartsAt: string }> {
  if (!day || day.id !== v.day_id) throw new CreativeError('NOT_FOUND', 'Production day not found');
  if (day.state.status !== 'fully_booked') {
    throw new CreativeError(
      'DAY_CLOSED',
      day.state.bookable ? 'A session is free on this day: you can book it now.' : 'This day isn’t taking a waiting list.'
    );
  }
  const pkg = v.package_slug && day.packages.some((p) => p.slug === v.package_slug)
    ? (await sql`SELECT id FROM creative_packages WHERE slug = ${v.package_slug}`)[0]?.id ?? null
    : null;

  const inserted = await sql`
    INSERT INTO creative_waitlist (day_id, name, email, phone, brand, package_id, method, note, marketing_consent, ip)
    VALUES (${v.day_id}, ${v.name}, ${v.email}, ${v.phone}, ${v.brand}, ${pkg}, ${v.method}, ${v.note}, ${v.marketing_consent}, ${ip})
    ON CONFLICT (day_id, lower(email)) WHERE status IN ('waiting', 'offered') DO NOTHING
    RETURNING id
  `;
  const already = inserted.length === 0;
  // The day is full now, so the next session to free up gets announced
  await sql`UPDATE creative_production_days SET waitlist_free_announced_at = NULL WHERE id = ${v.day_id} AND waitlist_free_announced_at IS NOT NULL`;
  const id: string = already
    ? (await sql`SELECT id FROM creative_waitlist WHERE day_id = ${v.day_id} AND lower(email) = lower(${v.email}) AND status = ANY(${[...LIVE_STATUSES]}::text[])`)[0].id
    : inserted[0].id;

  const rows = await sql`SELECT id, status, created_at FROM creative_waitlist WHERE day_id = ${v.day_id}`;
  const place = queuePlace(rows.map((r: any) => ({ id: r.id, status: r.status, createdAt: iso(r.created_at)! })), id) ?? 1;
  return { id, place, already, dayTitle: day.title, dayStartsAt: day.startsAt };
}

/** Tell the admins about a new person on a waiting list */
export async function announceWaitlistJoin(j: { id: string; dayId: string; dayTitle: string; dayStartsAt: string; name: string; brand: string | null; place: number }): Promise<void> {
  await notifyCreativeAdmins(creativeWaitlistJoined(j));
}

export interface WaitlistEntry {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  brand: string | null;
  packageName: string | null;
  method: 'in_person' | 'remote' | null;
  note: string | null;
  marketingConsent: boolean;
  status: WaitlistStatus;
  /** Place in the queue, while waiting or offered */
  place: number | null;
  offeredAt: string | null;
  offeredBy: string | null;
  closedAt: string | null;
  staffNote: string | null;
  createdAt: string;
  /** Prefilled "a session is free" email, while a session is free and they're still in the queue */
  mailto: string | null;
}

export interface DayWaitlist {
  /** Free sessions now */
  free: number;
  /** Can customers book the day now (published, open or confirmed, before the deadline) */
  bookable: boolean;
  bookingUrl: string;
  entries: WaitlistEntry[];
}

export async function getDayWaitlist(dayId: string): Promise<DayWaitlist> {
  const day = (await sql`
    SELECT id, title, starts_at, status, published, booking_deadline FROM creative_production_days WHERE id = ${dayId}
  `)[0];
  if (!day) throw new CreativeError('NOT_FOUND');
  const free: number = (await FREE_SESSIONS(dayId))[0].n;
  const deadline = new Date(day.booking_deadline ?? day.starts_at);
  const bookable = day.published && ['open', 'confirmed'].includes(day.status) && deadline > new Date();
  const bookingUrl = `${SITE_URL}/creative/book?day=${dayId}`;

  const rows = await sql`
    SELECT w.*, v.name AS package_name, u.name AS offered_by_name
    FROM creative_waitlist w
    LEFT JOIN creative_packages p ON p.id = w.package_id
    LEFT JOIN creative_package_versions v ON v.id = p.current_version_id
    LEFT JOIN users u ON u.id = w.offered_by
    WHERE w.day_id = ${dayId}
    ORDER BY w.created_at, w.id
  `;
  const order = rows.map((r: any) => ({ id: r.id, status: r.status, createdAt: iso(r.created_at)! }));
  const dayStartsAt = iso(day.starts_at)!;
  return {
    free,
    bookable,
    bookingUrl,
    entries: rows.map((r: any) => {
      const live = LIVE_STATUSES.includes(r.status);
      return {
        id: r.id,
        name: r.name,
        email: r.email,
        phone: r.phone,
        brand: r.brand,
        packageName: r.package_name ?? null,
        method: r.method,
        note: r.note,
        marketingConsent: r.marketing_consent,
        status: r.status,
        place: queuePlace(order, r.id),
        offeredAt: iso(r.offered_at),
        offeredBy: r.offered_by_name ?? null,
        closedAt: iso(r.closed_at),
        staffNote: r.staff_note,
        createdAt: iso(r.created_at)!,
        mailto: live && free > 0 && bookable ? sessionFreeMailto({ email: r.email, name: r.name, dayTitle: day.title, dayStartsAt, bookingUrl }) : null,
      };
    }),
  };
}

/** Record what happened with someone on the list (audited) */
export async function updateWaitlistEntry(
  dayId: string,
  id: string,
  change: { action?: WaitlistAction; staff_note?: string | null },
  actor: AuditActor
): Promise<void> {
  const before = (await sql`SELECT status, staff_note FROM creative_waitlist WHERE id = ${id} AND day_id = ${dayId}`)[0];
  if (!before) throw new CreativeError('NOT_FOUND', 'Not on this waiting list');
  let status: WaitlistStatus = before.status;
  if (change.action) {
    const next = nextWaitlistStatus(before.status, change.action);
    if (!next) throw new CreativeError('INVALID_STATUS');
    status = next;
  }
  const offered = change.action === 'offer';
  const closing = status === 'booked' || status === 'declined' || status === 'removed';
  const note = change.staff_note === undefined ? before.staff_note : change.staff_note;
  try {
    await sql`
      UPDATE creative_waitlist SET
        status = ${status},
        offered_at = CASE WHEN ${offered} THEN now() WHEN ${status} = 'waiting' THEN NULL ELSE offered_at END,
        offered_by = CASE WHEN ${offered} THEN ${actor.userId ?? null}::uuid WHEN ${status} = 'waiting' THEN NULL ELSE offered_by END,
        closed_at = CASE WHEN ${closing} AND status <> ${status} THEN now() WHEN ${closing} THEN closed_at ELSE NULL END,
        staff_note = ${note},
        updated_at = now()
      WHERE id = ${id}
    `;
  } catch (error: any) {
    // Requeued while a newer entry with the same email is in the queue
    if (/uq_creative_waitlist_live/.test(String(error?.message))) {
      throw new CreativeError('INVALID_STATUS', 'This email is already in the queue for this day');
    }
    throw error;
  }
  await logAudit(actor, change.action ? `waitlist_${change.action}` : 'update', 'creative_waitlist', id, {
    before: { status: before.status, staff_note: before.staff_note },
    after: { status, staff_note: note },
  });
}

/**
 * Hourly: tell the admins once when a session frees up on a bookable day
 * with people waiting (again after the day fills up and frees again), and
 * delete entries 90 days after their day ends.
 */
export async function runWaitlistChecks(): Promise<{ announced: number; deleted: number }> {
  const days = await sql`
    SELECT d.id, d.title, d.starts_at, d.waitlist_free_announced_at,
           (SELECT count(*)::int FROM creative_waitlist w WHERE w.day_id = d.id AND w.status = 'waiting') AS waiting,
           (SELECT count(*)::int FROM creative_time_slots s
              WHERE s.day_id = d.id AND s.kind = 'session' AND s.status = 'open' AND NOT creative_slot_taken(s.id, NULL)) AS free
    FROM creative_production_days d
    WHERE d.published AND d.status IN ('open', 'confirmed') AND coalesce(d.booking_deadline, d.starts_at) > now()
      AND EXISTS (SELECT 1 FROM creative_waitlist w WHERE w.day_id = d.id AND w.status IN ('waiting', 'offered'))
  `;
  let announced = 0;
  for (const d of days) {
    if (d.free === 0) {
      if (d.waitlist_free_announced_at) await sql`UPDATE creative_production_days SET waitlist_free_announced_at = NULL WHERE id = ${d.id}`;
      continue;
    }
    if (d.waitlist_free_announced_at || d.waiting === 0) continue;
    const since = (await sql`
      UPDATE creative_production_days SET waitlist_free_announced_at = now()
      WHERE id = ${d.id} AND waitlist_free_announced_at IS NULL RETURNING waitlist_free_announced_at
    `)[0]?.waitlist_free_announced_at;
    if (!since) continue;
    await notifyCreativeAdmins(
      creativeWaitlistSessionFree({ dayId: d.id, dayTitle: d.title, dayStartsAt: iso(d.starts_at)!, free: d.free, waiting: d.waiting, since: iso(since)! })
    );
    announced++;
  }
  const deleted = await sql`
    DELETE FROM creative_waitlist w USING creative_production_days d
    WHERE d.id = w.day_id AND d.ends_at < now() - make_interval(days => ${WAITLIST_KEEP_DAYS})
    RETURNING w.id
  `;
  return { announced, deleted: deleted.length };
}
