/**
 * What the public sees about a production day. Only real figures are used:
 * no invented scarcity. "Limited availability" means few sessions really
 * are left; a day isn't "Confirmed" until an admin confirms it.
 */

export type PublicDayStatus =
  | 'accepting'
  | 'awaiting_confirmation'
  | 'confirmed'
  | 'limited'
  | 'fully_booked'
  | 'closed'
  | 'postponed'
  | 'cancelled';

export const PUBLIC_STATUS_LABELS: Record<PublicDayStatus, string> = {
  accepting: 'Accepting reservations',
  awaiting_confirmation: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  limited: 'Limited availability',
  fully_booked: 'Fully booked',
  closed: 'Booking closed',
  postponed: 'Postponed',
  cancelled: 'Cancelled',
};

export interface PublicDayFacts {
  status: 'draft' | 'open' | 'confirmed' | 'closed' | 'postponed' | 'cancelled' | 'completed';
  startsAt: string;
  bookingDeadline: string | null;
  totalSessions: number;
  openSessions: number;
  /** Online booking is switched on (creative_booking) */
  bookingOn: boolean;
}

/** At most this many sessions left (out of more) shows as limited */
export const LIMITED_AT = 2;

export interface PublicDayState {
  status: PublicDayStatus;
  label: string;
  /** Customers can reserve now (online booking on, sessions left, before the deadline) */
  bookable: boolean;
  /** Not yet guaranteed: it runs once enough brands have booked */
  conditional: boolean;
}

export function publicDayState(d: PublicDayFacts, now: Date = new Date()): PublicDayState {
  const state = (status: PublicDayStatus, bookable = false): PublicDayState => ({
    status,
    label: PUBLIC_STATUS_LABELS[status],
    bookable,
    conditional: d.status === 'open',
  });

  if (d.status === 'cancelled') return state('cancelled');
  if (d.status === 'postponed') return state('postponed');
  const deadline = d.bookingDeadline ? Date.parse(d.bookingDeadline) : Date.parse(d.startsAt);
  if (d.status === 'closed' || d.status === 'completed' || d.status === 'draft' || now.getTime() >= deadline) return state('closed');
  if (d.totalSessions > 0 && d.openSessions === 0) return state('fully_booked');

  const limited = d.openSessions > 0 && d.openSessions <= LIMITED_AT && d.totalSessions > LIMITED_AT;
  const bookable = d.bookingOn && d.openSessions > 0;
  if (limited) return state('limited', bookable);
  if (d.status === 'confirmed') return state('confirmed', bookable);
  // Open: taking reservations if booking is on; otherwise it's waiting for demand
  return state(d.bookingOn ? 'accepting' : 'awaiting_confirmation', bookable);
}
