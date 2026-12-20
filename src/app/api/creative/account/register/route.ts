import { NextRequest } from 'next/server';
import { getClientIp, isLoginThrottled, recordLoginAttempt } from '@/lib/auth/login-throttle';
import { startCustomerSession } from '@/lib/auth/creative-customer-auth';
import { createCustomer, CustomerAccountError, linkCustomerToCrm } from '@/lib/db/repositories/creative-customers';
import { registerSchema } from '@/lib/creative/booking-schemas';
import { bookingOffResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// Sign-ups are counted in login_attempts under their own key and "ip" value, so
// they never count against anyone's sign-ins: at most 5 new accounts per
// connection every 15 minutes.
const registerKey = (ip: string) => `creative-register:${ip}`;

/** POST /api/creative/account/register - create a Creative customer account and sign in */
export async function POST(request: NextRequest) {
  const off = await bookingOffResponse();
  if (off) return off;
  const body = await parseJson(request, registerSchema);
  if ('response' in body) return body.response;

  const ip = getClientIp(request);
  const key = registerKey(ip);
  if (await isLoginThrottled(key, key)) {
    return errorResponse('Too many new accounts from this connection. Try again in 15 minutes.', 429, undefined, 'RATE_LIMITED');
  }
  await recordLoginAttempt(key, key, false);

  try {
    const d = body.data;
    const customer = await createCustomer({
      name: d.name, email: d.email, password: d.password, phone: d.phone, brand: d.brand, website: d.website, marketingConsent: d.marketing_consent, acquisitionSource: d.acquisition_source,
    });
    await startCustomerSession(customer);
    // Into the CRM as a contact under their brand; a failure here never stops the sign-up
    await linkCustomerToCrm(customer.id).catch((error) => console.error('Creative customer CRM link failed:', error));
    return successResponse({ name: customer.name, email: customer.email }, 'Account created', 201);
  } catch (error) {
    if (error instanceof CustomerAccountError) return errorResponse(error.message, 409, { field: 'email' }, error.code);
    console.error('Creative register error:', error);
    return ApiErrors.ServerError('We could not create your account. Please try again.');
  }
}
