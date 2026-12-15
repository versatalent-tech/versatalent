import { NextRequest } from 'next/server';
import { creativeGarmentContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { addGarmentPhoto } from '@/lib/db/repositories/creative-garments';
import { MAX_BRIEF_FILE_BYTES } from '@/lib/creative/brief';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// POST (multipart: file, kind = product|condition|issue, garment_id?, issue_id?) - staff photos
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const ctx = await creativeGarmentContext(id, 'handle');
  if ('response' in ctx) return ctx.response;
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || file.size === 0) return ApiErrors.BadRequest('Choose a photo');
  if (file.size > MAX_BRIEF_FILE_BYTES) return ApiErrors.BadRequest('Photos can be up to 5 MB');
  const kind = String(form?.get('kind') ?? 'condition');
  if (!['product', 'condition', 'issue'].includes(kind)) return ApiErrors.BadRequest('Unknown photo kind');
  const garmentId = String(form?.get('garment_id') ?? '') || null;
  const issueId = String(form?.get('issue_id') ?? '') || null;
  if ((garmentId && !isUuid(garmentId)) || (issueId && !isUuid(issueId))) return ApiErrors.NotFound('Item');
  try {
    const photoId = await addGarmentPhoto(
      { bookingId: id, actor: ctx.actor },
      { garmentId, issueId, kind: kind as 'product' | 'condition' | 'issue' },
      { filename: file.name, bytes: await file.arrayBuffer() }
    );
    return successResponse({ id: photoId }, 'Photo added', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
