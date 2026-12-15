import { NextRequest } from 'next/server';
import { creativeGarmentContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { createGarmentIssue, getAdminGarments } from '@/lib/db/repositories/creative-garments';
import { issueCreateSchema } from '@/lib/creative/garments';

// POST { garment_id?, kind, description } - open a damage, loss or missing-item issue
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const ctx = await creativeGarmentContext(id, 'handle');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, issueCreateSchema);
  if ('response' in body) return body.response;
  try {
    const issueId = await createGarmentIssue(id, body.data, ctx.actor);
    return successResponse({ id: issueId, view: await getAdminGarments(id) }, 'Issue recorded', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
