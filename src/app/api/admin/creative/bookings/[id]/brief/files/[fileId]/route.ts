import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { removeBriefFile } from '@/lib/db/repositories/creative-briefs';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// DELETE /api/admin/creative/bookings/:id/brief/files/:fileId
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, fileId } = await params;
  if (!isUuid(id) || !isUuid(fileId)) return ApiErrors.NotFound('File');
  try {
    await removeBriefFile({ bookingId: id, actor: ctx.actor }, fileId);
    return successResponse(null, 'Removed');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
