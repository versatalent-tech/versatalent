import { endCustomerSession } from '@/lib/auth/creative-customer-auth';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/creative/account/logout */
export async function POST() {
  await endCustomerSession();
  return successResponse(null, 'Signed out');
}
