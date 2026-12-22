/**
 * The waiting list for fully booked Creative production days: the form, the
 * statuses and the moves between them, and the prefilled email the team
 * sends when a session frees up. No database or framework imports.
 *
 * Nothing is reserved and nothing is sent automatically: the team offers a
 * free session to the people waiting, in the order they joined.
 */
import { z } from 'zod';

export const WAITLIST_STATUSES = ['waiting', 'offered', 'booked', 'declined', 'removed'] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

export const WAITLIST_STATUS_LABELS: Record<WaitlistStatus, string> = {
  waiting: 'Waiting',
  offered: 'Offered a session',
  booked: 'Booked',
  declined: 'Declined',
  removed: 'Removed',
};

/** Still in the queue (counted for places) */
export const LIVE_STATUSES: readonly WaitlistStatus[] = ['waiting', 'offered'];

export const WAITLIST_ACTIONS = ['offer', 'booked', 'declined', 'remove', 'requeue'] as const;
export type WaitlistAction = (typeof WAITLIST_ACTIONS)[number];

const MOVES: Record<WaitlistAction, { from: readonly WaitlistStatus[]; to: WaitlistStatus }> = {
  offer: { from: ['waiting'], to: 'offered' },
  booked: { from: ['waiting', 'offered'], to: 'booked' },
  declined: { from: ['waiting', 'offered'], to: 'declined' },
  remove: { from: ['waiting', 'offered'], to: 'removed' },
  // Back in the queue in their original place (an offer that fell through, or a mistake)
  requeue: { from: ['offered', 'booked', 'declined', 'removed'], to: 'waiting' },
};

/** The status an action leads to, or null when it isn't allowed from here */
export function nextWaitlistStatus(current: WaitlistStatus, action: WaitlistAction): WaitlistStatus | null {
  const move = MOVES[action];
  return move.from.includes(current) ? move.to : null;
}

/** Entries are deleted this long after their day ends */
export const WAITLIST_KEEP_DAYS = 90;

/** Joins allowed from one connection per hour */
export const WAITLIST_JOINS_PER_HOUR = 5;

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));

export const waitlistJoinSchema = z.object({
  day_id: z.string().uuid('Choose a production day'),
  name: z.string().trim().min(2, 'Enter your name').max(120),
  email: z.string().trim().toLowerCase().max(200).email('Enter a valid email address'),
  phone: optText(40),
  brand: optText(160),
  package_slug: optText(60),
  method: z.enum(['in_person', 'remote']).nullable().optional().transform((v) => v ?? null),
  note: optText(1000),
  marketing_consent: z.boolean().optional().default(false),
  // Bots fill this hidden field; people never see it
  company_url: z.string().max(500).optional(),
});
export type WaitlistJoinInput = z.output<typeof waitlistJoinSchema>;

export const waitlistUpdateSchema = z
  .object({
    action: z.enum(WAITLIST_ACTIONS).optional(),
    // Left out: unchanged. Empty: cleared.
    staff_note: z
      .string()
      .trim()
      .max(2000)
      .nullable()
      .optional()
      .transform((v) => (v === undefined ? undefined : v || null)),
  })
  .refine((v) => v.action !== undefined || v.staff_note !== undefined, { message: 'Nothing to change' });

/** People ahead in the queue (still waiting or offered) plus one */
export function queuePlace(entries: { id: string; status: WaitlistStatus; createdAt: string }[], id: string): number | null {
  const me = entries.find((e) => e.id === id);
  if (!me || !LIVE_STATUSES.includes(me.status)) return null;
  return entries.filter((e) => LIVE_STATUSES.includes(e.status) && (e.createdAt < me.createdAt || (e.createdAt === me.createdAt && e.id < me.id))).length + 1;
}

const ukDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** The email the team sends when a session frees up (opened in their own email app) */
export function sessionFreeMailto(i: { email: string; name: string; dayTitle: string; dayStartsAt: string; bookingUrl: string }): string {
  const first = i.name.trim().split(/\s+/)[0] || 'there';
  const subject = `A session is free on ${ukDay(i.dayStartsAt)}`;
  const body = [
    `Hi ${first},`,
    '',
    `You joined the waiting list for ${i.dayTitle}, on ${ukDay(i.dayStartsAt)}. A session has become free.`,
    '',
    `You can choose it and reserve it here: ${i.bookingUrl}`,
    '',
    "Sessions are given out as they are booked, so we can't hold it for long. Reply to this email if you have any questions, or if you'd like to leave the waiting list.",
    '',
    'VersaTalent Creative',
  ].join('\n');
  return `mailto:${encodeURIComponent(i.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
