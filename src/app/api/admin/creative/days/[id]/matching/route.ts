import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { linkRequestsSchema } from '@/lib/creative/schemas';
import { dayMatches, linkRequests } from '@/lib/db/repositories/creative-matching';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

// GET /api/admin/creative/days/[id]/matching - requests linked to the day and others that fit it
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  try {
    return successResponse(await dayMatches(id));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// POST /api/admin/creative/days/[id]/matching - link requests to the day (reserves nothing)
export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const body = await parseBody(request, linkRequestsSchema);
  if ('response' in body) return body.response;
  try {
    await linkRequests(id, body.data.enquiry_ids, ctx.actor);
    return successResponse(null, 'Linked');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
