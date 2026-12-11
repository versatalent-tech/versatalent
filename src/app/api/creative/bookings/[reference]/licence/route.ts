import { NextRequest } from 'next/server';
import { getCustomerLicence } from '@/lib/db/repositories/creative-licences';
import { customerBookingRoute, customerErrorResponse } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string }> };

/** GET - your content licence */
export async function GET(_request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  try {
    const l = await getCustomerLicence(who.customerId, who.reference);
    return l ? successResponse(l) : ApiErrors.NotFound('Booking');
  } catch (error) {
    return customerErrorResponse(error, 'licence');
  }
}
