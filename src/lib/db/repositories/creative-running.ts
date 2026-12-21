/**
 * VersaTalent Creative, step 4c (migration 057): running a production day.
 *
 * Crew assignments (booking one makes its fee a committed cost), expense
 * lines by stage with private receipts, model pay confirmed per day, the
 * finance panel (estimated, committed, actual), substitutions when a model
 * can't do a day, and the call sheet.
 *
 * Relative imports only: the hourly job (Netlify function) reaches this file.
 */
import { randomUUID } from 'node:crypto';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { CreativeError, creativeRethrow } from './creative-catalogue';
import { BookingError } from './creative-bookings';
import { getDayDetail } from './creative-days';
import { deleteDocumentFiles, readDocumentFile, saveDocumentFile } from '../../services/document-storage';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeSubstitutionNeeded, creativeSwapAnswered } from '../../notifications/team-messages';
import { londonLocalToInstant } from '../../time/london';
import { sniffBriefFile, MAX_BRIEF_FILE_BYTES, briefContent } from '../../creative/brief';
import {
  CREW_ROLES,
  CREW_ACCOUNT_ROLES,
  EXPENSE_CATEGORIES,
  ROLE_CATEGORY,
  dayModelPay,
  marginOf,
  stageTotals,
  swapNeedsConsent,
  type CrewRole,
  type ExpenseCategory,
  type Stage,
} from '../../creative/running';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actorId = (actor: AuditActor) => (actor.userId && UUID.test(actor.userId) ? actor.userId : null);
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

async function dayExists(dayId: string) {
  const rows = await sql`SELECT id, title, status, starts_at, ends_at FROM creative_production_days WHERE id = ${dayId}`;
  if (!rows[0]) throw new CreativeError('NOT_FOUND');
  return rows[0];
}

// ---------------------------------------------------------------------------
// Crew assignments
// ---------------------------------------------------------------------------

export interface Assignment {
  id: string;
  supplierId: string | null;
  userId: string | null;
  name: string;
  role: CrewRole;
  startsAt: string;
  endsAt: string;
  feePence: number;
  status: 'proposed' | 'booked' | 'cancelled';
  phone: string | null;
  sharePhone: boolean;
  notes: string | null;
}

export interface AssignmentInput {
  supplier_id?: string | null;
  user_id?: string | null;
  name: string;
  role: CrewRole;
  start_date: string;
  start_time: string;
  end_date: string;
  end_time: string;
  fee_pence: number;
  status: 'proposed' | 'booked' | 'cancelled';
  phone: string | null;
  share_phone: boolean;
  notes: string | null;
}

const mapAssignment = (r: any): Assignment => ({
  id: r.id,
  supplierId: r.supplier_id,
  userId: r.user_id,
  name: r.name,
  role: r.role,
  startsAt: iso(r.starts_at)!,
  endsAt: iso(r.ends_at)!,
  feePence: r.fee_pence,
  status: r.status,
  phone: r.phone,
  sharePhone: r.share_phone,
  notes: r.notes,
});

export async function listAssignments(dayId: string): Promise<Assignment[]> {
  const rows = await sql`SELECT * FROM creative_assignments WHERE day_id = ${dayId} ORDER BY status = 'cancelled', starts_at, name`;
  return rows.map(mapAssignment);
}

