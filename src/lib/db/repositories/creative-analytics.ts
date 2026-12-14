/**
 * Reports and analytics (step 6a). Each group loads the filtered bookings or
 * production days once and works the figures out here, so every table in a
 * group agrees with the others. Money tables are only built for people who
 * may see money; the routes also refuse them.
 *
 * Production date filters use London calendar days. A booking counts as
 * actual once its session has started, and as forecast before.
 */
import { sql } from '../client';
import { listModelPay, runningFinance } from './creative-running';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../../creative/running';
import {
  ACQUISITION_LABELS,
  REPORT_GROUPS,
  average,
  canSeeReport,
  deliveryPerformance,
  londonDay,
  rateBp,
  type AcquisitionSource,
  type ReportFilters,
  type ReportGroup,
  type ReportKey,
  type ReportRow,
  type ReportTable,
} from '../../creative/analytics';

interface BookingFact {
  id: string;
  reference: string;
  customerId: string;
  customer: string;
  source: AcquisitionSource | null;
  packageName: string;
  method: string;
  status: string;
  completed: boolean;
  dayId: string;
  dayConfirmed: boolean;
  sessionStartsAt: Date;
  totalPence: number;
  refundedPence: number;
  paidPence: number;
  /** total less refunds, for bookings that weren't cancelled; refunds kept otherwise count as nothing */
  valuePence: number;
  deliveredAt: Date | null;
  deliveryDays: number | null;
  everReserved: number;
}

const METHOD_LABELS: Record<string, string> = { in_person: 'In person', remote: 'Remote' };

/** Bookings that were reserved at some point, with their session in the range, after the filters */
async function bookingFacts(f: ReportFilters): Promise<BookingFact[]> {
  const rows = await sql`
    SELECT b.id, b.reference, b.customer_id, concat_ws(', ', c.name, NULLIF(c.brand, '')) AS customer, c.acquisition_source,
           COALESCE(pv.name, 'Private production') AS package_name, b.method, b.reservation_status, b.completed_at IS NOT NULL AS completed,
           b.day_id, d.confirmed_at IS NOT NULL AS day_confirmed, b.session_starts_at, b.total_pence, b.refunded_pence, b.paid_pence,
           g.delivered_at, pv.delivery_days,
           (SELECT count(*)::int FROM creative_bookings o WHERE o.customer_id = b.customer_id AND o.reserved_at IS NOT NULL) AS ever_reserved
    FROM creative_bookings b
    JOIN creative_customers c ON c.id = b.customer_id
    JOIN creative_production_days d ON d.id = b.day_id
    LEFT JOIN creative_package_versions pv ON pv.id = b.package_version_id
    LEFT JOIN creative_galleries g ON g.booking_id = b.id
    WHERE b.reserved_at IS NOT NULL
      AND b.reservation_status IN ('reserved', 'cancelled')
      AND b.session_starts_at >= (${f.from}::date)::timestamp AT TIME ZONE 'Europe/London'
      AND b.session_starts_at < ((${f.to}::date + 1)::timestamp AT TIME ZONE 'Europe/London')
      AND (${f.customer_id}::uuid IS NULL OR b.customer_id = ${f.customer_id})
      AND (${f.package_id}::uuid IS NULL OR pv.package_id = ${f.package_id})
      AND (${f.method}::text IS NULL OR b.method = ${f.method})
      AND (${f.talent_id}::uuid IS NULL OR EXISTS (SELECT 1 FROM creative_booking_models m WHERE m.booking_id = b.id AND m.talent_id = ${f.talent_id}))
      AND (${f.status} = 'all'
           OR (${f.status} = 'reserved' AND b.reservation_status = 'reserved')
           OR (${f.status} = 'completed' AND b.completed_at IS NOT NULL)
           OR (${f.status} = 'cancelled' AND b.reservation_status = 'cancelled'))
    ORDER BY b.session_starts_at, b.reference`;
  return rows.map((r: any) => {
    const cancelled = r.reservation_status === 'cancelled';
    return {
      id: r.id,
      reference: r.reference,
      customerId: r.customer_id,
      customer: r.customer,
      source: r.acquisition_source,
      packageName: r.package_name,
      method: r.method,
      status: r.reservation_status,
      completed: r.completed,
      dayId: r.day_id,
      dayConfirmed: r.day_confirmed,
      sessionStartsAt: new Date(r.session_starts_at),
      totalPence: r.total_pence,
      refundedPence: r.refunded_pence,
      paidPence: r.paid_pence,
      // A cancelled booking is worth what was kept after refunds
      valuePence: cancelled ? Math.max(0, r.paid_pence - r.refunded_pence) : r.total_pence - r.refunded_pence,
      deliveredAt: r.delivered_at ? new Date(r.delivered_at) : null,
      deliveryDays: r.delivery_days,
      everReserved: r.ever_reserved,
    };
  });
}

