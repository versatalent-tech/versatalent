import { NextRequest } from 'next/server';
import { requireCustomer } from '@/lib/auth/creative-customer-auth';
import { answerQuote, getCustomerQuote } from '@/lib/db/repositories/creative-quotes';
import { quoteAnswerSchema } from '@/lib/creative/quotes';
import { bookingOffResponse, customerErrorResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string }> };

async function who(params: Params['params']) {
  const off = await bookingOffResponse();
  if (off) return { response: off };
  const auth = await requireCustomer();
  if ('response' in auth) return auth;
  const { reference } = await params;
  if (!/^VTQ-[A-Z0-9]{6}$/.test(reference)) return { response: ApiErrors.NotFound('Quotation') };
  return { customerId: auth.customer.id, reference };
}

/** GET - the latest sent version, for the customer signed in with the quote's email */
export async function GET(_request: NextRequest, { params }: Params) {
  const w = await who(params);
  if ('response' in w) return w.response;
  try {
    const q = await getCustomerQuote(w.customerId, w.reference);
    return q ? successResponse(q) : ApiErrors.NotFound('Quotation');
  } catch (error) {
    return customerErrorResponse(error, 'quotation');
  }
}

/** POST { accept: true, accept_terms: true } or { accept: false, reason? } */
export async function POST(request: NextRequest, { params }: Params) {
  const w = await who(params);
  if ('response' in w) return w.response;
  const body = await parseJson(request, quoteAnswerSchema);
  if ('response' in body) return body.response;
  try {
    const d = body.data;
    const r = await answerQuote(w.customerId, w.reference, d.accept, d.accept === false ? (d.reason ?? null) : null);
    return successResponse(r, body.data.accept ? 'Accepted: pay the reservation payment to secure your date' : 'Thanks, we’ve let the team know');
  } catch (error) {
    return customerErrorResponse(error, 'quotation answer');
  }
}
