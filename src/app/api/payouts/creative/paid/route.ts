import { NextRequest } from 'next/server';
import { z } from 'zod';
import { parseBody } from '@/lib/crm/route-helpers';
import { creativePayoutContext } from '@/lib/creative/payout-access';
import { markCreativePayPaid } from '@/lib/db/repositories/creative-payouts';
import { logAudit } from '@/lib/db/repositories/audit-log';
import { notifyCreativePayouts } from '@/lib/notifications/notify';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

const schema = z.object({
  roster_ids: z.array(z.string().uuid()).min(1, 'Choose at least one day').max(200),
  paid_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date'),
  reference: z
    .string()
    .trim()
    .max(200)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
});

// POST /api/payouts/creative/paid - record that models have been paid for these Creative days
export async function POST(request: NextRequest) {
  const ctx = await creativePayoutContext();
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, schema);
  if ('response' in body) return body.response;

  const paidOn = body.data.paid_on!;
  const today = new Date().toISOString().slice(0, 10);
  if (paidOn > today) return ApiErrors.BadRequest('The payment date can’t be in the future');

  try {
    const paid = await markCreativePayPaid(ctx.scope, ctx.actor, body.data.roster_ids!, paidOn, body.data.reference ?? null);
    for (const p of paid) {
      await logAudit(ctx.actor, 'creative_model_paid', 'creative_day', p.dayId, {
        after: { roster_id: p.rosterId, model: p.talent.name, paid_pence: p.paidPence, paid_on: paidOn, reference: body.data.reference ?? null },
      });
    }
    await notifyCreativePayouts(paid);
    const skipped = body.data.roster_ids!.length - paid.length;
    return successResponse(
      { paid, skipped },
      skipped > 0 ? `${paid.length} marked as paid; ${skipped} skipped (already paid, not confirmed or the day hasn’t ended)` : `${paid.length} marked as paid`
    );
  } catch (error) {
    console.error('Error recording Creative payouts:', error);
    return ApiErrors.ServerError('Failed to record the payment');
  }
}
