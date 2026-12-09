import type { z } from 'zod';
import { can, type Permission } from '@/lib/auth/permissions';
import { requireTalent, type TalentSession } from '@/lib/auth/talent-auth';
import { bookingContext, type BookingContext } from '@/lib/bookings/route-helpers';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { ScheduleError } from '@/lib/db/repositories/schedule';
import { LondonTimeError, londonDayRange, londonLocalToInstant } from '@/lib/time/london';
import { errorResponse } from '@/lib/utils/api-response';
import type { whenSchema } from './schemas';

/**
 * A signed-in team member with the permission, while Talent Availability is
 * switched on (feature flag availability_central); or a response to return.
 * Their talent scope comes with it: managers only see their own talents.
 */
export async function availabilityContext(permission: Permission): Promise<BookingContext | { response: Response }> {
  const ctx = await bookingContext(permission);
  if ('response' in ctx) return ctx;
  if (!(await isFeatureEnabled('availability_central'))) {
    return { response: errorResponse('Talent Availability is not switched on yet', 404, undefined, 'FEATURE_OFF') };
  }
  return ctx;
}

/** Form dates and times (London) to an interval; throws LondonTimeError with a message for the form */
export function whenToInterval(when: z.infer<typeof whenSchema>): { start: Date; end: Date; allDay: boolean } {
  // `in` rather than all_day: the project's non-strict TypeScript doesn't narrow on the literal
  if (!('start_time' in when)) {
    const range = londonDayRange(when.start_date, when.end_date);
    return { ...range, allDay: true };
  }
  const start = londonLocalToInstant(when.start_date, when.start_time, { gap: 'forward' });
  const end = londonLocalToInstant(when.end_date, when.end_time, { gap: 'forward' });
  if (end.getTime() <= start.getTime()) throw new LondonTimeError('invalid_range', 'The end must be after the start');
  return { start, end, allDay: false };
}

/** Turn schedule and date errors into responses; anything else is rethrown */
export function scheduleErrorResponse(error: unknown): Response {
  if (error instanceof ScheduleError) {
    const status = error.code === 'NOT_FOUND' ? 404 : error.code === 'SCHEDULE_CONFLICT' || error.code === 'TALENT_SUSPENDED' ? 409 : 400;
    return errorResponse(error.message, status, undefined, error.code);
  }
  if (error instanceof LondonTimeError) {
    return errorResponse(error.code === 'nonexistent_time' ? 'That time does not exist in London (the clocks go forward)' : error.message, 400, undefined, 'BAD_DATE');
  }
  throw error;
}

/** ?from=&to= as instants, at most ~13 months apart */
export function readWindow(params: URLSearchParams): { from: string; to: string } | null {
  const from = new Date(params.get('from') ?? '');
  const to = new Date(params.get('to') ?? '');
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return null;
  if (to.getTime() - from.getTime() > 400 * 24 * 60 * 60 * 1000) return null;
  return { from: from.toISOString(), to: to.toISOString() };
}

export function readTalentIds(params: URLSearchParams): string[] | null {
  const raw = params.get('talents');
  if (!raw) return null;
  const ids = raw.split(',').filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  return ids.length > 0 ? ids.slice(0, 200) : null;
}

const PRIVATE_KEYS = new Set(['privateReason', 'private_reason', 'suspendedReason', 'suspended_reason']);

/**
 * Private reasons (why someone is away, why a talent is suspended) are for
 * admins only. For anyone else they come back as null, at any depth,
 * entry history included.
 */
export function redactPrivate<T>(ctx: BookingContext, value: T): T {
  if (can(ctx.session.role, 'availability.manage')) return value;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, PRIVATE_KEYS.has(k) ? null : walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}

/**
 * A signed-in talent, while both Talent Availability and its portal part are
 * switched on; or a response to return. With either off, the portal keeps
 * the old "Days off" page.
 */
export async function portalScheduleContext(): Promise<{ talent: TalentSession } | { response: Response }> {
  const auth = await requireTalent();
  if ('response' in auth) return auth;
  const [central, portal] = await Promise.all([isFeatureEnabled('availability_central'), isFeatureEnabled('availability_portal')]);
  if (!central || !portal) {
    return { response: errorResponse('Your schedule is not switched on yet', 404, undefined, 'FEATURE_OFF') };
  }
  return auth;
}
