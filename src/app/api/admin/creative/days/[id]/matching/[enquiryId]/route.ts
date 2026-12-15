import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { markInvited, unlinkRequest } from '@/lib/db/repositories/creative-matching';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string; enquiryId: string }> };

// POST /api/admin/creative/days/[id]/matching/[enquiryId] - staff sent the invitation: record it
export async function POST(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, enquiryId } = await params;
  if (!isUuid(id) || !isUuid(enquiryId)) return ApiErrors.NotFound('Request');
  try {
    await markInvited(id, enquiryId, ctx.actor);
    return successResponse(null, 'Marked as invited');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// DELETE /api/admin/creative/days/[id]/matching/[enquiryId] - unlink a request from the day
export async function DELETE(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, enquiryId } = await params;
  if (!isUuid(id) || !isUuid(enquiryId)) return ApiErrors.NotFound('Request');
  try {
    await unlinkRequest(id, enquiryId, ctx.actor);
    return successResponse(null, 'Unlinked');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
