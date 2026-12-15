import { NextRequest } from 'next/server';
import { availabilityContext } from '@/lib/availability/route-helpers';
import {
  ExternalCalendarError,
  disconnectExternalCalendar,
  getExternalCalendarStatus,
  refreshExternalCalendar,
} from '@/lib/availability/external-calendars';
import { logAudit } from '@/lib/db/repositories/audit-log';
import { canSeeTalent } from '@/lib/db/repositories/bookings';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';

/**
 * A talent's own calendar, for the team (6d): GET whether one is connected
 * and how its reads are going (never the link), POST to read it now, DELETE
 * (admins) to disconnect it. Only the talent can connect one.
 */
async function load(id: string, permission: 'availability.view' | 'availability.edit' | 'availability.manage') {
  const ctx = await availabilityContext(permission);
  if ('response' in ctx) return ctx;
  if (!(await isFeatureEnabled('availability_external_calendars'))) {
    return { response: errorResponse('Talents’ own calendars are not switched on yet', 404, undefined, 'FEATURE_OFF') };
  }
  if (!isValidUUID(id) || !canSeeTalent(ctx.scope, id)) return { response: ApiErrors.NotFound('Talent') };
  return ctx;
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await load(id, 'availability.view');
  if ('response' in ctx) return ctx.response;
  try {
    return successResponse(await getExternalCalendarStatus(id));
  } catch (error) {
    console.error('Error loading a talent calendar:', error);
    return ApiErrors.ServerError('Failed to load');
  }
}

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await load(id, 'availability.edit');
  if ('response' in ctx) return ctx.response;
  try {
    return successResponse(await refreshExternalCalendar(id, { limit: false }), 'Read again');
  } catch (error) {
    if (error instanceof ExternalCalendarError) return errorResponse(error.message, 404, undefined, error.code);
    console.error('Error reading a talent calendar:', error);
    return ApiErrors.ServerError('Failed to read the calendar');
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await load(id, 'availability.manage');
  if ('response' in ctx) return ctx.response;
  try {
    if (!(await disconnectExternalCalendar(id))) return ApiErrors.NotFound('Calendar');
    await logAudit({ userId: ctx.actor.userId ?? undefined, name: ctx.actor.name ?? undefined }, 'disconnect', 'external_calendar', id);
    return successResponse(await getExternalCalendarStatus(id), 'Calendar disconnected');
  } catch (error) {
    console.error('Error disconnecting a talent calendar:', error);
    return ApiErrors.ServerError('Failed to disconnect');
  }
}
