/**
 * What schedule notifications say. Team messages never carry private
 * reasons or client details (road managers get them too); talent messages
 * only describe the talent's own time. Pure functions, relative imports
 * only (the hourly job uses them).
 */
import type { NotificationMessage } from './types.ts';

const TITLE_MAX = 80;
const BODY_MAX = 200;
const TZ = 'Europe/London';

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const message = (m: NotificationMessage): NotificationMessage => ({ ...m, title: cut(m.title, TITLE_MAX), body: cut(m.body, BODY_MAX) });

export const SCHEDULE_LINKS = {
  conflicts: '/admin/availability?tab=conflicts',
  review: '/admin/availability?tab=review',
  talent: (talentId: string) => `/admin/availability?tab=talent&talent=${talentId}`,
  portal: '/portal/availability',
};

const day = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
const time = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);

export interface Span {
  startsAt: string;
  endsAt: string;
  allDay: boolean;
}

/** "Wed 7 Jul" / "Wed 7 Jul – Fri 9 Jul" (all day), "Wed 7 Jul, 10:00–16:00" */
export function spanLabel(s: Span): string {
  const start = new Date(s.startsAt);
  const end = new Date(s.endsAt);
  if (s.allDay) {
    const last = new Date(end.getTime() - 1);
    return day(start) === day(last) ? day(start) : `${day(start)} – ${day(last)}`;
  }
  return day(start) === day(end) ? `${day(start)}, ${time(start)}–${time(end)}` : `${day(start)} ${time(start)} – ${day(end)} ${time(end)}`;
}

const KIND_WORDS: Record<string, string> = {
  holiday: 'holiday',
  personal: 'a personal commitment',
  unavailable: 'time off',
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : /(s|sh|ch|x)$/.test(one) ? 'es' : 's'}`;

/** Team: a talent added time off (confirmed) or asked for it (awaiting approval) */
export function timeOffRequested(talent: { id: string; name: string }, span: Span, category: string, status: string, affected: number): NotificationMessage {
  const pending = status === 'pending_approval';
  const parts = [spanLabel(span)];
  if (affected > 0) parts.push(`overlaps ${plural(affected, 'booking')}`);
  return message({
    kind: 'schedule_request',
    title: pending ? `${talent.name} asked for ${KIND_WORDS[category] ?? 'time off'}: needs approval` : `${talent.name} added ${KIND_WORDS[category] ?? 'time off'}`,
    body: parts.join(' · '),
    link: pending ? SCHEDULE_LINKS.review : SCHEDULE_LINKS.talent(talent.id),
  });
}

/** Team, urgent: a talent says they can't make work they're booked for */
export function emergencyReported(talent: { id: string; name: string }, span: Span): NotificationMessage {
  return message({
    kind: 'schedule_emergency',
    title: `Urgent: ${talent.name} can't make it`,
    body: `${spanLabel(span)} · Booked work is affected. Find cover or reschedule.`,
    link: SCHEDULE_LINKS.conflicts,
  });
}

/** Team: a recurring restriction from the portal */
export function ruleRequested(talent: { id: string; name: string }, summary: string, status: string, affected: number): NotificationMessage {
  const pending = status === 'pending_approval';
  return message({
    kind: 'schedule_request',
    title: pending ? `${talent.name} asked for a regular restriction: needs approval` : `${talent.name} added a regular restriction`,
    body: affected > 0 ? `${summary} · affects ${plural(affected, 'booking')}` : summary,
    link: pending ? SCHEDULE_LINKS.review : SCHEDULE_LINKS.talent(talent.id),
  });
}

/** Team: a talent accepted or declined provisional work */
export function provisionalReplied(talent: { id: string; name: string }, span: Span, response: 'accepted' | 'declined'): NotificationMessage {
  return message({
    kind: 'schedule_reply',
    title: response === 'accepted' ? `${talent.name} is available` : `${talent.name} declined provisional work`,
    body: spanLabel(span),
    link: SCHEDULE_LINKS.talent(talent.id),
  });
}

/** Team: new clashes in schedules (one message per talent) */
export function conflictsDetected(talent: { id: string; name: string }, count: number, kinds: string[]): NotificationMessage {
  const double = kinds.includes('double_booking');
  return message({
    kind: 'schedule_conflict',
    title: double ? `Double booking: ${talent.name}` : `Schedule clash: ${talent.name}`,
    body: `${plural(count, 'new clash')} to resolve${double ? ', including work booked twice' : ''}.`,
    link: SCHEDULE_LINKS.conflicts,
  });
}

/** Talent: their request was approved or declined */
export function requestDecided(what: 'time_off' | 'rule', label: string, approved: boolean): NotificationMessage {
  const noun = what === 'rule' ? 'regular restriction' : 'time off';
  return message({
    kind: 'schedule_decided',
    title: approved ? `Your ${noun} is approved` : `Your ${noun} wasn't approved`,
    body: approved ? label : `${label} · Talk to your manager about it.`,
    link: SCHEDULE_LINKS.portal,
  });
}

/** Talent: provisional work pencilled in, waiting for their reply */
export function provisionalAdded(span: Span): NotificationMessage {
  return message({
    kind: 'schedule_provisional',
    title: 'Are you available?',
    body: `Provisional work pencilled in: ${spanLabel(span)}. Let us know in the portal.`,
    link: SCHEDULE_LINKS.portal,
  });
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Every Mon, Wed · 09:00–13:00" or "Every Sat · all day" */
export function ruleLabel(rule: { weekdays: number[]; startTime: string | null; endTime: string | null }): string {
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => rule.weekdays.includes(d)).map((d) => WEEKDAYS[d]).join(', ');
  return `Every ${days} · ${rule.startTime ? `${rule.startTime}–${rule.endTime}` : 'all day'}`;
}
