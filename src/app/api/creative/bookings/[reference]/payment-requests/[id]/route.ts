import { NextRequest } from 'next/server';
import { requireCustomer } from '@/lib/auth/creative-customer-auth';
import { BookingError, startRequestPayment } from '@/lib/db/repositories/creative-bookings';
import { bookingOffResponse } from '@/lib/creative/customer-route-helpers';
import { SumUpNotConfiguredError } from '@/lib/services/sumup';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';

/** POST /api/creative/bookings/VTC-XXXXXX/payment-requests/:id - a SumUp payment page for an extra payment request */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string; id: string }> }) {
  const off = await bookingOffResponse();
  if (off) return off;
  const auth = await requireCustomer();
  if ('response' in auth) return auth.response;
  const { reference, id } = await params;
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference) || !isValidUUID(id)) return ApiErrors.NotFound('Payment request');
  try {
    return successResponse(await startRequestPayment(auth.customer.id, reference, id, request.nextUrl.origin));
  } catch (error) {
    if (error instanceof BookingError) return errorResponse(error.message, error.status, undefined, error.code);
    if (error instanceof SumUpNotConfiguredError) return errorResponse('Online payment is not available right now. Please contact us.', 503, undefined, 'PAYMENTS_OFF');
    console.error('Creative extra payment start error:', error);
    return ApiErrors.ServerError('We could not open the payment page. Please try again.');
  }
}
