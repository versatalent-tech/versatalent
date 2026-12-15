import { NextRequest } from 'next/server';
import { portalScheduleContext, scheduleErrorResponse } from '@/lib/availability/route-helpers';
import { endPortalRule } from '@/lib/db/repositories/schedule-portal';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

// DELETE /api/portal/schedule/rules/[id] - stop (or withdraw) one of their own regular restrictions
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await portalScheduleContext();
  if ('response' in auth) return auth.response;
  const { id } = await params;
  if (!isValidUUID(id)) return ApiErrors.NotFound('Restriction');
  try {
    await endPortalRule(auth.talent, id);
    return successResponse(null, 'Stopped');
  } catch (error) {
    return scheduleErrorResponse(error);
  }
}
