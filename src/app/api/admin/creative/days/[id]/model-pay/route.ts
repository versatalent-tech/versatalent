import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { modelPaySchema } from '@/lib/creative/running';
import { confirmModelPay } from '@/lib/db/repositories/creative-running';

// POST { roster_id, confirm } - confirm a model's pay for the day (or undo it)
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Day');
  const body = await parseBody(request, modelPaySchema);
  if ('response' in body) return body.response;
  try {
    await confirmModelPay(id, body.data.roster_id, body.data.confirm, ctx.actor);
    return successResponse(null, body.data.confirm ? 'Pay confirmed' : 'Confirmation undone');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
