/**
 * Europe/London dates and times.
 *
 * Everything is stored as an instant (timestamptz / Date). Operational
 * dates and times — "the shoot is on 25 October from 10:00" — are London
 * wall-clock values and must be converted with these helpers, never with
 * `new Date('2026-10-25T10:00')` (which uses the server's own zone) or by
 * adding 24 hours (days are 23 or 25 hours long when the clocks change).
 *
 * Dates are 'YYYY-MM-DD' strings and times 'HH:MM' (24-hour). Pure module:
 * no imports, so the unit tests can run it directly.
 */

export const LONDON_TZ = 'Europe/London';

export type LondonTimeErrorCode = 'invalid_date' | 'invalid_time' | 'nonexistent_time' | 'invalid_range';

export class LondonTimeError extends Error {
  readonly code: LondonTimeErrorCode;
  constructor(code: LondonTimeErrorCode, message: string) {
    super(message);
    this.name = 'LondonTimeError';
    this.code = code;
  }
}

export interface LondonParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  weekday: number; // 0 = Sunday … 6 = Saturday
}

export interface ConvertOptions {
  /** When the clocks go back a time happens twice: take the first (BST) or second (GMT). Default earlier. */
  ambiguous?: 'earlier' | 'later';
  /** When the clocks go forward a time doesn't exist: refuse it, or move it forward by the gap. Default reject. */
  gap?: 'reject' | 'forward';
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: LONDON_TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
});

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function rawParts(instant: Date) {
  const values: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(instant)) values[part.type] = part.value;
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    weekday: WEEKDAYS[values.weekday],
  };
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

function assertInstant(instant: Date): void {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) {
    throw new LondonTimeError('invalid_date', 'Not a valid date');
  }
}

/** Minutes London is ahead of UTC at this instant (0 for GMT, 60 for BST) */
export function londonOffsetMinutes(instant: Date): number {
  assertInstant(instant);
  const p = rawParts(instant);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncated = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((asUtc - truncated) / MINUTE);
}

/** The London date, time and weekday of an instant */
export function londonParts(instant: Date): LondonParts {
  assertInstant(instant);
  const p = rawParts(instant);
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}`, weekday: p.weekday };
}

/** The London calendar date of an instant, 'YYYY-MM-DD' */
export function londonDate(instant: Date): string {
  return londonParts(instant).date;
}

function parseDate(date: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new LondonTimeError('invalid_date', `Not a date: ${date}`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new LondonTimeError('invalid_date', `No such date: ${date}`);
  }
  return { year, month, day };
}

function parseTime(time: string): { hour: number; minute: number } {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  const hour = match ? Number(match[1]) : NaN;
  const minute = match ? Number(match[2]) : NaN;
  if (!match || hour > 23 || minute > 59) throw new LondonTimeError('invalid_time', `Not a time: ${time}`);
  return { hour, minute };
}

/** True for a real 'YYYY-MM-DD' date */
export function isDateString(value: string): boolean {
  try {
    parseDate(value);
    return true;
  } catch {
    return false;
  }
}

/** A calendar date plus (or minus) whole days. Calendar arithmetic: unaffected by clock changes. */
export function addDays(date: string, days: number): string {
  const { year, month, day } = parseDate(date);
  const moved = new Date(Date.UTC(year, month - 1, day) + days * DAY);
  return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}`;
}

/**
 * The instant a London wall-clock date and time happens.
 *
 * Works for any offsets the zone uses: it tries each offset in force around
 * that time and keeps the ones that read back as the same wall-clock time.
 */
export function londonLocalToInstant(date: string, time: string, options: ConvertOptions = {}): Date {
  const { year, month, day } = parseDate(date);
  const { hour, minute } = parseTime(time);
  const naive = Date.UTC(year, month - 1, day, hour, minute);

  const offsets = new Set([
    londonOffsetMinutes(new Date(naive - DAY)),
    londonOffsetMinutes(new Date(naive)),
    londonOffsetMinutes(new Date(naive + DAY)),
  ]);
  const matches = [...offsets]
    .map((offset) => naive - offset * MINUTE)
    .filter((candidate) => {
      const p = londonParts(new Date(candidate));
      return p.date === date && p.time === time;
    })
    .sort((a, b) => a - b);

  if (matches.length > 0) {
    return new Date(options.ambiguous === 'later' ? matches[matches.length - 1] : matches[0]);
  }

  // The clocks went forward over this time
  if (options.gap === 'forward') {
    const before = londonOffsetMinutes(new Date(naive - DAY));
    return new Date(naive - before * MINUTE);
  }
  throw new LondonTimeError('nonexistent_time', `${date} ${time} doesn't exist in London (the clocks go forward)`);
}

/** The instant a London day starts (midnight) */
export function londonDayStart(date: string): Date {
  return londonLocalToInstant(date, '00:00');
}

/** From the start of the first day to the start of the day after the last (half-open) */
export function londonDayRange(firstDate: string, lastDate: string): { start: Date; end: Date } {
  if (lastDate < firstDate) {
    parseDate(firstDate);
    parseDate(lastDate);
    throw new LondonTimeError('invalid_range', `${lastDate} is before ${firstDate}`);
  }
  return { start: londonDayStart(firstDate), end: londonDayStart(addDays(lastDate, 1)) };
}

/** e.g. "Wed 1 Jul 2026, 10:00 BST" */
export function formatLondon(instant: Date): string {
  const p = rawParts(instant);
  const zone = londonOffsetMinutes(instant) === 60 ? 'BST' : 'GMT';
  return `${DAY_NAMES[p.weekday]} ${p.day} ${MONTHS[p.month - 1]} ${p.year}, ${pad(p.hour)}:${pad(p.minute)} ${zone}`;
}
