import { NextRequest } from 'next/server';
import { getOrderWithToken } from '@/lib/db/repositories/tickets';
import { cancelTicketOrder } from '@/lib/services/ticket-payments';
import { SumUpNotConfiguredError } from '@/lib/services/sumup';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';

/**
 * POST /api/tickets/orders/[id]/cancel { k } - the buyer came back from the
 * payment page without paying. Answers { status: 'cancelled' | 'paid' | 'closed' }:
 * 'paid' when the payment went through after all.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const token = typeof body?.k === 'string' ? body.k : '';
  if (!isValidUUID(id)) return ApiErrors.NotFound('Order');

  try {
    const order = await getOrderWithToken(id, token);
    if (!order) return ApiErrors.NotFound('Order');
    return successResponse({ status: await cancelTicketOrder(order) });
  } catch (error) {
    if (error instanceof SumUpNotConfiguredError) return ApiErrors.BadRequest('Online ticket payments aren’t available right now.');
    console.error('Ticket order cancel failed:', error);
    return ApiErrors.ServerError('Couldn’t cancel the order');
  }
}
