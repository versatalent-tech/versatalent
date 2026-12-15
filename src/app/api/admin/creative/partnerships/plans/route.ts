import { NextRequest } from 'next/server';
import { creativeErrorResponse, partnershipAdminContext } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { planSchema } from '@/lib/creative/partnerships';
import { savePlan } from '@/lib/db/repositories/creative-partnerships';

export const dynamic = 'force-dynamic';

// POST /api/admin/creative/partnerships/plans - a new plan
export async function POST(request: NextRequest) {
  const ctx = await partnershipAdminContext();
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, planSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse({ id: await savePlan(null, body.data, ctx.actor) }, 'Plan created', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
