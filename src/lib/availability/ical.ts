/**
 * A small iCalendar (RFC 5545) reader for talents' own calendars (6d).
 * Written here rather than added as a dependency: we only need when each
 * event makes someone busy, nothing else, and never the event's details.
 *
 * Handles:
 * - folded lines; VEVENT with DTSTART and DTEND or DURATION (nested
 *   components such as VALARM are ignored)
 * - all-day dates, UTC times, times in a TZID (IANA names, common Windows
 *   names, and prefixed names like /mozilla.org/.../Europe/London) and
 *   floating times (taken as London time)
 * - RRULE: DAILY, WEEKLY, MONTHLY, YEARLY with INTERVAL, COUNT, UNTIL,
 *   BYDAY (with ordinals), BYMONTHDAY, BYMONTH, BYSETPOS and WKST, expanded
 *   in the event's own wall time so clock changes keep the local time
 * - EXDATE, and changed or cancelled single occurrences (RECURRENCE-ID)
 * - cancelled events, and events marked free (TRANSP:TRANSPARENT, or
 *   Outlook's X-MICROSOFT-CDO-BUSYSTATUS:FREE), which are left out
 *
 * Only the times come out: no titles, places or descriptions. Pure, with
 * no imports from the app (the hourly job uses it).
 */

export const AGENCY_TZ = 'Europe/London';

export class IcalError extends Error {
  readonly code: 'NOT_A_CALENDAR' | 'TOO_BIG';
  constructor(code: 'NOT_A_CALENDAR' | 'TOO_BIG', message: string) {
    super(message);
    this.code = code;
    this.name = 'IcalError';
  }
}

export interface BusyInstance {
  /** Stable across reads: the event's UID, plus its original start for a repeating event's occurrences */
  key: string;
  start: Date;
  end: Date;
  allDay: boolean;
}

export interface ParseResult {
  instances: BusyInstance[];
  /** Events read (recurring ones once) */
  events: number;
  /** More occurrences than the limit: the rest were left out */
  truncated: boolean;
  /** Things we couldn't follow exactly (unknown time zones, unsupported rule parts) */
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Time zones
// ---------------------------------------------------------------------------

const WINDOWS_ZONES: Record<string, string> = {
  'GMT Standard Time': 'Europe/London',
  'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw',
  'GTB Standard Time': 'Europe/Bucharest',
  'E. Europe Standard Time': 'Europe/Chisinau',
  'FLE Standard Time': 'Europe/Kiev',
  'Russian Standard Time': 'Europe/Moscow',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
  'E. South America Standard Time': 'America/Sao_Paulo',
  'South Africa Standard Time': 'Africa/Johannesburg',
  'W. Central Africa Standard Time': 'Africa/Lagos',
  'Arabian Standard Time': 'Asia/Dubai',
  'India Standard Time': 'Asia/Kolkata',
  'China Standard Time': 'Asia/Shanghai',
  'Singapore Standard Time': 'Asia/Singapore',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'AUS Eastern Standard Time': 'Australia/Sydney',
  UTC: 'UTC',
  'Coordinated Universal Time': 'UTC',
};

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(tz, f);
  }
  return f;
}

