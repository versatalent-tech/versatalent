import { NextRequest } from 'next/server';
import { getClientIp, isLoginThrottled, recordLoginAttempt } from '@/lib/auth/login-throttle';
import { startCustomerSession } from '@/lib/auth/creative-customer-auth';
import { peekCustomerResetLink, redeemCustomerResetLink } from '@/lib/db/repositories/creative-customers';
import { resetSchema } from '@/lib/creative/booking-schemas';
import { bookingOffResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

const INVALID_LINK = 'This link has expired or has already been used. Ask us for a new one.';
// Bad links are counted per connection, apart from sign-ins: 5 every 15 minutes
const resetKey = (ip: string) => `creative-reset:${ip}`;

/** GET /api/creative/account/reset?token= - does this link still work? */
export async function GET(request: NextRequest) {
  const off = await bookingOffResponse();
  if (off) return off;
  const token = request.nextUrl.searchParams.get('token') ?? '';
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return ApiErrors.BadRequest(INVALID_LINK);
  const link = await peekCustomerResetLink(token);
  return link ? successResponse({ name: link.name }) : ApiErrors.BadRequest(INVALID_LINK);
}

/** POST /api/creative/account/reset - set a new password with a one-time link; signs out every other session */
export async function POST(request: NextRequest) {
  const off = await bookingOffResponse();
  if (off) return off;
  const key = resetKey(getClientIp(request));
  if (await isLoginThrottled(key, key)) return errorResponse('Too many attempts. Try again in 15 minutes.', 429, undefined, 'RATE_LIMITED');
  const body = await parseJson(request, resetSchema);
  if ('response' in body) return body.response;
  try {
    const customer = await redeemCustomerResetLink(body.data.token, body.data.password);
    if (!customer) {
      await recordLoginAttempt(key, key, false);
      return ApiErrors.BadRequest(INVALID_LINK);
    }
    await startCustomerSession(customer);
    return successResponse({ name: customer.name }, 'Password changed');
  } catch (error) {
    console.error('Creative reset error:', error);
    return ApiErrors.ServerError('We could not change your password. Please try again.');
  }
}
