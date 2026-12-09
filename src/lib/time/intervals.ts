/**
 * Time intervals: [start, end), half-open, so an assignment ending at 11:00
 * and one starting at 11:00 don't clash. This matches Postgres tstzrange
 * '[)', which the schedule's overlap constraints use.
 */

export interface Interval {
  start: Date;
  end: Date;
}

export interface Buffers {
  prepMinutes?: number;
  travelBeforeMinutes?: number;
  travelAfterMinutes?: number;
}

export class IntervalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IntervalError';
  }
}

const MINUTE = 60_000;

export function makeInterval(start: Date, end: Date): Interval {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new IntervalError('Not a valid date');
  if (end.getTime() <= start.getTime()) throw new IntervalError('An interval must end after it starts');
  return { start, end };
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}

export function durationMinutes(interval: Interval): number {
  return Math.round((interval.end.getTime() - interval.start.getTime()) / MINUTE);
}

/**
 * The whole time a model is committed: preparation and travel before the
 * attendance interval, travel after it.
 */
export function withBuffers(interval: Interval, buffers: Buffers): Interval {
  const prep = buffers.prepMinutes ?? 0;
  const before = buffers.travelBeforeMinutes ?? 0;
  const after = buffers.travelAfterMinutes ?? 0;
  for (const value of [prep, before, after]) {
    if (!Number.isInteger(value) || value < 0) throw new IntervalError('Buffers must be whole, non-negative minutes');
  }
  return makeInterval(
    new Date(interval.start.getTime() - (prep + before) * MINUTE),
    new Date(interval.end.getTime() + after * MINUTE)
  );
}

/** Sorted, with overlapping or touching intervals joined */
export function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: Interval[] = [];
  for (const next of sorted) {
    const last = merged[merged.length - 1];
    if (last && next.start.getTime() <= last.end.getTime()) {
      if (next.end.getTime() > last.end.getTime()) last.end = next.end;
    } else {
      merged.push({ start: next.start, end: next.end });
    }
  }
  return merged;
}
