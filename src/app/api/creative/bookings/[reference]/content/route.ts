import { NextRequest } from 'next/server';
import { getCustomerDelivery } from '@/lib/db/repositories/creative-finals';
import { customerBookingRoute, customerErrorResponse } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string }> };

/** GET /api/creative/bookings/VTC-XXXXXX/content - your delivered files */
export async function GET(_request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  try {
    const d = await getCustomerDelivery(who.customerId, who.reference);
    return d ? successResponse(d) : ApiErrors.NotFound('Booking');
  } catch (error) {
    return customerErrorResponse(error, 'content');
  }
}
