/**
 * Running a production day (step 4c): crew roles, expense categories,
 * cost totals by stage, model pay for the day, and who must approve a
 * model substitution. No database or framework imports.
 */
import { z } from 'zod';
import { modelPay, type ModelPay, type UsagePolicy } from './finance.ts';

export const CREW_ROLES = {
  photographer: 'Photographer',
  videographer: 'Videographer',
  editor: 'Editor',
  stylist: 'Stylist',
  hair_makeup: 'Hair and make-up',
  runner: 'Runner',
  production_manager: 'Production manager',
  other: 'Other',
} as const;
export type CrewRole = keyof typeof CREW_ROLES;

/** Accounts that can be picked as crew: the team, never VIP members, talents or customers */
export const CREW_ACCOUNT_ROLES = ['admin', 'manager', 'road_manager', 'staff'] as const;

export const EXPENSE_CATEGORIES = {
  studio: 'Studio',
  photography: 'Photography',
  videography: 'Videography',
  hair_makeup: 'Hair and make-up',
  styling: 'Styling',
  equipment: 'Equipment',
  production_management: 'Production management',
  shipping: 'Shipping',
  travel: 'Travel',
  catering: 'Catering',
  props: 'Props',
  payment_fees: 'Payment fees',
  other: 'Other',
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;

/** Which expense category a crew role's fee falls under */
export const ROLE_CATEGORY: Record<CrewRole, ExpenseCategory> = {
  photographer: 'photography',
  videographer: 'videography',
  editor: 'photography',
  stylist: 'styling',
  hair_makeup: 'hair_makeup',
  runner: 'production_management',
  production_manager: 'production_management',
  other: 'other',
};

export type Stage = 'estimated' | 'committed' | 'actual';

export interface RosterPay {
  hourlyPence: number;
  commissionBp: number;
  usagePolicy: UsagePolicy;
  usagePence: number;
  directEngagement: boolean;
  /** Paid minutes; null means the whole day */
  paidMinutes: number | null;
  /** The confirmed net pay, if confirmed */
  confirmedNetPence: number | null;
}

/** A model's pay for the day from their roster terms (usage per paid booking, or the agreed amount when negotiated) */
export function dayModelPay(m: RosterPay, dayMinutes: number, customers: number): ModelPay {
  return modelPay(
    {
      hourlyPence: m.hourlyPence,
      paidMinutes: m.paidMinutes ?? dayMinutes,
      commissionBp: m.commissionBp,
      directEngagement: m.directEngagement,
      usagePolicy: m.usagePolicy,
      usagePerCustomerPence: m.usagePolicy === 'negotiated' ? 0 : m.usagePence,
      negotiatedUsagePence: m.usagePolicy === 'negotiated' ? m.usagePence : 0,
    },
    customers
  );
}

export interface StageTotals {
  /** Non-model lines at this stage or later */
  linesPence: number;
  modelPence: number;
  totalPence: number;
}

/**
 * Committed: committed and actual lines, plus each model's pay (confirmed,
 * otherwise worked out). Actual: actual lines plus confirmed model pay only.
 */
export function stageTotals(
  lines: { stage: Stage; amountPence: number }[],
  models: { confirmedNetPence: number | null; workedOutNetPence: number }[]
): { committed: StageTotals; actual: StageTotals } {
  const sum = (stages: Stage[]) => lines.filter((l) => stages.includes(l.stage)).reduce((a, l) => a + l.amountPence, 0);
  const committedLines = sum(['committed', 'actual']);
  const actualLines = sum(['actual']);
  const committedModels = models.reduce((a, m) => a + (m.confirmedNetPence ?? m.workedOutNetPence), 0);
  const actualModels = models.reduce((a, m) => a + (m.confirmedNetPence ?? 0), 0);
  return {
    committed: { linesPence: committedLines, modelPence: committedModels, totalPence: committedLines + committedModels },
    actual: { linesPence: actualLines, modelPence: actualModels, totalPence: actualLines + actualModels },
  };
}

/** Margin in basis points, or null with no revenue */
export const marginOf = (contributionPence: number, revenuePence: number) =>
  revenuePence > 0 ? Math.round((contributionPence * 10000) / revenuePence) : null;

/**
 * Whose approval a model swap needs: a model the customer chose by name
 * needs their yes; a fixed cast is the team's, so it's swapped straight
 * away; casting by preference isn't tied to a model.
 */
export function swapNeedsConsent(casting: string): boolean {
  return casting === 'chosen';
}

// ---------------------------------------------------------------------------
// Request shapes
// ---------------------------------------------------------------------------

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
const time = z.string().regex(/^\d{2}:\d{2}$/, 'Choose a time');

export const assignmentSchema = z.object({
  supplier_id: z.string().uuid().nullable().optional(),
  user_id: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Who is it?').max(200),
  role: z.enum(Object.keys(CREW_ROLES) as [CrewRole, ...CrewRole[]]),
  start_date: date,
  start_time: time,
  end_date: date,
  end_time: time,
  fee_pence: z.number().int().min(0).max(10_000_000),
  status: z.enum(['proposed', 'booked', 'cancelled']),
  phone: opt(40),
  share_phone: z.boolean().default(false),
  notes: opt(1000),
});

export const expenseSchema = z.object({
  supplier_id: z.string().uuid().nullable().optional(),
  category: z.enum(Object.keys(EXPENSE_CATEGORIES) as [ExpenseCategory, ...ExpenseCategory[]]),
  description: z.string().trim().min(1, 'Describe the cost').max(300),
  amount_pence: z.number().int().min(0).max(10_000_000),
  stage: z.enum(['estimated', 'committed', 'actual']),
});

export const modelPaySchema = z.object({
  roster_id: z.string().uuid(),
  confirm: z.boolean(),
});

export const substitutionCreateSchema = z.object({
  roster_id: z.string().uuid(),
  note: opt(1000),
});

export const substitutionResolveSchema = z.object({
  replacement_talent_id: z.string().uuid(),
  reply_by_date: date.optional(),
  reply_by_time: time.optional(),
});

export const substitutionCloseSchema = z.object({
  booking_id: z.string().uuid().optional(),
  resolution: z.string().trim().min(3, 'Say what was agreed').max(1000),
});
