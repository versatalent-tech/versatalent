import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { assignmentSchema } from '@/lib/creative/running';
import { saveAssignment, type AssignmentInput } from '@/lib/db/repositories/creative-running';

// POST /api/admin/creative/days/:id/crew - add a crew member
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Day');
  const body = await parseBody(request, assignmentSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse({ id: await saveAssignment(id, null, body.data as AssignmentInput, ctx.actor) }, 'Added', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
