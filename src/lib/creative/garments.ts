/**
 * Garment tracking for remote productions (step 4b): the status of a
 * booking's items, declared totals against the cover limit, the issue rules,
 * and the request shapes. No database or framework imports.
 */
import { z } from 'zod';
import { sniffBriefFile } from './brief.ts';

export type GarmentStatus = 'not_registered' | 'awaiting_shipment' | 'in_transit' | 'received' | 'issue' | 'returning' | 'returned';

export const GARMENT_STATUS_LABELS: Record<GarmentStatus, string> = {
  not_registered: 'Not registered yet',
  awaiting_shipment: 'Waiting for you to send them',
  in_transit: 'On the way to us',
  received: 'Received',
  issue: 'Received, with an issue',
  returning: 'On the way back to you',
  returned: 'Returned',
};

export const CONDITION_LABELS: Record<string, string> = { good: 'Good', marks: 'Marks or wear', damaged: 'Damaged' };
export const ISSUE_KIND_LABELS: Record<string, string> = { damaged: 'Damaged', lost: 'Lost', missing: 'Missing', other: 'Other' };
export const OUTCOME_LABELS: Record<string, string> = {
  pending: 'To be decided',
  repair: 'Repair',
  replace: 'Replace',
  compensate: 'Compensate',
  no_action: 'No action needed',
};

export interface StatusInput {
  items: { quantity: number; receivedQuantity: number | null; condition: string | null; hasIssue: boolean }[];
  shipment: { sentAt: string | null; receivedAt: string | null; returnedAt: string | null; returnConfirmedAt: string | null } | null;
  openIssues: number;
}

/** Where the garments are; a shortfall or damage nobody has recorded an issue for counts as an issue */
export function garmentStatus(s: StatusInput): GarmentStatus {
  const sh = s.shipment;
  if (sh?.returnConfirmedAt) return 'returned';
  if (sh?.returnedAt) return 'returning';
  if (sh?.receivedAt) {
    const unexplained = s.items.some(
      (i) => !i.hasIssue && ((i.receivedQuantity ?? 0) < i.quantity || i.condition === 'damaged')
    );
    return s.openIssues > 0 || unexplained ? 'issue' : 'received';
  }
  if (sh?.sentAt) return 'in_transit';
  return s.items.length ? 'awaiting_shipment' : 'not_registered';
}

/** Declared value is per item, times the quantity sent */
export const declaredTotal = (items: { quantity: number; declaredValuePence: number }[]) =>
  items.reduce((sum, i) => sum + i.quantity * i.declaredValuePence, 0);

/** How much of the declared total is above the cover limit (0 if none) */
export const uncoveredPence = (total: number, capPence: number) => Math.max(0, total - capPence);

/** Garment photos: images only, judged by content */
export function sniffGarmentPhoto(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  const t = sniffBriefFile(bytes);
  return t === 'application/pdf' ? null : t;
}
export const MAX_GARMENT_PHOTOS = 40;
export const MAX_GARMENTS = 50;

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));

/** Like opt, but leaves an omitted field undefined (for partial updates) */
const keep = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => (v ? v : null))
    .optional();

export const garmentItemSchema = z.object({
  name: z.string().trim().min(1, 'Name the item').max(200),
  sku: opt(100),
  size: opt(60),
  colour: opt(60),
  quantity: z.number().int().min(1, 'At least 1').max(100),
  declared_value_pence: z.number().int().min(0).max(10_000_000),
  handling_notes: opt(1000),
});

export const garmentSentSchema = z.object({
  courier: opt(100),
  tracking: z.string().trim().min(3, 'Enter the tracking number').max(100),
  accept_terms: z.literal(true, { message: 'Please accept the garment terms' }),
});

export const garmentReceiveSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        received_quantity: z.number().int().min(0).max(100),
        condition: z.enum(['good', 'marks', 'damaged']),
        condition_notes: opt(1000),
        storage_location: opt(200),
      })
    )
    .min(1),
});

export const garmentStaffUpdateSchema = z.object({
  expected_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  used: z.array(z.object({ id: z.string().uuid(), used: z.boolean() })).optional(),
  return: z
    .object({ packaging: opt(300), courier: opt(100), tracking: z.string().trim().min(3, 'Enter the return tracking number').max(100) })
    .optional(),
  return_confirmed: z.literal(true).optional(),
});

export const issueCreateSchema = z.object({
  garment_id: z.string().uuid().nullable().optional(),
  kind: z.enum(['damaged', 'lost', 'missing', 'other']),
  description: z.string().trim().min(5, 'Say what happened').max(3000),
});

export const issueUpdateSchema = z.object({
  outcome: z.enum(['pending', 'repair', 'replace', 'compensate', 'no_action']).optional(),
  agreed_pence: z.number().int().min(0).max(10_000_000).nullable().optional(),
  over_value_reason: keep(1000),
  status: z.enum(['open', 'agreed', 'closed']).optional(),
  notes: keep(3000),
});

/** An issue can't be agreed or closed without an outcome, nor agreed above the declared value without a reason */
export function issueProblem(i: {
  status: string;
  outcome: string;
  agreedPence: number | null;
  declaredValuePence: number | null;
  overValueReason: string | null;
}): string | null {
  if (i.status !== 'open' && i.outcome === 'pending') return 'Choose an outcome before agreeing or closing the issue';
  if (i.outcome === 'compensate' && i.status !== 'open' && i.agreedPence === null) return 'Enter the amount agreed';
  if (i.agreedPence !== null && i.declaredValuePence !== null && i.agreedPence > i.declaredValuePence && !i.overValueReason) {
    return 'The amount is more than the declared value: give a reason';
  }
  return null;
}
