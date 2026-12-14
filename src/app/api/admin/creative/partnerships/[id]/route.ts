import { NextRequest } from 'next/server';
import { creativeErrorResponse, partnershipAdminContext } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { agreementActionSchema } from '@/lib/creative/partnerships';
import {
  addPeriod,
  adjustCredits,
  endPartnership,
  getPartnership,
  offerPartnership,
  periodReminder,
  requestPeriodPayment,
} from '@/lib/db/repositories/creative-partnerships';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

const valid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

// GET /api/admin/creative/partnerships/[id] - one agreement, with reminder emails for unpaid periods
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await partnershipAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  const p = valid(id) ? await getPartnership(id) : null;
  if (!p) return ApiErrors.NotFound('Partnership');
  const reminders = Object.fromEntries(p.periods.filter((x) => x.status === 'requested').map((x) => [x.id, periodReminder(p, x)]));
  return successResponse({ ...p, reminders });
}

// POST /api/admin/creative/partnerships/[id] - offer, end, request a payment, add a period, adjust credits
export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await partnershipAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!valid(id)) return ApiErrors.NotFound('Partnership');
  const body = await parseBody(request, agreementActionSchema);
  if ('response' in body) return body.response;
  const a = body.data;
  try {
    switch (a.action) {
      case 'offer':
        await offerPartnership(id, ctx.actor);
        return successResponse({ id }, 'Offered: the customer can accept it in their account');
      case 'end':
        await endPartnership(id, a.reason, ctx.actor);
        return successResponse({ id }, 'Partnership ended');
      case 'request_payment':
        await requestPeriodPayment(id, a.period_id, ctx.actor);
        return successResponse({ id }, 'Payment requested: the customer can pay it in their account');
      case 'add_period':
        await addPeriod(id, ctx.actor);
        return successResponse({ id }, 'Period added');
      case 'adjust_credits':
        await adjustCredits(id, a.change, a.reason, ctx.actor);
        return successResponse({ id }, 'Credits adjusted');
    }
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
