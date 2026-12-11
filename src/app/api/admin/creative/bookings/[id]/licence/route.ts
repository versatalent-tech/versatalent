import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { licenceEditSchema } from '@/lib/creative/licence';
import { editLicence, getStaffLicence } from '@/lib/db/repositories/creative-licences';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

/** GET - the booking's licence and usage requests (null before the first delivery) */
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  try {
    return successResponse(await getStaffLicence(id));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

/** PATCH { coverage?, ends_on?, keep_until? } */
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, licenceEditSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await editLicence(id, body.data, ctx.actor), 'Licence updated');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
