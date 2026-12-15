import { NextRequest } from 'next/server';
import { creativeGarmentContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { getAdminGarments, removeGarment, updateGarment } from '@/lib/db/repositories/creative-garments';
import { garmentItemSchema } from '@/lib/creative/garments';

type Params = { params: Promise<{ id: string; itemId: string }> };

// PUT { item } - staff correct an item
export async function PUT(request: NextRequest, { params }: Params) {
  const { id, itemId } = await params;
  if (!isUuid(id) || !isUuid(itemId)) return ApiErrors.NotFound('Item');
  const ctx = await creativeGarmentContext(id, 'manage');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, garmentItemSchema);
  if ('response' in body) return body.response;
  try {
    await updateGarment({ bookingId: id, actor: ctx.actor }, itemId, body.data as Parameters<typeof updateGarment>[2]);
    return successResponse(await getAdminGarments(id), 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, itemId } = await params;
  if (!isUuid(id) || !isUuid(itemId)) return ApiErrors.NotFound('Item');
  const ctx = await creativeGarmentContext(id, 'manage');
  if ('response' in ctx) return ctx.response;
  try {
    await removeGarment({ bookingId: id, actor: ctx.actor }, itemId);
    return successResponse(await getAdminGarments(id), 'Removed');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
