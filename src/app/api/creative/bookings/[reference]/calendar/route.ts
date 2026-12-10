import { getCustomerSession } from '@/lib/auth/creative-customer-auth';
import { getCustomerBooking } from '@/lib/db/repositories/creative-bookings';
import { bookingOffResponse } from '@/lib/creative/customer-route-helpers';
import { bookingCalendar } from '@/lib/creative/calendar-file';
import { ApiErrors } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/creative/bookings/VTC-XXXXXX/calendar - the session as a calendar file (reserved bookings only) */
export async function GET(_request: Request, { params }: { params: Promise<{ reference: string }> }) {
  const off = await bookingOffResponse();
  if (off) return off;
  const customer = await getCustomerSession();
  if (!customer) return ApiErrors.Unauthorized('Please sign in');
  const { reference } = await params;
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) return ApiErrors.NotFound('Booking');
  const b = await getCustomerBooking(customer.id, reference);
  if (!b || b.reservationStatus !== 'reserved') return ApiErrors.NotFound('Booking');
  return new Response(bookingCalendar(b), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${b.reference}.ics"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
