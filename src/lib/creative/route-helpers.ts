import { requireTeamPermission, type TeamSession } from '@/lib/middleware/auth';
import { can, type Permission } from '@/lib/auth/permissions';
import { getTeamSession } from '@/lib/middleware/auth';
import { isCrewForBooking } from '@/lib/db/repositories/creative-running';
import { ApiErrors } from '@/lib/utils/api-response';
import type { AuditActor } from '@/lib/db/repositories/audit-log';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { CreativeError } from '@/lib/db/repositories/creative-catalogue';
import { BookingError } from '@/lib/db/repositories/creative-bookings';
import { LondonTimeError, londonLocalToInstant } from '@/lib/time/london';
import { errorResponse } from '@/lib/utils/api-response';
import { SlotPlanError } from './slots';
import { PortfolioError } from '@/lib/db/repositories/portfolio';

export interface CreativeContext {
  session: TeamSession;
  actor: AuditActor;
}

/**
 * A signed-in team member with the permission, while Creative admin is
 * switched on (feature flag creative_admin); or a response to return.
 * Permissions are checked on the server for every request.
 */
export async function creativeAdminContext(permission: Permission = 'creative.manage'): Promise<CreativeContext | { response: Response }> {
  const auth = await requireTeamPermission(permission);
  if ('response' in auth) return auth;
  if (!(await isFeatureEnabled('creative_admin'))) {
    return { response: errorResponse('VersaTalent Creative is not switched on yet', 404, undefined, 'FEATURE_OFF') };
  }
  return { session: auth.session, actor: { userId: auth.session.userId, name: auth.session.name } };
}

/**
 * Garments of one booking. Admins and managers may do anything; road
 * managers (creative.production) only on the days they're crew on, and only
 * to see and handle them (receiving, condition, photos, use, return):
 * adding or deleting items and damage reports with amounts stay with managers.
 */
export async function creativeGarmentContext(bookingId: string, action: 'view' | 'handle' | 'manage'): Promise<CreativeContext | { response: Response }> {
  const session = await getTeamSession();
  if (!session) return { response: ApiErrors.Unauthorized('Please sign in') };
  if (!(await isFeatureEnabled('creative_admin'))) {
    return { response: errorResponse('VersaTalent Creative is not switched on yet', 404, undefined, 'FEATURE_OFF') };
  }
  const ok =
    can(session.role, 'creative.manage') ||
    (action !== 'manage' && can(session.role, 'creative.production') && (await isCrewForBooking(session.userId, bookingId)));
  if (!ok) return { response: ApiErrors.Forbidden('You do not have access to this') };
  return { session, actor: { userId: session.userId, name: session.name } };
}

/** Turn Creative, slot-plan and date errors into responses; anything else is rethrown */
export function creativeErrorResponse(error: unknown): Response {
  if (error instanceof CreativeError) {
    const status =
      error.code === 'NOT_FOUND'
        ? 404
        : ['SCHEDULE_CONFLICT', 'TALENT_SUSPENDED', 'ALREADY_ON_DAY', 'SLUG_TAKEN', 'DAY_CLOSED', 'SLOTS_OVERLAP', 'SLOT_BOOKED', 'MODEL_UNAVAILABLE', 'SUBSTITUTION_CLOSED', 'QUOTE_LOCKED', 'QUOTE_CLOSED', 'QUOTE_HOLD_CONFLICT', 'TOTAL_BELOW_PAID', 'REQUEST_CLOSED', 'NOT_INVITABLE', 'PAY_ALREADY_PAID'].includes(error.code)
          ? 409
          : 400;
    return errorResponse(error.message, status, undefined, error.code);
  }
  if (error instanceof BookingError) return errorResponse(error.message, error.status, undefined, error.code);
  if (error instanceof PortfolioError) return errorResponse(error.message, error.code === 'NOT_FOUND' ? 404 : 400, undefined, error.code);
  if (error instanceof SlotPlanError) return errorResponse(error.message, 400, undefined, 'BAD_PLAN');
  if (error instanceof LondonTimeError) {
    return errorResponse(
      error.code === 'nonexistent_time' ? 'That time does not exist in London (the clocks go forward)' : error.message,
      400,
      undefined,
      'BAD_DATE'
    );
  }
  throw error;
}

/** A London date and start/end times to instants */
export function dayInterval(when: { date: string; start: string; end: string }): { start: Date; end: Date } {
  const start = londonLocalToInstant(when.date, when.start, { gap: 'forward' });
  const end = londonLocalToInstant(when.date, when.end, { gap: 'forward' });
  if (end <= start) throw new LondonTimeError('invalid_range', 'The day must end after it starts');
  return { start, end };
}

export const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Brand partnerships (6c): admins only (they involve money), and only while the switch is on */
export async function partnershipAdminContext(): Promise<CreativeContext | { response: Response }> {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx;
  if (!(await isFeatureEnabled('creative_partnerships'))) {
    return { response: errorResponse('Brand partnerships are not switched on', 404, undefined, 'FEATURE_OFF') };
  }
  return ctx;
}
