import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { substitutionCreateSchema } from '@/lib/creative/running';
import { flagSubstitution } from '@/lib/db/repositories/creative-running';
import { sql } from '@/lib/db/client';

// POST { roster_id, note } - staff flag a model who can't do the day (e.g. told by phone)
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Day');
  const body = await parseBody(request, substitutionCreateSchema);
  if ('response' in body) return body.response;
  try {
    const onDay = await sql`SELECT 1 FROM creative_production_roster WHERE id = ${body.data.roster_id} AND day_id = ${id} AND status = 'active'`;
    if (!onDay[0]) return ApiErrors.NotFound('Model');
    const subId = await flagSubstitution(body.data.roster_id, 'cant_make_it', body.data.note, ctx.actor);
    if (!subId) return ApiErrors.BadRequest('No bookings use this model, or they are already flagged: take them off the day instead');
    return successResponse({ id: subId }, 'Flagged', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
