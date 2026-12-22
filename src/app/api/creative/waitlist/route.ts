import { NextRequest } from 'next/server';
import { getClientIp } from '@/lib/auth/login-throttle';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { listPublicDays } from '@/lib/db/repositories/creative-public';
import { announceWaitlistJoin, countRecentWaitlistJoins, joinWaitlist } from '@/lib/db/repositories/creative-waitlist';
import { WAITLIST_JOINS_PER_HOUR, waitlistJoinSchema } from '@/lib/creative/waitlist';
import { creativeErrorResponse } from '@/lib/creative/route-helpers';
import { errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/**
 * POST /api/creative/waitlist - public. Join the waiting list for a fully
 * booked production day. Reserves nothing: when a session frees up, the team
 * contacts the people waiting, in the order they joined.
 */
export async function POST(request: NextRequest) {
  if (!(await isFeatureEnabled('creative_public'))) return errorResponse('Not found', 404, undefined, 'FEATURE_OFF');

  const parsed = waitlistJoinSchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return errorResponse(issue?.message ?? 'Please check the form', 400, { field: issue?.path?.join('.') }, 'INVALID');
  }
  // Pretend success to bots so they don't retry
  if (parsed.data.company_url) return successResponse({ place: null, already: false }, 'Thank you', 201);

  try {
    const ip = getClientIp(request);
    if ((await countRecentWaitlistJoins(ip)) >= WAITLIST_JOINS_PER_HOUR) {
      return errorResponse('Too many requests from this connection. Please email us instead.', 429, undefined, 'RATE_LIMITED');
    }
    const day = (await listPublicDays(await isFeatureEnabled('creative_booking'))).find((d) => d.id === parsed.data.day_id);
    const joined = await joinWaitlist(parsed.data, ip, day);
    if (!joined.already) {
      await announceWaitlistJoin({
        id: joined.id,
        dayId: parsed.data.day_id,
        dayTitle: joined.dayTitle,
        dayStartsAt: joined.dayStartsAt,
        name: parsed.data.name,
        brand: parsed.data.brand,
        place: joined.place,
      });
    }
    return successResponse({ place: joined.place, already: joined.already }, 'Thank you', joined.already ? 200 : 201);
  } catch (error) {
    if (!(error instanceof Error && error.name === 'CreativeError')) console.error('Error joining a Creative waiting list:', error);
    return creativeErrorResponse(error);
  }
}
