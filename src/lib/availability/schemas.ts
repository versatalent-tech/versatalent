/**
 * Request bodies for the admin Talent Availability API. Dates and times are
 * London wall-clock values from the form ('YYYY-MM-DD', 'HH:MM'); the server
 * turns them into instants with src/lib/time/london.ts.
 */
import { z } from 'zod';
import { isDateString } from '@/lib/time/london';
import { AWAY_CATEGORIES, ADMIN_CATEGORIES, WORK_CATEGORIES } from './model';

const date = z.string().refine(isDateString, 'Choose a date');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time');
const minutes = (max: number) => z.number().int().min(0).max(max);
const text = (max: number) => z.string().trim().max(max).optional().nullable();

/** When: whole London days (inclusive), or start and end dates with times */
export const whenSchema = z.union([
  z.object({ all_day: z.literal(true), start_date: date, end_date: date }),
  z.object({ all_day: z.literal(false), start_date: date, start_time: time, end_date: date, end_time: time }),
]);

const BLOCK_CATEGORIES = [...AWAY_CATEGORIES, ...ADMIN_CATEGORIES] as const;
// Checkout holds and Creative sessions are made by the booking system, not by hand
const MANUAL_WORK_CATEGORIES = WORK_CATEGORIES.filter((c) => c !== 'hold' && c !== 'creative_session' && c !== 'creative_production');

export const createEntrySchema = z.object({
  talent_ids: z.array(z.string().uuid()).min(1, 'Choose at least one talent').max(100),
  category: z.enum([...BLOCK_CATEGORIES, ...MANUAL_WORK_CATEGORIES] as [string, ...string[]]),
  status: z.enum(['confirmed', 'provisional']).default('confirmed'),
  when: whenSchema,
  // Work only; left empty, each talent's own buffers (or the defaults) apply
  prep_minutes: minutes(480).optional().nullable(),
  travel_before_minutes: minutes(720).optional().nullable(),
  travel_after_minutes: minutes(720).optional().nullable(),
  title: text(200),
  location: text(300),
  internal_note: text(2000),
  private_reason: text(500),
  /** Only report what would clash; save nothing */
  dry_run: z.boolean().optional(),
});

export const updateEntrySchema = z.object({
  when: whenSchema.optional(),
  prep_minutes: minutes(480).optional(),
  travel_before_minutes: minutes(720).optional(),
  travel_after_minutes: minutes(720).optional(),
  status: z.enum(['provisional', 'confirmed', 'rejected', 'released', 'cancelled']).optional(),
  title: text(200),
  location: text(300),
  internal_note: text(2000),
  private_reason: text(500),
  dry_run: z.boolean().optional(),
});

export const resolveConflictSchema = z.object({
  status: z.enum(['resolved', 'dismissed']),
  resolution: z.string().trim().min(3, 'Say how it was resolved').max(2000),
});

export const talentSettingsSchema = z.object({
  prep_minutes: minutes(480).nullable(),
  travel_before_minutes: minutes(720).nullable(),
  travel_after_minutes: minutes(720).nullable(),
  suspended: z.boolean(),
  suspended_reason: text(500),
  /** Omitted = keep the current choice */
  request_approval: z.enum(['default', 'always', 'when_conflicting', 'never']).optional(),
});

export const createRuleSchema = z
  .object({
    talent_id: z.string().uuid(),
    category: z.enum(['unavailable', 'personal', 'admin_block']).default('unavailable'),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day').max(7),
    start_time: time.nullable(),
    end_time: time.nullable(),
    valid_from: date,
    valid_until: date.nullable(),
    internal_note: text(2000),
    private_reason: text(500),
  })
  .refine((r) => (r.start_time === null) === (r.end_time === null), 'Give both times, or neither for all day')
  .refine((r) => r.start_time === null || (r.end_time !== null && r.end_time > r.start_time), 'The end time must be after the start')
  .refine((r) => r.valid_until === null || r.valid_until >= r.valid_from, 'The end date must be after the start');

export const updateRuleSchema = z.object({
  status: z.enum(['active', 'rejected', 'ended']),
});

// ---------------------------------------------------------------------------
// Talent portal (their own schedule)
// ---------------------------------------------------------------------------

export const portalTimeOffSchema = z.object({
  category: z.enum(['holiday', 'personal', 'unavailable']).default('holiday'),
  when: whenSchema,
  note: text(500),
  /** Only report what it would affect and whether it needs approval */
  dry_run: z.boolean().optional(),
});

export const portalEntryActionSchema = z.object({
  action: z.enum(['cancel', 'accept', 'decline', 'cant_make_it']),
  note: text(500),
});

export const portalRuleSchema = z
  .object({
    category: z.enum(['unavailable', 'personal']).default('unavailable'),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day').max(7),
    start_time: time.nullable(),
    end_time: time.nullable(),
    valid_from: date,
    valid_until: date.nullable(),
    note: text(500),
    dry_run: z.boolean().optional(),
  })
  .refine((r) => (r.start_time === null) === (r.end_time === null), 'Give both times, or neither for all day')
  .refine((r) => r.start_time === null || (r.end_time !== null && r.end_time > r.start_time), 'The end time must be after the start')
  .refine((r) => r.valid_until === null || r.valid_until >= r.valid_from, 'The end date must be after the start');
