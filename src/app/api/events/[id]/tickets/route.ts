import { NextRequest } from 'next/server';
import { getPublicTicketEvent } from '@/lib/db/repositories/tickets';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/**
 * GET /api/events/[id]/tickets?member=<id> - the event's ticket types, prices
 * and what's left (public). With a member's card or pass, a Founding member
 * also sees early access.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const event = await getPublicTicketEvent(id, request.nextUrl.searchParams.get('member'));
    return event ? successResponse(event) : ApiErrors.NotFound('Event');
  } catch (error) {
    console.error('Ticket types error:', error);
    return ApiErrors.ServerError('Couldn’t load the tickets');
  }
}
