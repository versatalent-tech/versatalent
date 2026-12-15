import { NextRequest } from 'next/server';
import { creativeErrorResponse, partnershipAdminContext } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { planSchema } from '@/lib/creative/partnerships';
import { savePlan } from '@/lib/db/repositories/creative-partnerships';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

// PUT /api/admin/creative/partnerships/plans/[id] - edit a plan; agreements keep the terms they were offered
export async function PUT(request: NextRequest, { params }: Params) {
  const ctx = await partnershipAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return ApiErrors.NotFound('Plan');
  const body = await parseBody(request, planSchema);
  if ('response' in body) return body.response;
  try {
    await savePlan(id, body.data, ctx.actor);
    return successResponse({ id }, 'Plan saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
