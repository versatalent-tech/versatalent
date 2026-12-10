import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { receiveGarments } from '@/lib/db/repositories/creative-garments';
import { garmentReceiveSchema } from '@/lib/creative/garments';

// POST { items: [{ id, received_quantity, condition, condition_notes, storage_location }] } - what arrived
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, garmentReceiveSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await receiveGarments(id, body.data.items as Parameters<typeof receiveGarments>[1], ctx.actor), 'Received');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
