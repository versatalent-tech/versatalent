import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { offerExtendSchema } from '@/lib/creative/production-schemas';
import { extendOffer, withdrawOffer } from '@/lib/db/repositories/creative-production';
import { londonLocalToInstant } from '@/lib/time/london';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

type Params = { params: Promise<{ id: string }> };

// PATCH /api/admin/creative/offers/:id { reply_by_date, reply_by_time } - a new reply-by date
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Offer');
  const body = await parseBody(request, offerExtendSchema);
  if ('response' in body) return body.response;
  try {
    await extendOffer(id, londonLocalToInstant(body.data.reply_by_date, body.data.reply_by_time, { gap: 'forward' }), ctx.actor);
    return successResponse(null, 'Reply-by date changed');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// DELETE /api/admin/creative/offers/:id - withdraw an open offer (frees the session)
export async function DELETE(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Offer');
  try {
    await withdrawOffer(id, ctx.actor);
    return successResponse(null, 'Offer withdrawn');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
