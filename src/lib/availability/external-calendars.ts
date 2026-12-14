/**
 * Talents' own calendars (6d, migration 066). A talent pastes the private
 * iCal link of their calendar; we read it now and every hour, and each busy
 * time becomes a "Busy (own calendar)" entry in the central schedule. Only
 * times are kept, never what the events are.
 *
 * The link works like a password, so it's stored encrypted (AES-256-GCM).
 * The key is EXTERNAL_CALENDAR_KEY (32 bytes, base64) when set, otherwise
 * derived from SESSION_SECRET, so no new secret is needed; if that secret
 * changes, talents paste their link again.
 *
 * Reading is behind the availability_external_calendars switch, which also
 * needs availability_central. On Netlify the hourly read runs in a background
 * function (netlify/functions/external-calendars-background.mts); a failed
 * read keeps the last busy times and records the error for the talent and
 * the team.
 *
 * Relative imports only: the background function is bundled outside Next.js.
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { sql } from '../db/client';
import { announceNewConflicts } from '../notifications/schedule-notify';
import { IcalError, parseIcal } from './ical';
import { FetchRefused, calendarHint, fetchCalendarText, normaliseCalendarUrl } from './safe-fetch';

const DEV_FALLBACK_SECRET = 'dev-only-insecure-session-secret-never-use-in-prod';
/** How far ahead busy times are read */
export const LOOKAHEAD_DAYS = 365;
/** Hourly, with a little slack so a run a few minutes early still reads */
const READ_EVERY_MS = 50 * 60_000;
/** A talent's "Read now" at most this often */
export const MANUAL_READ_GAP_MS = 2 * 60_000;

// ---------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === 'production') throw new Error('SESSION_SECRET must be set');
  return DEV_FALLBACK_SECRET;
}

function key(): Buffer {
  const own = process.env.EXTERNAL_CALENDAR_KEY;
  if (own) {
    const bytes = Buffer.from(own, 'base64');
    if (bytes.length !== 32) throw new Error('EXTERNAL_CALENDAR_KEY must be 32 bytes, base64-encoded');
    return bytes;
  }
  return Buffer.from(hkdfSync('sha256', secret(), 'versatalent', 'external-calendar-url v1', 32));
}

