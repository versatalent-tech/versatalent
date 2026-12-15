import { NextRequest } from 'next/server';
import { seesMoney } from '@/lib/creative/access';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { getSuggestions } from '@/lib/db/repositories/creative-matching';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/matching?min=2 - suggested dates from the open availability requests.
// Worked out now, never stored; margins for admins only.
export async function GET(request: NextRequest) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const min = Number(request.nextUrl.searchParams.get('min') ?? '1');
  try {
    const result = await getSuggestions({ finance: seesMoney(ctx.session.role), minRequests: Number.isInteger(min) && min >= 1 && min <= 10 ? min : 1 });
    return successResponse(result);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
