import { NextRequest } from 'next/server';
import { availabilityContext } from '@/lib/availability/route-helpers';
import { createRuleSchema } from '@/lib/availability/schemas';
import { logAudit } from '@/lib/db/repositories/audit-log';
import { canSeeTalent } from '@/lib/db/repositories/bookings';
import { createRule } from '@/lib/db/repositories/schedule';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// POST /api/admin/availability/rules - a recurring restriction, e.g. "Mondays 09:00–13:00"
export async function POST(request: NextRequest) {
  const ctx = await availabilityContext('availability.edit');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, createRuleSchema);
  if ('response' in body) return body.response;
  const r = body.data;
  if (!canSeeTalent(ctx.scope, r.talent_id)) return ApiErrors.Forbidden('You can only change availability for talents assigned to you');

  try {
    const id = await createRule(
      { userId: ctx.actor.userId },
      {
        talentId: r.talent_id,
        category: r.category,
        weekdays: r.weekdays,
        startTime: r.start_time,
        endTime: r.end_time,
        validFrom: r.valid_from,
        validUntil: r.valid_until,
        status: 'active',
        internalNote: r.internal_note,
        privateReason: r.private_reason,
      }
    );
    await logAudit({ userId: ctx.actor.userId ?? undefined, name: ctx.actor.name ?? undefined }, 'create', 'talent_schedule_rule', id, { after: r });
    return successResponse({ id }, 'Saved', 201);
  } catch (error) {
    console.error('Error saving rule:', error);
    return ApiErrors.ServerError('Failed to save');
  }
}
