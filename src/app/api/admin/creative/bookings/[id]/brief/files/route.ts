import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { addBriefFile } from '@/lib/db/repositories/creative-briefs';
import { MAX_BRIEF_FILE_BYTES } from '@/lib/creative/brief';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// POST /api/admin/creative/bookings/:id/brief/files (multipart: file, caption) - staff add a reference at any time
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || file.size === 0) return ApiErrors.BadRequest('Choose a file');
  if (file.size > MAX_BRIEF_FILE_BYTES) return ApiErrors.BadRequest('Files can be up to 5 MB');
  const caption = String(form?.get('caption') ?? '').trim().slice(0, 300) || null;
  try {
    return successResponse(await addBriefFile({ bookingId: id, actor: ctx.actor }, { filename: file.name, bytes: await file.arrayBuffer(), caption }), 'Added', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
