import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { revisionAnswerSchema } from '@/lib/creative/delivery';
import { answerRevision } from '@/lib/db/repositories/creative-finals';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string; revisionId: string }> };

/** PATCH { answer } - reply to the customer's change request */
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, revisionId } = await params;
  if (!isUuid(id) || !isUuid(revisionId)) return ApiErrors.NotFound('Request');
  const body = await parseBody(request, revisionAnswerSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await answerRevision(id, revisionId, body.data.answer, ctx.actor), 'Reply saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
