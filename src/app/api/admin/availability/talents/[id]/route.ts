import { NextRequest } from 'next/server';
import { availabilityContext, redactPrivate } from '@/lib/availability/route-helpers';
import { talentSettingsSchema } from '@/lib/availability/schemas';
import { logAudit } from '@/lib/db/repositories/audit-log';
import { canSeeTalent } from '@/lib/db/repositories/bookings';
import { listTalentSettings, saveTalentSettings } from '@/lib/db/repositories/schedule';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

/**
 * PUT /api/admin/availability/talents/[id] - a talent's own preparation and
 * travel buffers (empty = the platform defaults) and suspension from new
 * bookings, and how their portal requests are approved. New entries use
 * them; existing ones keep theirs.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await availabilityContext('availability.manage');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isValidUUID(id) || !canSeeTalent(ctx.scope, id)) return ApiErrors.NotFound('Talent');
  const body = await parseBody(request, talentSettingsSchema);
  if ('response' in body) return body.response;

  try {
    const [before] = await listTalentSettings(ctx.scope, [id]);
    const after = {
      talentId: id,
      prepMinutes: body.data.prep_minutes,
      travelBeforeMinutes: body.data.travel_before_minutes,
      travelAfterMinutes: body.data.travel_after_minutes,
      suspended: body.data.suspended,
      suspendedReason: body.data.suspended_reason ?? null,
      requestApproval: body.data.request_approval ?? before?.requestApproval ?? 'default',
    };
    await saveTalentSettings({ userId: ctx.actor.userId }, after);
    await logAudit({ userId: ctx.actor.userId ?? undefined, name: ctx.actor.name ?? undefined }, 'update', 'talent_schedule_settings', id, {
      before: before ?? null,
      after,
    });
    return successResponse(redactPrivate(ctx, after), 'Saved');
  } catch (error) {
    console.error('Error saving talent schedule settings:', error);
    return ApiErrors.ServerError('Failed to save');
  }
}