function validZone(tz: string): boolean {
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

/** An IANA zone for a TZID, or null if we can't tell */
export function resolveZone(tzid: string): string | null {
  const t = tzid.trim().replace(/^"|"$/g, '');
  if (WINDOWS_ZONES[t]) return WINDOWS_ZONES[t];
  if (!t.startsWith('/') && validZone(t)) return t;
  // /mozilla.org/20050126_1/Europe/London, /citadel.org/.../Europe/London and the like
  const m = t.match(/([A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/);
  if (m && validZone(m[1])) return m[1];
  return null;
}

/** How far ahead of UTC a zone is at an instant, in ms */
function offsetMs(tz: string, utcMs: number): number {
  const parts = formatter(tz).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

interface Wall {
  y: number;
  m: number; // 1-12
  d: number;
  h: number;
  mi: number;
  s: number;
}

/** A wall-clock time in a zone, as an instant. A time skipped by the clocks going forward moves forward. */
export function zonedInstant(w: Wall, tz: string): Date {
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  if (tz === 'UTC') return new Date(guess);
  let t = guess - offsetMs(tz, guess);
  t = guess - offsetMs(tz, t);
  return new Date(t);
}

// ---------------------------------------------------------------------------
// Lines and properties
// ---------------------------------------------------------------------------

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function unfold(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length) out[out.length - 1] += line.slice(1);
    else if (line.length) out.push(line);
  }
  return out;
}

function parseLine(line: string): Prop | null {
  let inQuotes = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (c === ':' && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const parts: string[] = [];
  let cur = '';
  inQuotes = false;
  for (const c of head) {
    if (c === '"') inQuotes = !inQuotes;
    if (c === ';' && !inQuotes) {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: parts[0].toUpperCase(), params, value: line.slice(colon + 1) };
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** A DTSTART-like value: a date, or a wall time in a zone ('UTC' for Z times) */
interface When {
  allDay: boolean;
  wall: Wall;
  tz: string;
}

function readWhen(p: Prop, warnings: Set<string>, raw = p.value): When | null {
  const v = raw.trim();
  const date = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (date || p.params.VALUE === 'DATE') {
    const m = date ?? v.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    return { allDay: true, wall: { y: +m[1], m: +m[2], d: +m[3], h: 0, mi: 0, s: 0 }, tz: AGENCY_TZ };
  }
  const t = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!t) return null;
  const wall = { y: +t[1], m: +t[2], d: +t[3], h: +t[4], mi: +t[5], s: +t[6] };
  if (t[7] === 'Z') return { allDay: false, wall, tz: 'UTC' };
  if (p.params.TZID) {
    const tz = resolveZone(p.params.TZID);
    if (tz) return { allDay: false, wall, tz };
    warnings.add(`Unknown time zone "${p.params.TZID}": read as London time`);
  }
  return { allDay: false, wall, tz: AGENCY_TZ };
}

const toInstant = (w: When) => zonedInstant(w.wall, w.tz);

/** Calendar arithmetic on wall dates (UTC Date as a plain calendar) */
const dayMs = 86_400_000;
const civil = (w: Wall) => Date.UTC(w.y, w.m - 1, w.d);
function fromCivil(ms: number, time: Wall): Wall {
  const d = new Date(ms);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: time.h, mi: time.mi, s: time.s };
}
const addDaysWall = (w: Wall, n: number): Wall => fromCivil(civil(w) + n * dayMs, w);
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** A recurrence identity: the date for all-day events, the instant otherwise */
function occurrenceKey(w: When): string {
  if (w.allDay) return `${w.wall.y}${String(w.wall.m).padStart(2, '0')}${String(w.wall.d).padStart(2, '0')}`;
  return String(toInstant(w).getTime());
}

interface Duration {
  days: number;
  ms: number;
}

function readDuration(v: string): Duration | null {
  const m = v.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  if (m[1] === '-') return null;
  return { days: +(m[2] ?? 0) * 7 + +(m[3] ?? 0), ms: ((+(m[4] ?? 0) * 60 + +(m[5] ?? 0)) * 60 + +(m[6] ?? 0)) * 1000 };
}

function endOf(start: When, d: Duration): Date {
  if (start.allDay) return zonedInstant(addDaysWall(start.wall, Math.max(1, d.days)), start.tz);
  const base = d.days ? zonedInstant(addDaysWall(start.wall, d.days), start.tz) : toInstant(start);
  return new Date(base.getTime() + d.ms);
}

// ---------------------------------------------------------------------------
// Recurrence
// ---------------------------------------------------------------------------

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

interface Rule {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count: number | null;
  until: When | null;
  byDay: { ord: number; wd: number }[];
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
  wkst: number;
}

function readRule(v: string, warnings: Set<string>): Rule | null {
  const parts = Object.fromEntries(
    v.split(';').map((kv) => {
      const [k, ...rest] = kv.split('=');
      return [k.toUpperCase(), rest.join('=')];
    })
  );
  const freq = parts.FREQ?.toUpperCase();
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) {
    warnings.add(`Repeating every ${String(freq ?? '?').toLowerCase()} isn't supported: only the first time is used`);
    return null;
  }
  for (const k of ['BYHOUR', 'BYMINUTE', 'BYSECOND', 'BYWEEKNO', 'BYYEARDAY']) {
    if (parts[k]) warnings.add(`Repeat rule part ${k} isn't supported and was ignored`);
  }
  const nums = (s?: string) => (s ? s.split(',').map(Number).filter((n) => Number.isInteger(n) && n !== 0) : []);
  const byDay = (parts.BYDAY ? parts.BYDAY.split(',') : [])
    .map((s: string) => s.trim().toUpperCase().match(/^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/))
    .filter(Boolean)
    .map((m: RegExpMatchArray) => ({ ord: m[1] ? Number(m[1]) : 0, wd: WEEKDAYS.indexOf(m[2]) }));
  let until: When | null = null;
  if (parts.UNTIL) until = readWhen({ name: 'UNTIL', params: {}, value: parts.UNTIL }, warnings);
  return {
    freq: freq as Rule['freq'],
    interval: Math.max(1, Number(parts.INTERVAL) || 1),
    count: parts.COUNT ? Math.max(1, Number(parts.COUNT) || 1) : null,
    until,
    byDay,
    byMonthDay: nums(parts.BYMONTHDAY),
    byMonth: nums(parts.BYMONTH).filter((n) => n >= 1 && n <= 12),
    bySetPos: nums(parts.BYSETPOS),
    wkst: parts.WKST ? Math.max(0, WEEKDAYS.indexOf(parts.WKST.toUpperCase())) : 1,
  };
}

const weekday = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** Days of one month that the rule picks (sorted) */
function monthDays(rule: Rule, y: number, m: number, startDay: number): number[] {
  const n = daysInMonth(y, m);
  let days: number[];
  if (rule.byMonthDay.length) {
    days = rule.byMonthDay.map((d) => (d > 0 ? d : n + d + 1)).filter((d) => d >= 1 && d <= n);
    if (rule.byDay.length) days = days.filter((d) => rule.byDay.some((b) => b.wd === weekday(y, m, d)));
  } else if (rule.byDay.length) {
    days = [];
    for (const b of rule.byDay) {
      const matches: number[] = [];
      for (let d = 1; d <= n; d++) if (weekday(y, m, d) === b.wd) matches.push(d);
      if (b.ord === 0) days.push(...matches);
      else {
        const pick = b.ord > 0 ? matches[b.ord - 1] : matches[matches.length + b.ord];
        if (pick) days.push(pick);
      }
    }
  } else {
    days = startDay <= n ? [startDay] : [];
  }
  return [...new Set(days)].sort((a, b) => a - b);
}

function applySetPos(rule: Rule, list: Wall[]): Wall[] {
  if (!rule.bySetPos.length) return list;
  const picked = rule.bySetPos.map((p) => (p > 0 ? list[p - 1] : list[list.length + p])).filter(Boolean) as Wall[];
  return [...new Set(picked)].sort((a, b) => civil(a) - civil(b));
}

/** Occurrence starts (wall times), from DTSTART on, until the rule ends or `stop` */
function* expand(start: When, rule: Rule, stop: Date): Generator<When> {
  const s = start.wall;
  const untilMs = rule.until ? (rule.until.allDay ? zonedInstant(addDaysWall(rule.until.wall, 1), start.tz).getTime() - 1 : toInstant(rule.until).getTime()) : Infinity;
  let produced = 0;
  const startMs = toInstant(start).getTime();
  const emit = function* (walls: Wall[]): Generator<When, boolean> {
    for (const w of walls) {
      const occ: When = { allDay: start.allDay, wall: w, tz: start.tz };
      const t = toInstant(occ).getTime();
      if (t < startMs) continue;
      if (t > untilMs || t > stop.getTime()) return false;
      if (rule.count !== null && produced >= rule.count) return false;
      produced++;
      yield occ;
    }
    return true;
  };

  const inMonths = (m: number) => !rule.byMonth.length || rule.byMonth.includes(m);
  const limit = Math.min(untilMs, stop.getTime());
  const at = (w: Wall) => toInstant({ allDay: start.allDay, wall: w, tz: start.tz }).getTime();
  const back = (weekday(s.y, s.m, s.d) - rule.wkst + 7) % 7;
  for (let period = 0; period < 50_000; period++) {
    // The first day this period could produce; past the limit, nothing more can come
    let periodStart: Wall;
    let y = s.y;
    let m = s.m;
    if (rule.freq === 'DAILY') periodStart = addDaysWall(s, period * rule.interval);
    else if (rule.freq === 'WEEKLY') periodStart = addDaysWall(s, -back + period * rule.interval * 7);
    else if (rule.freq === 'MONTHLY') {
      const total = s.y * 12 + (s.m - 1) + period * rule.interval;
      y = Math.floor(total / 12);
      m = (total % 12) + 1;
      periodStart = { ...s, y, m, d: 1, h: 0, mi: 0, s: 0 };
    } else {
      y = s.y + period * rule.interval;
      periodStart = { ...s, y, m: 1, d: 1, h: 0, mi: 0, s: 0 };
    }
    if (at(periodStart) > limit) return;

    let walls: Wall[] = [];
    if (rule.freq === 'DAILY') {
      const w = periodStart;
      const ok =
        inMonths(w.m) &&
        (!rule.byMonthDay.length || rule.byMonthDay.some((d) => (d > 0 ? d : daysInMonth(w.y, w.m) + d + 1) === w.d)) &&
        (!rule.byDay.length || rule.byDay.some((b) => b.wd === weekday(w.y, w.m, w.d)));
      walls = ok ? [w] : [];
    } else if (rule.freq === 'WEEKLY') {
      const days = rule.byDay.length ? rule.byDay.map((b) => b.wd) : [weekday(s.y, s.m, s.d)];
      for (let i = 0; i < 7; i++) {
        const w = addDaysWall(periodStart, i);
        if (days.includes(weekday(w.y, w.m, w.d)) && inMonths(w.m)) walls.push(w);
      }
    } else if (rule.freq === 'MONTHLY') {
      if (inMonths(m)) walls = monthDays(rule, y, m, s.d).map((d) => ({ ...s, y, m, d }));
    } else {
      const months = rule.byMonth.length ? [...rule.byMonth].sort((a, b) => a - b) : [s.m];
      for (const mm of months) {
        if (!rule.byDay.length && !rule.byMonthDay.length) {
          if (s.d <= daysInMonth(y, mm)) walls.push({ ...s, y, m: mm });
        } else walls.push(...monthDays(rule, y, mm, s.d).map((d) => ({ ...s, y, m: mm, d })));
      }
    }
    const more = yield* emit(applySetPos(rule, walls));
    if (!more) return;
  }
}

// ---------------------------------------------------------------------------
// Reading a calendar
// ---------------------------------------------------------------------------

interface RawEvent {
  props: Prop[];
}

const first = (e: RawEvent, name: string) => e.props.find((p) => p.name === name);

function isFree(e: RawEvent): boolean {
  if (first(e, 'STATUS')?.value.trim().toUpperCase() === 'CANCELLED') return true;
  if (first(e, 'TRANSP')?.value.trim().toUpperCase() === 'TRANSPARENT') return true;
  return first(e, 'X-MICROSOFT-CDO-BUSYSTATUS')?.value.trim().toUpperCase() === 'FREE';
}

/** A stable stand-in for a missing UID */
function fallbackUid(e: RawEvent): string {
  const text = ['DTSTART', 'DTEND', 'DURATION', 'RRULE'].map((n) => first(e, n)?.value ?? '').join('|');
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return `no-uid-${h.toString(36)}`;
}

export function parseIcal(text: string, window: { from: Date; to: Date }, opts: { maxInstances?: number } = {}): ParseResult {
  const max = opts.maxInstances ?? 2000;
  const lines = unfold(text);
  if (!lines.some((l) => l.trim().toUpperCase() === 'BEGIN:VCALENDAR')) throw new IcalError('NOT_A_CALENDAR', 'That link isn’t a calendar (iCal) feed');

  // Collect VEVENTs (top-level properties only)
  const events: RawEvent[] = [];
  const stack: string[] = [];
  let current: RawEvent | null = null;
  for (const line of lines) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      const comp = p.value.trim().toUpperCase();
      stack.push(comp);
      if (comp === 'VEVENT' && stack.length >= 1) current = { props: [] };
      continue;
    }
    if (p.name === 'END') {
      const comp = stack.pop();
      if (comp === 'VEVENT' && current) {
        events.push(current);
        current = null;
      }
      continue;
    }
    if (current && stack[stack.length - 1] === 'VEVENT') current.props.push(p);
  }

  const warnings = new Set<string>();
  // Changed or cancelled single occurrences, by UID and original start
  const overrides = new Map<string, Map<string, RawEvent>>();
  const masters: RawEvent[] = [];
  for (const e of events) {
    const rid = first(e, 'RECURRENCE-ID');
    if (rid) {
      const uid = first(e, 'UID')?.value.trim() || fallbackUid(e);
      const when = readWhen(rid, warnings);
      if (!when) continue;
      if (!overrides.has(uid)) overrides.set(uid, new Map());
      overrides.get(uid)!.set(occurrenceKey(when), e);
    } else masters.push(e);
  }

  const out: BusyInstance[] = [];
  let truncated = false;
  const from = window.from.getTime();
  const to = window.to.getTime();
  const push = (key: string, start: Date, end: Date, allDay: boolean) => {
    if (end.getTime() <= start.getTime()) return;
    if (start.getTime() >= to || end.getTime() <= from) return;
    if (out.length >= max) {
      truncated = true;
      return;
    }
    out.push({ key, start, end, allDay });
  };

  /** One event's own start and how long it lasts */
  const timing = (e: RawEvent): { start: When; dur: Duration } | null => {
    const ds = first(e, 'DTSTART');
    const start = ds ? readWhen(ds, warnings) : null;
    if (!start) return null;
    const de = first(e, 'DTEND');
    const du = first(e, 'DURATION');
    let dur: Duration = start.allDay ? { days: 1, ms: 0 } : { days: 0, ms: 0 };
    if (de) {
      const end = readWhen(de, warnings);
      if (end) {
        dur = start.allDay ? { days: Math.round((civil(end.wall) - civil(start.wall)) / dayMs), ms: 0 } : { days: 0, ms: toInstant(end).getTime() - toInstant(start).getTime() };
      }
    } else if (du) {
      dur = readDuration(du.value) ?? dur;
    }
    return { start, dur };
  };

  let read = 0;
  for (const e of masters) {
    const uid = first(e, 'UID')?.value.trim() || fallbackUid(e);
    const t = timing(e);
    if (!t) continue;
    read++;
    const mine = overrides.get(uid);
    overrides.delete(uid);
    const rruleProp = first(e, 'RRULE');
    const rule = rruleProp ? readRule(rruleProp.value, warnings) : null;
    const masterFree = isFree(e);

    const excluded = new Set<string>();
    for (const ex of e.props.filter((p) => p.name === 'EXDATE')) {
      for (const v of ex.value.split(',')) {
        const w = readWhen(ex, warnings, v);
        if (w) excluded.add(occurrenceKey(w.allDay === t.start.allDay ? w : { ...w, allDay: t.start.allDay }));
      }
    }

    const occurrences = rule ? expand(t.start, rule, new Date(to + 400 * dayMs)) : [t.start][Symbol.iterator]();
    for (const occ of occurrences as Iterable<When>) {
      const k = occurrenceKey(occ);
      if (excluded.has(k)) continue;
      const changed = mine?.get(k);
      if (changed) {
        mine!.delete(k);
        const ct = timing(changed);
        if (ct && !isFree(changed)) push(`${uid}|${k}`, toInstant(ct.start), endOf(ct.start, ct.dur), ct.start.allDay);
        continue;
      }
      if (masterFree) continue;
      if (toInstant(occ).getTime() >= to) break;
      // A one-off event is itself whatever its time, so moving it updates it in place
      push(rule ? `${uid}|${k}` : uid, toInstant(occ), endOf(occ, t.dur), occ.allDay);
      if (truncated) break;
    }
    // Changed occurrences of a series we didn't produce (outside the rule): still busy
    for (const [k, changed] of mine ?? []) {
      const ct = timing(changed);
      if (ct && !isFree(changed)) push(`${uid}|${k}`, toInstant(ct.start), endOf(ct.start, ct.dur), ct.start.allDay);
    }
  }
  // Changed occurrences with no series in the feed: single events
  for (const [uid, byKey] of overrides) {
    for (const [k, changed] of byKey) {
      const ct = timing(changed);
      if (ct && !isFree(changed)) push(`${uid}|${k}`, toInstant(ct.start), endOf(ct.start, ct.dur), ct.start.allDay);
    }
  }

  out.sort((a, b) => a.start.getTime() - b.start.getTime());
  return { instances: out, events: read, truncated, warnings: [...warnings] };
}
