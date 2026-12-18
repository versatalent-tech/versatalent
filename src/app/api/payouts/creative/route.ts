import { NextRequest } from 'next/server';
import { creativePayoutContext } from '@/lib/creative/payout-access';
import { listOwedCreativePay, listRecentCreativePay } from '@/lib/db/repositories/creative-payouts';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// GET /api/payouts/creative?view=owed|paid - models' Creative day pay still to pay out, or recently paid
export async function GET(request: NextRequest) {
  const ctx = await creativePayoutContext();
  if ('response' in ctx) return ctx.response;
  const view = request.nextUrl.searchParams.get('view') === 'paid' ? 'paid' : 'owed';
  try {
    return successResponse(view === 'paid' ? await listRecentCreativePay(ctx.scope) : await listOwedCreativePay(ctx.scope));
  } catch (error) {
    console.error('Error loading Creative payouts:', error);
    return ApiErrors.ServerError('Failed to load Creative model pay');
  }
}
