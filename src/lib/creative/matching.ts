/**
 * VersaTalent Creative, step 6b: matching suggestions (Spec A §18).
 *
 * Open availability requests are grouped by a date they would all accept,
 * and each fit is explained. Everything here is pure: suggestions are worked
 * out when the page is read, never stored, and are only recommendations.
 * Whether models are free comes from the schedule (see creative-matching.ts)
 * and is folded in with addModels().
 */

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'any';
export type Method = 'in_person' | 'remote' | 'private';

export interface MatchRequest {
  id: string;
  name: string;
  brand: string | null;
  email: string;
  status: string;
  marketingConsent: boolean;
  preferredDates: string[];
  fromDate: string | null;
  toDate: string | null;
  weekdays: Weekday[];
  times: TimeOfDay[];
  method: Method | null;
  remoteOk: boolean;
  packageSlug: string | null;
  preferredModels: string[];
  contentDeadline: string | null;
}

export interface MatchPackage {
  packageId: string;
  slug: string;
  name: string;
  deliveryDays: number | null;
  methods: string[];
}

/** An existing production day, when checking requests against it */
export interface MatchDay {
  date: string;
  methods: string[];
  packageSlugs: string[];
}

export interface Fit {
  fits: boolean;
  score: number;
  reasons: string[];
  /** Why it doesn't fit, when it doesn't */
  reason: string | null;
  /** The method the customer would take part by on this date */
  method: 'in_person' | 'remote' | null;
}

/** Statuses of requests still waiting for a date */
export const OPEN_REQUEST_STATUSES = ['new', 'in_review', 'invited'] as const;

/** Delivery time assumed when a request names no package, or its package none */
export const DEFAULT_DELIVERY_DAYS = 14;

const WEEKDAYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_NAMES: Record<Weekday, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

