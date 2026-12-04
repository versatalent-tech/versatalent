import { NextRequest } from 'next/server';
import { listEventsOnSale } from '@/lib/db/repositories/tickets';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/**
 * GET /api/tickets/on-sale?member=<id>&limit=6 - upcoming events with tickets on sale
 * (member pass page), plus early-access events for a Founding member
 */
export async function GET(request: NextRequest) {
  try {
    const limit = Math.min(50, Math.max(1, Number(request.nextUrl.searchParams.get('limit')) || 6));
    return successResponse(await listEventsOnSale(limit, request.nextUrl.searchParams.get('member')));
  } catch (error) {
    console.error('Events on sale error:', error);
    return ApiErrors.ServerError('Couldn’t load events');
  }
}
