import { NextRequest } from 'next/server';
import { availabilityContext, scheduleErrorResponse, whenToInterval } from '@/lib/availability/route-helpers';
import { createEntrySchema } from '@/lib/availability/schemas';
import { isWork, type ScheduleCategory } from '@/lib/availability/model';
import { withBuffers } from '@/lib/time/intervals';
import { canSeeTalent } from '@/lib/db/repositories/bookings';
import { createEntry, findBlocking, resolveBuffers, ScheduleError } from '@/lib/db/repositories/schedule';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { announceNewConflicts, notifyProvisionalAdded } from '@/lib/notifications/schedule-notify';

/**
 * POST /api/admin/availability/entries
 * Add a holiday, unavailable period, admin block or manual booking for one or
 * more talents. With dry_run, nothing is saved: the answer lists, per talent,
 * what the new entry would clash with, so the admin sees affected work
 * before saving.
 *
 * Work (bookings, fittings…) is refused for a talent if it clashes; the
 * others are still saved. Holidays and blocks are always saved; clashes
 * with existing work become conflicts to resolve.
 */
export async function POST(request: NextRequest) {
  const ctx = await availabilityContext('availability.edit');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, createEntrySchema);
  if ('response' in body) return body.response;
  const input = body.data;
  const category = input.category as ScheduleCategory;

  const talentIds = [...new Set(input.talent_ids)];
  if (talentIds.some((id) => !canSeeTalent(ctx.scope, id))) {
    return ApiErrors.Forbidden('You can only change availability for talents assigned to you');
  }

  let when;
  try {
    when = whenToInterval(input.when);
  } catch (error) {
    return scheduleErrorResponse(error);
  }
  const work = isWork(category);

  try {
    const results = [];
    for (const talentId of talentIds) {
      const buffers: { prepMinutes?: number; travelBeforeMinutes?: number; travelAfterMinutes?: number } = work
        ? await resolveBuffers(talentId).then((b) => ({
            prepMinutes: input.prep_minutes ?? b.prep,
            travelBeforeMinutes: input.travel_before_minutes ?? b.before,
            travelAfterMinutes: input.travel_after_minutes ?? b.after,
          }))
        : {};
      const needed = withBuffers(when, buffers);
      const blocking = await findBlocking(talentId, needed.start.toISOString(), needed.end.toISOString());
      const clashes = blocking.entries
        .filter((e) => work || isWork(e.category))
        .map((e) => ({ id: e.id, category: e.category, status: e.status, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt }));
      const refused = work && (clashes.length > 0 || blocking.ruleBlocks);

      if (input.dry_run) {
        results.push({ talentId, clashes, recurringRule: work && blocking.ruleBlocks, wouldSave: !refused });
        continue;
      }
      if (refused) {
        results.push({ talentId, saved: false, error: 'This clashes with something already in their schedule', clashes });
        continue;
      }
      try {
        const id = await createEntry(
          { userId: ctx.actor.userId },
          {
            talentId,
            category,
            status: input.status,
            start: when.start,
            end: when.end,
            allDay: when.allDay,
            prepMinutes: work ? buffers.prepMinutes : null,
            travelBeforeMinutes: work ? buffers.travelBeforeMinutes : null,
            travelAfterMinutes: work ? buffers.travelAfterMinutes : null,
            title: input.title,
            location: input.location,
            internalNote: input.internal_note,
            privateReason: input.private_reason,
          }
        );
        results.push({ talentId, saved: true, id, flagged: clashes.length });
      } catch (error) {
        if (error instanceof ScheduleError) {
          results.push({ talentId, saved: false, error: error.message });
          continue;
        }
        throw error;
      }
    }
    if (!input.dry_run) {
      // Provisional work waits for each talent's yes or no in the portal
      if (work && input.status === 'provisional') {
        const span = { startsAt: when.start.toISOString(), endsAt: when.end.toISOString(), allDay: when.allDay };
        await Promise.all(results.filter((r) => 'saved' in r && r.saved).map((r) => notifyProvisionalAdded(r.talentId, span)));
      }
      await announceNewConflicts();
    }
    return successResponse({ results }, input.dry_run ? 'Checked' : 'Saved', input.dry_run ? 200 : 201);
  } catch (error) {
    if (error instanceof ScheduleError) return scheduleErrorResponse(error);
    console.error('Error saving availability entry:', error);
    return ApiErrors.ServerError('Failed to save');
  }
}
