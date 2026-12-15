import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { getAdminBrief } from '@/lib/db/repositories/creative-briefs';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// GET /api/admin/creative/bookings/:id/brief - the brief, its versions and files
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  try {
    return successResponse(await getAdminBrief(id));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
