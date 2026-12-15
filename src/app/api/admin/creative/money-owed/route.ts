import { seesMoney } from '@/lib/creative/access';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { getMoneyOwed } from '@/lib/db/repositories/creative-money-owed';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/money-owed - balances and unpaid requests; refunds due for admins only
export async function GET() {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  try {
    const withRefunds = seesMoney(ctx.session.role);
    return successResponse({ ...(await getMoneyOwed(withRefunds)), refundsShown: withRefunds });
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
