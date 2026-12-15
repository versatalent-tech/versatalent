import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { rosterAddSchema } from '@/lib/creative/schemas';
import { addToRoster } from '@/lib/db/repositories/creative-days';
import { announceNewConflicts } from '@/lib/notifications/schedule-notify';

// POST /api/admin/creative/days/[id]/roster - put a model on the day (reserved in the central schedule)
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Production day');
  const body = await parseBody(request, rosterAddSchema);
  if ('response' in body) return body.response;
  try {
    const rosterId = await addToRoster(id, body.data.talent_id, ctx.actor);
    await announceNewConflicts();
    return successResponse({ id: rosterId }, 'Model added', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
