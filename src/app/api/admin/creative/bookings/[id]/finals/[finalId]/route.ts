import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { finalPatchSchema } from '@/lib/creative/delivery';
import { deleteFinal, linkFinal } from '@/lib/db/repositories/creative-finals';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string; finalId: string }> };

/** PATCH { proof_id } - link the final to the proof it was edited from */
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, finalId } = await params;
  if (!isUuid(id) || !isUuid(finalId)) return ApiErrors.NotFound('File');
  const body = await parseBody(request, finalPatchSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await linkFinal(id, finalId, body.data.proof_id, ctx.actor), 'Linked');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

/** DELETE - remove the file */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, finalId } = await params;
  if (!isUuid(id) || !isUuid(finalId)) return ApiErrors.NotFound('File');
  try {
    return successResponse(await deleteFinal(id, finalId, ctx.actor), 'File removed');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
