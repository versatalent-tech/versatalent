/**
 * VersaTalent Creative, step 6c: brand partnerships (Spec A §19), migration 065.
 *
 * Staff set up plans and offer one to a customer; the customer accepts the
 * terms online. Each period's payment is a SumUp page staff open for the
 * customer to pay: nothing is stored or charged automatically. A paid period
 * grants credits, one row each; a credit can pay for an eligible package at
 * checkout. Credits follow their booking (see creative_booking_credit_sync).
 */
import { randomBytes } from 'crypto';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { CreativeError } from './creative-catalogue';
import { createHostedCheckout, getCheckout, judgeOnlineCheckout } from '../../services/sumup';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativePartnershipAccepted, creativePartnershipDue, creativePartnershipPaid } from '../../notifications/team-messages';
import { SITE_URL } from '../../site-url';
import {
  addDays,
  addMonths,
  creditSummary,
  periodSchedule,
  periodState,
  reminderMailto,
  type CreditLike,
  type PeriodState,
  type PlanInput,
  type PlanSnapshot,
} from '../../creative/partnerships';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newReference = () => `VTP-${[...randomBytes(6)].map((b) => ALPHABET[b % ALPHABET.length]).join('')}`;
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
const day = (v: unknown): string | null => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
export const londonToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

export interface Plan {
  id: string;
  name: string;
  description: string | null;
  status: 'draft' | 'active' | 'archived';
  frequency: PlanSnapshot['frequency'];
  pricePence: number;
  creditsPerPeriod: number;
  packageIds: string[];
  deliverables: string | null;
  commitmentPeriods: number;
  renewalTerms: string | null;
  cancellationTerms: string;
  cancellationNoticeDays: number;
  creditExpiryMonths: number;
  earlyBookingDays: number;
  repeatDiscountBp: number;
  version: number;
  agreements: number;
}

function mapPlan(r: any): Plan {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    status: r.status,
    frequency: r.frequency,
    pricePence: r.price_pence,
    creditsPerPeriod: r.credits_per_period,
    packageIds: r.package_ids ?? [],
    deliverables: r.deliverables,
    commitmentPeriods: r.commitment_periods,
    renewalTerms: r.renewal_terms,
    cancellationTerms: r.cancellation_terms,
    cancellationNoticeDays: r.cancellation_notice_days,
    creditExpiryMonths: r.credit_expiry_months,
    earlyBookingDays: r.early_booking_days,
    repeatDiscountBp: r.repeat_discount_bp,
    version: r.version,
    agreements: Number(r.agreements ?? 0),
  };
}

export async function listPlans(): Promise<Plan[]> {
  const rows = await sql`
    SELECT p.*, (SELECT count(*) FROM creative_partnerships a WHERE a.plan_id = p.id) AS agreements
    FROM creative_partnership_plans p
    ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, p.name
  `;
  return rows.map(mapPlan);
}

