/**
 * Background function: reads talents' own calendars (see
 * src/lib/availability/external-calendars.ts). Started hourly by
 * external-calendars.mts. Does nothing while the switch is off.
 *
 * Anyone can call this URL, so it only acts when given the sync token
 * derived from SESSION_SECRET.
 */
import { isValidExternalCalendarSyncToken, syncExternalCalendars } from '../../src/lib/availability/external-calendars';

export default async (request: Request) => {
  const body = await request.json().catch(() => null);
  if (!isValidExternalCalendarSyncToken(body?.token)) return;
  const result = await syncExternalCalendars();
  if (!result.skipped) {
    console.log(`[external-calendars] ${result.read} read, ${result.failed} failed, ${result.conflicts} conflict(s) announced`);
  }
};

export const config = { background: true };
