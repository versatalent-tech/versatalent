import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { enquiryUpdateSchema } from '@/lib/creative/public-schemas';
import { updateCreativeEnquiry } from '@/lib/db/repositories/creative-public';

// PATCH /api/admin/creative/enquiries/[id] - status and internal notes
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Enquiry');
  const json = await request.clone().json().catch(() => ({}));
  const body = await parseBody(request, enquiryUpdateSchema);
  if ('response' in body) return body.response;
  try {
    await updateCreativeEnquiry(
      id,
      { status: body.data.status, internal_notes: 'internal_notes' in (json ?? {}) ? body.data.internal_notes : undefined },
      ctx.actor
    );
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
