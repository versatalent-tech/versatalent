import { NextRequest, NextResponse } from 'next/server';
import { can } from '@/lib/auth/permissions';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { REPORT_KEYS, canSeeReport, filtersFromQuery, toCsv, type ReportKey } from '@/lib/creative/analytics';
import { getReport } from '@/lib/db/repositories/creative-analytics';
import { ApiErrors, errorResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/reports/export?report=<key>&<filters> - one report as CSV
export async function GET(request: NextRequest) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const q = request.nextUrl.searchParams;
  const key = q.get('report') as ReportKey;
  if (!REPORT_KEYS.includes(key)) return ApiErrors.BadRequest('Choose a report');
  const money = can(ctx.session.role, 'creative.finance');
  if (!canSeeReport(key, money)) return errorResponse('Only admins can see money reports', 403, undefined, 'FORBIDDEN');
  const f = filtersFromQuery(q);
  if (!f.success) return ApiErrors.BadRequest(f.error.issues[0]?.message ?? 'Check the filters');
  try {
    const table = await getReport(key, f.data, money);
    if (!table) return ApiErrors.NotFound('Report');
    return new NextResponse(toCsv(table), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="creative-${key.replace(/_/g, '-')}-${f.data.from}-to-${f.data.to}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
