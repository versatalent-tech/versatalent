/**
 * Creative model pay in Talent Payouts (migration 067). A model's pay for a
 * Creative day is confirmed on the day's finance panel; once the day has
 * ended, confirmed pay that hasn't been paid out is owed, alongside what
 * talents are owed for ordinary bookings. Paying it records the confirmed
 * net at that moment, like bookings record fee minus commission.
 *
 * Model pay is Creative finance (admins only), so the routes check
 * `creative.finance` as well as `payouts.manage`.
 */
import { sql } from '../client';
import { AGENCY_TIME_ZONE } from '@/lib/bookings/types';
import type { BookingActor, BookingScope } from './bookings';

export interface CreativePayLine {
  rosterId: string;
  dayId: string;
  dayTitle: string;
  startsAt: string;
  endsAt: string;
  talent: { id: string; name: string };
  /** The confirmed net for the day */
  netPence: number;
  grossPence: number | null;
  commissionPence: number | null;
  usagePence: number | null;
  customers: number | null;
  paidAt: string | null;
  paidPence: number | null;
  paidReference: string | null;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

function talentVisible(scope: BookingScope) {
  return scope.all ? sql`TRUE` : sql`r.talent_id = ANY(${scope.talentIds}::uuid[])`;
}

/** Confirmed, unpaid pay for days that have ended */
const owedWhere = (scope: BookingScope) => sql`
  r.status = 'active' AND r.pay_confirmed_at IS NOT NULL AND r.pay_paid_at IS NULL
  AND COALESCE(r.pay_net_pence, 0) > 0 AND d.ends_at <= NOW() AND ${talentVisible(scope)}
`;

const lineSelect = () => sql`
  SELECT r.id, r.day_id, r.talent_id, t.name AS talent_name, d.title AS day_title, d.starts_at, d.ends_at,
         r.pay_net_pence, r.pay_gross_pence, r.pay_commission_pence, r.pay_usage_pence, r.pay_customers,
         r.pay_paid_at, r.pay_paid_pence, r.pay_paid_reference
  FROM creative_production_roster r
  JOIN creative_production_days d ON d.id = r.day_id
  JOIN talents t ON t.id = r.talent_id
`;

function mapLine(r: any): CreativePayLine {
  return {
    rosterId: r.id,
    dayId: r.day_id,
    dayTitle: r.day_title,
    startsAt: iso(r.starts_at)!,
    endsAt: iso(r.ends_at)!,
    talent: { id: r.talent_id, name: r.talent_name },
    netPence: Number(r.pay_net_pence ?? 0),
    grossPence: r.pay_gross_pence,
    commissionPence: r.pay_commission_pence,
    usagePence: r.pay_usage_pence,
    customers: r.pay_customers,
    paidAt: iso(r.pay_paid_at),
    paidPence: r.pay_paid_pence,
    paidReference: r.pay_paid_reference,
  };
}

/** Creative pay still to pay out (oldest first) */
export async function listOwedCreativePay(scope: BookingScope): Promise<CreativePayLine[]> {
  const rows = await sql`${lineSelect()} WHERE ${owedWhere(scope)} ORDER BY t.name, d.starts_at LIMIT 1000`;
  return rows.map(mapLine);
}

/** Creative pay paid out in the last `days` days (newest first) */
export async function listRecentCreativePay(scope: BookingScope, days = 120): Promise<CreativePayLine[]> {
  const rows = await sql`
    ${lineSelect()}
    WHERE r.pay_paid_at > NOW() - make_interval(days => ${days}) AND ${talentVisible(scope)}
    ORDER BY r.pay_paid_at DESC, t.name
    LIMIT 500
  `;
  return rows.map(mapLine);
}

/** Record these lines as paid: only owed ones the person can see; the amount is the confirmed net */
export async function markCreativePayPaid(
  scope: BookingScope,
  actor: BookingActor,
  rosterIds: string[],
  paidOn: string, // YYYY-MM-DD, UK date
  reference: string | null
): Promise<CreativePayLine[]> {
  const rows = await sql`
    UPDATE creative_production_roster r SET
      pay_paid_at = (${paidOn}::date + TIME '12:00') AT TIME ZONE ${AGENCY_TIME_ZONE},
      pay_paid_pence = r.pay_net_pence,
      pay_paid_reference = ${reference},
      pay_paid_by = ${actor.userId},
      updated_at = NOW()
    FROM creative_production_days d
    WHERE d.id = r.day_id AND r.id = ANY(${rosterIds}::uuid[]) AND ${owedWhere(scope)}
    RETURNING r.id
  `;
  if (rows.length === 0) return [];
  const paid = await sql`${lineSelect()} WHERE r.id = ANY(${rows.map((r: any) => r.id)}::uuid[]) ORDER BY t.name, d.starts_at`;
  return paid.map(mapLine);
}

/** Undo a recorded payment (e.g. marked by mistake): it shows as owed again */
export async function clearCreativePay(scope: BookingScope, rosterId: string): Promise<CreativePayLine | null> {
  const before = await sql`${lineSelect()} WHERE r.id = ${rosterId} AND r.pay_paid_at IS NOT NULL AND ${talentVisible(scope)}`;
  if (before.length === 0) return null;
  await sql`
    UPDATE creative_production_roster SET pay_paid_at = NULL, pay_paid_pence = NULL, pay_paid_reference = NULL,
      pay_paid_by = NULL, updated_at = NOW()
    WHERE id = ${rosterId}
  `;
  return mapLine(before[0]);
}

/** Count and total of Creative pay to pay out, plus ended days whose model pay isn't confirmed yet (dashboard) */
export async function summariseCreativePay(scope: BookingScope): Promise<{ owedCount: number; owedPence: number; unconfirmedDays: number }> {
  const [owed, unconfirmed] = await Promise.all([
    sql`
      SELECT COUNT(*)::int AS n, COALESCE(SUM(r.pay_net_pence), 0)::int AS pence
      FROM creative_production_roster r JOIN creative_production_days d ON d.id = r.day_id
      WHERE ${owedWhere(scope)}
    `,
    sql`
      SELECT COUNT(DISTINCT r.day_id)::int AS n
      FROM creative_production_roster r JOIN creative_production_days d ON d.id = r.day_id
      WHERE r.status = 'active' AND r.pay_confirmed_at IS NULL AND d.ends_at <= NOW()
        AND d.ends_at > NOW() - INTERVAL '180 days' AND d.status IN ('confirmed', 'closed', 'completed') AND ${talentVisible(scope)}
    `,
  ]);
  return { owedCount: owed[0].n, owedPence: owed[0].pence, unconfirmedDays: unconfirmed[0].n };
}

/** A talent's own Creative pay for the portal: paid in the last year and still owed */
export async function listTalentCreativePay(talentId: string): Promise<CreativePayLine[]> {
  const rows = await sql`
    ${lineSelect()}
    WHERE r.talent_id = ${talentId} AND r.status = 'active' AND r.pay_confirmed_at IS NOT NULL AND COALESCE(r.pay_net_pence, 0) > 0
      AND (r.pay_paid_at IS NULL OR r.pay_paid_at >= date_trunc('year', NOW()) - INTERVAL '1 year')
    ORDER BY d.starts_at DESC
  `;
  return rows.map(mapLine);
}
