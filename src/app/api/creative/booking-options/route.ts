import { getBookingOptions } from '@/lib/db/repositories/creative-bookings';
import { getCustomerSession } from '@/lib/auth/creative-customer-auth';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { bookingOffResponse } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/creative/booking-options - packages, bookable dates and sessions, models and add-ons (public fields only) */
export async function GET() {
  const off = await bookingOffResponse();
  if (off) return off;
  try {
    // Partners see their credits and early-booking days (only while partnerships are switched on)
    const customer = (await isFeatureEnabled('creative_partnerships')) ? await getCustomerSession() : null;
    return successResponse(await getBookingOptions(new Date(), customer?.id ?? null));
  } catch (error) {
    console.error('Creative booking options error:', error);
    return ApiErrors.ServerError('Could not load the booking options');
  }
}
