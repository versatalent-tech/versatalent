import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, dayInterval, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { dayStatusSchema, dayUpdateSchema } from '@/lib/creative/schemas';
import { changeDayStatus, getDayDetail, rosterCandidates, updateDay } from '@/lib/db/repositories/creative-days';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

// GET /api/admin/creative/days/[id] - the day, slots, models, costing and who could be added
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const [detail, candidates] = await Promise.all([getDayDetail(id), rosterCandidates(id)]);
  return detail ? successResponse({ ...detail, candidates }) : ApiErrors.NotFound('Production day');
}

// PUT /api/admin/creative/days/[id] - edit the day; a new date or time moves its slots and models too
export async function PUT(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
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
  try {
    await changeDayStatus(id, { status: body.data.status, published: body.data.published, overrideReason: body.data.override_reason }, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
