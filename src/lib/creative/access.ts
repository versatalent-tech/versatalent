/**
 * Creative team access (step 4e): what each role may see.
 *
 * Admins see everything. Managers run productions but don't see refunds,
 * margins, costings or model pay: the server leaves those out of what it
 * sends them (hiding buttons is never the only protection). Road managers
 * reach only the call sheets and garments of the days they're crew on.
 */
import { can } from '../auth/permissions.ts';

/** Can see money: costings, margins, refunds, model pay, internal costs */
export const seesMoney = (role: string | null | undefined) => can(role, 'creative.finance');

const DAY_MONEY = ['minRevenuePence', 'minMarginBp', 'depositBp', 'photographerRateId', 'videographerRateId', 'studioPence', 'equipmentPence', 'managementPence', 'shippingPence', 'otherPence', 'marginOverrideReason'] as const;

/** A production day without its prices, costs and margin settings */
export function dayForRole<T extends Record<string, unknown>>(day: T, role: string): T {
  if (seesMoney(role)) return day;
  const out: Record<string, unknown> = { ...day };
  for (const k of DAY_MONEY) if (k in out) out[k] = null;
  return out as T;
}

/** A day's detail without the costing, scenarios, break-even or takings */
export function dayDetailForRole<T extends { day: Record<string, unknown>; bookingSummary: Record<string, unknown>; confirmation: { met: boolean; missing: string[] } }>(
  detail: T,
  role: string
): T {
  if (seesMoney(role)) return detail;
  return {
    ...detail,
    day: dayForRole(detail.day, role),
    // Model pay rates are admin-only
    roster: (detail as unknown as { roster: Record<string, unknown>[] }).roster.map((m) => ({ ...m, hourlyPence: null, commissionBp: null, usagePence: null })),
    costing: null,
    scenarios: [],
    breakEven: [],
    studioCostSource: null,
    bookingSummary: { ...detail.bookingSummary, paidPence: null },
    // Money conditions are an admin's to check: say so without the figures
    confirmation: {
      met: detail.confirmation.met,
      missing: [...new Set(detail.confirmation.missing.map((m) => (/margin|revenue|£|cost/i.test(m) ? 'A cost check by an admin' : m)))],
    },
  };
}

/** Running the day: managers get the crew, substitutions and choices only */
export function runningForRole<T extends Record<string, unknown>>(running: T, role: string): T {
  if (seesMoney(role)) return running;
  return { ...running, expenses: [], modelPay: [], finance: null };
}

/** A booking without its refunds */
export function bookingForRole<T extends Record<string, unknown>>(booking: T, role: string): T {
  if (seesMoney(role)) return booking;
  const { refunds: _refunds, ...rest } = booking as T & { refunds?: unknown };
  return { ...rest, refundedPence: null, refundDuePence: null } as unknown as T;
}

/** A quote without its internal costs and margin */
export function quoteForRole<T extends { versions: Record<string, unknown>[] }>(quote: T, role: string): T {
  if (seesMoney(role)) return quote;
  return { ...quote, versions: quote.versions.map((v) => ({ ...v, internalCosts: [], margin: null })) };
}

/** The catalogue without commission, margins and model rates */
export function catalogueForRole<T extends { addons: Record<string, unknown>[]; models: { profile: Record<string, unknown> | null }[]; defaults: Record<string, unknown> }>(
  catalogue: T,
  role: string
): T {
  if (seesMoney(role)) return catalogue;
  const RATES = ['hourly_pence', 'half_day_pence', 'full_day_pence', 'overtime_hourly_pence', 'commission_bp', 'usage_pence'];
  return {
    ...catalogue,
    addons: catalogue.addons.map((a) => ({ ...a, warning: null })),
    models: catalogue.models.map((m) => ({ ...m, profile: m.profile && Object.fromEntries(Object.entries(m.profile).map(([k, v]) => [k, RATES.includes(k) ? null : v])) })),
    defaults: { ...catalogue.defaults, hourlyPence: null, commissionBp: null, usagePence: null, targetMarginBp: null, warningMarginBp: null },
  };
}

/** Day status changes a manager may make: confirming and completing, nothing that moves money */
export function canChangeDay(role: string, change: { status?: string; published?: boolean; overrideReason?: string | null }): boolean {
  if (can(role, 'creative.setup')) return true;
  return change.published === undefined && !change.overrideReason && (change.status === 'confirmed' || change.status === 'completed');
}
