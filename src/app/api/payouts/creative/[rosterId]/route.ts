import { NextRequest } from 'next/server';
import { creativePayoutContext } from '@/lib/creative/payout-access';
import { clearCreativePay } from '@/lib/db/repositories/creative-payouts';
import { logAudit } from '@/lib/db/repositories/audit-log';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

// DELETE /api/payouts/creative/[rosterId] - undo a Creative pay payment recorded by mistake
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ rosterId: string }> }) {
  const ctx = await creativePayoutContext();
  if ('response' in ctx) return ctx.response;
  const { rosterId } = await params;
  if (!isValidUUID(rosterId)) return ApiErrors.NotFound('Payment');

  try {
    const before = await clearCreativePay(ctx.scope, rosterId);
    if (!before) return ApiErrors.NotFound('Payment');
    await logAudit(ctx.actor, 'creative_model_payment_undone', 'creative_day', before.dayId, {
      before: { roster_id: rosterId, model: before.talent.name, paid_at: before.paidAt, paid_pence: before.paidPence, reference: before.paidReference },
    });
    return successResponse(null, 'Payment removed');
  } catch (error) {
    console.error('Error undoing Creative payout:', error);
    return ApiErrors.ServerError('Failed to undo');
  }
}