/** Create or edit a plan. An edit is a new version: agreements keep the terms they were offered. */
export async function savePlan(id: string | null, v: PlanInput, actor: AuditActor): Promise<string> {
  const known = await sql`SELECT id FROM creative_packages WHERE id = ANY(${v.package_ids}::uuid[])`;
  if (known.length !== new Set(v.package_ids).size) throw new CreativeError('NOT_FOUND', 'A package was not found');
  if (id) {
    const before = await sql`SELECT * FROM creative_partnership_plans WHERE id = ${id}`;
    if (before.length === 0) throw new CreativeError('NOT_FOUND');
    await sql`
      UPDATE creative_partnership_plans SET
        name = ${v.name}, description = ${v.description}, status = ${v.status}, frequency = ${v.frequency}, price_pence = ${v.price_pence},
        credits_per_period = ${v.credits_per_period}, package_ids = ${v.package_ids}::uuid[], deliverables = ${v.deliverables},
        commitment_periods = ${v.commitment_periods}, renewal_terms = ${v.renewal_terms}, cancellation_terms = ${v.cancellation_terms},
        cancellation_notice_days = ${v.cancellation_notice_days}, credit_expiry_months = ${v.credit_expiry_months},
        early_booking_days = ${v.early_booking_days}, repeat_discount_bp = ${v.repeat_discount_bp},
        version = version + 1, updated_at = now()
      WHERE id = ${id}
    `;
    await logAudit(actor, 'creative_partnership_plan_updated', 'creative_partnership_plan', id, { before: before[0], after: v });
    return id;
  }
  const rows = await sql`
    INSERT INTO creative_partnership_plans (
      name, description, status, frequency, price_pence, credits_per_period, package_ids, deliverables, commitment_periods,
      renewal_terms, cancellation_terms, cancellation_notice_days, credit_expiry_months, early_booking_days, repeat_discount_bp, created_by
    ) VALUES (
      ${v.name}, ${v.description}, ${v.status}, ${v.frequency}, ${v.price_pence}, ${v.credits_per_period}, ${v.package_ids}::uuid[],
      ${v.deliverables}, ${v.commitment_periods}, ${v.renewal_terms}, ${v.cancellation_terms}, ${v.cancellation_notice_days},
      ${v.credit_expiry_months}, ${v.early_booking_days}, ${v.repeat_discount_bp}, ${actor.userId ?? null}
    ) RETURNING id
  `;
  await logAudit(actor, 'creative_partnership_plan_created', 'creative_partnership_plan', rows[0].id, { after: v });
  return rows[0].id;
}

// ---------------------------------------------------------------------------
// Agreements
// ---------------------------------------------------------------------------

export interface Period {
  id: string;
  number: number;
  startsOn: string;
  endsOn: string | null;
  dueOn: string;
  amountPence: number;
  status: 'scheduled' | 'requested' | 'paid' | 'waived';
  state: PeriodState;
  paidAt: string | null;
  creditsGranted: number;
}

export interface CreditEvent {
  kind: string;
  reason: string | null;
  bookingReference: string | null;
  actor: string | null;
  at: string;
}

export interface Partnership {
  id: string;
  reference: string;
  status: 'draft' | 'offered' | 'active' | 'ended' | 'cancelled';
  customer: { id: string; name: string; email: string; brand: string | null };
  plan: PlanSnapshot;
  startsOn: string;
  offeredAt: string | null;
  acceptedAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  termsText: string | null;
  internalNotes: string | null;
  periods: Period[];
  credits: ReturnType<typeof creditSummary> & { list: { id: string; status: CreditLike['status']; expiresAt: string; bookingReference: string | null }[] };
  events: CreditEvent[];
  /** The next period that isn't paid */
  next: Period | null;
}

const mapPeriod = (r: any, today: string): Period => {
  const p = {
    id: r.id,
    number: r.number,
    startsOn: day(r.starts_on)!,
    endsOn: day(r.ends_on),
    dueOn: day(r.due_on)!,
    amountPence: r.amount_pence,
    status: r.status,
    paidAt: iso(r.paid_at),
    creditsGranted: r.credits_granted,
  };
  return { ...p, state: periodState(p, today) };
};

