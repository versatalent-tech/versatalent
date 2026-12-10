import { NextRequest } from 'next/server';
import { requireCustomer } from '@/lib/auth/creative-customer-auth';
import { confirmPendingBookingPayments, getCustomerBooking } from '@/lib/db/repositories/creative-bookings';
import { bookingOffResponse } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

const REF = /^VTC-[A-Z0-9]{6}$/;

/**
 * GET /api/creative/bookings/VTC-XXXXXX - one of the customer's own
 * bookings. With ?check=1 (back from SumUp), unconfirmed payments are read
 * back from SumUp first: returning to the site alone never counts as paid.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  const off = await bookingOffResponse();
  if (off) return off;
  const auth = await requireCustomer();
  if ('response' in auth) return auth.response;
  const { reference } = await params;
  if (!REF.test(reference)) return ApiErrors.NotFound('Booking');
  if (request.nextUrl.searchParams.get('check') === '1') await confirmPendingBookingPayments(auth.customer.id, reference);
  const booking = await getCustomerBooking(auth.customer.id, reference);
  return booking ? successResponse(booking) : ApiErrors.NotFound('Booking');
}
