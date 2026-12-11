import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { confirmProof } from '@/lib/db/repositories/creative-galleries';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string; proofId: string }> };

/** POST - the files are uploaded: check them and add the proof */
export async function POST(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, proofId } = await params;
  if (!isUuid(id) || !isUuid(proofId)) return ApiErrors.NotFound('Proof');
  try {
    return successResponse(await confirmProof(id, proofId, ctx.actor), 'Proof added');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
