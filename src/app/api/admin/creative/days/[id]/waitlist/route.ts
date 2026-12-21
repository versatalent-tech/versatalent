import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { waitlistUpdateSchema } from '@/lib/creative/waitlist';
import { getDayWaitlist, updateWaitlistEntry } from '@/lib/db/repositories/creative-waitlist';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { z } from 'zod';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

// GET /api/admin/creative/days/[id]/waitlist - the day's waiting list, in queue order, and its free sessions
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  try {
    return successResponse(await getDayWaitlist(id));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

const patchSchema = z.intersection(z.object({ entry_id: z.string().uuid() }), waitlistUpdateSchema);

// PATCH /api/admin/creative/days/[id]/waitlist { entry_id, action?, staff_note? } - record an offer, a booking, a decline or a removal
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const body = await parseBody(request, patchSchema);
  if ('response' in body) return body.response;
  try {
    await updateWaitlistEntry(id, body.data.entry_id, { action: body.data.action, staff_note: body.data.staff_note }, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
