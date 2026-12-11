import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { galleryActionSchema } from '@/lib/creative/gallery';
import { galleryAction, getStaffGallery } from '@/lib/db/repositories/creative-galleries';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

/** GET - the proof gallery with every proof (admins and managers) */
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  try {
    return successResponse(await getStaffGallery(id));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

/** PATCH { action: open, selection_due_at? } | { action: close } */
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, galleryActionSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await galleryAction(id, body.data, ctx.actor), body.data.action === 'open' ? 'Proofs opened to the customer' : 'Gallery closed');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
