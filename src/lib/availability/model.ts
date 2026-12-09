/**
 * Central talent schedule: the rules for reading it (migration 049).
 *
 * The database is authoritative for *reserving* time: schedule_reserve()
 * locks the talent and refuses clashes. This module answers *reading*
 * questions for many talents at once — who is free for this slot, what
 * colour is each day on the roster — from entries and rules already
 * loaded, using the same definitions as the SQL:
 *
 * - blocking = confirmed, provisional, pending approval, or a hold that
 *   hasn't expired (unconfirmed availability is never treated as free)
 * - an entry blocks from (start − preparation − travel before) to
 *   (end + travel after), half-open
 * - recurring rules block their London weekday and times
 *
 * Pure: imports only other pure modules, so the unit tests run it directly.
 */
import { addDays, londonDayRange, londonLocalToInstant, londonParts } from '../time/london.ts';
import { type Interval, makeInterval, overlaps, withBuffers, type Buffers } from '../time/intervals.ts';

export const WORK_CATEGORIES = [
  'creative_production',
  'creative_session',
  'external_booking',
  'event',
  'fashion_show',
  'rehearsal_fitting',
  'travel',
  'hold',
] as const;
export const AWAY_CATEGORIES = ['holiday', 'personal', 'unavailable'] as const;
export const ADMIN_CATEGORIES = ['admin_block'] as const;
export const CATEGORIES = [...WORK_CATEGORIES, ...AWAY_CATEGORIES, ...ADMIN_CATEGORIES] as const;
export type ScheduleCategory = (typeof CATEGORIES)[number];

export const STATUSES = ['provisional', 'confirmed', 'hold', 'pending_approval', 'rejected', 'released', 'cancelled'] as const;
export type ScheduleStatus = (typeof STATUSES)[number];

export const CATEGORY_LABELS: Record<ScheduleCategory, string> = {
  creative_production: 'Creative production',
  creative_session: 'Creative session',
  external_booking: 'Booking',
  event: 'Event',
  fashion_show: 'Fashion show',
  rehearsal_fitting: 'Rehearsal or fitting',
  travel: 'Travel',
  hold: 'Checkout hold',
  holiday: 'Holiday',
  personal: 'Personal commitment',
  unavailable: 'Unavailable',
  admin_block: 'Unavailable (admin)',
};

export const STATUS_LABELS: Record<ScheduleStatus, string> = {
  provisional: 'Provisional',
  confirmed: 'Confirmed',
  hold: 'Hold',
  pending_approval: 'Awaiting approval',
  rejected: 'Rejected',
  released: 'Released',
  cancelled: 'Cancelled',
};

export function isWork(category: ScheduleCategory): boolean {
  return (WORK_CATEGORIES as readonly string[]).includes(category);
}

/** The fields the reading rules need */
export interface ScheduleEntryLike {
  id: string;
  talentId: string;
  start: Date;
  end: Date;
  category: ScheduleCategory;
  status: ScheduleStatus;
  holdExpiresAt: Date | null;
  prepMinutes: number;
  travelBeforeMinutes: number;
  travelAfterMinutes: number;
  parentEntryId: string | null;
}

export interface ScheduleRuleLike {
  id: string;
  talentId: string;
  weekdays: number[]; // 0 = Sunday
  startTime: string | null; // 'HH:MM' London; null = all day
  endTime: string | null;
  validFrom: string; // YYYY-MM-DD
  validUntil: string | null;
  status: 'active' | 'pending_approval' | 'rejected' | 'ended';
  category: 'unavailable' | 'personal' | 'admin_block';
}

export function isBlocking(entry: Pick<ScheduleEntryLike, 'status' | 'holdExpiresAt'>, now: Date): boolean {
  if (entry.status === 'hold') return entry.holdExpiresAt !== null && entry.holdExpiresAt.getTime() > now.getTime();
  return entry.status === 'confirmed' || entry.status === 'provisional' || entry.status === 'pending_approval';
}

export function blockedInterval(entry: ScheduleEntryLike): Interval {
  return withBuffers(makeInterval(entry.start, entry.end), {
    prepMinutes: entry.prepMinutes,
    travelBeforeMinutes: entry.travelBeforeMinutes,
    travelAfterMinutes: entry.travelAfterMinutes,
  });
}

/** The times a rule blocks within a window */
export function expandRule(rule: ScheduleRuleLike, window: Interval): Interval[] {
  if (rule.status !== 'active' && rule.status !== 'pending_approval') return [];
  const out: Interval[] = [];
  // From the London day before the window (an evening rule can spill over) to the last day in it
  let date = addDays(londonParts(window.start).date, -1);
  const lastDate = londonParts(new Date(window.end.getTime() - 1)).date;
  while (date <= lastDate) {
    const inRange = date >= rule.validFrom && (rule.validUntil === null || date <= rule.validUntil);
    const weekday = londonParts(londonLocalToInstant(date, '12:00')).weekday;
    if (inRange && rule.weekdays.includes(weekday)) {
      const interval =
        rule.startTime && rule.endTime
          ? makeInterval(
              londonLocalToInstant(date, rule.startTime, { gap: 'forward' }),
              londonLocalToInstant(date, rule.endTime, { gap: 'forward' })
            )
          : londonDayRange(date, date);
      if (overlaps(interval, window)) out.push(interval);
    }
    date = addDays(date, 1);
  }
  return out;
}

