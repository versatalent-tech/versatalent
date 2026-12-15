import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { confirmFinal } from '@/lib/db/repositories/creative-finals';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string; finalId: string }> };

/** POST - the file is uploaded: check it and add it */
export async function POST(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, finalId } = await params;
  if (!isUuid(id) || !isUuid(finalId)) return ApiErrors.NotFound('File');
  try {
    return successResponse(await confirmFinal(id, finalId, ctx.actor), 'File added');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