async function load(where: { id?: string; customerId?: string; reference?: string }): Promise<Partnership[]> {
  const rows = await sql`
    SELECT a.*, c.name AS customer_name, c.email AS customer_email, c.brand AS customer_brand
    FROM creative_partnerships a JOIN creative_customers c ON c.id = a.customer_id
    WHERE (${where.id ?? null}::uuid IS NULL OR a.id = ${where.id ?? null}::uuid)
      AND (${where.customerId ?? null}::uuid IS NULL OR a.customer_id = ${where.customerId ?? null}::uuid)
      AND (${where.reference ?? null}::text IS NULL OR a.reference = ${where.reference ?? null})
    ORDER BY CASE a.status WHEN 'active' THEN 0 WHEN 'offered' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, a.created_at DESC
    LIMIT 300
  `;
  if (rows.length === 0) return [];
  const ids = rows.map((r: any) => r.id);
  const [periods, credits, events] = await Promise.all([
    sql`SELECT * FROM creative_partnership_periods WHERE partnership_id = ANY(${ids}::uuid[]) ORDER BY number`,
    sql`
      SELECT cr.*, b.reference AS booking_reference FROM creative_partnership_credits cr
      LEFT JOIN creative_bookings b ON b.id = cr.booking_id
      WHERE cr.partnership_id = ANY(${ids}::uuid[]) ORDER BY cr.expires_at
    `,
    sql`
      SELECT e.*, b.reference AS booking_reference, u.name AS actor_name FROM creative_partnership_credit_events e
      LEFT JOIN creative_bookings b ON b.id = e.booking_id LEFT JOIN users u ON u.id = e.actor_id
      WHERE e.partnership_id = ANY(${ids}::uuid[]) ORDER BY e.created_at DESC
    `,
  ]);
  const today = londonToday();
  const now = new Date();
  return rows.map((r: any) => {
    const ps = periods.filter((p: any) => p.partnership_id === r.id).map((p: any) => mapPeriod(p, today));
    const cs = credits.filter((c: any) => c.partnership_id === r.id);
    // A credit held by a booking whose hold ran out counts as available
    const list = cs.map((c: any) => ({ id: c.id, status: c.status, expiresAt: iso(c.expires_at)!, bookingReference: c.booking_reference ?? null }));
    return {
      id: r.id,
      reference: r.reference,
      status: r.status,
      customer: { id: r.customer_id, name: r.customer_name, email: r.customer_email, brand: r.customer_brand },
      plan: r.plan,
      startsOn: day(r.starts_on)!,
      offeredAt: iso(r.offered_at),
      acceptedAt: iso(r.accepted_at),
      endedAt: iso(r.ended_at),
      endReason: r.end_reason,
      termsText: r.terms_text,
      internalNotes: r.internal_notes,
      periods: ps,
      credits: { ...creditSummary(list, now), list },
      events: events
        .filter((e: any) => e.partnership_id === r.id)
        .slice(0, 100)
        .map((e: any) => ({ kind: e.kind, reason: e.reason, bookingReference: e.booking_reference ?? null, actor: e.actor_name ?? null, at: iso(e.created_at)! })),
      next: ps.find((p: Period) => p.status === 'scheduled' || p.status === 'requested') ?? null,
    };
  });
}

export async function listPartnerships(): Promise<Partnership[]> {
  return load({});
}

export async function getPartnership(id: string): Promise<Partnership | null> {
  return (await load({ id }))[0] ?? null;
}

/** The terms the customer accepts: the plan's terms, in plain words */
export function partnershipTerms(p: PlanSnapshot): string {
  const per = { monthly: 'month', quarterly: 'quarter', seasonal: 'season', bundle: 'bundle' }[p.frequency];
  const lines = [
    `${p.name}: £${(p.pricePence / 100).toFixed(2)} per ${per}, paid in advance.`,
    p.frequency === 'bundle'
      ? `One payment for ${p.creditsPerPeriod} production credit${p.creditsPerPeriod === 1 ? '' : 's'}.`
      : `${p.creditsPerPeriod} production credit${p.creditsPerPeriod === 1 ? '' : 's'} per ${per}, for ${p.commitmentPeriods} ${per}${p.commitmentPeriods === 1 ? '' : 's'}.`,
    `A credit pays for one session of: ${p.packageNames.join(', ')}. Add-ons are paid separately.`,
    `Unused credits expire ${p.creditExpiryMonths} months after they are added.`,
    p.earlyBookingDays > 0 ? `You can book production days ${p.earlyBookingDays} days before they open to everyone.` : null,
    p.repeatDiscountBp > 0 ? `Sessions you pay for by card get ${p.repeatDiscountBp / 100}% off the package price.` : null,
    p.deliverables ? `Included: ${p.deliverables}` : null,
    `Each payment is requested by us and paid by you online; nothing is charged automatically.`,
    `Cancellations: ${p.cancellationTerms}`,
    `A credit used for a session comes back if you cancel at least ${p.cancellationNoticeDays} days before it, or if we cancel or postpone the day.`,
    p.renewalTerms ? `Renewal: ${p.renewalTerms}` : null,
    'Services are provided by VersaTalent Management Ltd.',
  ];
  return lines.filter(Boolean).join('\n\n');
}

