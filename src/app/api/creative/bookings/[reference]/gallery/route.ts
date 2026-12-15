import { NextRequest } from 'next/server';
import { getCustomerGallery } from '@/lib/db/repositories/creative-galleries';
import { customerBookingRoute, customerErrorResponse } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string }> };

/** GET /api/creative/bookings/VTC-XXXXXX/gallery - your proofs, with 15-minute view links */
export async function GET(_request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  try {
    const g = await getCustomerGallery(who.customerId, who.reference);
    return g ? successResponse(g) : ApiErrors.NotFound('Booking');
  } catch (error) {
    return customerErrorResponse(error, 'gallery');
  }
}
