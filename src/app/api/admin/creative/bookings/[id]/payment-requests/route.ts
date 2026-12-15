import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { paymentRequestSchema } from '@/lib/creative/quotes';
import { createPaymentRequest, listPaymentRequests } from '@/lib/db/repositories/creative-quotes';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  try {
    return successResponse(await listPaymentRequests(id));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// POST { reason, amount_pence, due_date? } - ask the customer for a further amount
export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, paymentRequestSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse({ id: await createPaymentRequest(id, body.data, ctx.actor) }, 'Requested', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