export interface AvailabilityRequest {
  /** When the talent must attend */
  attendance: Interval;
  /** Preparation and travel the request needs around the attendance */
  buffers: Buffers;
  /**
   * The talent's production-day entry this request sits inside (a Creative
   * session). The day itself isn't a clash; other sessions in it are, by
   * their attendance times.
   */
  parentEntryId?: string | null;
}

export type Unavailability =
  | { kind: 'entry'; entryId: string; category: ScheduleCategory }
  | { kind: 'rule'; ruleId: string }
  | { kind: 'suspended' }
  | { kind: 'not_in_production' };

export interface TalentAvailability {
  talentId: string;
  available: boolean;
  /** Internal reasons, for the team only. Never send these to customers. */
  reasons: Unavailability[];
}

export interface TalentScheduleData {
  talentId: string;
  suspended: boolean;
  entries: ScheduleEntryLike[];
  rules: ScheduleRuleLike[];
}

/** Is this talent free for the request? Mirrors schedule_reserve() in the database. */
export function checkAvailability(data: TalentScheduleData, request: AvailabilityRequest, now: Date): TalentAvailability {
  const reasons: Unavailability[] = [];
  if (data.suspended) reasons.push({ kind: 'suspended' });

  const parentId = request.parentEntryId ?? null;
  if (parentId) {
    const parent = data.entries.find((e) => e.id === parentId);
    const inside =
      parent &&
      parent.talentId === data.talentId &&
      parent.parentEntryId === null &&
      isBlocking(parent, now) &&
      request.attendance.start.getTime() >= parent.start.getTime() &&
      request.attendance.end.getTime() <= parent.end.getTime();
    if (!inside) reasons.push({ kind: 'not_in_production' });
    for (const entry of data.entries) {
      if (entry.parentEntryId === parentId && isBlocking(entry, now) && overlaps(makeInterval(entry.start, entry.end), request.attendance)) {
        reasons.push({ kind: 'entry', entryId: entry.id, category: entry.category });
      }
    }
  } else {
    const needed = withBuffers(request.attendance, request.buffers);
    for (const entry of data.entries) {
      if (entry.talentId === data.talentId && isBlocking(entry, now) && overlaps(blockedInterval(entry), needed)) {
        reasons.push({ kind: 'entry', entryId: entry.id, category: entry.category });
      }
    }
    for (const rule of data.rules) {
      if (expandRule(rule, needed).length > 0) reasons.push({ kind: 'rule', ruleId: rule.id });
    }
  }
  return { talentId: data.talentId, available: reasons.length === 0, reasons };
}

/** What a customer may see: available or not, nothing about why */
export function toPublicAvailability(result: TalentAvailability): { talentId: string; status: 'available' | 'unavailable' } {
  return { talentId: result.talentId, status: result.available ? 'available' : 'unavailable' };
}

// ---------------------------------------------------------------------------
// Roster colours (admin calendar)
// ---------------------------------------------------------------------------

/**
 * One cell of the roster: green available, red confirmed work, gold
 * provisional (incl. holds and requests awaiting approval), blue holiday or
 * personal time, grey admin block or suspended. Always shown with its label,
 * never colour alone.
 */
export type DayState = 'available' | 'booked' | 'provisional' | 'away' | 'admin';

export const DAY_STATE_LABELS: Record<DayState, string> = {
  available: 'Available',
  booked: 'Booked',
  provisional: 'Provisional',
  away: 'Holiday / away',
  admin: 'Unavailable (admin)',
};

const PRIORITY: DayState[] = ['booked', 'provisional', 'away', 'admin', 'available'];

/** The state of a talent over a period (e.g. a London day): the most significant thing in it */
export function periodState(data: TalentScheduleData, period: Interval, now: Date): { state: DayState; entryIds: string[] } {
  const states = new Set<DayState>();
  const entryIds: string[] = [];
  if (data.suspended) states.add('admin');
  for (const entry of data.entries) {
    if (entry.parentEntryId !== null || !isBlocking(entry, now)) continue;
    if (!overlaps(makeInterval(entry.start, entry.end), period)) continue;
    entryIds.push(entry.id);
    if (isWork(entry.category)) {
      states.add(entry.status === 'confirmed' ? 'booked' : 'provisional');
    } else if (entry.category === 'admin_block') {
      states.add('admin');
    } else {
      states.add(entry.status === 'pending_approval' ? 'provisional' : 'away');
    }
  }
  for (const rule of data.rules) {
    if (expandRule(rule, period).length > 0) states.add(rule.category === 'admin_block' ? 'admin' : 'away');
  }
  return { state: PRIORITY.find((s) => states.has(s)) ?? 'available', entryIds };
}
