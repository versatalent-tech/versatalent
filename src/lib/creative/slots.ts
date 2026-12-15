/**
 * Lay out customer sessions across a production day: setup first, then
 * sessions separated by changeovers, skipping breaks, finishing before
 * pack-down. Times are real instants, so a day across a clock change keeps
 * real session lengths.
 *
 * Pure module (imports only the time helpers), unit-tested.
 */

import { londonLocalToInstant } from '../time/london.ts';

export interface SlotPlanInput {
  date: string; // YYYY-MM-DD, London
  start: string; // HH:MM
  end: string; // HH:MM
  setupMinutes: number;
  sessionMinutes: number;
  changeoverMinutes: number;
  packDownMinutes: number;
  breaks?: { start: string; minutes: number }[];
}

export interface PlannedSlot {
  startsAt: Date;
  endsAt: Date;
  kind: 'session' | 'break';
}

const MINUTE = 60_000;

export class SlotPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SlotPlanError';
  }
}

export function planSlots(input: SlotPlanInput): { dayStart: Date; dayEnd: Date; slots: PlannedSlot[] } {
  const dayStart = londonLocalToInstant(input.date, input.start, { gap: 'forward' });
  const dayEnd = londonLocalToInstant(input.date, input.end, { gap: 'forward' });
  if (dayEnd <= dayStart) throw new SlotPlanError('The day must end after it starts');
  for (const [label, v] of [
    ['Setup', input.setupMinutes],
    ['Session length', input.sessionMinutes],
    ['Changeover', input.changeoverMinutes],
    ['Pack-down', input.packDownMinutes],
  ] as const) {
    if (!Number.isInteger(v) || v < 0 || v > 600) throw new SlotPlanError(`${label} must be between 0 and 600 minutes`);
  }
  if (input.sessionMinutes < 10) throw new SlotPlanError('Sessions must be at least 10 minutes');

  const breaks = (input.breaks ?? [])
    .map((b) => {
      if (!Number.isInteger(b.minutes) || b.minutes <= 0) throw new SlotPlanError('A break needs a length');
      const s = londonLocalToInstant(input.date, b.start, { gap: 'forward' });
      return { startsAt: s, endsAt: new Date(s.getTime() + b.minutes * MINUTE) };
    })
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (const b of breaks) {
    if (b.startsAt < dayStart || b.endsAt > dayEnd) throw new SlotPlanError('Breaks must be inside the day');
  }
  for (let i = 1; i < breaks.length; i++) {
    if (breaks[i].startsAt < breaks[i - 1].endsAt) throw new SlotPlanError('Breaks overlap');
  }

  const lastEnd = dayEnd.getTime() - input.packDownMinutes * MINUTE;
  const sessions: PlannedSlot[] = [];
  let t = dayStart.getTime() + input.setupMinutes * MINUTE;
  while (t + input.sessionMinutes * MINUTE <= lastEnd) {
    const end = t + input.sessionMinutes * MINUTE;
    const clash = breaks.find((b) => b.startsAt.getTime() < end && b.endsAt.getTime() > t);
    if (clash) {
      t = clash.endsAt.getTime();
      continue;
    }
    sessions.push({ startsAt: new Date(t), endsAt: new Date(end), kind: 'session' });
    t = end + input.changeoverMinutes * MINUTE;
  }
  if (sessions.length === 0) throw new SlotPlanError('No sessions fit in the day');

  const slots = [...sessions, ...breaks.map((b) => ({ ...b, kind: 'break' as const }))].sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime()
  );
  return { dayStart, dayEnd, slots };
}
