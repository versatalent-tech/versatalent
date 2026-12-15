import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { refundSchema } from '@/lib/creative/production-schemas';
import { recordRefund } from '@/lib/db/repositories/creative-production';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// POST /api/admin/creative/bookings/:id/refunds { amount_pence, reference, reason } - a refund made in SumUp
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, refundSchema);
  if ('response' in body) return body.response;
  try {
    await recordRefund(id, { amountPence: body.data.amount_pence, reference: body.data.reference, reason: body.data.reason }, ctx.actor);
    return successResponse(null, 'Refund recorded', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
