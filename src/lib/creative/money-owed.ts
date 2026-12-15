/**
 * Money owed (step 4e): balances, unpaid extra payment requests and refunds
 * due, each with a prefilled reminder. No automated reminders: staff send
 * them from their own mail app.
 */

export type OwedState = 'overdue' | 'due_soon' | 'later';

export const OWED_STATE_LABELS: Record<OwedState, string> = { overdue: 'Overdue', due_soon: 'Due within 7 days', later: 'Due later' };

const DAY = 86_400_000;

/** A balance is due by the booking's payment deadline, or 7 days before the session */
export function balanceDueAt(paymentDeadline: string | null, sessionStartsAt: string): string {
  return paymentDeadline ?? new Date(new Date(sessionStartsAt).getTime() - 7 * DAY).toISOString();
}

/** Overdue once the due time has passed; due soon within 7 days; a request with no due date is "later" */
export function owedState(dueAt: string | null, now: Date = new Date()): OwedState {
  if (!dueAt) return 'later';
  const due = new Date(dueAt).getTime();
  if (due < now.getTime()) return 'overdue';
  return due - now.getTime() <= 7 * DAY ? 'due_soon' : 'later';
}

const gbp = (pence: number) => `£${(pence / 100).toLocaleString('en-GB', { minimumFractionDigits: pence % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const ukDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric' });

export interface ReminderInput {
  kind: 'balance' | 'request';
  email: string;
  name: string;
  reference: string;
  amountPence: number;
  dueAt: string | null;
  reason?: string;
  origin: string;
}

/** A polite reminder for the customer, as a mailto link */
export function reminderMailto(r: ReminderInput, now: Date = new Date()): string {
  const overdue = owedState(r.dueAt, now) === 'overdue';
  const what = r.kind === 'balance' ? `the balance of ${gbp(r.amountPence)}` : `${gbp(r.amountPence)} for ${r.reason ?? 'your booking'}`;
  const when = r.dueAt ? (overdue ? `, which was due on ${ukDate(r.dueAt)}` : `, due by ${ukDate(r.dueAt)}`) : '';
  const subject = `VersaTalent Creative ${r.reference}: ${overdue ? 'payment overdue' : 'payment reminder'}`;
  const body = [
    `Hello ${r.name},`,
    '',
    `A reminder about your booking ${r.reference}: ${what} is still to pay${when}.`,
    '',
    'You can pay it by card from your booking page:',
    `${r.origin}/creative/bookings/${r.reference}`,
    '',
    'If you’ve already paid, please ignore this message. Thank you!',
    '',
    'Best wishes,',
    'VersaTalent Creative',
  ].join('\n');
  return `mailto:${r.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
