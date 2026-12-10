import { NextRequest } from 'next/server';
import { addGarmentPhoto } from '@/lib/db/repositories/creative-garments';
import { MAX_BRIEF_FILE_BYTES } from '@/lib/creative/brief';
import { customerBookingRoute, customerErrorResponse } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';

/** POST (multipart: file) - a photo of one of your items */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string; id: string }> }) {
  const p = await params;
  const who = await customerBookingRoute(Promise.resolve(p));
  if ('response' in who) return who.response;
  if (!isValidUUID(p.id)) return ApiErrors.NotFound('Item');
  const file = (await request.formData().catch(() => null))?.get('file');
  if (!(file instanceof File) || file.size === 0) return ApiErrors.BadRequest('Choose a photo');
  if (file.size > MAX_BRIEF_FILE_BYTES) return ApiErrors.BadRequest('Photos can be up to 5 MB');
  try {
    const id = await addGarmentPhoto(who, { garmentId: p.id, issueId: null, kind: 'product' }, { filename: file.name, bytes: await file.arrayBuffer() });
    return successResponse({ id }, 'Photo added', 201);
  } catch (error) {
    return customerErrorResponse(error, 'garment photo');
  }
}
