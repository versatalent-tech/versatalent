import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { offerSchema } from '@/lib/creative/production-schemas';
import { offerCandidates, offerSession } from '@/lib/db/repositories/creative-production';
import { londonLocalToInstant } from '@/lib/time/london';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

type Params = { params: Promise<{ id: string }> };

// GET /api/admin/creative/bookings/:id/offers - sessions this booking could be offered
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  try {
    return successResponse(await offerCandidates(id));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// POST /api/admin/creative/bookings/:id/offers { slot_id, reply_by_date, reply_by_time (London), note }
export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, offerSchema);
  if ('response' in body) return body.response;
  try {
    const replyBy = londonLocalToInstant(body.data.reply_by_date, body.data.reply_by_time, { gap: 'forward' });
    const offerId = await offerSession(id, { slotId: body.data.slot_id, replyBy, note: body.data.note ?? null }, ctx.actor);
    return successResponse({ id: offerId }, 'Session offered', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