export function encryptCalendarUrl(url: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(url, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptCalendarUrl(stored: string): string {
  const [version, iv, tag, data] = stored.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unrecognised stored link');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

export function externalCalendarSyncToken(): string {
  return createHmac('sha256', secret()).update('external-calendar-sync').digest('hex');
}

export function isValidExternalCalendarSyncToken(token: unknown): boolean {
  if (typeof token !== 'string') return false;
  const expected = Buffer.from(externalCalendarSyncToken());
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/** What the talent and the team see: never the link */
export interface ExternalCalendarStatus {
  connected: boolean;
  host: string | null;
  connectedAt: string | null;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  failures: number;
  busyCount: number;
  warnings: string[];
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const NOT_CONNECTED: ExternalCalendarStatus = {
  connected: false,
  host: null,
  connectedAt: null,
  lastSyncedAt: null,
  lastAttemptAt: null,
  lastError: null,
  failures: 0,
  busyCount: 0,
  warnings: [],
};

function mapStatus(r: any): ExternalCalendarStatus {
  if (!r) return NOT_CONNECTED;
  return {
    connected: true,
    host: r.url_hint,
    connectedAt: iso(r.created_at),
    lastSyncedAt: iso(r.last_synced_at),
    lastAttemptAt: iso(r.last_attempt_at),
    lastError: r.last_error ?? null,
    failures: Number(r.failures),
    busyCount: Number(r.busy_count),
    warnings: r.warnings ?? [],
  };
}

export async function externalCalendarsEnabled(): Promise<boolean> {
  const rows = await sql`
    SELECT count(*)::int AS n FROM feature_flags
    WHERE enabled AND key IN ('availability_external_calendars', 'availability_central')
  `;
  return rows[0].n === 2;
}

export async function getExternalCalendarStatus(talentId: string): Promise<ExternalCalendarStatus> {
  const rows = await sql`SELECT * FROM talent_external_calendars WHERE talent_id = ${talentId}`;
  return mapStatus(rows[0]);
}

/** Connected calendars by talent, for the team's lists */
export async function externalCalendarStatuses(talentIds: string[]): Promise<Record<string, ExternalCalendarStatus>> {
  if (!talentIds.length) return {};
  const rows = await sql`SELECT * FROM talent_external_calendars WHERE talent_id = ANY(${talentIds}::uuid[])`;
  return Object.fromEntries(rows.map((r: any) => [r.talent_id, mapStatus(r)]));
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export class ExternalCalendarError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'ExternalCalendarError';
  }
}

interface ReadOutcome {
  ok: boolean;
  busy: number;
  error: string | null;
}

/** Fetch and parse a link into busy times for the window; throws FetchRefused or IcalError */
async function readLink(url: string, now: Date) {
  const text = await fetchCalendarText(url);
  const from = new Date(now.getTime() - 86_400_000);
  const to = new Date(now.getTime() + LOOKAHEAD_DAYS * 86_400_000);
  return { ...parseIcal(text, { from, to }), from };
}

function failureMessage(error: unknown): string {
  if (error instanceof FetchRefused || error instanceof IcalError) return error.message;
  console.error('[external-calendars] Unexpected error:', error);
  return 'Something went wrong reading your calendar. We’ll try again later.';
}

/** Read one calendar now and bring its busy times up to date */
export async function readExternalCalendar(calendarId: string, now = new Date()): Promise<ReadOutcome> {
  const rows = await sql`
    UPDATE talent_external_calendars SET last_attempt_at = ${now.toISOString()}::timestamptz
    WHERE id = ${calendarId} RETURNING url_encrypted
  `;
  if (!rows[0]) return { ok: false, busy: 0, error: 'Not connected' };
  try {
    const url = decryptCalendarUrl(rows[0].url_encrypted);
    const read = await readLink(url, now);
    const busy = read.instances;
    const warnings = [...read.warnings, ...(read.truncated ? ['Only the first 2,000 busy times in the next year were read'] : [])].slice(0, 10);
    await sql.transaction([
      sql`SELECT external_calendar_apply(
        ${calendarId}::uuid,
        ${busy.map((b) => b.key)}::text[],
        ${busy.map((b) => b.start.toISOString())}::timestamptz[],
        ${busy.map((b) => b.end.toISOString())}::timestamptz[],
        ${busy.map((b) => b.allDay)}::boolean[],
        ${read.from.toISOString()}::timestamptz
      )`,
      sql`UPDATE talent_external_calendars
          SET last_synced_at = ${now.toISOString()}::timestamptz, last_error = NULL, failures = 0,
              busy_count = ${busy.length}, warnings = ${warnings}::text[], updated_at = now()
          WHERE id = ${calendarId}`,
    ]);
    return { ok: true, busy: busy.length, error: null };
  } catch (error) {
    const message = failureMessage(error);
    await sql`
      UPDATE talent_external_calendars SET last_error = ${message}, failures = failures + 1, updated_at = now()
      WHERE id = ${calendarId}
    `;
    return { ok: false, busy: 0, error: message };
  }
}

/**
 * Connect (or replace) a talent's calendar. The link is checked and read
 * first: one that can't be read isn't saved. Replacing keeps the same row,
 * so the old link's busy times are released by the first read of the new one.
 */
export async function connectExternalCalendar(talentId: string, rawUrl: string, userId: string | null, now = new Date()): Promise<ExternalCalendarStatus> {
  let url: string;
  try {
    url = normaliseCalendarUrl(rawUrl).toString();
    await readLink(url, now);
  } catch (error) {
    throw new ExternalCalendarError('UNREADABLE', failureMessage(error));
  }
  const rows = await sql`
    INSERT INTO talent_external_calendars (talent_id, url_encrypted, url_hint, created_by)
    VALUES (${talentId}, ${encryptCalendarUrl(url)}, ${calendarHint(url)}, ${userId})
    ON CONFLICT (talent_id) DO UPDATE
      SET url_encrypted = EXCLUDED.url_encrypted, url_hint = EXCLUDED.url_hint, created_by = EXCLUDED.created_by,
          created_at = now(), last_error = NULL, failures = 0, warnings = '{}', updated_at = now()
    RETURNING id
  `;
  await readExternalCalendar(rows[0].id, now);
  await announceNewConflicts().catch((error) => console.error('[external-calendars] Announcing conflicts failed:', error));
  return getExternalCalendarStatus(talentId);
}

/** Connecting reads a link we're given, so a talent gets 10 tries an hour */
export const CONNECT_ATTEMPTS_PER_HOUR = 10;

export async function connectAttemptAllowed(talentId: string, userId: string | null): Promise<boolean> {
  const rows = await sql`
    SELECT count(*)::int AS n FROM audit_log
    WHERE entity = 'external_calendar' AND action = 'connect_attempt' AND entity_id = ${talentId}
      AND created_at > now() - interval '1 hour'
  `;
  if (rows[0].n >= CONNECT_ATTEMPTS_PER_HOUR) return false;
  await sql`
    INSERT INTO audit_log (actor_user_id, action, entity, entity_id)
    VALUES (${userId}, 'connect_attempt', 'external_calendar', ${talentId})
  `;
  return true;
}

/** "Read now" from the portal or the admin; the portal waits between reads */
export async function refreshExternalCalendar(talentId: string, opts: { limit: boolean }, now = new Date()): Promise<ExternalCalendarStatus> {
  const rows = await sql`SELECT id, last_attempt_at FROM talent_external_calendars WHERE talent_id = ${talentId}`;
  if (!rows[0]) throw new ExternalCalendarError('NOT_CONNECTED', 'No calendar is connected');
  if (opts.limit && rows[0].last_attempt_at && now.getTime() - new Date(rows[0].last_attempt_at).getTime() < MANUAL_READ_GAP_MS) {
    throw new ExternalCalendarError('TOO_SOON', 'Your calendar was read a moment ago. Try again in a couple of minutes.');
  }
  await readExternalCalendar(rows[0].id, now);
  await announceNewConflicts().catch((error) => console.error('[external-calendars] Announcing conflicts failed:', error));
  return getExternalCalendarStatus(talentId);
}

/** Disconnect: its busy times are released and the link is forgotten */
export async function disconnectExternalCalendar(talentId: string): Promise<boolean> {
  const rows = await sql`SELECT id FROM talent_external_calendars WHERE talent_id = ${talentId}`;
  if (!rows[0]) return false;
  await sql`SELECT external_calendar_remove(${rows[0].id}::uuid)`;
  return true;
}

/**
 * The hourly read: every calendar not read in the last 50 minutes, a few at a
 * time, then conflicts are announced. Stops starting new reads near the
 * background function's 15 minutes.
 */
export async function syncExternalCalendars(now = new Date(), opts: { budgetMs?: number; concurrency?: number } = {}) {
  const result = { read: 0, failed: 0, skipped: false, conflicts: 0 };
  if (!(await externalCalendarsEnabled())) {
    result.skipped = true;
    return result;
  }
  const due = await sql`
    SELECT id FROM talent_external_calendars
    WHERE last_attempt_at IS NULL OR last_attempt_at < ${new Date(now.getTime() - READ_EVERY_MS).toISOString()}::timestamptz
    ORDER BY last_attempt_at NULLS FIRST
    LIMIT 500
  `;
  const started = Date.now();
  const budget = opts.budgetMs ?? 12 * 60_000;
  const queue = due.map((r: any) => r.id as string);
  const worker = async () => {
    while (queue.length && Date.now() - started < budget) {
      const id = queue.shift()!;
      const outcome = await readExternalCalendar(id, now);
      if (outcome.ok) result.read++;
      else result.failed++;
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 4 }, worker));
  result.conflicts = await announceNewConflicts().catch((error) => {
    console.error('[external-calendars] Announcing conflicts failed:', error);
    return 0;
  });
  return result;
}
