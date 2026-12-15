/**
 * Central talent schedule (migration 049). Reads for the admin Talent
 * Availability section, and writes through the database functions that
 * lock the talent and check for clashes (schedule_reserve, schedule_add_block,
 * schedule_move, schedule_set_status). Nothing here writes entries directly.
 *
 * Entries mirrored from bookings, events and unavailable days are changed at
 * their source; only entries made here ('manual') or by talents in the portal
 * ('portal_request') are edited here, apart from status decisions.
 */
import { sql } from '../client';
import type { BookingScope } from './bookings';
import type {
  ScheduleCategory,
  ScheduleEntryLike,
  ScheduleRuleLike,
  ScheduleStatus,
  TalentScheduleData,
} from '../../availability/model';
import { isWork } from '../../availability/model';

export type ScheduleErrorCode =
  | 'SCHEDULE_CONFLICT'
  | 'TALENT_SUSPENDED'
  | 'OUTSIDE_PRODUCTION'
  | 'SESSIONS_OUTSIDE'
  | 'INVALID_RESERVATION'
  | 'NOT_FOUND'
  | 'NOT_EDITABLE';

const MESSAGES: Record<ScheduleErrorCode, string> = {
  SCHEDULE_CONFLICT: 'This clashes with something already in their schedule',
  TALENT_SUSPENDED: 'This talent is suspended from new bookings',
  OUTSIDE_PRODUCTION: 'That time is outside the production day',
  SESSIONS_OUTSIDE: 'Booked sessions would fall outside the new times',
  INVALID_RESERVATION: 'Those details are not valid',
  NOT_FOUND: 'Not found',
  NOT_EDITABLE: 'Change this where it was made (the booking, event or unavailable days)',
};

export class ScheduleError extends Error {
  readonly code: ScheduleErrorCode;
  constructor(code: ScheduleErrorCode) {
    super(MESSAGES[code]);
    this.name = 'ScheduleError';
    this.code = code;
  }
}

export function rethrow(error: unknown): never {
  const message = error instanceof Error ? error.message : '';
  const code = (Object.keys(MESSAGES) as ScheduleErrorCode[]).find((c) => message === c || message.endsWith(`: ${c}`));
  if (code) throw new ScheduleError(code);
  // The overlap constraints, if a check was ever bypassed
  if (/talent_schedule_no_(double_booking|overlapping_sessions)/.test(message)) throw new ScheduleError('SCHEDULE_CONFLICT');
  throw error;
}

export interface ScheduleActor {
  userId: string | null;
}

