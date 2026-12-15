import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { usageDecisionSchema } from '@/lib/creative/licence';
import { decideUsage } from '@/lib/db/repositories/creative-licences';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string; requestId: string }> };

/** PATCH { action: quote, price_pence, grant_text, grant_ends_on? } | { action: grant, … } | { action: decline, staff_note } */
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, requestId } = await params;
  if (!isUuid(id) || !isUuid(requestId)) return ApiErrors.NotFound('Request');
  const body = await parseBody(request, usageDecisionSchema);
  if ('response' in body) return body.response;
  const done = { quote: 'Price sent as a payment request', grant: 'Added to the licence', decline: 'Declined' }[body.data.action];
  try {
    return successResponse(await decideUsage(id, requestId, body.data, ctx.actor), done);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
