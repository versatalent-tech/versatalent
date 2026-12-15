import { NextRequest } from 'next/server';
import { requireCustomer } from '@/lib/auth/creative-customer-auth';
import { BookingError, countRecentBookings, createBooking, listCustomerBookings } from '@/lib/db/repositories/creative-bookings';
import { bookingRequestSchema } from '@/lib/creative/booking-schemas';
import { bookingOffResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

const MAX_BOOKINGS_PER_HOUR = 6;

/** GET /api/creative/bookings - the signed-in customer's bookings */
export async function GET() {
  const off = await bookingOffResponse();
  if (off) return off;
  const auth = await requireCustomer();
  if ('response' in auth) return auth.response;
  return successResponse(await listCustomerBookings(auth.customer.id));
}

/**
 * POST /api/creative/bookings - check, price and hold a session for 15
 * minutes. Prices come from the catalogue, never from the request.
 */
export async function POST(request: NextRequest) {
  const off = await bookingOffResponse();
  if (off) return off;
  const auth = await requireCustomer();
  if ('response' in auth) return auth.response;
  const body = await parseJson(request, bookingRequestSchema);
  if ('response' in body) return body.response;

  try {
    if ((await countRecentBookings(auth.customer.id)) >= MAX_BOOKINGS_PER_HOUR) {
      return errorResponse('You have started several bookings in the last hour. Please finish one, or contact us.', 429, undefined, 'RATE_LIMITED');
    }
    const booking = await createBooking(auth.customer.id, body.data);
    return successResponse(booking, 'Session held', 201);
  } catch (error) {
    if (error instanceof BookingError) return errorResponse(error.message, error.status, undefined, error.code);
    console.error('Creative booking error:', error);
    return ApiErrors.ServerError('We could not hold your session. Please try again.');
  }
}
