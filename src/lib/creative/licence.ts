/**
 * Licences, completion and how long files are kept (step 5d).
 * No database or framework imports.
 */
import { z } from 'zod';

export const LICENSOR = 'VersaTalent Management Ltd';
export const DEFAULT_EXCLUSIONS =
  'Paid advertising, extended usage beyond the period above, third-party distribution, print, exclusivity and AI-generated alterations are not covered unless added to this licence in writing.';
export const QUOTED_COVERAGE = 'As agreed in your quotation.';
/** Customers are warned this long before their files are removed */
export const RETENTION_WARNING_DAYS = 30;

export const USAGE_KINDS = ['paid_ads', 'longer_period', 'print', 'third_party', 'exclusivity', 'ai_alterations'] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];
export const USAGE_LABELS: Record<UsageKind, string> = {
  paid_ads: 'Paid advertising',
  longer_period: 'A longer period',
  print: 'Print',
  third_party: 'Third-party distribution',
  exclusivity: 'Exclusivity',
  ai_alterations: 'AI-generated alterations',
};

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date');

export const licenceEditSchema = z
  .object({
    coverage: z.string().trim().min(3, 'Say what’s covered').max(2000).optional(),
    ends_on: day.optional(),
    keep_until: day.optional(),
  })
  .refine((v) => v.coverage !== undefined || v.ends_on !== undefined || v.keep_until !== undefined, 'Nothing to change');

export const usageRequestSchema = z.object({
  kinds: z.array(z.enum(USAGE_KINDS)).min(1, 'Choose what you need').max(USAGE_KINDS.length),
  details: z.string().trim().min(3, 'Tell us where and for how long').max(2000),
});

const grant = {
  grant_text: z.string().trim().min(3, 'Say what’s granted').max(2000),
  grant_ends_on: day.nullable().optional(),
};
export const usageDecisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('quote'), price_pence: z.number().int().min(100, 'At least £1').max(10_000_000), ...grant }),
  z.object({ action: z.literal('grant'), ...grant }),
  z.object({ action: z.literal('decline'), staff_note: z.string().trim().min(3, 'Say why').max(2000) }),
]);

/** The calendar date in London, as YYYY-MM-DD */
export function londonDate(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
}

/** A date plus whole months; the 31st becomes the month's last day when it's shorter */
export function addMonths(isoDay: string, months: number): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Is everything done: delivered, paid in full, nothing more asked for, garments back */
export function isComplete(b: {
  delivered: boolean;
  paymentStatus: string;
  openPaymentRequests: number;
  remote: boolean;
  garmentsReturnConfirmed: boolean;
}): boolean {
  return (
    b.delivered &&
    (b.paymentStatus === 'paid' || b.paymentStatus === 'partially_refunded') &&
    b.openPaymentRequests === 0 &&
    (!b.remote || b.garmentsReturnConfirmed)
  );
}

/** Should the customer be told their files are going (within the warning days, not yet removed) */
export function retentionWarning(keepUntil: string | null, removed: boolean, now = new Date()): boolean {
  if (!keepUntil || removed) return false;
  const left = new Date(keepUntil).getTime() - now.getTime();
  return left > 0 && left <= RETENTION_WARNING_DAYS * 86_400_000;
}
