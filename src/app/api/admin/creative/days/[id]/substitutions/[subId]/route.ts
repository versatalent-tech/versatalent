import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { londonLocalToInstant } from '@/lib/time/london';
import { substitutionResolveSchema } from '@/lib/creative/running';
import { chooseReplacement } from '@/lib/db/repositories/creative-running';
import { sql } from '@/lib/db/client';

// POST { replacement_talent_id, reply_by_date?, reply_by_time? } - choose the replacement
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; subId: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id, subId } = await params;
  if (!isUuid(id) || !isUuid(subId)) return ApiErrors.NotFound('Substitution');
  const body = await parseBody(request, substitutionResolveSchema);
  if ('response' in body) return body.response;
  try {
    if (!(await sql`SELECT 1 FROM creative_substitutions WHERE id = ${subId} AND day_id = ${id}`)[0]) return ApiErrors.NotFound('Substitution');
    const { reply_by_date: d, reply_by_time: t } = body.data;
    const replyBy = d && t ? londonLocalToInstant(d, t, { gap: 'forward' }) : null;
    await chooseReplacement(subId, body.data.replacement_talent_id, replyBy, ctx.actor);
    return successResponse(null, 'Replacement chosen');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
