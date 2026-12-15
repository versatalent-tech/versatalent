import { NextRequest } from 'next/server';
import { requireCustomer, startCustomerSession } from '@/lib/auth/creative-customer-auth';
import { changeCustomerPassword, checkCustomerPassword } from '@/lib/db/repositories/creative-customers';
import { changePasswordSchema } from '@/lib/creative/booking-schemas';
import { bookingOffResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/creative/account/password - change the password; other devices are signed out */
export async function POST(request: NextRequest) {
  const off = await bookingOffResponse();
  if (off) return off;
  const auth = await requireCustomer();
  if ('response' in auth) return auth.response;
  const body = await parseJson(request, changePasswordSchema);
  if ('response' in body) return body.response;
  if (!(await checkCustomerPassword(auth.customer.email, body.data.current_password))) {
    return errorResponse('Your current password is not right', 400, { field: 'current_password' }, 'INVALID');
  }
  const version = await changeCustomerPassword(auth.customer.id, body.data.password);
  await startCustomerSession({ ...auth.customer, sessionVersion: version });
  return successResponse(null, 'Password changed');
}
