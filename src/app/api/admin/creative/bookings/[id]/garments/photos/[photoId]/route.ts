import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { removeGarmentPhoto } from '@/lib/db/repositories/creative-garments';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, photoId } = await params;
  if (!isUuid(id) || !isUuid(photoId)) return ApiErrors.NotFound('Photo');
  try {
    await removeGarmentPhoto({ bookingId: id, actor: ctx.actor }, photoId);
    return successResponse(null, 'Removed');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