/** A draft agreement for a customer, with a snapshot of the plan as it is now */
export async function createPartnership(v: { customer_id: string; plan_id: string; starts_on: string; internal_notes: string | null }, actor: AuditActor): Promise<string> {
  const [plan] = await sql`SELECT * FROM creative_partnership_plans WHERE id = ${v.plan_id} AND status = 'active'`;
  if (!plan) throw new CreativeError('NOT_FOUND', 'Choose an active plan');
  const [customer] = await sql`SELECT id FROM creative_customers WHERE id = ${v.customer_id} AND status = 'active'`;
  if (!customer) throw new CreativeError('NOT_FOUND', 'Customer not found');
  const live = await sql`SELECT reference FROM creative_partnerships WHERE customer_id = ${v.customer_id} AND status IN ('offered', 'active')`;
  if (live.length) throw new CreativeError('NOT_READY', `This customer already has a partnership (${live[0].reference})`);
  const names = await sql`
    SELECT v.name FROM creative_packages p JOIN creative_package_versions v ON v.id = p.current_version_id
    WHERE p.id = ANY(${plan.package_ids}::uuid[]) ORDER BY p.display_order
  `;
  const p = mapPlan(plan);
  const snapshot: PlanSnapshot = {
    planId: p.id,
    version: p.version,
    name: p.name,
    description: p.description,
    frequency: p.frequency,
    pricePence: p.pricePence,
    creditsPerPeriod: p.creditsPerPeriod,
    packageIds: p.packageIds,
    packageNames: names.map((n: any) => n.name),
    deliverables: p.deliverables,
    commitmentPeriods: p.commitmentPeriods,
    renewalTerms: p.renewalTerms,
    cancellationTerms: p.cancellationTerms,
    cancellationNoticeDays: p.cancellationNoticeDays,
    creditExpiryMonths: p.creditExpiryMonths,
    earlyBookingDays: p.earlyBookingDays,
    repeatDiscountBp: p.repeatDiscountBp,
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const rows = await sql`
        INSERT INTO creative_partnerships (reference, customer_id, plan_id, plan, starts_on, internal_notes, created_by)
        VALUES (${newReference()}, ${v.customer_id}, ${v.plan_id}, ${JSON.stringify(snapshot)}::jsonb, ${v.starts_on}, ${v.internal_notes}, ${actor.userId ?? null})
        RETURNING id
      `;
      await logAudit(actor, 'creative_partnership_created', 'creative_partnership', rows[0].id, { after: { ...v, plan: snapshot } });
      return rows[0].id;
    } catch (error) {
      if (error instanceof Error && /creative_partnerships_reference_key/.test(error.message)) continue;
      throw error;
    }
  }
  throw new Error('Could not create a partnership reference');
}

async function rowFor(id: string) {
  const [r] = await sql`SELECT * FROM creative_partnerships WHERE id = ${id}`;
  if (!r) throw new CreativeError('NOT_FOUND');
  return r;
}

/** Offer it to the customer: the terms are fixed now, and the committed periods are planned */
export async function offerPartnership(id: string, actor: AuditActor): Promise<void> {
  const r = await rowFor(id);
  if (r.status !== 'draft') throw new CreativeError('INVALID_STATUS');
  const plan = r.plan as PlanSnapshot;
  const periods = periodSchedule(day(r.starts_on)!, plan.frequency, plan.commitmentPeriods);
  try {
    await sql.transaction([
      sql`DELETE FROM creative_partnership_periods WHERE partnership_id = ${id}`,
      ...periods.map(
        (p) => sql`
          INSERT INTO creative_partnership_periods (partnership_id, number, starts_on, ends_on, due_on, amount_pence)
          VALUES (${id}, ${p.number}, ${p.startsOn}, ${p.endsOn}, ${p.dueOn}, ${plan.pricePence})
        `
      ),
      sql`UPDATE creative_partnerships SET status = 'offered', offered_at = now(), terms_text = ${partnershipTerms(plan)}, updated_at = now() WHERE id = ${id}`,
    ]);
  } catch (error) {
    if (error instanceof Error && /creative_partnerships_live/.test(error.message)) throw new CreativeError('NOT_READY', 'This customer already has a partnership');
    throw error;
  }
  await logAudit(actor, 'creative_partnership_offered', 'creative_partnership', id, { after: { periods } });
}

