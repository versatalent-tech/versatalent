import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { rosterTermsSchema } from '@/lib/creative/schemas';
import { removeFromRoster, setRosterPaidMinutes } from '@/lib/db/repositories/creative-days';
import { flagSubstitution } from '@/lib/db/repositories/creative-running';

type Params = { params: Promise<{ id: string; rosterId: string }> };

// DELETE /api/admin/creative/days/[id]/roster/[rosterId] - take a model off the day and free their time
export async function DELETE(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, rosterId } = await params;
  if (!isUuid(id) || !isUuid(rosterId)) return ApiErrors.NotFound('Model');
  try {
    await removeFromRoster(id, rosterId, ctx.actor);
    // Bookings with this model need a replacement chosen by the team
    const substitutionId = await flagSubstitution(rosterId, 'removed', null, ctx.actor);
    return successResponse({ substitutionId }, substitutionId ? 'Removed. Choose a replacement for their bookings.' : 'Removed');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// PATCH /api/admin/creative/days/[id]/roster/[rosterId] - paid hours for the model on this day
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id, rosterId } = await params;
  if (!isUuid(id) || !isUuid(rosterId)) return ApiErrors.NotFound('Model');
  const body = await parseBody(request, rosterTermsSchema);
  if ('response' in body) return body.response;
  try {
    await setRosterPaidMinutes(id, rosterId, body.data.paid_minutes, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
