import { NextRequest } from 'next/server';
import { dayForRole } from '@/lib/creative/access';
import { creativeAdminContext, creativeErrorResponse, dayInterval } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { dayCreateSchema } from '@/lib/creative/schemas';
import { createDay, listDays } from '@/lib/db/repositories/creative-days';
import { readRange } from '@/lib/bookings/route-helpers';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/days?from=&to= - production days in a range
export async function GET(request: NextRequest) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const range = readRange(request.nextUrl.searchParams);
  if (!range) return ApiErrors.BadRequest('Choose a date range of up to 400 days');
  return successResponse((await listDays(range)).map((d) => dayForRole(d as unknown as Record<string, unknown>, ctx.session.role)));
}

// POST /api/admin/creative/days - a new production day (a draft until opened and published)
export async function POST(request: NextRequest) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, dayCreateSchema);
  if ('response' in body) return body.response;
  try {
    const { when, ...details } = body.data;
    const id = await createDay(details, dayInterval(when), ctx.actor);
    return successResponse({ id }, 'Production day created', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
