import { NextRequest } from 'next/server';
import { z } from 'zod';
import { portalScheduleContext } from '@/lib/availability/route-helpers';
import {
  ExternalCalendarError,
  connectAttemptAllowed,
  connectExternalCalendar,
  disconnectExternalCalendar,
  getExternalCalendarStatus,
  refreshExternalCalendar,
} from '@/lib/availability/external-calendars';
import { logAudit } from '@/lib/db/repositories/audit-log';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/**
 * The talent's own calendar (6d): GET the status, POST { url } to connect
 * or replace it, POST { action: 'refresh' } to read it now, DELETE to
 * disconnect. The link is never sent back, only its host.
 */
async function context() {
  const auth = await portalScheduleContext();
  if ('response' in auth) return auth;
  if (!(await isFeatureEnabled('availability_external_calendars'))) {
    return { response: errorResponse('Linking your own calendar is not switched on yet', 404, undefined, 'FEATURE_OFF') };
  }
  return auth;
}

const bodySchema = z.union([
  z.object({ url: z.string().trim().min(1, 'Paste your calendar’s private iCal link').max(2000, 'That link is too long') }),
  z.object({ action: z.literal('refresh') }),
]);

function failure(error: unknown, what: string) {
  if (error instanceof ExternalCalendarError) {
    return errorResponse(error.message, error.code === 'TOO_SOON' ? 429 : error.code === 'NOT_CONNECTED' ? 404 : 400, undefined, error.code);
  }
  console.error(`Portal calendar ${what} error:`, error);
  return ApiErrors.ServerError(`Failed to ${what} your calendar`);
}

export async function GET() {
  const auth = await context();
  if ('response' in auth) return auth.response;
  try {
    return successResponse(await getExternalCalendarStatus(auth.talent.talentId));
  } catch (error) {
    return failure(error, 'load');
  }
}

export async function POST(request: NextRequest) {
  const auth = await context();
  if ('response' in auth) return auth.response;
  const body = await parseBody(request, bodySchema);
  if ('response' in body) return body.response;
  const { talentId, userId } = auth.talent;
  try {
    if ('action' in body.data) {
      return successResponse(await refreshExternalCalendar(talentId, { limit: true }), 'Read again');
    }
    if (!(await connectAttemptAllowed(talentId, userId))) {
      return errorResponse('Too many tries. Please wait an hour and try again.', 429, undefined, 'TOO_MANY_ATTEMPTS');
    }
    const status = await connectExternalCalendar(talentId, body.data.url, userId);
    await logAudit({ userId }, 'connect', 'external_calendar', talentId, { after: { host: status.host } });
    return successResponse(status, 'Calendar connected');
  } catch (error) {
    return failure(error, 'connect');
  }
}

export async function DELETE() {
  const auth = await context();
  if ('response' in auth) return auth.response;
  const { talentId, userId } = auth.talent;
  try {
    if (!(await disconnectExternalCalendar(talentId))) return ApiErrors.NotFound('Calendar');
    await logAudit({ userId }, 'disconnect', 'external_calendar', talentId);
    return successResponse(await getExternalCalendarStatus(talentId), 'Calendar disconnected');
  } catch (error) {
    return failure(error, 'disconnect');
  }
}
