/**
 * Scheduled function: reminders the day before for talents and the team (bookings at 10:00,
 * tasks at 09:00, UK time) and deleting notifications older than 90 days.
 * Also releases expired schedule holds and announces new schedule conflicts.
 * Runs hourly so the UK hours stay right when the clocks change.
 */
import { runReminders } from '../../src/lib/notifications/reminders';

export default async () => {
  const sent = await runReminders();
  if (sent.bookings || sent.tasks) console.log(`[talent-reminders] ${sent.bookings} booking and ${sent.tasks} task reminder(s)`);
  if (sent.holdsReleased || sent.conflicts) {
    console.log(`[talent-reminders] ${sent.holdsReleased} expired hold(s) released, ${sent.conflicts} schedule conflict(s) announced`);
  }
};

export const config = { schedule: '@hourly' };
