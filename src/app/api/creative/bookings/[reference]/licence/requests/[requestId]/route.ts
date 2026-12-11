import { NextRequest } from 'next/server';
import { withdrawUsage } from '@/lib/db/repositories/creative-licences';
import { customerBookingRoute, customerErrorResponse } from '@/lib/creative/customer-route-helpers';
import { isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string; requestId: string }> };

/** DELETE - take back a request not yet paid for */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  const { requestId } = await params;
  if (!isUuid(requestId)) return ApiErrors.NotFound('Request');
  try {
    return successResponse(await withdrawUsage(who.customerId, who.reference, requestId), 'Request withdrawn');
  } catch (error) {
    return customerErrorResponse(error, 'usage request');
  }
}
