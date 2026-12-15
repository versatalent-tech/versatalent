import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { cancelSchema } from '@/lib/creative/production-schemas';
import { cancelBooking } from '@/lib/db/repositories/creative-production';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// POST /api/admin/creative/bookings/:id/cancel { reason } - frees the session and models; paid money shows as refund due
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, cancelSchema);
  if ('response' in body) return body.response;
  try {
    await cancelBooking(id, body.data.reason, ctx.actor);
    return successResponse(null, 'Booking cancelled');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
