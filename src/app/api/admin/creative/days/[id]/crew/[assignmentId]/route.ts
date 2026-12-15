import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { assignmentSchema } from '@/lib/creative/running';
import { saveAssignment, type AssignmentInput } from '@/lib/db/repositories/creative-running';

// PUT /api/admin/creative/days/:id/crew/:assignmentId - change, book or cancel
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string; assignmentId: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, assignmentId } = await params;
  if (!isUuid(id) || !isUuid(assignmentId)) return ApiErrors.NotFound('Crew member');
  const body = await parseBody(request, assignmentSchema);
  if ('response' in body) return body.response;
  try {
    await saveAssignment(id, assignmentId, body.data as AssignmentInput, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
