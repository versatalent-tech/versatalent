import { NextRequest } from 'next/server';
import { creativeErrorResponse, partnershipAdminContext } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { agreementSchema } from '@/lib/creative/partnerships';
import { createPartnership, listPartnerships, listPlans } from '@/lib/db/repositories/creative-partnerships';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/partnerships - plans and agreements (admins)
export async function GET() {
  const ctx = await partnershipAdminContext();
  if ('response' in ctx) return ctx.response;
  const [plans, partnerships] = await Promise.all([listPlans(), listPartnerships()]);
  return successResponse({ plans, partnerships });
}

// POST /api/admin/creative/partnerships - a draft agreement for a customer
export async function POST(request: NextRequest) {
  const ctx = await partnershipAdminContext();
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, agreementSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse({ id: await createPartnership({ ...body.data, internal_notes: body.data.internal_notes || null }, ctx.actor) }, 'Draft partnership created', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
