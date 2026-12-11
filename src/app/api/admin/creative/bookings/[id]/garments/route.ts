import { NextRequest } from 'next/server';
import { creativeGarmentContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { addGarment, getAdminGarments, updateGarmentShipment } from '@/lib/db/repositories/creative-garments';
import { garmentItemSchema, garmentStaffUpdateSchema } from '@/lib/creative/garments';

type Params = { params: Promise<{ id: string }> };

// GET /api/admin/creative/bookings/:id/garments
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const ctx = await creativeGarmentContext(id, 'view');
  if ('response' in ctx) return ctx.response;
  try {
    return successResponse(await getAdminGarments(id));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// POST { item } - staff add an item (at any time)
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const ctx = await creativeGarmentContext(id, 'manage');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, garmentItemSchema);
  if ('response' in body) return body.response;
  try {
    await addGarment({ bookingId: id, actor: ctx.actor }, body.data as Parameters<typeof addGarment>[1]);
    return successResponse(await getAdminGarments(id), 'Item added', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// PATCH { expected_on?, used?, return?, return_confirmed? }
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const ctx = await creativeGarmentContext(id, 'handle');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, garmentStaffUpdateSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await updateGarmentShipment(id, body.data as Parameters<typeof updateGarmentShipment>[1], ctx.actor), 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