const noon = (date: string) => new Date(`${date}T12:00:00Z`);
export const weekdayOf = (date: string): Weekday => WEEKDAYS[noon(date).getUTCDay()];
export const addDays = (date: string, days: number): string => {
  const d = noon(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const ukDate = (date: string) => noon(date).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/**
 * May staff contact this customer about a date? An open availability request
 * is the customer asking to hear about one. Once it's closed, only those who
 * agreed to news about production dates; spam never.
 */
export function contactable(r: Pick<MatchRequest, 'status' | 'marketingConsent'>): boolean {
  if ((OPEN_REQUEST_STATUSES as readonly string[]).includes(r.status)) return true;
  return r.status === 'closed' && r.marketingConsent;
}

/** Would this request accept this date, and why */
export function fitOnDate(r: MatchRequest, date: string, opts: { pkg?: MatchPackage | null; day?: MatchDay | null } = {}): Fit {
  const no = (reason: string): Fit => ({ fits: false, score: 0, reasons: [], reason, method: null });
  const reasons: string[] = [];
  let score = 0;

  if (r.method === 'private') return no('Asked for a private production');

  const named = r.preferredDates.includes(date);
  const hasRange = !!(r.fromDate || r.toDate);
  const inRange = (!r.fromDate || date >= r.fromDate) && (!r.toDate || date <= r.toDate);
  const weekdayOk = r.weekdays.length === 0 || r.weekdays.includes(weekdayOf(date));
  const byPattern = (hasRange || r.weekdays.length > 0) && inRange && weekdayOk;
  if (named) {
    score += 3;
    reasons.push('Named this date');
  } else if (byPattern) {
    if (hasRange) {
      score += 2;
      reasons.push('Inside their dates');
    }
    if (r.weekdays.length > 0) {
      score += 1;
      reasons.push(`${WEEKDAY_NAMES[weekdayOf(date)]} suits them`);
    }
  } else {
    return no(hasRange && !inRange ? 'Outside their dates' : r.weekdays.length > 0 && !weekdayOk ? 'Not a weekday they chose' : 'Not one of their dates');
  }

  // The content must be ready in time
  if (r.contentDeadline) {
    const delivery = opts.pkg?.deliveryDays ?? DEFAULT_DELIVERY_DAYS;
    const ready = addDays(date, delivery);
    if (ready > r.contentDeadline) return no(`Content needed by ${ukDate(r.contentDeadline)}: too late`);
    score += 1;
    reasons.push('Ready before their deadline');
  }

  // How they'd take part
  let method: Fit['method'] = r.method === 'remote' ? 'remote' : r.method === 'in_person' ? 'in_person' : null;
  const dayMethods = opts.day?.methods;
  if (dayMethods && dayMethods.length > 0) {
    if (method === 'in_person' && !dayMethods.includes('in_person')) {
      if (r.remoteOk && dayMethods.includes('remote')) {
        method = 'remote';
        reasons.push('Remote would work for them');
      } else return no('Wants to attend in person');
    } else if (method === 'remote' && !dayMethods.includes('remote')) {
      return no('Wants remote production');
    } else if (method === null) {
      method = dayMethods.includes('in_person') ? 'in_person' : 'remote';
    }
  } else if (method === 'in_person' && r.remoteOk) {
    reasons.push('Remote would also work');
  }

  // The package they want
  if (r.packageSlug) {
    if (opts.day && !opts.day.packageSlugs.includes(r.packageSlug)) reasons.push('Their package is not offered on this day');
    else if (opts.pkg && opts.pkg.slug === r.packageSlug) {
      score += 1;
      reasons.push(`Wants ${opts.pkg.name}`);
    }
  }

  return { fits: true, score, reasons, reason: null, method };
}

/** The dates a request would accept between `from` and `to` (inclusive) */
export function candidateDates(r: MatchRequest, from: string, to: string): string[] {
  const out = new Set(r.preferredDates.filter((d) => d >= from && d <= to));
  if (r.fromDate || r.toDate || r.weekdays.length > 0) {
    let d = r.fromDate && r.fromDate > from ? r.fromDate : from;
    const end = r.toDate && r.toDate < to ? r.toDate : to;
    for (; d <= end; d = addDays(d, 1)) {
      if (r.weekdays.length === 0 || r.weekdays.includes(weekdayOf(d))) out.add(d);
    }
  }
  return [...out].sort();
}

export interface SuggestedRequest {
  request: MatchRequest;
  score: number;
  reasons: string[];
  method: Fit['method'];
}

export interface Suggestion {
  date: string;
  requests: SuggestedRequest[];
  score: number;
  methods: ('in_person' | 'remote')[];
  /** The package most of the requests asked for */
  package: MatchPackage | null;
  /** Times that suit everyone, and the day it suggests */
  times: { label: string; format: 'half_day' | 'full_day'; start: string; end: string };
  /** Preferred models of the requests, by name */
  preferredModels: string[];
  /** Filled by addModels */
  freeModels: { talentId: string; name: string; preferred: boolean }[];
  busyPreferred: string[];
  /** Days already planned on this date */
  existingDays: { id: string; title: string; status: string }[];
}

/** The day's hours from the times the customers chose */
export function suggestTimes(requests: Pick<MatchRequest, 'times'>[]): Suggestion['times'] {
  const wants = (t: TimeOfDay) => requests.every((r) => r.times.length === 0 || r.times.includes(t) || r.times.includes('any'));
  const specific = requests.some((r) => r.times.length > 0 && !r.times.includes('any'));
  if (specific && wants('morning') && !wants('afternoon')) return { label: 'Mornings suit everyone', format: 'half_day', start: '09:00', end: '13:00' };
  if (specific && wants('afternoon') && !wants('morning')) return { label: 'Afternoons suit everyone', format: 'half_day', start: '13:00', end: '17:00' };
  return { label: specific ? 'Their times differ: a full day covers them' : 'Any time', format: 'full_day', start: '09:00', end: '17:00' };
}

/**
 * Group the requests by the dates they'd accept. Dates within `leadDays` of
 * today are left out (too soon to organise a day). Sorted by how many
 * requests fit, then how well, then the earliest date.
 */
export function buildSuggestions(
  requests: MatchRequest[],
  packages: MatchPackage[],
  opts: { today: string; horizonDays?: number; leadDays?: number; minRequests?: number; limit?: number; existingDays?: { id: string; title: string; status: string; date: string }[] }
): Suggestion[] {
  const from = addDays(opts.today, opts.leadDays ?? 7);
  const to = addDays(opts.today, opts.horizonDays ?? 180);
  const bySlug = new Map(packages.map((p) => [p.slug, p]));
  const byDate = new Map<string, SuggestedRequest[]>();

  for (const r of requests) {
    if (r.method === 'private') continue;
    const pkg = r.packageSlug ? bySlug.get(r.packageSlug) ?? null : null;
    for (const date of candidateDates(r, from, to)) {
      const fit = fitOnDate(r, date, { pkg });
      if (!fit.fits) continue;
      const list = byDate.get(date) ?? [];
      list.push({ request: r, score: fit.score, reasons: fit.reasons, method: fit.method });
      byDate.set(date, list);
    }
  }

  const out: Suggestion[] = [];
  for (const [date, list] of byDate) {
    if (list.length < (opts.minRequests ?? 1)) continue;
    list.sort((a, b) => b.score - a.score || a.request.name.localeCompare(b.request.name));
    // The package most asked for; ties go to the first in the catalogue
    const counts = new Map<string, number>();
    for (const s of list) if (s.request.packageSlug && bySlug.has(s.request.packageSlug)) counts.set(s.request.packageSlug, (counts.get(s.request.packageSlug) ?? 0) + 1);
    const best = packages.filter((p) => counts.has(p.slug)).sort((a, b) => counts.get(b.slug)! - counts.get(a.slug)!)[0] ?? null;
    const methods = new Set<'in_person' | 'remote'>();
    for (const s of list) {
      if (s.method) methods.add(s.method);
      if (s.request.remoteOk) methods.add('remote');
    }
    if (methods.size === 0) methods.add('in_person');
    out.push({
      date,
      requests: list,
      score: list.reduce((n, s) => n + s.score, 0),
      methods: (['in_person', 'remote'] as const).filter((m) => methods.has(m)),
      package: best,
      times: suggestTimes(list.map((s) => s.request)),
      preferredModels: [...new Set(list.flatMap((s) => s.request.preferredModels))].sort(),
      freeModels: [],
      busyPreferred: [],
      existingDays: (opts.existingDays ?? []).filter((d) => d.date === date).map(({ id, title, status }) => ({ id, title, status })),
    });
  }
  return sortSuggestions(out).slice(0, opts.limit ?? 30);
}

function sortSuggestions(list: Suggestion[]): Suggestion[] {
  return list.sort((a, b) => b.requests.length - a.requests.length || b.score - a.score || a.date.localeCompare(b.date));
}

/**
 * Fold in which models are free on each date. Each preferred model who is
 * free adds a point to the requests that asked for them.
 */
export function addModels(list: Suggestion[], freeByDate: Map<string, { talentId: string; name: string }[]>): Suggestion[] {
  for (const s of list) {
    const free = freeByDate.get(s.date) ?? [];
    const freeNames = new Set(free.map((m) => m.name.toLowerCase()));
    s.freeModels = free
      .map((m) => ({ ...m, preferred: s.preferredModels.some((p) => p.toLowerCase() === m.name.toLowerCase()) }))
      .sort((a, b) => Number(b.preferred) - Number(a.preferred) || a.name.localeCompare(b.name));
    s.busyPreferred = s.preferredModels.filter((p) => !freeNames.has(p.toLowerCase()));
    for (const r of s.requests) {
      const wanted = r.request.preferredModels;
      if (wanted.length === 0) continue;
      const ok = wanted.filter((p) => freeNames.has(p.toLowerCase()));
      r.score += ok.length;
      if (ok.length) r.reasons.push(`${ok.join(', ')} free`);
      if (ok.length < wanted.length) r.reasons.push(`${wanted.filter((p) => !freeNames.has(p.toLowerCase())).join(', ')} not free`);
    }
    s.score = s.requests.reduce((n, r) => n + r.score, 0);
  }
  return sortSuggestions(list);
}

/** The models to put on a draft day: preferred ones first, up to `count` */
export function pickModels(s: Pick<Suggestion, 'freeModels'>, count: number): string[] {
  return s.freeModels.slice(0, Math.max(1, count)).map((m) => m.talentId);
}

/** A prefilled email inviting a customer to book a published day */
export function inviteMailto(i: { email: string; name: string; dayTitle: string; date: string; bookingUrl: string; packageName?: string | null }): string {
  const first = i.name.trim().split(/\s+/)[0] || 'there';
  const subject = `A VersaTalent Creative production day on ${ukDate(i.date)}`;
  const body = [
    `Hi ${first},`,
    '',
    `Thank you for telling us when you'd like to produce content. We've planned a production day that fits: ${i.dayTitle}, on ${ukDate(i.date)}.`,
    i.packageName ? `You asked about ${i.packageName}, which you can book for this day.` : null,
    '',
    `You can choose a session and reserve it here: ${i.bookingUrl}`,
    '',
    'Sessions are given out as they are booked. Reply to this email if you have any questions.',
    '',
    'VersaTalent Creative',
  ]
    .filter((l) => l !== null)
    .join('\n');
  return `mailto:${encodeURIComponent(i.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** A request's form details as a MatchRequest */
export function toMatchRequest(e: {
  id: string;
  name: string;
  brand: string | null;
  email: string;
  status: string;
  marketingConsent: boolean;
  details: Record<string, any>;
}): MatchRequest {
  const d = e.details ?? {};
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  return {
    id: e.id,
    name: e.name,
    brand: e.brand,
    email: e.email,
    status: e.status,
    marketingConsent: e.marketingConsent,
    preferredDates: arr(d.preferred_dates),
    fromDate: d.from_date || null,
    toDate: d.to_date || null,
    weekdays: arr(d.weekdays) as Weekday[],
    times: arr(d.times) as TimeOfDay[],
    method: d.method ?? null,
    remoteOk: d.remote_ok === true,
    packageSlug: d.package_slug || null,
    preferredModels: arr(d.preferred_models),
    contentDeadline: d.content_deadline || null,
  };
}
