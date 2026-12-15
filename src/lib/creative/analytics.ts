/**
 * Reports and analytics (step 6a): filters, the reports each role may see,
 * and the pure calculations (rates, averages, delivery times, CSV).
 */
import { z } from 'zod';

export const ACQUISITION_SOURCES = ['instagram', 'tiktok', 'google', 'word_of_mouth', 'model', 'event', 'other'] as const;
export type AcquisitionSource = (typeof ACQUISITION_SOURCES)[number];
export const ACQUISITION_LABELS: Record<AcquisitionSource, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  google: 'Google search',
  word_of_mouth: 'Word of mouth',
  model: 'One of our models',
  event: 'An event',
  other: 'Somewhere else',
};
export const acquisitionSourceField = z
  .enum(ACQUISITION_SOURCES)
  .nullable()
  .optional()
  .transform((v) => v ?? null);

/** Report groups, as the tabs of the Reports page */
export const REPORT_GROUPS = {
  money: ['revenue_package', 'revenue_method', 'revenue_date', 'revenue_customer', 'revenue_extras', 'model_pay', 'supplier_expenses', 'day_margins'],
  bookings: ['booking_summary', 'sources'],
  production: ['occupancy', 'model_use', 'delivery'],
} as const;
export type ReportGroup = keyof typeof REPORT_GROUPS;
export type ReportKey = (typeof REPORT_GROUPS)[ReportGroup][number];
export const REPORT_KEYS = Object.values(REPORT_GROUPS).flat() as ReportKey[];

/** Money reports are for admins only (Phase 4 decision: managers don't see refunds, margins or model pay) */
export function canSeeReport(key: ReportKey, canSeeMoney: boolean): boolean {
  return canSeeMoney || !(REPORT_GROUPS.money as readonly string[]).includes(key);
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-01-31');
const optUuid = z
  .string()
  .uuid()
  .nullable()
  .optional()
  .transform((v) => v ?? null);

/** Six years: long enough to compare several years, short enough to keep each report quick */
export const MAX_RANGE_DAYS = 6 * 366;

export const REPORT_STATUSES = ['all', 'reserved', 'completed', 'cancelled'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const reportFiltersSchema = z
  .object({
    from: isoDate,
    to: isoDate,
    customer_id: optUuid,
    package_id: optUuid,
    talent_id: optUuid,
    method: z
      .enum(['in_person', 'remote'])
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    status: z.enum(REPORT_STATUSES).optional().default('all'),
  })
  .refine((f) => f.from <= f.to, { message: 'The range ends before it starts', path: ['to'] })
  .refine((f) => daysBetween(f.from, f.to) <= MAX_RANGE_DAYS, { message: 'Choose a range of up to six years', path: ['to'] });
export type ReportFilters = z.output<typeof reportFiltersSchema>;

/** Read the filters from a query string (empty values count as not set) */
export function filtersFromQuery(q: URLSearchParams) {
  const v = (k: string) => q.get(k) || undefined;
  return reportFiltersSchema.safeParse({
    from: v('from'),
    to: v('to'),
    customer_id: v('customer_id'),
    package_id: v('package_id'),
    talent_id: v('talent_id'),
    method: v('method'),
    status: v('status'),
  });
}

// ---------------------------------------------------------------------------
// Calculations
// ---------------------------------------------------------------------------

/** n out of d in basis points, or null when there's nothing to measure */
export function rateBp(n: number, d: number): number | null {
  return d > 0 ? Math.round((n * 10000) / d) : null;
}

export function average(total: number, count: number): number | null {
  return count > 0 ? Math.round(total / count) : null;
}

/** Whole days from one YYYY-MM-DD to another */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86_400_000);
}

export function londonDay(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
}

export interface DeliveryItem {
  reference: string;
  sessionStartsAt: Date;
  deliveredAt: Date | null;
  /** The package's delivery days; null when none was set */
  targetDays: number | null;
}

export interface DeliveryRow {
  reference: string;
  productionDay: string;
  delivered: string | null;
  days: number | null;
  targetDays: number | null;
  /** on_time, late, overdue (not delivered and past the target), waiting (not delivered, still within it), no_target */
  state: 'on_time' | 'late' | 'overdue' | 'waiting' | 'no_target';
}

/** Days from the production day to delivery, in London calendar days, against each package's target */
export function deliveryPerformance(items: DeliveryItem[], now: Date) {
  const rows: DeliveryRow[] = items.map((i) => {
    const productionDay = londonDay(i.sessionStartsAt);
    const delivered = i.deliveredAt ? londonDay(i.deliveredAt) : null;
    const days = delivered ? daysBetween(productionDay, delivered) : null;
    let state: DeliveryRow['state'];
    if (i.targetDays === null) state = 'no_target';
    else if (days !== null) state = days <= i.targetDays ? 'on_time' : 'late';
    else state = daysBetween(productionDay, londonDay(now)) > i.targetDays ? 'overdue' : 'waiting';
    return { reference: i.reference, productionDay, delivered, days, targetDays: i.targetDays, state };
  });
  const delivered = rows.filter((r) => r.days !== null);
  const judged = rows.filter((r) => r.state === 'on_time' || r.state === 'late');
  return {
    rows,
    delivered: delivered.length,
    averageDays: delivered.length ? Math.round((delivered.reduce((a, r) => a + (r.days ?? 0), 0) / delivered.length) * 10) / 10 : null,
    onTimeBp: rateBp(judged.filter((r) => r.state === 'on_time').length, judged.length),
    late: rows.filter((r) => r.state === 'late').length,
    overdue: rows.filter((r) => r.state === 'overdue').length,
  };
}

// ---------------------------------------------------------------------------
// Report tables and CSV
// ---------------------------------------------------------------------------

export type ColumnKind = 'text' | 'int' | 'pence' | 'bp' | 'days';
export interface ReportColumn {
  key: string;
  label: string;
  kind: ColumnKind;
}
export type ReportRow = Record<string, string | number | null>;
export interface ReportTable {
  key: ReportKey;
  title: string;
  /** What the figures mean, shown under the title */
  note?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: ReportRow;
}

/** A CSV cell that spreadsheets won't run as a formula */
function textCell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${text.replace(/"/g, '""')}"`;
}

/** One value as it goes in the CSV: money in pounds, rates as percentages, numbers unquoted */
export function csvValue(kind: ColumnKind, value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  if (kind === 'text' || typeof value === 'string') return textCell(String(value));
  if (kind === 'pence') return (value / 100).toFixed(2);
  if (kind === 'bp') return (value / 100).toFixed(1);
  return String(value);
}

export function toCsv(table: Pick<ReportTable, 'columns' | 'rows' | 'totals'>): string {
  const head = table.columns.map((c) => textCell(c.kind === 'pence' ? `${c.label} (£)` : c.kind === 'bp' ? `${c.label} (%)` : c.label));
  const lines = [head.join(',')];
  for (const r of [...table.rows, ...(table.totals ? [table.totals] : [])]) lines.push(table.columns.map((c) => csvValue(c.kind, r[c.key])).join(','));
  return lines.join('\r\n') + '\r\n';
}
