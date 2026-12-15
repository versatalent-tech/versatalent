import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { listCrewDays } from '@/lib/db/repositories/creative-running';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/my-days - the production days the signed-in team member is on as crew
export async function GET() {
  const ctx = await creativeAdminContext('creative.production');
  if ('response' in ctx) return ctx.response;
  try {
    return successResponse(await listCrewDays(ctx.session.userId));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
