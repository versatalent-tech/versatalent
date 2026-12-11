import { NextRequest } from 'next/server';
import { creativeGarmentContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { getAdminGarments, updateGarmentIssue } from '@/lib/db/repositories/creative-garments';
import { issueUpdateSchema } from '@/lib/creative/garments';

// PATCH { outcome?, agreed_pence?, over_value_reason?, status?, notes? }
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; issueId: string }> }) {
  const { id, issueId } = await params;
  if (!isUuid(id) || !isUuid(issueId)) return ApiErrors.NotFound('Issue');
  const ctx = await creativeGarmentContext(id, 'manage');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, issueUpdateSchema);
  if ('response' in body) return body.response;
  try {
    await updateGarmentIssue(id, issueId, body.data, ctx.actor);
    return successResponse(await getAdminGarments(id), 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
