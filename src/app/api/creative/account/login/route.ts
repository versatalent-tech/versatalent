import { NextRequest } from 'next/server';
import { getClientIp, isLoginThrottled, recordLoginAttempt, THROTTLED_MESSAGE } from '@/lib/auth/login-throttle';
import { startCustomerSession } from '@/lib/auth/creative-customer-auth';
import { checkCustomerPassword } from '@/lib/db/repositories/creative-customers';
import { loginSchema } from '@/lib/creative/booking-schemas';
import { bookingOffResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/creative/account/login - email and password; repeated failures are throttled */
export async function POST(request: NextRequest) {
  const off = await bookingOffResponse();
  if (off) return off;
  const body = await parseJson(request, loginSchema);
  if ('response' in body) return body.response;

  const ip = getClientIp(request);
  // Kept apart from team sign-ins with a prefix
  const key = `creative:${body.data.email}`;
  try {
    if (await isLoginThrottled(key, ip)) return errorResponse(THROTTLED_MESSAGE, 429, undefined, 'RATE_LIMITED');
    const customer = await checkCustomerPassword(body.data.email, body.data.password);
    await recordLoginAttempt(key, ip, !!customer);
    if (!customer) return errorResponse('Email or password is not right', 401, undefined, 'INVALID_LOGIN');
    await startCustomerSession(customer);
    return successResponse({ name: customer.name, email: customer.email });
  } catch (error) {
    console.error('Creative login error:', error);
    return ApiErrors.ServerError('We could not sign you in. Please try again.');
  }
}
