import { NextRequest } from 'next/server';
import { can } from '@/lib/auth/permissions';
import { availabilityContext, redactPrivate, readTalentIds, readWindow } from '@/lib/availability/route-helpers';
import {
  countOpenConflicts,
  listEntries,
  listRosterTalents,
  listRules,
  listTalentSettings,
  releaseExpiredHolds,
} from '@/lib/db/repositories/schedule';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

/**
 * GET /api/admin/availability?from=&to=[&talents=id,id]
 * Everything the roster and model calendars need for the window: talents in
 * the caller's scope, their entries (buffers included), recurring rules and
 * schedule settings. The page works out each day's state with
 * src/lib/availability/model.ts.
 */
export async function GET(request: NextRequest) {
  const ctx = await availabilityContext('availability.view');
  if ('response' in ctx) return ctx.response;
  const window = readWindow(request.nextUrl.searchParams);
  if (!window) return ApiErrors.BadRequest('Choose a date range of up to 13 months');
  const talentIds = readTalentIds(request.nextUrl.searchParams);

  try {
    await releaseExpiredHolds();
    const [talents, entries, rules, settings, openConflicts] = await Promise.all([
      listRosterTalents(ctx.scope),
      listEntries(ctx.scope, window, { talentIds }),
      listRules(ctx.scope, talentIds),
      listTalentSettings(ctx.scope, talentIds),
      countOpenConflicts(ctx.scope),
    ]);
    return successResponse(redactPrivate(ctx, {
      talents,
      entries,
      rules,
      settings,
      openConflicts,
      permissions: {
        edit: can(ctx.session.role, 'availability.edit'),
        manage: can(ctx.session.role, 'availability.manage'),
      },
    }));
  } catch (error) {
    console.error('Error loading availability:', error);
    return ApiErrors.ServerError('Failed to load availability');
  }
}
