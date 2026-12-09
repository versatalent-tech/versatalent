import { NextRequest } from 'next/server';
import { portalScheduleContext, readWindow } from '@/lib/availability/route-helpers';
import { listPortalEntries, listPortalRules, requestPolicy } from '@/lib/db/repositories/schedule-portal';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/**
 * GET /api/portal/schedule[?from=&to=] - the talent's own schedule: when
 * they're busy, their time off and requests, provisional work waiting for
 * their reply, and their regular restrictions. Defaults to the last 30 days
 * and the next 6 months.
 */
export async function GET(request: NextRequest) {
  const auth = await portalScheduleContext();
  if ('response' in auth) return auth.response;
  const params = request.nextUrl.searchParams;
  const window = params.has('from')
    ? readWindow(params)
    : { from: new Date(Date.now() - 30 * 86_400_000).toISOString(), to: new Date(Date.now() + 183 * 86_400_000).toISOString() };
  if (!window) return ApiErrors.BadRequest('Choose a date range of up to 13 months');
  try {
    const [entries, rules, policy] = await Promise.all([
      listPortalEntries(auth.talent, window),
      listPortalRules(auth.talent),
      requestPolicy(auth.talent.talentId),
    ]);
    return successResponse({ entries, rules, policy, window });
  } catch (error) {
    console.error('Portal schedule error:', error);
    return ApiErrors.ServerError('Failed to load your schedule');
  }
}
