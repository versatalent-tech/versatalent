import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { briefDecisionSchema } from '@/lib/creative/brief-schemas';
import { decideBrief } from '@/lib/db/repositories/creative-briefs';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// POST /api/admin/creative/bookings/:id/brief/decision { approve, comment } - on the latest version sent
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Booking');
  const body = await parseBody(request, briefDecisionSchema);
  if ('response' in body) return body.response;
  try {
    const brief = await decideBrief(id, body.data.approve, body.data.comment || null, ctx.actor);
    return successResponse(brief, body.data.approve ? 'Brief approved' : 'Changes asked for');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
