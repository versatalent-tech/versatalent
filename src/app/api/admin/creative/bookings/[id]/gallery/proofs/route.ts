import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { proofUploadSchema } from '@/lib/creative/gallery';
import { registerProof } from '@/lib/db/repositories/creative-galleries';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

/** POST { kind, filename, content_type, size, width?, height?, thumb_size? } - the links to upload a proof to */
export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, proofUploadSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await registerProof(id, ctx.actor, body.data), 'Upload ready', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