interface DayFact {
  id: string;
  date: string;
  title: string;
  status: string;
  sessions: number;
  booked: number;
}

/** Production days in the range (not drafts or cancelled), after the filters that apply to days */
async function dayFacts(f: ReportFilters): Promise<DayFact[]> {
  const rows = await sql`
    SELECT d.id, d.starts_at, d.title, d.status,
           (SELECT count(*)::int FROM creative_time_slots s WHERE s.day_id = d.id AND s.kind = 'session') AS sessions,
           (SELECT count(*)::int FROM creative_bookings b WHERE b.day_id = d.id AND b.reservation_status = 'reserved') AS booked
    FROM creative_production_days d
    WHERE d.status NOT IN ('draft', 'cancelled')
      AND d.starts_at >= (${f.from}::date)::timestamp AT TIME ZONE 'Europe/London'
      AND d.starts_at < ((${f.to}::date + 1)::timestamp AT TIME ZONE 'Europe/London')
      AND (${f.package_id}::uuid IS NULL OR ${f.package_id} = ANY(d.package_ids))
      AND (${f.method}::text IS NULL OR ${f.method} = ANY(d.methods))
      AND (${f.talent_id}::uuid IS NULL OR EXISTS (SELECT 1 FROM creative_production_roster r WHERE r.day_id = d.id AND r.talent_id = ${f.talent_id} AND r.status = 'active'))
      AND (${f.customer_id}::uuid IS NULL OR EXISTS (SELECT 1 FROM creative_bookings b WHERE b.day_id = d.id AND b.customer_id = ${f.customer_id} AND b.reserved_at IS NOT NULL))
    ORDER BY d.starts_at`;
  return rows.map((r: any) => ({ id: r.id, date: londonDay(new Date(r.starts_at)), title: r.title, status: r.status, sessions: r.sessions, booked: r.booked }));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const i of items) m.set(key(i), [...(m.get(key(i)) ?? []), i]);
  return m;
}
const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);

