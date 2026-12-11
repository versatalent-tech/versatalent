import { NextRequest } from 'next/server';
import { customerDownloadLink } from '@/lib/db/repositories/creative-finals';
import { customerBookingRoute, customerErrorResponse } from '@/lib/creative/customer-route-helpers';
import { isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string; finalId: string }> };

/** POST - a 15-minute download link for one of your files */
export async function POST(_request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  const { finalId } = await params;
  if (!isUuid(finalId)) return ApiErrors.NotFound('File');
  try {
    return successResponse(await customerDownloadLink(who.customerId, who.reference, finalId));
  } catch (error) {
    return customerErrorResponse(error, 'download');
  }
}
