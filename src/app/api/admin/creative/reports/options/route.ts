import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { reportOptions } from '@/lib/db/repositories/creative-analytics';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/reports/options - customers, packages and models for the filters
export async function GET() {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  try {
    return successResponse(await reportOptions());
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
