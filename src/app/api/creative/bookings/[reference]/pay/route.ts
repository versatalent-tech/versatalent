import { NextRequest } from 'next/server';
import { requireCustomer } from '@/lib/auth/creative-customer-auth';
import { BookingError, startBookingPayment } from '@/lib/db/repositories/creative-bookings';
import { bookingOffResponse } from '@/lib/creative/customer-route-helpers';
import { SumUpNotConfiguredError } from '@/lib/services/sumup';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/creative/bookings/VTC-XXXXXX/pay - a SumUp payment page for what's due now */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  const off = await bookingOffResponse();
  if (off) return off;
  const auth = await requireCustomer();
  if ('response' in auth) return auth.response;
  const { reference } = await params;
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) return ApiErrors.NotFound('Booking');
  try {
    return successResponse(await startBookingPayment(auth.customer.id, reference, request.nextUrl.origin));
  } catch (error) {
    if (error instanceof BookingError) return errorResponse(error.message, error.status, undefined, error.code);
    if (error instanceof SumUpNotConfiguredError) return errorResponse('Online payment is not available right now. Please contact us.', 503, undefined, 'PAYMENTS_OFF');
    console.error('Creative payment start error:', error);
    return ApiErrors.ServerError('We could not open the payment page. Please try again.');
  }
}
