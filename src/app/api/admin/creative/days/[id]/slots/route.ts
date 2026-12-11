import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { z } from 'zod';
import { slotPlanSchema } from '@/lib/creative/schemas';
import { planSlots } from '@/lib/creative/slots';
import { getDayDetail, replaceSlots, setSlotStatus } from '@/lib/db/repositories/creative-days';
import { londonParts } from '@/lib/time/london';

type Params = { params: Promise<{ id: string }> };

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });

// PUT /api/admin/creative/days/[id]/slots - lay out the day's sessions (replaces the current plan)
export async function PUT(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const body = await parseBody(request, slotPlanSchema);
  if ('response' in body) return body.response;
  const detail = await getDayDetail(id);
  if (!detail) return ApiErrors.NotFound('Production day');
  try {
    const { day } = detail;
    const plan = planSlots({
      date: londonParts(new Date(day.startsAt)).date,
      start: hhmm(day.startsAt),
      end: hhmm(day.endsAt),
      setupMinutes: day.setupMinutes,
      sessionMinutes: body.data.session_minutes,
      changeoverMinutes: day.changeoverMinutes,
      packDownMinutes: day.packDownMinutes,
      breaks: body.data.breaks,
    });
    await replaceSlots(id, plan.slots, ctx.actor);
    return successResponse({ sessions: plan.slots.filter((s) => s.kind === 'session').length }, 'Sessions planned');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

const slotStatusSchema = z.object({ slot_id: z.string().uuid(), status: z.enum(['open', 'closed']) });

// PATCH /api/admin/creative/days/[id]/slots - open or close one slot
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const body = await parseBody(request, slotStatusSchema);
  if ('response' in body) return body.response;
  try {
    await setSlotStatus(id, body.data.slot_id, body.data.status, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
