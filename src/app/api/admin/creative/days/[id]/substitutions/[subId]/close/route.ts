import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { substitutionCloseSchema } from '@/lib/creative/running';
import { closeSubstitution } from '@/lib/db/repositories/creative-running';
import { sql } from '@/lib/db/client';

// POST { booking_id?, resolution } - record how a booking (or the whole thing) was sorted another way
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; subId: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, subId } = await params;
  if (!isUuid(id) || !isUuid(subId)) return ApiErrors.NotFound('Substitution');
  const body = await parseBody(request, substitutionCloseSchema);
  if ('response' in body) return body.response;
  try {
    if (!(await sql`SELECT 1 FROM creative_substitutions WHERE id = ${subId} AND day_id = ${id}`)[0]) return ApiErrors.NotFound('Substitution');
    await closeSubstitution(subId, body.data.booking_id ?? null, body.data.resolution, ctx.actor);
    return successResponse(null, 'Recorded');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