/** Create or change an assignment; a booked one's fee is a committed cost (an actual line is left as recorded) */
export async function saveAssignment(dayId: string, id: string | null, a: AssignmentInput, actor: AuditActor): Promise<string> {
  await dayExists(dayId);
  const starts = londonLocalToInstant(a.start_date, a.start_time, { gap: 'forward' });
  const ends = londonLocalToInstant(a.end_date, a.end_time, { gap: 'forward' });
  if (ends <= starts) throw new CreativeError('TIMES_INVALID');
  if (a.supplier_id && !(await sql`SELECT 1 FROM creative_suppliers WHERE id = ${a.supplier_id}`)[0]) throw new CreativeError('NOT_FOUND', 'Supplier not found');
  const assignmentId = id ?? randomUUID();
  const before = id ? (await sql`SELECT * FROM creative_assignments WHERE id = ${id} AND day_id = ${dayId}`)[0] : null;
  if (id && !before) throw new CreativeError('NOT_FOUND');
  // Crew comes from the team; someone already on this assignment may stay
  if (a.user_id && a.user_id !== before?.user_id
    && !(await sql`SELECT 1 FROM users WHERE id = ${a.user_id} AND is_active IS NOT FALSE AND role = ANY(${[...CREW_ACCOUNT_ROLES]}::text[])`)[0]) {
    throw new CreativeError('NOT_FOUND', 'Team member not found');
  }
  const description = `${CREW_ROLES[a.role]}: ${a.name}`;
  await sql.transaction([
    sql`
      INSERT INTO creative_assignments (id, day_id, supplier_id, user_id, name, role, starts_at, ends_at, fee_pence, status, phone, share_phone, notes, created_by)
      VALUES (${assignmentId}, ${dayId}, ${a.supplier_id ?? null}, ${a.user_id ?? null}, ${a.name}, ${a.role}, ${starts.toISOString()}, ${ends.toISOString()},
        ${a.fee_pence}, ${a.status}, ${a.phone}, ${a.share_phone}, ${a.notes}, ${actorId(actor)})
      ON CONFLICT (id) DO UPDATE SET supplier_id = EXCLUDED.supplier_id, user_id = EXCLUDED.user_id, name = EXCLUDED.name, role = EXCLUDED.role,
        starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, fee_pence = EXCLUDED.fee_pence, status = EXCLUDED.status,
        phone = EXCLUDED.phone, share_phone = EXCLUDED.share_phone, notes = EXCLUDED.notes, updated_at = now()
    `,
    a.status === 'booked'
      ? sql`
          INSERT INTO creative_expenses (day_id, assignment_id, supplier_id, category, description, amount_pence, stage, recorded_by, recorded_by_name)
          VALUES (${dayId}, ${assignmentId}, ${a.supplier_id ?? null}, ${ROLE_CATEGORY[a.role]}, ${description}, ${a.fee_pence}, 'committed', ${actorId(actor)}, ${actor.name ?? null})
          ON CONFLICT (assignment_id) DO UPDATE SET
            supplier_id = EXCLUDED.supplier_id, category = EXCLUDED.category, description = EXCLUDED.description,
            amount_pence = CASE WHEN creative_expenses.stage = 'actual' THEN creative_expenses.amount_pence ELSE EXCLUDED.amount_pence END,
            stage = CASE WHEN creative_expenses.stage = 'actual' THEN 'actual' ELSE 'committed' END,
            updated_at = now()
        `
      : sql`DELETE FROM creative_expenses WHERE assignment_id = ${assignmentId} AND stage <> 'actual'`,
  ]);
  await logAudit(actor, id ? 'creative_assignment_changed' : 'creative_assignment_added', 'creative_day', dayId, {
    before: before ?? undefined,
    after: { id: assignmentId, ...a },
  });
  return assignmentId;
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export interface Expense {
  id: string;
  assignmentId: string | null;
  supplierId: string | null;
  category: ExpenseCategory;
  description: string;
  amountPence: number;
  stage: Stage;
  receipt: { filename: string; type: string } | null;
  recordedBy: string | null;
  createdAt: string;
}

export interface ExpenseInput {
  supplier_id?: string | null;
  category: ExpenseCategory;
  description: string;
  amount_pence: number;
  stage: Stage;
}

const mapExpense = (r: any): Expense => ({
  id: r.id,
  assignmentId: r.assignment_id,
  supplierId: r.supplier_id,
  category: r.category,
  description: r.description,
  amountPence: r.amount_pence,
  stage: r.stage,
  receipt: r.receipt_key ? { filename: r.receipt_filename, type: r.receipt_type } : null,
  recordedBy: r.recorded_by_name,
  createdAt: iso(r.created_at)!,
});

export async function listExpenses(dayId: string): Promise<Expense[]> {
  const rows = await sql`SELECT * FROM creative_expenses WHERE day_id = ${dayId} ORDER BY created_at`;
  return rows.map(mapExpense);
}

export async function saveExpense(dayId: string, id: string | null, e: ExpenseInput, actor: AuditActor): Promise<string> {
  await dayExists(dayId);
  if (id) {
    const rows = await sql`
      UPDATE creative_expenses SET supplier_id = ${e.supplier_id ?? null}, category = ${e.category}, description = ${e.description},
        amount_pence = ${e.amount_pence}, stage = ${e.stage}, updated_at = now()
      WHERE id = ${id} AND day_id = ${dayId} RETURNING id
    `;
    if (!rows[0]) throw new CreativeError('NOT_FOUND');
  } else {
    id = (
      await sql`
        INSERT INTO creative_expenses (day_id, supplier_id, category, description, amount_pence, stage, recorded_by, recorded_by_name)
        VALUES (${dayId}, ${e.supplier_id ?? null}, ${e.category}, ${e.description}, ${e.amount_pence}, ${e.stage}, ${actorId(actor)}, ${actor.name ?? null})
        RETURNING id
      `
    )[0].id as string;
  }
  await logAudit(actor, 'creative_expense_saved', 'creative_day', dayId, { after: { id, ...e } });
  return id!;
}

export async function removeExpense(dayId: string, id: string, actor: AuditActor): Promise<void> {
  const rows = await sql`DELETE FROM creative_expenses WHERE id = ${id} AND day_id = ${dayId} RETURNING receipt_key, description, amount_pence, stage`;
  if (!rows[0]) throw new CreativeError('NOT_FOUND');
  if (rows[0].receipt_key) await deleteDocumentFiles([rows[0].receipt_key]);
  await logAudit(actor, 'creative_expense_removed', 'creative_day', dayId, { before: rows[0] });
}

/** Attach (or replace) a receipt: PDF or image, judged by content, private */
export async function attachReceipt(dayId: string, id: string, file: { filename: string; bytes: ArrayBuffer }, actor: AuditActor): Promise<void> {
  const cur = (await sql`SELECT receipt_key FROM creative_expenses WHERE id = ${id} AND day_id = ${dayId}`)[0];
  if (!cur) throw new CreativeError('NOT_FOUND');
  if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_BRIEF_FILE_BYTES) throw new CreativeError('FILE_TOO_BIG');
  const type = sniffBriefFile(new Uint8Array(file.bytes.slice(0, 16)));
  if (!type) throw new CreativeError('FILE_TYPE');
  const filename = file.filename.replace(/[\\/\r\n"]/g, '_').trim().slice(0, 200) || 'receipt';
  const key = `creative-receipt-${dayId}-${randomUUID()}`;
  await saveDocumentFile(key, file.bytes);
  await sql`UPDATE creative_expenses SET receipt_key = ${key}, receipt_filename = ${filename}, receipt_type = ${type}, updated_at = now() WHERE id = ${id}`;
  if (cur.receipt_key) await deleteDocumentFiles([cur.receipt_key]);
  await logAudit(actor, 'creative_receipt_added', 'creative_day', dayId, { after: { expense_id: id, filename } });
}

export async function readReceipt(dayId: string, id: string): Promise<{ filename: string; contentType: string; data: ArrayBuffer } | null> {
  const r = (await sql`SELECT receipt_key, receipt_filename, receipt_type FROM creative_expenses WHERE id = ${id} AND day_id = ${dayId}`)[0];
  if (!r?.receipt_key) return null;
  const data = await readDocumentFile(r.receipt_key);
  return data ? { filename: r.receipt_filename, contentType: r.receipt_type, data } : null;
}

// ---------------------------------------------------------------------------
// Model pay and the finance panel
// ---------------------------------------------------------------------------

export interface ModelPayLine {
  rosterId: string;
  talentId: string;
  name: string;
  hourlyPence: number;
  commissionBp: number;
  usagePolicy: string;
  usagePence: number;
  directEngagement: boolean;
  paidMinutes: number;
  customers: number;
  workedOut: { grossPence: number; commissionPence: number; usagePence: number; netPence: number };
  confirmed: { customers: number; grossPence: number; commissionPence: number; usagePence: number; netPence: number; at: string } | null;
  /** The terms or bookings changed since it was confirmed */
  changedSinceConfirmed: boolean;
  /** When the confirmed pay was paid out (Payouts), or null */
  paidAt: string | null;
}

export interface RunningFinance {
  netRevenuePence: number;
  estimated: { totalPence: number; modelPence: number; linesPence: number };
  committed: { totalPence: number; modelPence: number; linesPence: number };
  actual: { totalPence: number; modelPence: number; linesPence: number };
  expectedContributionPence: number;
  expectedMarginBp: number | null;
  actualContributionPence: number;
  actualMarginBp: number | null;
  /** Estimated expense lines (planning notes, not counted as committed) */
  estimatedLinesPence: number;
  byCategory: { category: ExpenseCategory; label: string; estimated: number; committed: number; actual: number }[];
}

async function paidBookings(dayId: string): Promise<number> {
  return Number((await sql`SELECT count(*)::int AS n FROM creative_bookings WHERE day_id = ${dayId} AND reservation_status = 'reserved'`)[0].n);
}

export async function listModelPay(dayId: string): Promise<ModelPayLine[]> {
  const day = await dayExists(dayId);
  const dayMinutes = Math.round((new Date(day.ends_at).getTime() - new Date(day.starts_at).getTime()) / 60000);
  const customers = await paidBookings(dayId);
  const rows = await sql`
    SELECT r.*, t.name FROM creative_production_roster r JOIN talents t ON t.id = r.talent_id
    WHERE r.day_id = ${dayId} AND r.status = 'active' ORDER BY t.name
  `;
  return rows.map((r: any) => {
    const p = dayModelPay(
      {
        hourlyPence: r.hourly_pence,
        commissionBp: r.commission_bp,
        usagePolicy: r.usage_policy,
        usagePence: r.usage_pence,
        directEngagement: r.direct_engagement,
        paidMinutes: r.paid_minutes,
        confirmedNetPence: r.pay_net_pence,
      },
      dayMinutes,
      customers
    );
    const confirmed = r.pay_confirmed_at
      ? { customers: r.pay_customers, grossPence: r.pay_gross_pence, commissionPence: r.pay_commission_pence, usagePence: r.pay_usage_pence, netPence: r.pay_net_pence, at: iso(r.pay_confirmed_at)! }
      : null;
    return {
      rosterId: r.id,
      talentId: r.talent_id,
      name: r.name,
      hourlyPence: r.hourly_pence,
      commissionBp: r.commission_bp,
      usagePolicy: r.usage_policy,
      usagePence: r.usage_pence,
      directEngagement: r.direct_engagement,
      paidMinutes: r.paid_minutes ?? dayMinutes,
      customers,
      workedOut: { grossPence: p.grossPence, commissionPence: p.commissionPence + p.usageCommissionPence, usagePence: p.usagePence, netPence: p.netPence },
      confirmed,
      changedSinceConfirmed: !!confirmed && confirmed.netPence !== p.netPence,
      // Paid out through Payouts (migration 067; absent before it runs)
      paidAt: iso(r.pay_paid_at),
    };
  });
}

/** Confirm a model's pay as worked out now (it becomes the actual cost), or undo the confirmation */
export async function confirmModelPay(dayId: string, rosterId: string, confirm: boolean, actor: AuditActor): Promise<void> {
  const line = (await listModelPay(dayId)).find((m) => m.rosterId === rosterId);
  if (!line) throw new CreativeError('NOT_FOUND');
  // Paid-out pay stays as paid: re-confirming or undoing it would change money already sent
  if (line.paidAt) throw new CreativeError('PAY_ALREADY_PAID');
  if (confirm) {
    const w = line.workedOut;
    await sql`
      UPDATE creative_production_roster SET pay_customers = ${line.customers}, pay_gross_pence = ${w.grossPence},
        pay_commission_pence = ${w.commissionPence}, pay_usage_pence = ${w.usagePence}, pay_net_pence = ${w.netPence},
        pay_confirmed_at = now(), pay_confirmed_by = ${actorId(actor)}, updated_at = now()
      WHERE id = ${rosterId}
    `;
  } else {
    await sql`
      UPDATE creative_production_roster SET pay_customers = NULL, pay_gross_pence = NULL, pay_commission_pence = NULL, pay_usage_pence = NULL,
        pay_net_pence = NULL, pay_confirmed_at = NULL, pay_confirmed_by = NULL, updated_at = now()
      WHERE id = ${rosterId}
    `;
  }
  await logAudit(actor, confirm ? 'creative_model_pay_confirmed' : 'creative_model_pay_unconfirmed', 'creative_day', dayId, {
    after: { roster_id: rosterId, model: line.name, ...(confirm ? line.workedOut : {}) },
  });
}

export async function runningFinance(dayId: string): Promise<RunningFinance> {
  const [detail, expenses, models] = await Promise.all([getDayDetail(dayId), listExpenses(dayId), listModelPay(dayId)]);
  if (!detail) throw new CreativeError('NOT_FOUND');
  const c = detail.costing;
  const totals = stageTotals(
    expenses.map((e) => ({ stage: e.stage, amountPence: e.amountPence })),
    models.map((m) => ({ confirmedNetPence: m.confirmed?.netPence ?? null, workedOutNetPence: m.workedOut.netPence }))
  );
  const revenue = c.netRevenuePence;
  const modelEstimate = c.netModelPaymentsPence + c.employmentCostsPence;
  const byCategory = (Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[])
    .map((category) => {
      const of = (stages: Stage[]) => expenses.filter((e) => e.category === category && stages.includes(e.stage)).reduce((a, e) => a + e.amountPence, 0);
      return { category, label: EXPENSE_CATEGORIES[category], estimated: of(['estimated']), committed: of(['committed', 'actual']), actual: of(['actual']) };
    })
    .filter((r) => r.estimated || r.committed || r.actual);
  return {
    netRevenuePence: revenue,
    estimated: { totalPence: c.totalCostsPence, modelPence: modelEstimate, linesPence: c.totalCostsPence - modelEstimate },
    committed: totals.committed,
    actual: totals.actual,
    expectedContributionPence: revenue - totals.committed.totalPence,
    expectedMarginBp: marginOf(revenue - totals.committed.totalPence, revenue),
    actualContributionPence: revenue - totals.actual.totalPence,
    actualMarginBp: marginOf(revenue - totals.actual.totalPence, revenue),
    estimatedLinesPence: expenses.filter((e) => e.stage === 'estimated').reduce((a, e) => a + e.amountPence, 0),
    byCategory,
  };
}

// ---------------------------------------------------------------------------
// Substitutions
// ---------------------------------------------------------------------------

export interface SubstitutionBooking {
  id: string;
  bookingId: string;
  reference: string;
  customer: string;
  sessionStartsAt: string;
  casting: string;
  needsConsent: boolean;
  status: 'pending' | 'asked' | 'accepted' | 'declined' | 'swapped' | 'resolved';
  replyBy: string | null;
  answeredAt: string | null;
  resolution: string | null;
}

export interface Substitution {
  id: string;
  dayId: string;
  rosterId: string;
  talentId: string;
  model: string;
  reason: 'cant_make_it' | 'removed';
  note: string | null;
  status: 'open' | 'resolved';
  replacement: { talentId: string; name: string } | null;
  resolution: string | null;
  createdAt: string;
  bookings: SubstitutionBooking[];
}

export async function listSubstitutions(dayId: string): Promise<Substitution[]> {
  const subs = await sql`
    SELECT s.*, t.name AS model, rt.name AS replacement_name FROM creative_substitutions s
    JOIN talents t ON t.id = s.talent_id LEFT JOIN talents rt ON rt.id = s.replacement_talent_id
    WHERE s.day_id = ${dayId} ORDER BY s.status = 'resolved', s.created_at DESC
  `;
  if (!subs.length) return [];
  const rows = await sql`
    SELECT sb.*, b.reference, b.casting, s.starts_at AS session_starts_at, c.name AS customer_name, c.brand
    FROM creative_substitution_bookings sb
    JOIN creative_bookings b ON b.id = sb.booking_id
    JOIN creative_time_slots s ON s.id = b.slot_id
    JOIN creative_customers c ON c.id = b.customer_id
    WHERE sb.substitution_id = ANY(${subs.map((s: any) => s.id)})
    ORDER BY s.starts_at
  `;
  return subs.map((s: any) => ({
    id: s.id,
    dayId: s.day_id,
    rosterId: s.roster_id,
    talentId: s.talent_id,
    model: s.model,
    reason: s.reason,
    note: s.note,
    status: s.status,
    replacement: s.replacement_talent_id ? { talentId: s.replacement_talent_id, name: s.replacement_name } : null,
    resolution: s.resolution,
    createdAt: iso(s.created_at)!,
    bookings: rows
      .filter((r: any) => r.substitution_id === s.id)
      .map((r: any) => ({
        id: r.id,
        bookingId: r.booking_id,
        reference: r.reference,
        customer: [r.customer_name, r.brand].filter(Boolean).join(', '),
        sessionStartsAt: iso(r.session_starts_at)!,
        casting: r.casting,
        needsConsent: r.needs_consent,
        status: r.status,
        replyBy: iso(r.reply_by),
        answeredAt: iso(r.answered_at),
        resolution: r.resolution,
      })),
  }));
}

/**
 * Flag a model who can't do a day: lists the live bookings that use them and
 * tells the team. Returns the substitution, or null when no booking uses them.
 * A model already flagged on that day isn't flagged twice.
 */
export async function flagSubstitution(
  rosterId: string,
  reason: 'cant_make_it' | 'removed',
  note: string | null,
  actor: AuditActor | null
): Promise<string | null> {
  const r = (
    await sql`
      SELECT r.id, r.day_id, r.talent_id, t.name, d.title FROM creative_production_roster r
      JOIN talents t ON t.id = r.talent_id JOIN creative_production_days d ON d.id = r.day_id
      WHERE r.id = ${rosterId}
    `
  )[0];
  if (!r) throw new CreativeError('NOT_FOUND');
  const bookings = await sql`
    SELECT b.id, b.casting FROM creative_booking_models m JOIN creative_bookings b ON b.id = m.booking_id
    WHERE m.roster_id = ${rosterId} AND b.reservation_status IN ('held', 'reserved', 'postponed', 'needs_resolution')
  `;
  if (!bookings.length) return null;
  const subId = randomUUID();
  const inserted = await sql`
    INSERT INTO creative_substitutions (id, day_id, roster_id, talent_id, reason, note, created_by)
    VALUES (${subId}, ${r.day_id}, ${rosterId}, ${r.talent_id}, ${reason}, ${note}, ${actor ? actorId(actor) : null})
    ON CONFLICT (roster_id) WHERE status = 'open' DO NOTHING
    RETURNING id
  `;
  if (!inserted[0]) return null;
  for (const b of bookings) {
    await sql`
      INSERT INTO creative_substitution_bookings (substitution_id, booking_id, needs_consent)
      VALUES (${subId}, ${b.id}, ${swapNeedsConsent(b.casting)})
      ON CONFLICT DO NOTHING
    `;
  }
  await logAudit(actor ?? { name: 'System' }, 'creative_substitution_flagged', 'creative_day', r.day_id, {
    after: { substitution_id: subId, roster_id: rosterId, model: r.name, reason, bookings: bookings.map((b: any) => b.id) },
  });
  await notifyCreativeAdmins(
    creativeSubstitutionNeeded({ substitutionId: subId, dayId: r.day_id, dayTitle: r.title, model: r.name, bookings: bookings.length, reason })
  );
  await sql`UPDATE creative_substitutions SET announced_at = now() WHERE id = ${subId}`;
  return subId;
}

/** Models on upcoming Creative days who've reported they can't make it, flagged once each */
export async function checkCantMakeIt(now = new Date()): Promise<number> {
  const rows = await sql`
    SELECT r.id FROM creative_production_roster r
    JOIN creative_production_days d ON d.id = r.day_id
    WHERE r.status = 'active' AND d.status IN ('open', 'confirmed', 'closed', 'postponed') AND d.ends_at > ${now.toISOString()}
      AND EXISTS (
        SELECT 1 FROM talent_schedule_entries e
        WHERE e.talent_id = r.talent_id AND e.is_emergency AND e.status NOT IN ('cancelled', 'released', 'rejected')
          AND e.starts_at < d.ends_at AND e.ends_at > d.starts_at
      )
      AND NOT EXISTS (SELECT 1 FROM creative_substitutions s WHERE s.roster_id = r.id)
  `;
  let flagged = 0;
  for (const r of rows) if (await flagSubstitution(r.id, 'cant_make_it', null, null)) flagged++;
  return flagged;
}

export interface ReplacementOption {
  talentId: string;
  name: string;
  free: boolean;
  onDay: boolean;
}

/** Models who could replace: free ones first (nothing in the central schedule over the day) */
export async function replacementOptions(substitutionId: string): Promise<ReplacementOption[]> {
  const s = (
    await sql`
      SELECT s.talent_id, d.id AS day_id, d.starts_at, d.ends_at FROM creative_substitutions s
      JOIN creative_production_days d ON d.id = s.day_id WHERE s.id = ${substitutionId}
    `
  )[0];
  if (!s) throw new CreativeError('NOT_FOUND');
  const rows = await sql`
    SELECT t.id, t.name,
      EXISTS (SELECT 1 FROM creative_production_roster r WHERE r.day_id = ${s.day_id} AND r.talent_id = t.id AND r.status = 'active') AS on_day,
      NOT EXISTS (
        SELECT 1 FROM talent_schedule_entries e
        WHERE e.talent_id = t.id AND schedule_is_blocking(e.status, e.hold_expires_at)
          AND e.starts_at < ${iso(s.ends_at)} AND e.ends_at > ${iso(s.starts_at)}
          AND NOT (e.source_type = 'creative_production' AND e.source_id IN (
            SELECT r.id::text FROM creative_production_roster r WHERE r.day_id = ${s.day_id} AND r.talent_id = t.id AND r.status = 'active'))
          AND NOT (e.source_type = 'creative_session' AND e.parent_entry_id IN (
            SELECT r.schedule_entry_id FROM creative_production_roster r WHERE r.day_id = ${s.day_id} AND r.talent_id = t.id AND r.status = 'active'))
      ) AS free
    FROM talents t JOIN talent_creative_profiles cp ON cp.talent_id = t.id
    WHERE cp.eligible AND t.industry = 'modeling' AND t.is_active IS NOT FALSE AND t.id <> ${s.talent_id}
    ORDER BY 4 DESC, 3 DESC, t.name
  `;
  return rows.map((r: any) => ({ talentId: r.id, name: r.name, free: r.free, onDay: r.on_day }));
}

/**
 * Choose the replacement. They join the day's roster if they aren't on it;
 * bookings that don't need approval are swapped now, and customers who
 * chose the model by name are asked (until replyBy). The outgoing model
 * leaves the roster.
 */
export async function chooseReplacement(substitutionId: string, replacementTalentId: string, replyBy: Date | null, actor: AuditActor): Promise<void> {
  const s = (await sql`SELECT * FROM creative_substitutions WHERE id = ${substitutionId}`)[0];
  if (!s) throw new CreativeError('NOT_FOUND');
  if (s.status !== 'open' || s.replacement_talent_id) throw new CreativeError('SUBSTITUTION_CLOSED');
  if (replacementTalentId === s.talent_id) throw new CreativeError('ALREADY_ON_DAY', 'Choose a different model');
  const replacement = await sql`SELECT industry FROM talents WHERE id = ${replacementTalentId}`;
  if (replacement.length > 0 && replacement[0].industry !== 'modeling') throw new CreativeError('NOT_A_MODEL');
  const subBookings = await sql`SELECT * FROM creative_substitution_bookings WHERE substitution_id = ${substitutionId} AND status = 'pending'`;
  const asks = subBookings.filter((b: any) => b.needs_consent);
  if (asks.length && (!replyBy || replyBy <= new Date())) throw new CreativeError('TIMES_INVALID', 'Choose a reply-by time in the future for the customers who chose this model');

  let rosterId = (
    await sql`SELECT id FROM creative_production_roster WHERE day_id = ${s.day_id} AND talent_id = ${replacementTalentId} AND status = 'active'`
  )[0]?.id as string | undefined;
  try {
    if (!rosterId) {
      const res = await sql.transaction([
        sql`SELECT set_config('versatalent.actor_id', ${actor.userId ?? ''}, true)`,
        sql`SELECT creative_roster_add(${s.day_id}, ${replacementTalentId}, ${actorId(actor)}) AS id`,
      ]);
      rosterId = (res[1] as any[])[0].id as string;
    }
    for (const b of subBookings.filter((x: any) => !x.needs_consent)) {
      await sql`SELECT creative_booking_swap_model(${b.booking_id}, ${s.talent_id}, ${rosterId}, ${actorId(actor)})`;
      await sql`UPDATE creative_substitution_bookings SET status = 'swapped', answered_at = now(), updated_at = now() WHERE id = ${b.id}`;
    }
  } catch (error) {
    if (error instanceof Error && /MODEL_UNAVAILABLE|exclusion|no_double_booking/.test(error.message)) throw new CreativeError('MODEL_UNAVAILABLE');
    creativeRethrow(error);
  }
  if (asks.length) {
    await sql`
      UPDATE creative_substitution_bookings SET status = 'asked', reply_by = ${replyBy!.toISOString()}, updated_at = now()
      WHERE substitution_id = ${substitutionId} AND status = 'pending' AND needs_consent
    `;
  }
  await sql`
    UPDATE creative_substitutions SET replacement_talent_id = ${replacementTalentId}, replacement_roster_id = ${rosterId}
    WHERE id = ${substitutionId}
  `;
  // The outgoing model leaves the day (their sessions with customers still deciding are freed when they answer)
  const out = (await sql`SELECT status FROM creative_production_roster WHERE id = ${s.roster_id}`)[0];
  if (out?.status === 'active') {
    await sql.transaction([
      sql`SELECT set_config('versatalent.actor_id', ${actor.userId ?? ''}, true)`,
      sql`SELECT creative_roster_remove(${s.roster_id})`,
    ]);
  }
  await settleSubstitution(substitutionId);
  await logAudit(actor, 'creative_substitution_replacement', 'creative_day', s.day_id, {
    after: { substitution_id: substitutionId, replacement_talent_id: replacementTalentId, swapped: subBookings.length - asks.length, asked: asks.length },
  });
}

/** Resolved once no booking is waiting for a decision or an answer, or declined and not yet sorted */
async function settleSubstitution(substitutionId: string): Promise<void> {
  await sql`
    UPDATE creative_substitutions SET status = 'resolved', resolved_at = now(),
      resolution = COALESCE(resolution, 'Replacement agreed for every booking')
    WHERE id = ${substitutionId} AND status = 'open' AND replacement_talent_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM creative_substitution_bookings b WHERE b.substitution_id = ${substitutionId} AND b.status IN ('pending', 'asked', 'declined'))
  `;
}

/** Staff record how a booking (or the whole substitution) was sorted another way: moved, refunded, kept */
export async function closeSubstitution(substitutionId: string, bookingId: string | null, resolution: string, actor: AuditActor): Promise<void> {
  const s = (await sql`SELECT * FROM creative_substitutions WHERE id = ${substitutionId}`)[0];
  if (!s) throw new CreativeError('NOT_FOUND');
  if (s.status !== 'open') throw new CreativeError('SUBSTITUTION_CLOSED');
  if (bookingId) {
    const rows = await sql`
      UPDATE creative_substitution_bookings SET status = 'resolved', resolution = ${resolution}, updated_at = now()
      WHERE substitution_id = ${substitutionId} AND booking_id = ${bookingId} AND status IN ('pending', 'asked', 'declined')
      RETURNING id
    `;
    if (!rows[0]) throw new CreativeError('SUBSTITUTION_CLOSED');
    await settleSubstitution(substitutionId);
  } else {
    await sql`
      UPDATE creative_substitution_bookings SET status = 'resolved', resolution = ${resolution}, updated_at = now()
      WHERE substitution_id = ${substitutionId} AND status IN ('pending', 'asked', 'declined')
    `;
    await sql`UPDATE creative_substitutions SET status = 'resolved', resolution = ${resolution}, resolved_at = now() WHERE id = ${substitutionId}`;
  }
  await logAudit(actor, 'creative_substitution_closed', 'creative_day', s.day_id, { after: { substitution_id: substitutionId, booking_id: bookingId, resolution } });
}

// Customer side

export interface CustomerSwapQuestion {
  id: string;
  outgoing: string;
  replacement: string;
  replyBy: string;
}

export async function customerSwapQuestions(customerId: string, reference: string): Promise<CustomerSwapQuestion[]> {
  const rows = await sql`
    SELECT sb.id, sb.reply_by, t.name AS outgoing, rt.name AS replacement
    FROM creative_substitution_bookings sb
    JOIN creative_substitutions s ON s.id = sb.substitution_id
    JOIN creative_bookings b ON b.id = sb.booking_id
    JOIN talents t ON t.id = s.talent_id JOIN talents rt ON rt.id = s.replacement_talent_id
    WHERE b.reference = ${reference} AND b.customer_id = ${customerId} AND sb.status = 'asked'
  `;
  return rows.map((r: any) => ({ id: r.id, outgoing: r.outgoing, replacement: r.replacement, replyBy: iso(r.reply_by)! }));
}

/** The customer accepts (the model is swapped on their booking) or declines (the team moves or refunds them) */
export async function answerSwap(customerId: string, reference: string, subBookingId: string, accept: boolean): Promise<void> {
  const r = (
    await sql`
      SELECT sb.*, s.talent_id, s.replacement_roster_id, s.day_id, b.reference, b.id AS bid, rt.name AS replacement
      FROM creative_substitution_bookings sb
      JOIN creative_substitutions s ON s.id = sb.substitution_id
      JOIN creative_bookings b ON b.id = sb.booking_id
      JOIN talents rt ON rt.id = s.replacement_talent_id
      WHERE sb.id = ${subBookingId} AND b.reference = ${reference} AND b.customer_id = ${customerId}
    `
  )[0];
  if (!r) throw new BookingError('NOT_FOUND');
  if (r.status !== 'asked' || new Date(r.reply_by) <= new Date()) throw new BookingError('SWAP_UNAVAILABLE');
  if (accept) {
    try {
      await sql`SELECT creative_booking_swap_model(${r.bid}, ${r.talent_id}, ${r.replacement_roster_id}, NULL)`;
    } catch (error) {
      if (error instanceof Error && /MODEL_UNAVAILABLE|exclusion|no_double_booking/.test(error.message)) throw new BookingError('SWAP_UNAVAILABLE');
      throw error;
    }
  }
  const updated = await sql`
    UPDATE creative_substitution_bookings SET status = ${accept ? 'accepted' : 'declined'}, answered_at = now(), updated_at = now()
    WHERE id = ${subBookingId} AND status = 'asked' RETURNING id
  `;
  if (!updated[0]) throw new BookingError('SWAP_UNAVAILABLE');
  await logAudit({ name: `Customer: ${r.reference}` }, accept ? 'creative_swap_accepted' : 'creative_swap_declined', 'creative_booking', r.bid, {
    after: { substitution_booking_id: subBookingId, replacement: r.replacement },
  });
  await settleSubstitution(r.substitution_id);
  await notifyCreativeAdmins(creativeSwapAnswered({ subBookingId, bookingId: r.bid, reference: r.reference, accepted: accept, replacement: r.replacement }));
}

// ---------------------------------------------------------------------------
// Call sheet
// ---------------------------------------------------------------------------

export interface CallSheet {
  day: { id: string; title: string; theme: string | null; status: string; startsAt: string; endsAt: string; setupMinutes: number; packDownMinutes: number };
  location: { name: string; address: string | null; city: string | null; accessNotes: string | null } | null;
  schedule: { kind: string; startsAt: string; endsAt: string }[];
  crew: { name: string; role: string; startsAt: string; endsAt: string; phone: string | null; status: string }[];
  models: { name: string }[];
  sessions: {
    startsAt: string;
    endsAt: string;
    brand: string | null;
    packageName: string;
    method: string;
    models: string[];
    brief: { status: string; objectives: string; shotList: string; mustHaves: string } | null;
    garments: { name: string; quantity: number; received: number | null; storage: string | null }[];
  }[];
}

/** Admins, and team members booked or proposed as crew on the day */
/** On the crew (not cancelled) of the day this booking is on */
export async function isCrewForBooking(userId: string, bookingId: string): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM creative_bookings b JOIN creative_assignments a ON a.day_id = b.day_id
    WHERE b.id = ${bookingId} AND a.user_id = ${userId} AND a.status <> 'cancelled' LIMIT 1
  `;
  return rows.length > 0;
}

export async function canOpenCallSheet(user: { id: string; role: string }, dayId: string): Promise<boolean> {
  // Admins and managers run productions; anyone else only for days they're crew on (step 4e)
  if (user.role === 'admin' || user.role === 'manager') return true;
  const rows = await sql`SELECT 1 FROM creative_assignments WHERE day_id = ${dayId} AND user_id = ${user.id} AND status <> 'cancelled'`;
  return rows.length > 0;
}

export async function getCallSheet(dayId: string): Promise<CallSheet | null> {
  const d = (
    await sql`
      SELECT d.*, l.name AS location_name, l.address, l.city, l.accessibility
      FROM creative_production_days d LEFT JOIN creative_locations l ON l.id = d.location_id WHERE d.id = ${dayId}
    `
  )[0];
  if (!d) return null;
  const [slots, crew, models, sessions] = await Promise.all([
    sql`SELECT kind, starts_at, ends_at FROM creative_time_slots WHERE day_id = ${dayId} ORDER BY starts_at`,
    sql`SELECT name, role, starts_at, ends_at, phone, share_phone, status FROM creative_assignments WHERE day_id = ${dayId} AND status <> 'cancelled' ORDER BY starts_at, name`,
    sql`SELECT t.name FROM creative_production_roster r JOIN talents t ON t.id = r.talent_id WHERE r.day_id = ${dayId} AND r.status = 'active' ORDER BY t.name`,
    sql`
      SELECT b.id, b.method, cu.brand, s.starts_at, s.ends_at, v.name AS package_name,
        (SELECT array_agg(t.name ORDER BY t.name) FROM creative_booking_models m JOIN talents t ON t.id = m.talent_id WHERE m.booking_id = b.id) AS models,
        br.status AS brief_status, COALESCE(bv.content, br.content) AS brief_content
      FROM creative_bookings b
      JOIN creative_time_slots s ON s.id = b.slot_id
      JOIN creative_package_versions v ON v.id = b.package_version_id
      JOIN creative_customers cu ON cu.id = b.customer_id
      LEFT JOIN creative_briefs br ON br.booking_id = b.id
      LEFT JOIN LATERAL (
        SELECT content FROM creative_brief_versions x WHERE x.booking_id = b.id AND x.decision = 'approved' ORDER BY x.version DESC LIMIT 1
      ) bv ON true
      WHERE b.day_id = ${dayId} AND b.reservation_status = 'reserved'
      ORDER BY s.starts_at
    `,
  ]);
  const garments = sessions.length
    ? await sql`
        SELECT booking_id, name, quantity, received_quantity, storage_location FROM creative_garments
        WHERE booking_id = ANY(${sessions.map((s: any) => s.id)}) ORDER BY position
      `
    : [];
  return {
    day: {
      id: d.id,
      title: d.title,
      theme: d.theme,
      status: d.status,
      startsAt: iso(d.starts_at)!,
      endsAt: iso(d.ends_at)!,
      setupMinutes: d.setup_minutes,
      packDownMinutes: d.pack_down_minutes,
    },
    location: d.location_name ? { name: d.location_name, address: d.address ?? null, city: d.city ?? null, accessNotes: d.accessibility ?? null } : null,
    schedule: slots.map((s: any) => ({ kind: s.kind, startsAt: iso(s.starts_at)!, endsAt: iso(s.ends_at)! })),
    crew: crew.map((c: any) => ({
      name: c.name,
      role: CREW_ROLES[c.role as CrewRole] ?? c.role,
      startsAt: iso(c.starts_at)!,
      endsAt: iso(c.ends_at)!,
      phone: c.share_phone ? c.phone : null,
      status: c.status,
    })),
    models: models.map((m: any) => ({ name: m.name })),
    sessions: sessions.map((s: any) => {
      const brief = s.brief_content ? briefContent(s.brief_content) : null;
      return {
        startsAt: iso(s.starts_at)!,
        endsAt: iso(s.ends_at)!,
        brand: s.brand ?? null,
        packageName: s.package_name,
        method: s.method,
        models: s.models ?? [],
        brief: brief ? { status: s.brief_status ?? 'missing', objectives: brief.objectives, shotList: brief.shot_list, mustHaves: brief.must_haves } : null,
        garments: garments
          .filter((g: any) => g.booking_id === s.id)
          .map((g: any) => ({ name: g.name, quantity: g.quantity, received: g.received_quantity, storage: g.storage_location })),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// The days someone is on as crew (road managers' "My productions", step 4e)
// ---------------------------------------------------------------------------

export interface CrewDay {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: string;
  locationName: string | null;
  role: string;
  /** Remote bookings with garments: brand and reference only, never customers' contact details */
  garments: { bookingId: string; reference: string; brand: string | null; status: string }[];
}

export async function listCrewDays(userId: string): Promise<CrewDay[]> {
  const days = await sql`
    SELECT DISTINCT ON (d.starts_at, d.id) d.id, d.title, d.starts_at, d.ends_at, d.status, l.name AS location_name, a.role
    FROM creative_assignments a
    JOIN creative_production_days d ON d.id = a.day_id
    LEFT JOIN creative_locations l ON l.id = d.location_id
    WHERE a.user_id = ${userId} AND a.status <> 'cancelled'
      AND d.status NOT IN ('draft', 'cancelled') AND d.ends_at > now() - interval '14 days'
    ORDER BY d.starts_at, d.id
  `;
  if (!days.length) return [];
  const bookings = await sql`
    SELECT b.id, b.reference, b.day_id, c.brand FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id
    WHERE b.day_id = ANY(${days.map((d) => d.id)}::uuid[]) AND b.method = 'remote'
      AND b.reservation_status IN ('reserved', 'postponed', 'needs_resolution')
    ORDER BY b.reference
  `;
  const { getAdminGarments } = await import('./creative-garments');
  const statuses = new Map(await Promise.all(bookings.map(async (b) => [b.id as string, (await getAdminGarments(b.id)).status] as const)));
  return days.map((d) => ({
    id: d.id,
    title: d.title,
    startsAt: new Date(d.starts_at).toISOString(),
    endsAt: new Date(d.ends_at).toISOString(),
    status: d.status,
    locationName: d.location_name,
    role: d.role,
    garments: bookings
      .filter((b) => b.day_id === d.id)
      .map((b) => ({ bookingId: b.id, reference: b.reference, brand: b.brand, status: statuses.get(b.id) ?? 'not_registered' })),
  }));
}
