/**
 * Money owed (step 4e): balances due, unpaid extra payment requests and,
 * for those who see money, refunds due. Worked out from bookings; nothing stored.
 */
import { sql } from '../client';
import { listAdminBookings } from './creative-bookings';
import { balanceDueAt, owedState, type OwedState } from '../../creative/money-owed';

export interface OwedLine {
  kind: 'balance' | 'request' | 'refund';
  bookingId: string;
  reference: string;
  customer: { name: string; email: string; brand: string | null };
  dayTitle: string;
  sessionStartsAt: string;
  amountPence: number;
  /** When it was or is due (refunds: null) */
  dueAt: string | null;
  state: OwedState | null;
  reason: string | null;
  requestId: string | null;
}

const order: Record<string, number> = { overdue: 0, due_soon: 1, later: 2 };

export async function getMoneyOwed(withRefunds: boolean, now: Date = new Date()): Promise<{ lines: OwedLine[]; totals: Record<'balance' | 'request' | 'refund', number> }> {
  const [balances, requests, refunds] = await Promise.all([
    listAdminBookings({ status: 'balance_due' }),
    sql`
      SELECT r.id, r.reason, r.amount_pence, r.due_date, b.id AS booking_id, b.reference, c.name, c.email, c.brand, d.title AS day_title, COALESCE(s.starts_at, d.starts_at) AS starts_at
      FROM creative_payment_requests r
      JOIN creative_bookings b ON b.id = r.booking_id
      JOIN creative_customers c ON c.id = b.customer_id
      JOIN creative_production_days d ON d.id = b.day_id
      LEFT JOIN creative_time_slots s ON s.id = b.slot_id
      WHERE r.status = 'open'
    `,
    withRefunds ? listAdminBookings({ status: 'refund_due' }) : Promise.resolve([]),
  ]);
  const lines: OwedLine[] = [];
  for (const b of balances) {
    if (b.balanceDuePence <= 0) continue;
    const dueAt = balanceDueAt(b.paymentDeadline, b.sessionStartsAt);
    lines.push({
      kind: 'balance', bookingId: b.id, reference: b.reference, customer: { name: b.customer.name, email: b.customer.email, brand: b.customer.brand },
      dayTitle: b.dayTitle, sessionStartsAt: b.sessionStartsAt, amountPence: b.balanceDuePence, dueAt, state: owedState(dueAt, now), reason: null, requestId: null,
    });
  }
  for (const r of requests) {
    // A due date is the end of that day, UK time (close enough for a reminder list)
    const dueAt = r.due_date ? new Date(`${typeof r.due_date === 'string' ? r.due_date.slice(0, 10) : new Date(r.due_date).toISOString().slice(0, 10)}T23:59:00Z`).toISOString() : null;
    lines.push({
      kind: 'request', bookingId: r.booking_id, reference: r.reference, customer: { name: r.name, email: r.email, brand: r.brand },
      dayTitle: r.day_title, sessionStartsAt: new Date(r.starts_at).toISOString(), amountPence: r.amount_pence, dueAt, state: owedState(dueAt, now), reason: r.reason, requestId: r.id,
    });
  }
  for (const b of refunds) {
    if (b.refundDuePence <= 0) continue;
    lines.push({
      kind: 'refund', bookingId: b.id, reference: b.reference, customer: { name: b.customer.name, email: b.customer.email, brand: b.customer.brand },
      dayTitle: b.dayTitle, sessionStartsAt: b.sessionStartsAt, amountPence: b.refundDuePence, dueAt: null, state: null, reason: b.cancelReason ?? b.resolutionNote, requestId: null,
    });
  }
  lines.sort((a, b) => (order[a.state ?? 'later'] - order[b.state ?? 'later']) || (a.dueAt ?? '').localeCompare(b.dueAt ?? ''));
  const totals = { balance: 0, request: 0, refund: 0 };
  for (const l of lines) totals[l.kind] += l.amountPence;
  return { lines, totals };
}

/**
 * Money Creative took in the last 30 days and the 30 before (dashboard):
 * customer and brand-partner payments received, less refunds made, in pence
 */
export async function getCreativeTakings(): Promise<{ current: number; previous: number; payments: number }> {
  const rows = await sql`
    WITH moves AS (
      SELECT paid_at AS at, amount_pence AS pence, 1 AS payment FROM creative_payments WHERE outcome = 'paid' AND counted
      UNION ALL
      SELECT paid_at, amount_pence, 1 FROM creative_partnership_payments WHERE outcome = 'paid' AND counted
      UNION ALL
      SELECT created_at, -amount_pence, 0 FROM creative_refunds
    )
    SELECT
      COALESCE(SUM(pence) FILTER (WHERE at > NOW() - INTERVAL '30 days'), 0)::int AS current,
      COALESCE(SUM(pence) FILTER (WHERE at <= NOW() - INTERVAL '30 days' AND at > NOW() - INTERVAL '60 days'), 0)::int AS previous,
      COALESCE(SUM(payment) FILTER (WHERE at > NOW() - INTERVAL '30 days'), 0)::int AS payments
    FROM moves
  `;
  return { current: rows[0].current, previous: rows[0].previous, payments: rows[0].payments };
}
