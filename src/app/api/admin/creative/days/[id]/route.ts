import { NextRequest } from 'next/server';
import { canChangeDay, dayDetailForRole, seesMoney } from '@/lib/creative/access';
import { CreativeError } from '@/lib/db/repositories/creative-catalogue';
import { creativeAdminContext, creativeErrorResponse, dayInterval, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';
import { dayStatusSchema, dayUpdateSchema } from '@/lib/creative/schemas';
import { changeDayStatus, getDayDetail, rosterCandidates, updateDay } from '@/lib/db/repositories/creative-days';
import { alertMatchesOnPublish } from '@/lib/db/repositories/creative-matching';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

// GET /api/admin/creative/days/[id] - the day, slots, models, costing and who could be added
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const [detail, candidates] = await Promise.all([getDayDetail(id), rosterCandidates(id)]);
  return detail ? successResponse({ ...dayDetailForRole(detail as unknown as Parameters<typeof dayDetailForRole>[0], ctx.session.role), candidates }) : ApiErrors.NotFound('Production day');
}

// PUT /api/admin/creative/days/[id] - edit the day; a new date or time moves its slots and models too
export async function PUT(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const body = await parseBody(request, dayUpdateSchema);
  if ('response' in body) return body.response;
  try {
    const { when, ...details } = body.data;
    await updateDay(id, details, when ? dayInterval(when) : null, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// PATCH /api/admin/creative/days/[id] - status (open, confirm, postpone, cancel...) and publishing
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const body = await parseBody(request, dayStatusSchema);
  if ('response' in body) return body.response;
  const change = { status: body.data.status, published: body.data.published, overrideReason: body.data.override_reason };
  if (!canChangeDay(ctx.session.role, change)) return ApiErrors.Forbidden('Only an admin can make that change to a production day');
  try {
    await changeDayStatus(id, change, ctx.actor);
    // Waiting customers who fit a newly published day: tell the team (once per day)
    if (change.published === true) await alertMatchesOnPublish(id);
    return successResponse(null, 'Saved');
  } catch (error) {
    // A manager can't see the margin: an admin confirms a day whose costs need checking
    if (error instanceof CreativeError && error.code === 'MARGIN_REASON_REQUIRED' && !seesMoney(ctx.session.role)) {
      return errorResponse('An admin needs to confirm this day: its costs need checking first', 409, undefined, 'ADMIN_NEEDED');
    }
    return creativeErrorResponse(error);
  }
}
