import { getCustomerSession } from '@/lib/auth/creative-customer-auth';
import { bookingOffResponse } from '@/lib/creative/customer-route-helpers';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/creative/account/me - the signed-in customer, or null */
export async function GET() {
  const off = await bookingOffResponse();
  if (off) return off;
  const c = await getCustomerSession();
  return successResponse(c ? { name: c.name, email: c.email, phone: c.phone, brand: c.brand, website: c.website } : null);
}
