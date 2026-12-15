import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { briefUnlockSchema } from '@/lib/creative/brief-schemas';
import { unlockBrief } from '@/lib/db/repositories/creative-briefs';
import { londonLocalToInstant } from '@/lib/time/london';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// POST /api/admin/creative/bookings/:id/brief/unlock { until_date, until_time } (UK time) | { lock: true }
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, briefUnlockSchema);
  if ('response' in body) return body.response;
  try {
    const until = 'lock' in body.data ? null : londonLocalToInstant(body.data.until_date, body.data.until_time, { gap: 'forward' }).toISOString();
    const brief = await unlockBrief(id, until, ctx.actor);
    return successResponse(brief, until ? 'Brief reopened' : 'Brief locked');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
