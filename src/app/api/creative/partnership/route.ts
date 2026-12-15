import { NextRequest } from 'next/server';
import { requireCustomer } from '@/lib/auth/creative-customer-auth';
import { bookingOffResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { customerPartnershipSchema } from '@/lib/creative/partnerships';
import { CreativeError } from '@/lib/db/repositories/creative-catalogue';
import { acceptPartnership, getCustomerPartnership, startPeriodPayment } from '@/lib/db/repositories/creative-partnerships';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

async function who() {
  const off = await bookingOffResponse();
  if (off) return { response: off };
  if (!(await isFeatureEnabled('creative_partnerships'))) return { response: errorResponse('Not found', 404, undefined, 'FEATURE_OFF') };
  const auth = await requireCustomer();
  if ('response' in auth) return auth;
  return { customerId: auth.customer.id };
}

/** GET - the signed-in customer's partnership, if they have one */
export async function GET() {
  const w = await who();
  if ('response' in w) return w.response;
  return successResponse(await getCustomerPartnership(w.customerId));
}

/** POST { action: 'accept', reference, accept_terms: true } or { action: 'pay', period_id } */
export async function POST(request: NextRequest) {
  const w = await who();
  if ('response' in w) return w.response;
  const body = await parseJson(request, customerPartnershipSchema);
  if ('response' in body) return body.response;
  try {
    if (body.data.action === 'accept') {
      await acceptPartnership(w.customerId, body.data.reference);
      return successResponse({ ok: true }, 'Welcome aboard: we’ll request your first payment shortly');
    }
    const { url } = await startPeriodPayment(w.customerId, body.data.period_id, request.nextUrl.origin);
    return successResponse({ url });
  } catch (error) {
    if (error instanceof CreativeError) return errorResponse(error.message, error.code === 'NOT_FOUND' ? 404 : 409, undefined, error.code);
    console.error('Creative partnership error:', error);
    return errorResponse('Something went wrong. Please try again.', 500, undefined, 'SERVER_ERROR');
  }
}
