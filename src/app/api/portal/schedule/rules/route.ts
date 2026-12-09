import { NextRequest } from 'next/server';
import { portalScheduleContext } from '@/lib/availability/route-helpers';
import { portalRuleSchema } from '@/lib/availability/schemas';
import { addPortalRule, requestPolicy, ruleAffectedWork } from '@/lib/db/repositories/schedule-portal';
import { parseBody } from '@/lib/crm/route-helpers';
import { notifyRuleRequest } from '@/lib/notifications/schedule-notify';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

/**
 * POST /api/portal/schedule/rules - a regular restriction ("every Monday
 * morning"). Active at once, or waiting for approval when the talent's rule
 * says so (by default: only when it would cover booked work in the next 12
 * months). With dry_run, nothing is saved.
 */
export async function POST(request: NextRequest) {
  const auth = await portalScheduleContext();
  if ('response' in auth) return auth.response;
  const body = await parseBody(request, portalRuleSchema);
  if ('response' in body) return body.response;
  const rule = {
    weekdays: body.data.weekdays,
    startTime: body.data.start_time,
    endTime: body.data.end_time,
    validFrom: body.data.valid_from,
    validUntil: body.data.valid_until,
    category: body.data.category as 'unavailable' | 'personal',
    note: body.data.note ?? null,
  };

  try {
    if (body.data.dry_run) {
      const [affected, policy] = await Promise.all([ruleAffectedWork(auth.talent.talentId, rule), requestPolicy(auth.talent.talentId)]);
      return successResponse({ affected, needsApproval: policy === 'always' || (policy === 'when_conflicting' && affected > 0) }, 'Checked');
    }
    const result = await addPortalRule(auth.talent, rule);
    await notifyRuleRequest(auth.talent, rule, result.status, result.affected);
    return successResponse(result, result.status === 'pending_approval' ? 'Sent for approval' : 'Saved', 201);
  } catch (error) {
    console.error('Portal rule error:', error);
    return ApiErrors.ServerError('Failed to save');
  }
}