/** End an agreement (or withdraw an offer). Unpaid periods can no longer be paid; paid credits last until they expire. */
export async function endPartnership(id: string, reason: string, actor: AuditActor): Promise<void> {
  const r = await rowFor(id);
  if (!['draft', 'offered', 'active'].includes(r.status)) throw new CreativeError('INVALID_STATUS');
  const status = r.status === 'active' ? 'ended' : 'cancelled';
  await sql`UPDATE creative_partnerships SET status = ${status}, ended_at = now(), end_reason = ${reason}, updated_at = now() WHERE id = ${id}`;
  await logAudit(actor, 'creative_partnership_ended', 'creative_partnership', id, { before: { status: r.status }, after: { status, reason } });
}

/** Ask the customer to pay a period: it gets a Pay button in their account */
export async function requestPeriodPayment(id: string, periodId: string, actor: AuditActor): Promise<void> {
  const r = await rowFor(id);
  if (r.status !== 'active') throw new CreativeError('NOT_READY', 'The customer has to accept the partnership first');
  const rows = await sql`
    UPDATE creative_partnership_periods SET status = 'requested', requested_at = now(), requested_by = ${actor.userId ?? null}
    WHERE id = ${periodId} AND partnership_id = ${id} AND status = 'scheduled' RETURNING number
  `;
  if (rows.length === 0) throw new CreativeError('INVALID_STATUS', 'That payment was already requested or paid');
  await logAudit(actor, 'creative_partnership_payment_requested', 'creative_partnership', id, { after: { periodId, number: rows[0].number } });
}

/** Renewal: one more period after the last */
export async function addPeriod(id: string, actor: AuditActor): Promise<void> {
  const r = await rowFor(id);
  if (r.status !== 'active') throw new CreativeError('INVALID_STATUS');
  const plan = r.plan as PlanSnapshot;
  const [last] = await sql`SELECT number, starts_on, ends_on FROM creative_partnership_periods WHERE partnership_id = ${id} ORDER BY number DESC LIMIT 1`;
  // After the last period ends; a bundle (no end) renews from today
  const next = last?.ends_on ? addDays(day(last.ends_on)!, 1) : last ? londonToday() : day(r.starts_on)!;
  const [p] = periodSchedule(next, plan.frequency, 1, (last?.number ?? 0) + 1);
  await sql`
    INSERT INTO creative_partnership_periods (partnership_id, number, starts_on, ends_on, due_on, amount_pence)
    VALUES (${id}, ${p.number}, ${p.startsOn}, ${p.endsOn}, ${p.dueOn}, ${plan.pricePence})
  `;
  await logAudit(actor, 'creative_partnership_period_added', 'creative_partnership', id, { after: p });
}

