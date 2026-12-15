import { NextRequest } from 'next/server';
import { portalScheduleContext, scheduleErrorResponse, whenToInterval } from '@/lib/availability/route-helpers';
import { portalTimeOffSchema } from '@/lib/availability/schemas';
import { addTimeOff, getPortalEntry, previewTimeOff } from '@/lib/db/repositories/schedule-portal';
import { parseBody } from '@/lib/crm/route-helpers';
import { announceNewConflicts, notifyTimeOffRequest } from '@/lib/notifications/schedule-notify';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

/**
 * POST /api/portal/schedule/time-off - a holiday, personal commitment or
 * unavailable time. Saved as confirmed, or as waiting for approval when the
 * talent's rule says so (by default: only when it overlaps booked work).
 * With dry_run, nothing is saved: the answer says how many bookings it
 * would affect and whether it would need approval.
 */
export async function POST(request: NextRequest) {
  const auth = await portalScheduleContext();
  if ('response' in auth) return auth.response;
  const body = await parseBody(request, portalTimeOffSchema);
  if ('response' in body) return body.response;

  let when;
  try {
    when = whenToInterval(body.data.when);
  } catch (error) {
    return scheduleErrorResponse(error);
  }
  if (when.end.getTime() <= Date.now()) return ApiErrors.BadRequest('Choose a time that has not passed');
  if (when.end.getTime() - when.start.getTime() > 366 * 86_400_000) return ApiErrors.BadRequest('Add up to a year at a time');

  try {
    if (body.data.dry_run) return successResponse(await previewTimeOff(auth.talent.talentId, when.start, when.end), 'Checked');
    const category = body.data.category as 'holiday' | 'personal' | 'unavailable';
    const result = await addTimeOff(auth.talent, { start: when.start, end: when.end, allDay: when.allDay, category, note: body.data.note ?? null });
    const span = { startsAt: when.start.toISOString(), endsAt: when.end.toISOString(), allDay: when.allDay };
    await Promise.all([notifyTimeOffRequest(auth.talent, span, category, result.status, result.affected), announceNewConflicts()]);
    return successResponse({ ...result, entry: await getPortalEntry(auth.talent, result.id) }, result.status === 'pending_approval' ? 'Sent for approval' : 'Saved', 201);
  } catch (error) {
    try {
      return scheduleErrorResponse(error);
    } catch {
      console.error('Portal time off error:', error);
      return ApiErrors.ServerError('Failed to save');
    }
  }
}
