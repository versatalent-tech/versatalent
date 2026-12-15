import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { deliveryActionSchema, finalUploadSchema } from '@/lib/creative/delivery';
import { approveDelivery, getStaffDelivery, registerFinal, requestReview } from '@/lib/db/repositories/creative-finals';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

/** GET - the booking's final files, review and revisions (admins and managers) */
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  try {
    return successResponse(await getStaffDelivery(id));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

/** POST { filename, content_type, size, proof_id?, replaces_id? } - the link to upload a final to */
export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, finalUploadSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await registerFinal(id, ctx.actor, body.data), 'Upload ready', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

/** PATCH { action: request_review | approve } */
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, deliveryActionSchema);
  if ('response' in body) return body.response;
  try {
    return body.data.action === 'approve'
      ? successResponse(await approveDelivery(id, ctx.actor), 'Delivered to the customer')
      : successResponse(await requestReview(id, ctx.actor), 'Sent for review');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