/** Add or remove credits by hand, with a reason (goodwill, a correction...) */
export async function adjustCredits(id: string, change: number, reason: string, actor: AuditActor): Promise<void> {
  const r = await rowFor(id);
  if (!['active', 'ended'].includes(r.status)) throw new CreativeError('INVALID_STATUS');
  const plan = r.plan as PlanSnapshot;
  if (change > 0) {
    const expires = addMonths(londonToday(), plan.creditExpiryMonths);
    await sql.transaction(
      Array.from(
        { length: change },
        () => sql`
          WITH c AS (
            INSERT INTO creative_partnership_credits (partnership_id, expires_at)
            VALUES (${id}, (${expires}::date)::timestamp AT TIME ZONE 'Europe/London') RETURNING id
          )
          INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, reason, actor_id)
          SELECT ${id}, c.id, 'adjust_add', ${reason}, ${actor.userId ?? null} FROM c
        `
      )
    );
  } else if (change < 0) {
    const [{ n }] = await sql`
      SELECT count(*)::int AS n FROM creative_partnership_credits WHERE partnership_id = ${id} AND status = 'available' AND expires_at > now()
    `;
    if (n < -change) throw new CreativeError('NOT_READY', `There ${n === 1 ? 'is' : 'are'} only ${n} unused credit${n === 1 ? '' : 's'} to remove`);
    const removed = await sql`
      WITH pick AS (
        SELECT id FROM creative_partnership_credits
        WHERE partnership_id = ${id} AND status = 'available' AND expires_at > now()
        ORDER BY expires_at LIMIT ${-change} FOR UPDATE
      ), v AS (
        UPDATE creative_partnership_credits SET status = 'void', updated_at = now() WHERE id IN (SELECT id FROM pick) RETURNING id
      )
      INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, reason, actor_id)
      SELECT ${id}, v.id, 'adjust_remove', ${reason}, ${actor.userId ?? null} FROM v RETURNING credit_id
    `;
    if (removed.length < -change) throw new CreativeError('NOT_READY', `Only ${removed.length} unused credit${removed.length === 1 ? ' was' : 's were'} removed`);
  }
  await logAudit(actor, 'creative_partnership_credits_adjusted', 'creative_partnership', id, { after: { change, reason } });
}

