import { bookingForRole } from '@/lib/creative/access';
import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { listAdminBookings } from '@/lib/db/repositories/creative-bookings';
import { successResponse } from '@/lib/utils/api-response';

const STATUSES = ['active', 'all', 'held', 'reserved', 'postponed', 'needs_resolution', 'cancelled', 'expired', 'refund_due', 'awaiting_reply', 'balance_due', 'brief_review', 'brief_missing', 'garments_due', 'garments_held', 'garment_issues'];

// GET /api/admin/creative/bookings?status=&day=&customer=
export async function GET(request: NextRequest) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const q = request.nextUrl.searchParams;
  const status = q.get('status') ?? 'active';
  const day = q.get('day');
  const customer = q.get('customer');
  try {
    return successResponse(
      (
        await listAdminBookings({
          status: STATUSES.includes(status) ? status : 'active',
          dayId: day && isUuid(day) ? day : undefined,
          customerId: customer && isUuid(customer) ? customer : undefined,
        })
      ).map((b) => bookingForRole(b as never, ctx.session.role))
    );
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
