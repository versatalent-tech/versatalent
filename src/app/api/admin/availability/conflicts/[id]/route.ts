import { NextRequest } from 'next/server';
import { availabilityContext } from '@/lib/availability/route-helpers';
import { resolveConflictSchema } from '@/lib/availability/schemas';
import { logAudit } from '@/lib/db/repositories/audit-log';
import { resolveConflict } from '@/lib/db/repositories/schedule';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

/**
 * PATCH /api/admin/availability/conflicts/[id] - record how a conflict was
 * resolved (or why it's dismissed). Changing the entries themselves (moving,
 * cancelling, a replacement talent) is done on the entries or at their source;
 * a conflict that stops overlapping closes by itself.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await availabilityContext('availability.manage');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isValidUUID(id)) return ApiErrors.NotFound('Conflict');
  const body = await parseBody(request, resolveConflictSchema);
  if ('response' in body) return body.response;

  const done = await resolveConflict(ctx.scope, id, body.data.status, body.data.resolution, { userId: ctx.actor.userId });
  if (!done) return ApiErrors.NotFound('Open conflict');
  await logAudit({ userId: ctx.actor.userId ?? undefined, name: ctx.actor.name ?? undefined }, body.data.status, 'schedule_conflict', id, {
    after: body.data,
  });
  return successResponse(null, body.data.status === 'resolved' ? 'Marked resolved' : 'Dismissed');
}
