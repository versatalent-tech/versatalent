import { NextRequest } from 'next/server';
import { can } from '@/lib/auth/permissions';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { REPORT_GROUPS, filtersFromQuery, type ReportGroup } from '@/lib/creative/analytics';
import { getReportGroup } from '@/lib/db/repositories/creative-analytics';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/reports?group=money|bookings|production&from=&to=&customer_id=&package_id=&talent_id=&method=&status=
export async function GET(request: NextRequest) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const q = request.nextUrl.searchParams;
  const group = q.get('group') as ReportGroup;
  if (!(group in REPORT_GROUPS)) return ApiErrors.BadRequest('Choose a report group');
  const money = can(ctx.session.role, 'creative.finance');
  if (group === 'money' && !money) return errorResponse('Only admins can see money reports', 403, undefined, 'FORBIDDEN');
  const f = filtersFromQuery(q);
  if (!f.success) return ApiErrors.BadRequest(f.error.issues[0]?.message ?? 'Check the filters');
  try {
    return successResponse({ tables: await getReportGroup(group, f.data, money) });
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
