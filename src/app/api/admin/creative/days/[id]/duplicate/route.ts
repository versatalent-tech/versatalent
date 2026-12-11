import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { dayDuplicateSchema } from '@/lib/creative/schemas';
import { duplicateDay } from '@/lib/db/repositories/creative-days';
import { londonLocalToInstant } from '@/lib/time/london';

// POST /api/admin/creative/days/[id]/duplicate - copy the day and its session plan to another date (as a draft, without models)
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const body = await parseBody(request, dayDuplicateSchema);
  if ('response' in body) return body.response;
  try {
    const newId = await duplicateDay(id, body.data.date, (d, t) => londonLocalToInstant(d, t, { gap: 'forward' }), ctx.actor);
    return successResponse({ id: newId }, 'Copied', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
