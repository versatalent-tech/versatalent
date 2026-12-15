import { NextRequest } from 'next/server';
import { can } from '@/lib/auth/permissions';
import { availabilityContext, scheduleErrorResponse, whenToInterval, redactPrivate } from '@/lib/availability/route-helpers';
import { updateEntrySchema } from '@/lib/availability/schemas';
import { isWork } from '@/lib/availability/model';
import { withBuffers } from '@/lib/time/intervals';
import {
  entryHistory,
  findBlocking,
  getEntry,
  moveEntry,
  setEntryBuffers,
  setEntryStatus,
  updateEntryDetails,
} from '@/lib/db/repositories/schedule';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { spanLabel } from '@/lib/notifications/schedule-messages';
import { announceNewConflicts, notifyRequestDecided } from '@/lib/notifications/schedule-notify';
import { isValidUUID } from '@/lib/utils/validation';

type Params = { params: Promise<{ id: string }> };

// GET /api/admin/availability/entries/[id] - the entry and its change history
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await availabilityContext('availability.view');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isValidUUID(id)) return ApiErrors.NotFound('Entry');
  const entry = await getEntry(ctx.scope, id);
  if (!entry) return ApiErrors.NotFound('Entry');
  return successResponse(redactPrivate(ctx, { entry, history: await entryHistory(id) }));
}

/**
 * PATCH /api/admin/availability/entries/[id]
 * Move, change buffers or status, or edit notes. Times, title and location
 * only on entries made here or in the portal; bookings, events and
 * unavailable days are changed where they were made. Approving or
 * rejecting a request, and buffers on mirrored entries, need
 * availability.manage. With dry_run, reports what the new times would clash
 * with and saves nothing.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await availabilityContext('availability.edit');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isValidUUID(id)) return ApiErrors.NotFound('Entry');
  const body = await parseBody(request, updateEntrySchema);
  if ('response' in body) return body.response;
  const input = body.data;
  const entry = await getEntry(ctx.scope, id);
  if (!entry) return ApiErrors.NotFound('Entry');
  const manage = can(ctx.session.role, 'availability.manage');
  const actor = { userId: ctx.actor.userId };

  if (entry.status === 'pending_approval' && input.status && !manage) {
    return ApiErrors.Forbidden('Only admins can approve or reject requests');
  }
  const buffersChanged =
    input.prep_minutes !== undefined || input.travel_before_minutes !== undefined || input.travel_after_minutes !== undefined;
  if (buffersChanged && !entry.editable && !manage) {
    return ApiErrors.Forbidden('Only admins can change buffers on bookings and events');
  }

  try {
    if (input.when) {
      const when = whenToInterval(input.when);
      if (input.dry_run) {
        const needed = withBuffers(when, {
          prepMinutes: input.prep_minutes ?? entry.prepMinutes,
          travelBeforeMinutes: input.travel_before_minutes ?? entry.travelBeforeMinutes,
          travelAfterMinutes: input.travel_after_minutes ?? entry.travelAfterMinutes,
        });
        const blocking = await findBlocking(entry.talentId, needed.start.toISOString(), needed.end.toISOString(), entry.id);
        const clashes = blocking.entries.filter((e) => isWork(entry.category) || isWork(e.category));
        return successResponse({ clashes, recurringRule: isWork(entry.category) && blocking.ruleBlocks });
      }
      await moveEntry(actor, entry, {
        start: when.start,
        end: when.end,
        allDay: when.allDay,
        prepMinutes: input.prep_minutes,
        travelBeforeMinutes: input.travel_before_minutes,
        travelAfterMinutes: input.travel_after_minutes,
      });
    } else if (buffersChanged) {
      await setEntryBuffers(actor, entry, {
        prepMinutes: input.prep_minutes,
        travelBeforeMinutes: input.travel_before_minutes,
        travelAfterMinutes: input.travel_after_minutes,
      });
    }
    if (input.title !== undefined || input.location !== undefined || input.internal_note !== undefined || input.private_reason !== undefined) {
      await updateEntryDetails(actor, entry, {
        title: input.title,
        location: input.location,
        internalNote: input.internal_note,
        privateReason: input.private_reason,
      });
    }
    if (input.status && input.status !== entry.status) {
      await setEntryStatus(actor, entry, input.status);
      if (entry.status === 'pending_approval' && (input.status === 'confirmed' || input.status === 'rejected')) {
        await notifyRequestDecided(entry.talentId, 'time_off', spanLabel(entry), input.status === 'confirmed');
      }
    }
    await announceNewConflicts();
    return successResponse(redactPrivate(ctx, { entry: await getEntry(ctx.scope, id) }), 'Saved');
  } catch (error) {
    try {
      return scheduleErrorResponse(error);
    } catch {
      console.error('Error updating availability entry:', error);
      return ApiErrors.ServerError('Failed to save');
    }
  }
}