/** A reminder email for a period, for staff to send themselves */
export function periodReminder(p: Partnership, period: Period): string {
  return reminderMailto({
    email: p.customer.email,
    name: p.customer.name,
    planName: p.plan.name,
    periodNumber: period.number,
    amountPence: period.amountPence,
    dueOn: period.dueOn,
    accountUrl: `${SITE_URL}/creative/account`,
  });
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export type CustomerPartnership = Omit<Partnership, 'internalNotes' | 'events'>;

/** The customer's live agreement, or their latest one; staff notes and the credit history stay with staff */
export async function getCustomerPartnership(customerId: string): Promise<CustomerPartnership | null> {
  const p = (await load({ customerId })).find((x) => x.status !== 'draft');
  if (!p) return null;
  const { internalNotes: _notes, events: _events, ...rest } = p;
  return rest;
}

export async function acceptPartnership(customerId: string, reference: string): Promise<void> {
  const rows = await sql`
    UPDATE creative_partnerships SET status = 'active', accepted_at = now(), updated_at = now()
    WHERE reference = ${reference} AND customer_id = ${customerId} AND status = 'offered'
    RETURNING id, plan
  `;
  if (rows.length === 0) throw new CreativeError('INVALID_STATUS', 'This offer is no longer open');
  const [c] = await sql`SELECT name, brand FROM creative_customers WHERE id = ${customerId}`;
  await logAudit({ userId: null, name: c.name }, 'creative_partnership_accepted', 'creative_partnership', rows[0].id, { after: { reference } });
  await notifyCreativeAdmins(creativePartnershipAccepted({ partnershipId: rows[0].id, customer: [c.name, c.brand].filter(Boolean).join(', '), plan: rows[0].plan.name }));
}

/** Pay a period staff asked for */
export async function startPeriodPayment(customerId: string, periodId: string, origin: string): Promise<{ url: string }> {
  const [p] = await sql`
    SELECT per.*, a.reference AS partnership_reference, a.status AS partnership_status, a.plan
    FROM creative_partnership_periods per JOIN creative_partnerships a ON a.id = per.partnership_id
    WHERE per.id = ${periodId} AND a.customer_id = ${customerId}
  `;
  if (!p) throw new CreativeError('NOT_FOUND');
  if (p.partnership_status !== 'active' || p.status !== 'requested') throw new CreativeError('INVALID_STATUS', 'This payment can’t be paid now');
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM creative_partnership_payments WHERE period_id = ${periodId}`;
  const payRef = `vtp-${p.id}-${n + 1}`;
  const checkout = await createHostedCheckout({
    reference: payRef,
    amountCents: p.amount_pence,
    currency: 'GBP',
    description: `VersaTalent Creative ${p.partnership_reference} (${p.plan.name}, payment ${p.number})`.slice(0, 120),
    redirectUrl: `${origin}/creative/account?paid=partnership`,
    returnUrl: `${origin}/api/webhooks/sumup-online`,
  });
  await sql`
    INSERT INTO creative_partnership_payments (period_id, amount_pence, checkout_id, reference)
    VALUES (${p.id}, ${p.amount_pence}, ${checkout.id}, ${payRef})
  `;
  return { url: checkout.url };
}

interface PaymentRecord {
  id: string;
  period_id: string;
  checkout_id: string;
  reference: string;
  amount_pence: number;
  currency: string;
  counted: boolean;
}

/** Read a period's payment page back from SumUp (safe to call any number of times) */
export async function confirmPartnershipCheckout(record: PaymentRecord): Promise<string> {
  if (record.counted) return 'duplicate';
  const checkout = await getCheckout(record.checkout_id);
  if (!checkout) return 'pending';
  const outcome = judgeOnlineCheckout(checkout, { amountCents: record.amount_pence, currency: record.currency, reference: record.reference });
  if (outcome.state === 'paid') {
    const [{ result }] = await sql`SELECT creative_partnership_payment_received(${record.checkout_id}, ${outcome.transactionCode}) AS result`;
    if (result === 'paid' || result === 'paid_inactive' || result === 'overpaid') {
      const [r] = await sql`
        SELECT per.id, per.number, per.amount_pence, per.credits_granted, a.id AS partnership_id, c.name, c.brand
        FROM creative_partnership_periods per JOIN creative_partnerships a ON a.id = per.partnership_id JOIN creative_customers c ON c.id = a.customer_id
        WHERE per.id = ${record.period_id}
      `;
      await notifyCreativeAdmins(
        creativePartnershipPaid({
          periodId: result === 'overpaid' ? `${r.id}:${record.id}` : r.id,
          partnershipId: r.partnership_id,
          customer: [r.name, r.brand].filter(Boolean).join(', '),
          number: r.number,
          amountPence: r.amount_pence,
          credits: r.credits_granted,
          inactive: result !== 'paid',
        })
      );
    }
    return result;
  }
  if (outcome.state === 'failed' || outcome.state === 'expired') {
    await sql`UPDATE creative_partnership_payments SET outcome = ${outcome.state} WHERE checkout_id = ${record.checkout_id} AND outcome = 'pending'`;
    return outcome.state;
  }
  return 'pending';
}

/** The webhook: is this one of our partnership payment pages? */
export async function confirmPartnershipWebhook(checkoutId: string): Promise<string | null> {
  const rows = await sql`SELECT * FROM creative_partnership_payments WHERE checkout_id = ${checkoutId}`.catch((error: any) => {
    // Before migration 065
    if (/does not exist/.test(String(error?.message))) return [];
    throw error;
  });
  const record = rows[0] as PaymentRecord | undefined;
  return record ? `Creative partnership period ${record.period_id}: ${await confirmPartnershipCheckout(record)}` : null;
}

/** After SumUp sends the customer back: check their pending partnership payments */
export async function confirmPendingPartnershipPayments(customerId: string): Promise<void> {
  const rows = await sql`
    SELECT pay.* FROM creative_partnership_payments pay
    JOIN creative_partnership_periods per ON per.id = pay.period_id JOIN creative_partnerships a ON a.id = per.partnership_id
    WHERE a.customer_id = ${customerId} AND pay.outcome = 'pending' AND NOT pay.counted
    ORDER BY pay.created_at DESC LIMIT 3
  `;
  for (const record of rows as PaymentRecord[]) {
    try {
      await confirmPartnershipCheckout(record);
    } catch (error) {
      console.error(`[creative] Could not check partnership payment ${record.checkout_id}:`, error);
    }
  }
}

// ---------------------------------------------------------------------------
// Booking as a partner
// ---------------------------------------------------------------------------

export interface PartnerTerms {
  partnershipId: string;
  earlyBookingDays: number;
  repeatDiscountBp: number;
  packageIds: string[];
  /** Credits that can be used now */
  credits: number;
  /** What one credit is worth, for the day's costing */
  creditValuePence: number;
}

/** An active partner's booking terms, or null */
export async function partnerTerms(customerId: string): Promise<PartnerTerms | null> {
  const rows = await sql`
    SELECT a.id, a.plan,
      (SELECT count(*)::int FROM creative_partnership_credits cr LEFT JOIN creative_bookings b ON b.id = cr.booking_id
        WHERE cr.partnership_id = a.id AND cr.expires_at > now()
          AND (cr.status = 'available' OR (cr.status = 'held' AND (b.id IS NULL OR b.reservation_status IN ('expired', 'cancelled')
               OR (b.reservation_status = 'held' AND b.hold_expires_at <= now() AND b.paid_pence = 0))))) AS credits
    FROM creative_partnerships a
    WHERE a.customer_id = ${customerId} AND a.status = 'active'
  `.catch((error: any) => {
    if (/does not exist/.test(String(error?.message))) return [];
    throw error;
  });
  const r = rows[0];
  if (!r) return null;
  const plan = r.plan as PlanSnapshot;
  return {
    partnershipId: r.id,
    earlyBookingDays: plan.earlyBookingDays,
    repeatDiscountBp: plan.repeatDiscountBp,
    packageIds: plan.packageIds,
    credits: r.credits,
    creditValuePence: Math.round(plan.pricePence / plan.creditsPerPeriod),
  };
}

// ---------------------------------------------------------------------------
// The hourly checks: expire credits, tell staff about payments due. Never charges anything.
// ---------------------------------------------------------------------------

export async function runPartnershipChecks(): Promise<{ creditsExpired: number; paymentsDue: number; paymentsOverdue: number }> {
  const expired = await sql`
    WITH x AS (
      UPDATE creative_partnership_credits cr SET status = 'expired', booking_id = NULL, updated_at = now()
      WHERE cr.expires_at <= now() AND (
        cr.status = 'available'
        OR (cr.status = 'held' AND NOT EXISTS (
          SELECT 1 FROM creative_bookings b WHERE b.id = cr.booking_id
            AND (b.reservation_status NOT IN ('held', 'expired', 'cancelled') OR (b.reservation_status = 'held' AND b.hold_expires_at > now()))
        ))
      )
      RETURNING cr.id, cr.partnership_id
    )
    INSERT INTO creative_partnership_credit_events (partnership_id, credit_id, kind, reason)
    SELECT partnership_id, id, 'expire', 'Not used in time' FROM x RETURNING id
  `;

  const today = londonToday();
  const soon = new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const due = await sql`
    SELECT per.id, per.number, per.amount_pence, per.due_on, per.due_on < ${today}::date AS overdue, a.id AS partnership_id, c.name, c.brand
    FROM creative_partnership_periods per JOIN creative_partnerships a ON a.id = per.partnership_id JOIN creative_customers c ON c.id = a.customer_id
    WHERE a.status = 'active' AND per.status IN ('scheduled', 'requested')
      AND ((per.due_on < ${today}::date AND per.overdue_alerted_at IS NULL)
        OR (per.due_on >= ${today}::date AND per.due_on <= ${soon}::date AND per.due_alerted_at IS NULL))
  `;
  let paymentsDue = 0;
  let paymentsOverdue = 0;
  for (const r of due as any[]) {
    await notifyCreativeAdmins(
      creativePartnershipDue({
        periodId: r.id,
        partnershipId: r.partnership_id,
        customer: [r.name, r.brand].filter(Boolean).join(', '),
        number: r.number,
        amountPence: r.amount_pence,
        dueOn: day(r.due_on)!,
        overdue: r.overdue,
      })
    );
    if (r.overdue) {
      paymentsOverdue++;
      await sql`UPDATE creative_partnership_periods SET overdue_alerted_at = now(), due_alerted_at = coalesce(due_alerted_at, now()) WHERE id = ${r.id}`;
    } else {
      paymentsDue++;
      await sql`UPDATE creative_partnership_periods SET due_alerted_at = now() WHERE id = ${r.id}`;
    }
  }
  return { creditsExpired: expired.length, paymentsDue, paymentsOverdue };
}