/** Revenue split into what has happened (actual) and what is still to come (forecast) */
function revenueTable(key: ReportKey, title: string, label: string, facts: BookingFact[], by: (b: BookingFact) => string, now: Date, sortByName = false): ReportTable {
  const rows: ReportRow[] = [...groupBy(facts, by)].map(([name, bs]) => {
    const actual = sum(bs.filter((b) => b.sessionStartsAt <= now).map((b) => b.valuePence));
    const forecast = sum(bs.filter((b) => b.sessionStartsAt > now).map((b) => b.valuePence));
    return { name, bookings: bs.filter((b) => b.status === 'reserved').length, actual, forecast, total: actual + forecast };
  });
  rows.sort((a, b) => (sortByName ? String(a.name).localeCompare(String(b.name)) : Number(b.total) - Number(a.total)));
  return {
    key,
    title,
    note: 'Actual: sessions that have taken place. Forecast: sessions still to come. Booking totals after discounts and refunds; a cancelled booking counts only what was kept.',
    columns: [
      { key: 'name', label, kind: 'text' },
      { key: 'bookings', label: 'Bookings', kind: 'int' },
      { key: 'actual', label: 'Actual', kind: 'pence' },
      { key: 'forecast', label: 'Forecast', kind: 'pence' },
      { key: 'total', label: 'Total', kind: 'pence' },
    ],
    rows,
    totals: {
      name: 'Total',
      bookings: sum(rows.map((r) => Number(r.bookings))),
      actual: sum(rows.map((r) => Number(r.actual))),
      forecast: sum(rows.map((r) => Number(r.forecast))),
      total: sum(rows.map((r) => Number(r.total))),
    },
  };
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

async function moneyGroup(f: ReportFilters, now: Date): Promise<ReportTable[]> {
  const [facts, days] = await Promise.all([bookingFacts(f), dayFacts(f)]);
  const ids = facts.map((b) => b.id);
  const items = ids.length
    ? await sql`SELECT i.booking_id, i.kind, i.name, i.quantity, i.total_pence FROM creative_booking_items i
                JOIN creative_bookings b ON b.id = i.booking_id
                WHERE i.booking_id = ANY(${ids}::uuid[]) AND i.kind IN ('addon', 'extra') AND b.reservation_status = 'reserved'`
    : [];
  const extras = [...groupBy(items as any[], (i) => `${i.kind}\u0000${i.name}`)].map(([k, is]) => {
    const [kind, name] = k.split('\u0000');
    return { name, kind: kind === 'addon' ? 'Add-on' : 'Extra payment', quantity: sum(is.map((i) => i.quantity)), revenue: sum(is.map((i) => i.total_pence)) };
  });
  extras.sort((a, b) => b.revenue - a.revenue);

  // Model pay and day margins come from the same figures as each day's Running the day section
  const [pays, finances, expenses] = await Promise.all([
    Promise.all(days.map((d) => listModelPay(d.id).then((lines) => lines.map((l) => ({ ...l, dayId: d.id }))))),
    Promise.all(days.map((d) => runningFinance(d.id))),
    days.length
      ? sql`SELECT e.category, e.stage, e.amount_pence, COALESCE(s.name, 'No supplier') AS supplier
            FROM creative_expenses e LEFT JOIN creative_suppliers s ON s.id = e.supplier_id
            WHERE e.day_id = ANY(${days.map((d) => d.id)}::uuid[])`
      : Promise.resolve([]),
  ]);
  const payLines = pays.flat().filter((l) => !f.talent_id || l.talentId === f.talent_id);
  const modelPay = [...groupBy(payLines, (l) => l.name)].map(([name, ls]) => {
    const pick = (l: (typeof ls)[number]) => l.confirmed ?? l.workedOut;
    return {
      name,
      days: ls.length,
      confirmed: ls.filter((l) => l.confirmed).length,
      gross: sum(ls.map((l) => pick(l).grossPence)),
      commission: sum(ls.map((l) => pick(l).commissionPence)),
      usage: sum(ls.map((l) => pick(l).usagePence)),
      net: sum(ls.map((l) => pick(l).netPence)),
    };
  });
  const supplierRows = [...groupBy(expenses as any[], (e) => `${e.supplier}\u0000${e.category}`)].map(([k, es]) => {
    const [supplier, category] = k.split('\u0000');
    const at = (stage: string) => sum(es.filter((e) => e.stage === stage).map((e) => e.amount_pence));
    return { supplier, category: EXPENSE_CATEGORIES[category as ExpenseCategory] ?? category, estimated: at('estimated'), committed: at('committed'), actual: at('actual') };
  });
  supplierRows.sort((a, b) => b.actual + b.committed - (a.actual + a.committed));
  const margins = days.map((d, i) => {
    const fin = finances[i];
    const actual = d.status === 'completed';
    const costs = actual ? fin.actual.totalPence : fin.committed.totalPence;
    const contribution = actual ? fin.actualContributionPence : fin.expectedContributionPence;
    return { date: d.date, title: d.title, basis: actual ? 'Actual' : 'Expected', revenue: fin.netRevenuePence, costs, contribution, margin: actual ? fin.actualMarginBp : fin.expectedMarginBp };
  });

  const paid = sum(facts.map((b) => b.paidPence));
  const refunded = sum(facts.map((b) => b.refundedPence));
  const reserved = facts.filter((b) => b.status === 'reserved');
  return [
    revenueTable('revenue_package', 'Revenue by package', 'Package', facts, (b) => b.packageName, now),
    revenueTable('revenue_method', 'Revenue by production method', 'Method', facts, (b) => METHOD_LABELS[b.method] ?? b.method, now),
    revenueTable('revenue_date', 'Revenue by production date', 'Production date', facts, (b) => londonDay(b.sessionStartsAt), now, true),
    {
      ...revenueTable('revenue_customer', 'Revenue by customer', 'Customer', facts, (b) => b.customer, now),
      note: `Average booking value ${fmt(average(sum(reserved.map((b) => b.valuePence)), reserved.length))}. Refunds: ${fmt(refunded)} of ${fmt(paid)} received (${pct(rateBp(refunded, paid))}), on ${facts.filter((b) => b.refundedPence > 0).length} of ${facts.length} bookings (${pct(rateBp(facts.filter((b) => b.refundedPence > 0).length, facts.length))}).`,
    },
    {
      key: 'revenue_extras',
      title: 'Revenue from additional services',
      note: 'Add-ons bought with bookings and extra payments paid since (extra edits, extended usage and others), before any booking discount.',
      columns: [
        { key: 'name', label: 'Service', kind: 'text' },
        { key: 'kind', label: 'Type', kind: 'text' },
        { key: 'quantity', label: 'Quantity', kind: 'int' },
        { key: 'revenue', label: 'Revenue', kind: 'pence' },
      ],
      rows: extras,
      totals: { name: 'Total', kind: '', quantity: sum(extras.map((e) => e.quantity)), revenue: sum(extras.map((e) => e.revenue)) },
    },
    {
      key: 'model_pay',
      title: 'Model compensation',
      note: 'Confirmed pay where it has been confirmed, otherwise what it works out at now.',
      columns: [
        { key: 'name', label: 'Model', kind: 'text' },
        { key: 'days', label: 'Days', kind: 'int' },
        { key: 'confirmed', label: 'Confirmed', kind: 'int' },
        { key: 'gross', label: 'Gross', kind: 'pence' },
        { key: 'commission', label: 'Commission', kind: 'pence' },
        { key: 'usage', label: 'Usage fees', kind: 'pence' },
        { key: 'net', label: 'Net pay', kind: 'pence' },
      ],
      rows: modelPay,
      totals: {
        name: 'Total',
        days: sum(modelPay.map((m) => m.days)),
        confirmed: sum(modelPay.map((m) => m.confirmed)),
        gross: sum(modelPay.map((m) => m.gross)),
        commission: sum(modelPay.map((m) => m.commission)),
        usage: sum(modelPay.map((m) => m.usage)),
        net: sum(modelPay.map((m) => m.net)),
      },
    },
    {
      key: 'supplier_expenses',
      title: 'Supplier expenses',
      note: 'Recorded expenses by stage. Committed costs include those already paid (actual).',
      columns: [
        { key: 'supplier', label: 'Supplier', kind: 'text' },
        { key: 'category', label: 'Category', kind: 'text' },
        { key: 'estimated', label: 'Estimated', kind: 'pence' },
        { key: 'committed', label: 'Committed', kind: 'pence' },
        { key: 'actual', label: 'Actual', kind: 'pence' },
      ],
      rows: supplierRows,
      totals: {
        supplier: 'Total',
        category: '',
        estimated: sum(supplierRows.map((r) => r.estimated)),
        committed: sum(supplierRows.map((r) => r.committed)),
        actual: sum(supplierRows.map((r) => r.actual)),
      },
    },
    {
      key: 'day_margins',
      title: 'Production contribution margins',
      note: 'Completed days use actual costs; other days use committed costs (expected).',
      columns: [
        { key: 'date', label: 'Date', kind: 'text' },
        { key: 'title', label: 'Production day', kind: 'text' },
        { key: 'basis', label: 'Basis', kind: 'text' },
        { key: 'revenue', label: 'Revenue', kind: 'pence' },
        { key: 'costs', label: 'Costs', kind: 'pence' },
        { key: 'contribution', label: 'Contribution', kind: 'pence' },
        { key: 'margin', label: 'Margin', kind: 'bp' },
      ],
      rows: margins,
      totals: (() => {
        const revenue = sum(margins.map((m) => m.revenue));
        const contribution = sum(margins.map((m) => m.contribution));
        return { date: 'Total', title: '', basis: '', revenue, costs: sum(margins.map((m) => m.costs)), contribution, margin: rateBp(contribution, revenue) };
      })(),
    },
  ];
}

async function bookingsGroup(f: ReportFilters, canSeeMoney: boolean): Promise<ReportTable[]> {
  const facts = await bookingFacts(f);
  // Conversion is about what started in the range: holds, enquiries and quotes created then
  const [holds, enquiries, quotes, accounts] = await Promise.all([
    sql`
      SELECT count(*)::int AS started, count(*) FILTER (WHERE b.reserved_at IS NOT NULL)::int AS reserved
      FROM creative_bookings b LEFT JOIN creative_package_versions pv ON pv.id = b.package_version_id
      WHERE b.quotation_id IS NULL
        AND b.created_at >= (${f.from}::date)::timestamp AT TIME ZONE 'Europe/London'
        AND b.created_at < ((${f.to}::date + 1)::timestamp AT TIME ZONE 'Europe/London')
        AND (${f.customer_id}::uuid IS NULL OR b.customer_id = ${f.customer_id})
        AND (${f.package_id}::uuid IS NULL OR pv.package_id = ${f.package_id})
        AND (${f.method}::text IS NULL OR b.method = ${f.method})`,
    sql`
      SELECT e.acquisition_source,
             EXISTS (SELECT 1 FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id
                     WHERE lower(c.email) = lower(e.email) AND b.reserved_at >= e.created_at) AS booked
      FROM creative_enquiries e
      WHERE e.status <> 'spam'
        AND e.created_at >= (${f.from}::date)::timestamp AT TIME ZONE 'Europe/London'
        AND e.created_at < ((${f.to}::date + 1)::timestamp AT TIME ZONE 'Europe/London')`,
    sql`
      SELECT count(DISTINCT q.id)::int AS sent, count(DISTINCT q.id) FILTER (WHERE q.status = 'accepted')::int AS accepted
      FROM creative_quotations q JOIN creative_quotation_versions v ON v.quotation_id = q.id
      WHERE v.sent_at >= (${f.from}::date)::timestamp AT TIME ZONE 'Europe/London'
        AND v.sent_at < ((${f.to}::date + 1)::timestamp AT TIME ZONE 'Europe/London')
        AND (${f.customer_id}::uuid IS NULL OR q.customer_id = ${f.customer_id})`,
    sql`
      SELECT acquisition_source, count(*)::int AS n FROM creative_customers
      WHERE created_at >= (${f.from}::date)::timestamp AT TIME ZONE 'Europe/London'
        AND created_at < ((${f.to}::date + 1)::timestamp AT TIME ZONE 'Europe/London')
      GROUP BY 1`,
  ]);
  const h = holds[0];
  const q = quotes[0];
  const kept = facts.filter((b) => b.status === 'reserved');
  const cancelled = facts.filter((b) => b.status === 'cancelled');
  const customers = groupBy(kept, (b) => b.customerId);
  const repeat = [...customers.values()].filter((bs) => bs[0].everReserved >= 2).length;
  const enquiriesBooked = (enquiries as any[]).filter((e) => e.booked).length;
  const refundedBookings = facts.filter((b) => b.refundedPence > 0).length;

  const summary: ReportRow[] = [
    { measure: 'Checkouts started that became bookings', count: h.reserved, outOf: h.started, rate: rateBp(h.reserved, h.started) },
    { measure: 'Enquiries followed by a booking', count: enquiriesBooked, outOf: enquiries.length, rate: rateBp(enquiriesBooked, enquiries.length) },
    { measure: 'Quotations accepted', count: q.accepted, outOf: q.sent, rate: rateBp(q.accepted, q.sent) },
    {
      measure: 'Reservations on confirmed days',
      count: kept.filter((b) => b.dayConfirmed).length,
      outOf: kept.length,
      rate: rateBp(kept.filter((b) => b.dayConfirmed).length, kept.length),
    },
    { measure: 'Reservations cancelled', count: cancelled.length, outOf: facts.length, rate: rateBp(cancelled.length, facts.length) },
    { measure: 'Customers who have booked before', count: repeat, outOf: customers.size, rate: rateBp(repeat, customers.size) },
    { measure: 'Bookings completed', count: facts.filter((b) => b.completed).length, outOf: kept.length, rate: rateBp(facts.filter((b) => b.completed).length, kept.length) },
    ...(canSeeMoney
      ? [
          { measure: 'Bookings with a refund', count: refundedBookings, outOf: facts.length, rate: rateBp(refundedBookings, facts.length) },
          { measure: 'Average booking value', count: kept.length, outOf: null, rate: null, amount: average(sum(kept.map((b) => b.valuePence)), kept.length) },
        ]
      : []),
  ];

  const sources = [...ACQUISITION_KEYS, null].map((s) => {
    const bs = facts.filter((b) => b.source === s);
    return {
      source: s ? ACQUISITION_LABELS[s] : 'Not answered',
      accounts: (accounts as any[]).find((a) => a.acquisition_source === s)?.n ?? 0,
      enquiries: (enquiries as any[]).filter((e) => e.acquisition_source === s).length,
      bookings: bs.filter((b) => b.status === 'reserved').length,
      ...(canSeeMoney ? { revenue: sum(bs.map((b) => b.valuePence)) } : {}),
    };
  });

  return [
    {
      key: 'booking_summary',
      title: 'Bookings at a glance',
      note: 'Checkouts, enquiries and quotations count when they started in the range; reservations, cancellations and completions by production date.',
      columns: [
        { key: 'measure', label: 'Measure', kind: 'text' },
        { key: 'count', label: 'Count', kind: 'int' },
        { key: 'outOf', label: 'Out of', kind: 'int' },
        { key: 'rate', label: 'Rate', kind: 'bp' },
        ...(canSeeMoney ? [{ key: 'amount', label: 'Amount', kind: 'pence' as const }] : []),
      ],
      rows: summary,
    },
    {
      key: 'sources',
      title: 'Where customers came from',
      note: 'From the optional "How did you hear about us?" question. New accounts and enquiries by when they were made; bookings by production date.',
      columns: [
        { key: 'source', label: 'Source', kind: 'text' },
        { key: 'accounts', label: 'New accounts', kind: 'int' },
        { key: 'enquiries', label: 'Enquiries', kind: 'int' },
        { key: 'bookings', label: 'Bookings', kind: 'int' },
        ...(canSeeMoney ? [{ key: 'revenue', label: 'Revenue', kind: 'pence' as const }] : []),
      ],
      rows: sources,
    },
  ];
}
const ACQUISITION_KEYS = Object.keys(ACQUISITION_LABELS) as AcquisitionSource[];

async function productionGroup(f: ReportFilters, now: Date): Promise<ReportTable[]> {
  const [days, facts] = await Promise.all([dayFacts(f), bookingFacts(f)]);
  const dayIds = days.map((d) => d.id);
  const use = dayIds.length
    ? await sql`
        SELECT t.id, t.name,
               count(DISTINCT r.day_id)::int AS days,
               (SELECT count(*)::int FROM creative_booking_models m JOIN creative_bookings b ON b.id = m.booking_id
                WHERE m.talent_id = t.id AND b.reservation_status = 'reserved' AND b.day_id = ANY(${dayIds}::uuid[])) AS sessions,
               (SELECT COALESCE(sum(EXTRACT(EPOCH FROM b.session_ends_at - b.session_starts_at) / 60), 0)::int FROM creative_booking_models m JOIN creative_bookings b ON b.id = m.booking_id
                WHERE m.talent_id = t.id AND b.reservation_status = 'reserved' AND b.day_id = ANY(${dayIds}::uuid[])) AS minutes
        FROM creative_production_roster r JOIN talents t ON t.id = r.talent_id
        WHERE r.day_id = ANY(${dayIds}::uuid[]) AND r.status = 'active'
          AND (${f.talent_id}::uuid IS NULL OR t.id = ${f.talent_id})
        GROUP BY t.id, t.name ORDER BY sessions DESC, t.name`
    : [];
  const offered = sum(days.map((d) => d.sessions));
  const booked = sum(days.map((d) => d.booked));
  const delivery = deliveryPerformance(
    facts
      .filter((b) => b.status === 'reserved' && b.sessionStartsAt <= now)
      .map((b) => ({ reference: b.reference, sessionStartsAt: b.sessionStartsAt, deliveredAt: b.deliveredAt, targetDays: b.deliveryDays })),
    now
  );
  const STATE: Record<string, string> = { on_time: 'On time', late: 'Late', overdue: 'Overdue', waiting: 'Within target', no_target: 'No target set' };
  return [
    {
      key: 'occupancy',
      title: 'Production occupancy',
      note: 'Sessions booked out of the customer sessions offered on each day (drafts and cancelled days left out).',
      columns: [
        { key: 'date', label: 'Date', kind: 'text' },
        { key: 'title', label: 'Production day', kind: 'text' },
        { key: 'status', label: 'Status', kind: 'text' },
        { key: 'sessions', label: 'Sessions offered', kind: 'int' },
        { key: 'booked', label: 'Booked', kind: 'int' },
        { key: 'occupancy', label: 'Occupancy', kind: 'bp' },
      ],
      rows: days.map((d) => ({ date: d.date, title: d.title, status: d.status, sessions: d.sessions, booked: d.booked, occupancy: rateBp(d.booked, d.sessions) })),
      totals: { date: 'Total', title: '', status: '', sessions: offered, booked, occupancy: rateBp(booked, offered) },
    },
    {
      key: 'model_use',
      title: 'Model utilisation',
      note: 'Days each model was on the roster, and the booked sessions they were in.',
      columns: [
        { key: 'name', label: 'Model', kind: 'text' },
        { key: 'days', label: 'Days on the roster', kind: 'int' },
        { key: 'sessions', label: 'Sessions booked', kind: 'int' },
        { key: 'hours', label: 'Hours booked', kind: 'text' },
      ],
      rows: (use as any[]).map((u) => ({ name: u.name, days: u.days, sessions: u.sessions, hours: (u.minutes / 60).toFixed(1) })),
    },
    {
      key: 'delivery',
      title: 'Content delivery performance',
      note: `Days from the production day to delivery, against the package's delivery time. ${delivery.delivered} delivered, average ${delivery.averageDays ?? '–'} days, ${pct(delivery.onTimeBp)} on time; ${delivery.late} late, ${delivery.overdue} overdue.`,
      columns: [
        { key: 'reference', label: 'Booking', kind: 'text' },
        { key: 'productionDay', label: 'Production day', kind: 'text' },
        { key: 'delivered', label: 'Delivered', kind: 'text' },
        { key: 'days', label: 'Days', kind: 'days' },
        { key: 'targetDays', label: 'Target (days)', kind: 'days' },
        { key: 'state', label: 'State', kind: 'text' },
      ],
      rows: delivery.rows.map((r) => ({ ...r, state: STATE[r.state] })),
    },
  ];
}

function fmt(pence: number | null): string {
  return pence === null ? '–' : new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(pence / 100);
}
function pct(bp: number | null): string {
  return bp === null ? '–' : `${(bp / 100).toFixed(1)}%`;
}

/** One group's tables, leaving out what the viewer may not see */
export async function getReportGroup(group: ReportGroup, f: ReportFilters, canSeeMoney: boolean, now = new Date()): Promise<ReportTable[]> {
  const tables = group === 'money' ? (canSeeMoney ? await moneyGroup(f, now) : []) : group === 'bookings' ? await bookingsGroup(f, canSeeMoney) : await productionGroup(f, now);
  return tables.filter((t) => canSeeReport(t.key, canSeeMoney));
}

export async function getReport(key: ReportKey, f: ReportFilters, canSeeMoney: boolean, now = new Date()): Promise<ReportTable | null> {
  const group = (Object.keys(REPORT_GROUPS) as ReportGroup[]).find((g) => (REPORT_GROUPS[g] as readonly string[]).includes(key))!;
  return (await getReportGroup(group, f, canSeeMoney, now)).find((t) => t.key === key) ?? null;
}

/** Choices for the filters */
export async function reportOptions() {
  const [customers, packages, models] = await Promise.all([
    sql`SELECT c.id, concat_ws(', ', c.name, NULLIF(c.brand, '')) AS name FROM creative_customers c
        WHERE EXISTS (SELECT 1 FROM creative_bookings b WHERE b.customer_id = c.id AND b.reserved_at IS NOT NULL) ORDER BY 2`,
    sql`SELECT p.id, v.name FROM creative_packages p JOIN creative_package_versions v ON v.id = p.current_version_id ORDER BY p.display_order, v.name`,
    sql`SELECT DISTINCT t.id, t.name FROM creative_production_roster r JOIN talents t ON t.id = r.talent_id ORDER BY t.name`,
  ]);
  return {
    customers: customers.map((c: any) => ({ id: c.id, name: c.name })),
    packages: packages.map((p: any) => ({ id: p.id, name: p.name })),
    models: models.map((m: any) => ({ id: m.id, name: m.name })),
  };
}
