import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { cancelPaymentRequest } from '@/lib/db/repositories/creative-quotes';

// DELETE - cancel an unpaid request
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string; requestId: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, requestId } = await params;
  if (!isUuid(id) || !isUuid(requestId)) return ApiErrors.NotFound('Request');
  try {
    await cancelPaymentRequest(id, requestId, ctx.actor);
    return successResponse(null, 'Cancelled');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
