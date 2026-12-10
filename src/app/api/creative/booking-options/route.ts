import { getBookingOptions } from '@/lib/db/repositories/creative-bookings';
import { bookingOffResponse } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/creative/booking-options - packages, bookable dates and sessions, models and add-ons (public fields only) */
export async function GET() {
  const off = await bookingOffResponse();
  if (off) return off;
  try {
    return successResponse(await getBookingOptions());
  } catch (error) {
    console.error('Creative booking options error:', error);
    return ApiErrors.ServerError('Could not load the booking options');
  }
}
