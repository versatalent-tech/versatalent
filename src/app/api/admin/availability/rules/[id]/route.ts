import { NextRequest } from 'next/server';
import { can } from '@/lib/auth/permissions';
import { availabilityContext } from '@/lib/availability/route-helpers';
import { updateRuleSchema } from '@/lib/availability/schemas';
import { logAudit } from '@/lib/db/repositories/audit-log';
import { getRule, setRuleStatus } from '@/lib/db/repositories/schedule';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { ruleLabel } from '@/lib/notifications/schedule-messages';
import { notifyRequestDecided } from '@/lib/notifications/schedule-notify';
import { isValidUUID } from '@/lib/utils/validation';

// PATCH /api/admin/availability/rules/[id] - end a rule; approve or reject a requested one (admins)
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await availabilityContext('availability.edit');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isValidUUID(id)) return ApiErrors.NotFound('Rule');
  const body = await parseBody(request, updateRuleSchema);
  if ('response' in body) return body.response;
  const rule = await getRule(ctx.scope, id);
  if (!rule) return ApiErrors.NotFound('Rule');
  if (rule.status === 'pending_approval' && body.data.status !== 'ended' && !can(ctx.session.role, 'availability.manage')) {
    return ApiErrors.Forbidden('Only admins can approve or reject requests');
  }
  if (rule.status !== 'pending_approval' && body.data.status !== 'ended') {
    return ApiErrors.BadRequest('Only requested rules can be approved or rejected');
  }

  await setRuleStatus({ userId: ctx.actor.userId }, id, body.data.status);
  await logAudit({ userId: ctx.actor.userId ?? undefined, name: ctx.actor.name ?? undefined }, body.data.status, 'talent_schedule_rule', id, {
    before: { status: rule.status },
    after: { status: body.data.status },
  });
  if (rule.status === 'pending_approval' && body.data.status !== 'ended') {
    await notifyRequestDecided(rule.talentId, 'rule', ruleLabel(rule), body.data.status === 'active');
  }
  return successResponse(null, 'Saved');
}