/** Run a statement with the actor recorded in the history */
export async function asActor<T = any>(actor: ScheduleActor, statement: any): Promise<T[]> {
  try {
    const results = await sql.transaction([sql`SELECT set_config('versatalent.actor_id', ${actor.userId ?? ''}, true)`, statement]);
    return results[1] as T[];
  } catch (error) {
    rethrow(error);
  }
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

const EDITABLE_SOURCES = ['manual', 'portal_request'];

/** An entry as the team sees it (internal details included: never send to customers) */
export interface AdminScheduleEntry {
  id: string;
  talentId: string;
  talentName: string;
  startsAt: string;
  endsAt: string;
  blockedStart: string;
  blockedEnd: string;
  allDay: boolean;
  category: ScheduleCategory;
  status: ScheduleStatus;
  holdExpiresAt: string | null;
  prepMinutes: number;
  travelBeforeMinutes: number;
  travelAfterMinutes: number;
  parentEntryId: string | null;
  sourceType: string;
  sourceId: string;
  enforceExclusive: boolean;
  title: string | null;
  location: string | null;
  internalNote: string | null;
  privateReason: string | null;
  needsReview: boolean;
  reviewReason: string | null;
  /** A talent's reply to provisional work, from the portal */
  talentResponse: 'accepted' | 'declined' | null;
  talentResponseNote: string | null;
  /** Reported in the portal as "I can't make it" */
  isEmergency: boolean;
  editable: boolean;
  createdAt: string;
  updatedAt: string;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const isoOrNull = (v: unknown) => (v === null || v === undefined ? null : iso(v));

export function mapEntry(r: any): AdminScheduleEntry {
  return {
    id: r.id,
    talentId: r.talent_id,
    talentName: r.talent_name ?? '',
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    blockedStart: iso(r.blocked_start),
    blockedEnd: iso(r.blocked_end),
    allDay: r.all_day,
    category: r.category,
    status: r.status,
    holdExpiresAt: isoOrNull(r.hold_expires_at),
    prepMinutes: Number(r.prep_minutes),
    travelBeforeMinutes: Number(r.travel_before_minutes),
    travelAfterMinutes: Number(r.travel_after_minutes),
    parentEntryId: r.parent_entry_id,
    sourceType: r.source_type,
    sourceId: r.source_id,
    enforceExclusive: r.enforce_exclusive,
    title: r.title,
    location: r.location,
    internalNote: r.internal_note,
    privateReason: r.private_reason,
    needsReview: r.needs_review,
    reviewReason: r.review_reason,
    talentResponse: r.talent_response ?? null,
    talentResponseNote: r.talent_response_note ?? null,
    isEmergency: r.is_emergency ?? false,
    editable: EDITABLE_SOURCES.includes(r.source_type),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

export function toModelEntry(e: AdminScheduleEntry): ScheduleEntryLike {
  return {
    id: e.id,
    talentId: e.talentId,
    start: new Date(e.startsAt),
    end: new Date(e.endsAt),
    category: e.category,
    status: e.status,
    holdExpiresAt: e.holdExpiresAt ? new Date(e.holdExpiresAt) : null,
    prepMinutes: e.prepMinutes,
    travelBeforeMinutes: e.travelBeforeMinutes,
    travelAfterMinutes: e.travelAfterMinutes,
    parentEntryId: e.parentEntryId,
  };
}

export interface AdminScheduleRule extends ScheduleRuleLike {
  internalNote: string | null;
  privateReason: string | null;
  createdAt: string;
}

const dateOnly = (v: unknown) => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  }
  return String(v).slice(0, 10);
};
const timeOnly = (v: unknown) => (v === null || v === undefined ? null : String(v).slice(0, 5));

export function mapRule(r: any): AdminScheduleRule {
  return {
    id: r.id,
    talentId: r.talent_id,
    weekdays: (r.weekdays ?? []).map(Number),
    startTime: timeOnly(r.start_time),
    endTime: timeOnly(r.end_time),
    validFrom: dateOnly(r.valid_from)!,
    validUntil: dateOnly(r.valid_until),
    status: r.status,
    category: r.category,
    internalNote: r.internal_note,
    privateReason: r.private_reason,
    createdAt: iso(r.created_at),
  };
}

export interface TalentScheduleSettings {
  talentId: string;
  prepMinutes: number | null;
  travelBeforeMinutes: number | null;
  travelAfterMinutes: number | null;
  suspended: boolean;
  suspendedReason: string | null;
  /** How their portal requests are approved; 'default' follows the platform setting */
  requestApproval: 'default' | 'always' | 'when_conflicting' | 'never';
}

function talentFilter(scope: BookingScope, talentIds: string[] | null, column: string) {
  const ids = talentIds ?? null;
  const scoped = scope.all ? sql`TRUE` : sql`${sql.unsafe(column)} = ANY(${scope.talentIds}::uuid[])`;
  const chosen = ids ? sql`${sql.unsafe(column)} = ANY(${ids}::uuid[])` : sql`TRUE`;
  return sql`(${scoped} AND ${chosen})`;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export interface RosterTalent {
  id: string;
  name: string;
  imageSrc: string | null;
  isActive: boolean;
}

export async function listRosterTalents(scope: BookingScope): Promise<RosterTalent[]> {
  const rows = await sql`
    SELECT id, name, image_src, COALESCE(is_active, true) AS is_active FROM talents t
    WHERE ${talentFilter(scope, null, 't.id')}
    ORDER BY COALESCE(is_active, true) DESC, name
  `;
  return rows.map((r: any) => ({ id: r.id, name: r.name, imageSrc: r.image_src ?? null, isActive: r.is_active }));
}

/** Holds that ran out are marked released (they already stopped blocking) */
export async function releaseExpiredHolds(): Promise<number> {
  const rows = await sql`SELECT schedule_release_expired_holds() AS n`;
  return Number(rows[0]?.n ?? 0);
}

/** Everything that touches the window (buffers included), for the roster and model calendars */
export async function listEntries(
  scope: BookingScope,
  window: { from: string; to: string },
  options: { talentIds?: string[] | null; includeInactive?: boolean } = {}
): Promise<AdminScheduleEntry[]> {
  const rows = await sql`
    SELECT e.*, t.name AS talent_name
    FROM talent_schedule_entries e JOIN talents t ON t.id = e.talent_id
    WHERE ${talentFilter(scope, options.talentIds ?? null, 'e.talent_id')}
      AND tstzrange(e.blocked_start, e.blocked_end) && tstzrange(${window.from}::timestamptz, ${window.to}::timestamptz)
      AND (${options.includeInactive ?? false} OR e.status NOT IN ('released', 'cancelled', 'rejected'))
    ORDER BY e.starts_at, t.name
    LIMIT 5000
  `;
  return rows.map(mapEntry);
}

export async function getEntry(scope: BookingScope, id: string): Promise<AdminScheduleEntry | null> {
  const rows = await sql`
    SELECT e.*, t.name AS talent_name FROM talent_schedule_entries e JOIN talents t ON t.id = e.talent_id
    WHERE e.id = ${id} AND ${talentFilter(scope, null, 'e.talent_id')}
  `;
  return rows[0] ? mapEntry(rows[0]) : null;
}

export async function listRules(scope: BookingScope, talentIds: string[] | null): Promise<AdminScheduleRule[]> {
  const rows = await sql`
    SELECT r.* FROM talent_schedule_rules r
    WHERE ${talentFilter(scope, talentIds, 'r.talent_id')} AND r.status IN ('active', 'pending_approval')
    ORDER BY r.created_at
  `;
  return rows.map(mapRule);
}

export async function listTalentSettings(scope: BookingScope, talentIds: string[] | null): Promise<TalentScheduleSettings[]> {
  const rows = await sql`
    SELECT s.* FROM talent_schedule_settings s WHERE ${talentFilter(scope, talentIds, 's.talent_id')}
  `;
  return rows.map((r: any) => ({
    talentId: r.talent_id,
    prepMinutes: r.prep_minutes === null ? null : Number(r.prep_minutes),
    travelBeforeMinutes: r.travel_before_minutes === null ? null : Number(r.travel_before_minutes),
    travelAfterMinutes: r.travel_after_minutes === null ? null : Number(r.travel_after_minutes),
    suspended: r.suspended,
    suspendedReason: r.suspended_reason,
    requestApproval: r.request_approval ?? 'default',
  }));
}

/** Entries, rules and suspension for each talent, ready for the availability rules */
export async function loadScheduleData(
  scope: BookingScope,
  talentIds: string[],
  window: { from: string; to: string }
): Promise<TalentScheduleData[]> {
  const [entries, rules, settings] = await Promise.all([
    listEntries(scope, window, { talentIds }),
    listRules(scope, talentIds),
    listTalentSettings(scope, talentIds),
  ]);
  return talentIds.map((talentId) => ({
    talentId,
    suspended: settings.some((s) => s.talentId === talentId && s.suspended),
    entries: entries.filter((e) => e.talentId === talentId).map(toModelEntry),
    rules: rules.filter((r) => r.talentId === talentId),
  }));
}

export interface ScheduleConflict {
  id: string;
  talentId: string;
  talentName: string;
  kind: 'double_booking' | 'unavailable_vs_work';
  status: 'open' | 'resolved' | 'dismissed';
  resolution: string | null;
  resolvedAt: string | null;
  detectedAt: string;
  entry: AdminScheduleEntry;
  other: AdminScheduleEntry;
}

export async function listConflicts(scope: BookingScope, status: 'open' | 'closed'): Promise<ScheduleConflict[]> {
  const rows = await sql`
    SELECT c.*, t.name AS talent_name, to_jsonb(a) AS a, to_jsonb(b) AS b
    FROM talent_schedule_conflicts c
    JOIN talents t ON t.id = c.talent_id
    JOIN talent_schedule_entries a ON a.id = c.entry_id
    JOIN talent_schedule_entries b ON b.id = c.other_entry_id
    WHERE ${talentFilter(scope, null, 'c.talent_id')}
      AND (CASE WHEN ${status} = 'open' THEN c.status = 'open' ELSE c.status <> 'open' END)
    ORDER BY LEAST(a.starts_at, b.starts_at), c.detected_at DESC
    LIMIT 500
  `;
  return rows.map((r: any) => ({
    id: r.id,
    talentId: r.talent_id,
    talentName: r.talent_name,
    kind: r.kind,
    status: r.status,
    resolution: r.resolution,
    resolvedAt: isoOrNull(r.resolved_at),
    detectedAt: iso(r.detected_at),
    entry: mapEntry({ ...r.a, talent_name: r.talent_name }),
    other: mapEntry({ ...r.b, talent_name: r.talent_name }),
  }));
}

export async function countOpenConflicts(scope: BookingScope): Promise<number> {
  const rows = await sql`SELECT count(*)::int AS n FROM talent_schedule_conflicts c WHERE c.status = 'open' AND ${talentFilter(scope, null, 'c.talent_id')}`;
  return Number(rows[0]?.n ?? 0);
}

export async function resolveConflict(
  scope: BookingScope,
  id: string,
  status: 'resolved' | 'dismissed',
  resolution: string,
  actor: ScheduleActor
): Promise<boolean> {
  const rows = await sql`
    UPDATE talent_schedule_conflicts c SET status = ${status}, resolution = ${resolution}, resolved_by = ${actor.userId}, resolved_at = now()
    WHERE c.id = ${id} AND c.status = 'open' AND ${talentFilter(scope, null, 'c.talent_id')}
    RETURNING c.id
  `;
  return rows.length > 0;
}

/** Entries needing an admin: event details to check, and requests awaiting approval */
export interface PendingRule extends AdminScheduleRule {
  talentName: string;
  /** Upcoming work (next 12 months) it would cover */
  affectedWork: number;
}

export async function listForReview(
  scope: BookingScope,
  upcomingOnly: boolean
): Promise<{ needsReview: AdminScheduleEntry[]; awaitingApproval: AdminScheduleEntry[]; awaitingRules: PendingRule[] }> {
  const [review, pending, rules] = await Promise.all([
    sql`
      SELECT e.*, t.name AS talent_name FROM talent_schedule_entries e JOIN talents t ON t.id = e.talent_id
      WHERE e.needs_review AND e.status NOT IN ('released', 'cancelled', 'rejected')
        AND (NOT ${upcomingOnly} OR e.ends_at > now())
        AND ${talentFilter(scope, null, 'e.talent_id')}
      ORDER BY e.starts_at LIMIT 500
    `,
    sql`
      SELECT e.*, t.name AS talent_name FROM talent_schedule_entries e JOIN talents t ON t.id = e.talent_id
      WHERE e.status = 'pending_approval' AND ${talentFilter(scope, null, 'e.talent_id')}
      ORDER BY e.starts_at LIMIT 500
    `,
    sql`
      SELECT r.*, t.name AS talent_name,
        (SELECT count(*) FROM schedule_rule_affected_work(r.talent_id, r.weekdays, r.start_time, r.end_time, r.valid_from, r.valid_until)) AS affected
      FROM talent_schedule_rules r JOIN talents t ON t.id = r.talent_id
      WHERE r.status = 'pending_approval' AND ${talentFilter(scope, null, 'r.talent_id')}
      ORDER BY r.created_at LIMIT 200
    `,
  ]);
  return {
    needsReview: review.map(mapEntry),
    awaitingApproval: pending.map(mapEntry),
    awaitingRules: rules.map((r: any) => ({ ...mapRule(r), talentName: r.talent_name, affectedWork: Number(r.affected) })),
  };
}

export interface HistoryItem {
  id: number;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  actorName: string | null;
  changedAt: string;
}

export async function entryHistory(entryId: string): Promise<HistoryItem[]> {
  const rows = await sql`
    SELECT h.*, u.name AS actor_name FROM talent_schedule_history h LEFT JOIN users u ON u.id = h.actor_user_id
    WHERE h.entry_id = ${entryId} ORDER BY h.changed_at DESC, h.id DESC LIMIT 200
  `;
  return rows.map((r: any) => ({
    id: Number(r.id),
    action: r.action,
    before: r.before,
    after: r.after,
    actorName: r.actor_name ?? (r.actor_user_id ? 'Team member' : 'System'),
    changedAt: iso(r.changed_at),
  }));
}

/** What already blocks this talent in the interval (buffers included): shown before saving */
export async function findBlocking(
  talentId: string,
  from: string,
  to: string,
  excludeEntryId: string | null = null
): Promise<{ entries: AdminScheduleEntry[]; ruleBlocks: boolean }> {
  const [rows, rule] = await Promise.all([
    sql`
      SELECT e.*, t.name AS talent_name FROM talent_schedule_entries e JOIN talents t ON t.id = e.talent_id
      WHERE e.talent_id = ${talentId}
        AND schedule_is_blocking(e.status, e.hold_expires_at)
        AND e.parent_entry_id IS NULL
        AND tstzrange(e.blocked_start, e.blocked_end) && tstzrange(${from}::timestamptz, ${to}::timestamptz)
        AND (${excludeEntryId}::uuid IS NULL OR (e.id <> ${excludeEntryId}::uuid AND e.parent_entry_id IS DISTINCT FROM ${excludeEntryId}::uuid))
      ORDER BY e.starts_at
    `,
    sql`SELECT schedule_rules_block(${talentId}::uuid, ${from}::timestamptz, ${to}::timestamptz) AS blocks`,
  ]);
  return { entries: rows.map(mapEntry), ruleBlocks: rule[0]?.blocks === true };
}

/** Default buffers for new work for this talent: theirs, else the platform's */
export async function resolveBuffers(talentId: string): Promise<{ prep: number; before: number; after: number }> {
  const rows = await sql`
    SELECT
      COALESCE(s.prep_minutes, schedule_setting_int('availability.default_prep_minutes', 30)) AS prep,
      COALESCE(s.travel_before_minutes, schedule_setting_int('availability.default_travel_before_minutes', 0)) AS before,
      COALESCE(s.travel_after_minutes, schedule_setting_int('availability.default_travel_after_minutes', 0)) AS after
    FROM (SELECT ${talentId}::uuid AS talent_id) x LEFT JOIN talent_schedule_settings s ON s.talent_id = x.talent_id
  `;
  return { prep: Number(rows[0].prep), before: Number(rows[0].before), after: Number(rows[0].after) };
}

export async function exportEntries(scope: BookingScope, window: { from: string; to: string }): Promise<AdminScheduleEntry[]> {
  return listEntries(scope, window);
}

// ---------------------------------------------------------------------------
// Writing (always through the locking database functions)
// ---------------------------------------------------------------------------

export interface NewEntry {
  talentId: string;
  category: ScheduleCategory;
  status: 'confirmed' | 'provisional' | 'pending_approval';
  start: Date;
  end: Date;
  allDay: boolean;
  prepMinutes?: number | null;
  travelBeforeMinutes?: number | null;
  travelAfterMinutes?: number | null;
  title?: string | null;
  location?: string | null;
  internalNote?: string | null;
  privateReason?: string | null;
  sourceType?: 'manual' | 'portal_request';
}

/** Work is reserved (refused on any clash); blocks are always saved and clashes flagged */
export async function createEntry(actor: ScheduleActor, input: NewEntry): Promise<string> {
  const source = input.sourceType ?? 'manual';
  if (isWork(input.category)) {
    if (input.status === 'pending_approval') throw new ScheduleError('INVALID_RESERVATION');
    const rows = await asActor<{ id: string }>(
      actor,
      sql`
        SELECT schedule_reserve(
          ${input.talentId}::uuid, ${input.start.toISOString()}::timestamptz, ${input.end.toISOString()}::timestamptz,
          ${input.category}, ${input.status}, ${source}, NULL, NULL, NULL,
          ${input.title ?? null}, ${input.location ?? null}, ${input.internalNote ?? null}, ${actor.userId}::uuid,
          ${input.prepMinutes ?? null}::integer, ${input.travelBeforeMinutes ?? null}::integer, ${input.travelAfterMinutes ?? null}::integer
        ) AS id
      `
    );
    if (input.privateReason) {
      await asActor(actor, sql`UPDATE talent_schedule_entries SET private_reason = ${input.privateReason} WHERE id = ${rows[0].id}`);
    }
    return rows[0].id;
  }
  const rows = await asActor<{ id: string }>(
    actor,
    sql`
      SELECT schedule_add_block(
        ${input.talentId}::uuid, ${input.start.toISOString()}::timestamptz, ${input.end.toISOString()}::timestamptz,
        ${input.allDay}, ${input.category}, ${input.status}, ${source},
        ${input.title ?? null}, ${input.internalNote ?? null}, ${input.privateReason ?? null}, ${actor.userId}::uuid
      ) AS id
    `
  );
  if (input.location) {
    await asActor(actor, sql`UPDATE talent_schedule_entries SET location = ${input.location} WHERE id = ${rows[0].id}`);
  }
  return rows[0].id;
}

export async function moveEntry(
  actor: ScheduleActor,
  entry: AdminScheduleEntry,
  change: { start: Date; end: Date; allDay: boolean; prepMinutes?: number; travelBeforeMinutes?: number; travelAfterMinutes?: number }
): Promise<void> {
  if (!entry.editable) throw new ScheduleError('NOT_EDITABLE');
  await asActor(
    actor,
    sql`
      SELECT schedule_move(
        ${entry.id}::uuid, ${change.start.toISOString()}::timestamptz, ${change.end.toISOString()}::timestamptz,
        ${change.prepMinutes ?? null}::integer, ${change.travelBeforeMinutes ?? null}::integer, ${change.travelAfterMinutes ?? null}::integer
      )
    `
  );
  if (entry.allDay !== change.allDay) {
    await asActor(actor, sql`UPDATE talent_schedule_entries SET all_day = ${change.allDay} WHERE id = ${entry.id}`);
  }
}

/** Buffers can be adjusted on any entry, mirrored ones included (they're kept when the source changes) */
export async function setEntryBuffers(
  actor: ScheduleActor,
  entry: AdminScheduleEntry,
  buffers: { prepMinutes?: number; travelBeforeMinutes?: number; travelAfterMinutes?: number }
): Promise<void> {
  await asActor(
    actor,
    sql`
      SELECT schedule_move(
        ${entry.id}::uuid, ${entry.startsAt}::timestamptz, ${entry.endsAt}::timestamptz,
        ${buffers.prepMinutes ?? null}::integer, ${buffers.travelBeforeMinutes ?? null}::integer, ${buffers.travelAfterMinutes ?? null}::integer
      )
    `
  );
}

/**
 * Status decisions. Approving or rejecting a request works on any entry
 * awaiting approval; otherwise only entries made here can change status
 * (a booking is cancelled on the booking).
 */
export async function setEntryStatus(actor: ScheduleActor, entry: AdminScheduleEntry, status: ScheduleStatus): Promise<void> {
  if (!entry.editable && entry.status !== 'pending_approval') throw new ScheduleError('NOT_EDITABLE');
  await asActor(actor, sql`SELECT schedule_set_status(${entry.id}::uuid, ${status}, ${actor.userId}::uuid)`);
}

export async function updateEntryDetails(
  actor: ScheduleActor,
  entry: AdminScheduleEntry,
  details: { title?: string | null; location?: string | null; internalNote?: string | null; privateReason?: string | null }
): Promise<void> {
  if (!entry.editable && (details.title !== undefined || details.location !== undefined)) throw new ScheduleError('NOT_EDITABLE');
  await asActor(
    actor,
    sql`
      UPDATE talent_schedule_entries SET
        title = CASE WHEN ${details.title !== undefined} THEN ${details.title ?? null} ELSE title END,
        location = CASE WHEN ${details.location !== undefined} THEN ${details.location ?? null} ELSE location END,
        internal_note = CASE WHEN ${details.internalNote !== undefined} THEN ${details.internalNote ?? null} ELSE internal_note END,
        private_reason = CASE WHEN ${details.privateReason !== undefined} THEN ${details.privateReason ?? null} ELSE private_reason END
      WHERE id = ${entry.id}
    `
  );
}

export async function saveTalentSettings(actor: ScheduleActor, settings: TalentScheduleSettings): Promise<void> {
  await sql`
    INSERT INTO talent_schedule_settings (talent_id, prep_minutes, travel_before_minutes, travel_after_minutes, suspended, suspended_reason, request_approval, updated_by, updated_at)
    VALUES (${settings.talentId}, ${settings.prepMinutes}, ${settings.travelBeforeMinutes}, ${settings.travelAfterMinutes},
      ${settings.suspended}, ${settings.suspended ? settings.suspendedReason : null}, ${settings.requestApproval}, ${actor.userId}, now())
    ON CONFLICT (talent_id) DO UPDATE SET
      prep_minutes = EXCLUDED.prep_minutes, travel_before_minutes = EXCLUDED.travel_before_minutes,
      travel_after_minutes = EXCLUDED.travel_after_minutes, suspended = EXCLUDED.suspended,
      suspended_reason = EXCLUDED.suspended_reason, request_approval = EXCLUDED.request_approval, updated_by = EXCLUDED.updated_by, updated_at = now()
  `;
}

export interface NewRule {
  talentId: string;
  category: 'unavailable' | 'personal' | 'admin_block';
  weekdays: number[];
  startTime: string | null;
  endTime: string | null;
  validFrom: string;
  validUntil: string | null;
  status: 'active' | 'pending_approval';
  internalNote?: string | null;
  privateReason?: string | null;
}

export async function createRule(actor: ScheduleActor, rule: NewRule): Promise<string> {
  const rows = await sql`
    INSERT INTO talent_schedule_rules (talent_id, category, weekdays, start_time, end_time, valid_from, valid_until, status, internal_note, private_reason, created_by)
    VALUES (${rule.talentId}, ${rule.category}, ${[...new Set(rule.weekdays)].sort()}::smallint[], ${rule.startTime}::time, ${rule.endTime}::time,
      ${rule.validFrom}::date, ${rule.validUntil}::date, ${rule.status}, ${rule.internalNote ?? null}, ${rule.privateReason ?? null}, ${actor.userId})
    RETURNING id
  `;
  return rows[0].id;
}

export async function getRule(scope: BookingScope, id: string): Promise<AdminScheduleRule | null> {
  const rows = await sql`SELECT r.* FROM talent_schedule_rules r WHERE r.id = ${id} AND ${talentFilter(scope, null, 'r.talent_id')}`;
  return rows[0] ? mapRule(rows[0]) : null;
}

export async function setRuleStatus(actor: ScheduleActor, id: string, status: 'active' | 'rejected' | 'ended'): Promise<void> {
  await sql`
    UPDATE talent_schedule_rules SET status = ${status}, updated_at = now(),
      approved_by = CASE WHEN status = 'pending_approval' AND ${status} = 'active' THEN ${actor.userId}::uuid ELSE approved_by END
    WHERE id = ${id}
  `;
}

/**
 * Work already in a talent's schedule that a new block over this time would
 * affect: shown to the admin before saving a holiday or block.
 */
export async function affectedWork(talentId: string, from: string, to: string): Promise<AdminScheduleEntry[]> {
  const { entries } = await findBlocking(talentId, from, to);
  return entries.filter((e) => isWork(e.category));
}
