import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { bookingForRole } from '@/lib/creative/access';
import { getAdminBooking } from '@/lib/db/repositories/creative-bookings';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// GET /api/admin/creative/bookings/:id
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  try {
    const booking = await getAdminBooking(id);
    return booking ? successResponse(bookingForRole(booking as never, ctx.session.role)) : ApiErrors.NotFound('Booking');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
