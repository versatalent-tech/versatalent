/**
 * Scheduled function: starts the hourly read of talents' own calendars (6d).
 * Scheduled functions only get 30 seconds, so the reading happens in
 * external-calendars-background.mts (up to 15 minutes).
 */
import { externalCalendarSyncToken } from '../../src/lib/availability/external-calendars';

export default async () => {
  if (!process.env.URL) return;
  const response = await fetch(`${process.env.URL}/.netlify/functions/external-calendars-background`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: externalCalendarSyncToken() }),
  });
  console.log(`[external-calendars] Started the hourly read: ${response.status}`);
};

export const config = { schedule: '@hourly' };
