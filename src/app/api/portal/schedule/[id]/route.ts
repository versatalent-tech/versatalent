import { NextRequest } from 'next/server';
import { portalScheduleContext, scheduleErrorResponse } from '@/lib/availability/route-helpers';
import { portalEntryActionSchema } from '@/lib/availability/schemas';
import { cancelTimeOff, getPortalEntry, replyToProvisional, reportEmergency } from '@/lib/db/repositories/schedule-portal';
import { parseBody } from '@/lib/crm/route-helpers';
import { announceNewConflicts, notifyEmergency, notifyProvisionalReply } from '@/lib/notifications/schedule-notify';
import { checkCantMakeIt } from '@/lib/db/repositories/creative-running';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

/**
 * PATCH /api/portal/schedule/[id] - the talent acts on one of their entries:
 * - cancel: withdraw their own time off
 * - accept / decline: reply to provisional work
 * - cant_make_it: report they can't do booked work (saved at once, the team
 *   is told urgently)
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await portalScheduleContext();
  if ('response' in auth) return auth.response;
  const { id } = await params;
  if (!isValidUUID(id)) return ApiErrors.NotFound('Entry');
  const body = await parseBody(request, portalEntryActionSchema);
  if ('response' in body) return body.response;
  const note = body.data.note ?? null;

  try {
    switch (body.data.action) {
      case 'cancel':
        await cancelTimeOff(auth.talent, id);
        await announceNewConflicts();
        return successResponse(null, 'Withdrawn');
      case 'accept':
      case 'decline': {
        const response = body.data.action === 'accept' ? 'accepted' : 'declined';
        const entry = await replyToProvisional(auth.talent, id, response, note);
        await notifyProvisionalReply(auth.talent, entry, response);
        return successResponse(entry, response === 'accepted' ? 'Thanks, the team knows you are available' : 'Thanks, the team knows you are not available');
      }
      case 'cant_make_it': {
        const { result, work } = await reportEmergency(auth.talent, id, note);
        await Promise.all([
          notifyEmergency(auth.talent, work),
          announceNewConflicts(),
          // A Creative day with bookings: flag them for a replacement (never breaks the report)
          checkCantMakeIt().catch((e) => console.error('Creative substitution check failed:', e)),
        ]);
        return successResponse({ ...result, entry: await getPortalEntry(auth.talent, result.id) }, 'The team has been told', 201);
      }
    }
  } catch (error) {
    try {
      return scheduleErrorResponse(error);
    } catch {
      console.error('Portal schedule action error:', error);
      return ApiErrors.ServerError('Failed to save');
    }
  }
}
