import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { proofStaffPatchSchema } from '@/lib/creative/gallery';
import { deleteProof, updateProof } from '@/lib/db/repositories/creative-galleries';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string; proofId: string }> };

/** PATCH { hidden?, move?: earlier | later } */
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, proofId } = await params;
  if (!isUuid(id) || !isUuid(proofId)) return ApiErrors.NotFound('Proof');
  const body = await parseBody(request, proofStaffPatchSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await updateProof(id, proofId, body.data, ctx.actor));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

/** DELETE - remove a proof and its files */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, proofId } = await params;
  if (!isUuid(id) || !isUuid(proofId)) return ApiErrors.NotFound('Proof');
  try {
    return successResponse(await deleteProof(id, proofId, ctx.actor), 'Proof removed');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
