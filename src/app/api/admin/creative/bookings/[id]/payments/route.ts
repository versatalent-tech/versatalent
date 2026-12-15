import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { manualPaymentSchema } from '@/lib/creative/production-schemas';
import { recordManualPayment } from '@/lib/db/repositories/creative-production';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// POST /api/admin/creative/bookings/:id/payments { amount_pence, reference, note } - money received another way
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, manualPaymentSchema);
  if ('response' in body) return body.response;
  try {
    await recordManualPayment(id, { amountPence: body.data.amount_pence, reference: body.data.reference, note: body.data.note ?? null }, ctx.actor);
    return successResponse(null, 'Payment recorded', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
