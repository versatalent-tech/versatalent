/**
 * A talent's own schedule, for the portal (migration 050). Talents see when
 * they're busy, never the team's titles, locations or notes for work (those
 * reach them through the bookings they're shared). Their own requests come
 * back with their own note.
 *
 * Writes go through the database functions that take the talent's lock:
 * schedule_portal_time_off (approval by the talent's rule) and
 * schedule_set_status.
 */
import { sql } from '../client';
import type { ScheduleCategory, ScheduleStatus } from '../../availability/model';
import { isWork } from '../../availability/model';
import { ScheduleError, asActor, mapRule, rethrow, type AdminScheduleRule } from './schedule';

export type RequestPolicy = 'always' | 'when_conflicting' | 'never';

/** One entry as the talent sees it */
export interface PortalScheduleEntry {
  id: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  category: ScheduleCategory;
  status: ScheduleStatus;
  /** Work, or time off */
  isWork: boolean;
  /** Something they asked for in the portal (or their old "days off") */
  isMine: boolean;
  /** A busy time read from their own calendar (6d): changes there, not here */
  isOwnCalendar: boolean;
  isEmergency: boolean;
  /** Their own note, on their own requests only */
  note: string | null;
  /** Provisional work from the team that waits for their yes or no */
  canReply: boolean;
  response: 'accepted' | 'declined' | null;
  canCancel: boolean;
  /** Booked work they can report they can't make */
  canReportEmergency: boolean;
}

export interface PortalRule {
  id: string;
  weekdays: number[];
  startTime: string | null;
  endTime: string | null;
  validFrom: string;
  validUntil: string | null;
  category: AdminScheduleRule['category'];
  status: AdminScheduleRule['status'];
  isMine: boolean;
  note: string | null;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const ACTIVE = ['confirmed', 'provisional', 'hold', 'pending_approval'];

function mapPortalEntry(r: any, userId: string, now: Date): PortalScheduleEntry {
  const mine = r.source_type === 'portal_request' || r.source_type === 'unavailability';
  const work = isWork(r.category);
  const upcoming = new Date(r.ends_at) > now;
  const active = ACTIVE.includes(r.status);
  return {
    id: r.id,
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    allDay: r.all_day,
    category: r.category,
    status: r.status,
    isWork: work,
    isMine: mine,
    isOwnCalendar: r.source_type === 'external_calendar',
    isEmergency: r.is_emergency ?? false,
    note: mine && (r.source_type === 'unavailability' || r.created_by === userId) ? (r.private_reason ?? r.internal_note ?? null) : null,
    canReply: work && r.source_type === 'manual' && r.status === 'provisional' && upcoming,
    response: r.talent_response ?? null,
    canCancel: mine && active && upcoming,
    canReportEmergency: work && active && r.parent_entry_id === null && upcoming && r.status !== 'hold',
  };
}

/** The talent's entries touching a window (released and cancelled left out; declined requests kept) */
export async function listPortalEntries(
  talent: { userId: string; talentId: string },
  window: { from: string; to: string }
): Promise<PortalScheduleEntry[]> {
  const rows = await sql`
    SELECT * FROM talent_schedule_entries
    WHERE talent_id = ${talent.talentId}
      AND parent_entry_id IS NULL
      AND status NOT IN ('released', 'cancelled')
      AND (status <> 'rejected' OR source_type = 'portal_request')
      AND starts_at < ${window.to}::timestamptz AND ends_at > ${window.from}::timestamptz
    ORDER BY starts_at
    LIMIT 1000
  `;
  const now = new Date();
  return rows.map((r: any) => mapPortalEntry(r, talent.userId, now));
}

export async function listPortalRules(talent: { userId: string; talentId: string }): Promise<PortalRule[]> {
  const rows = await sql`
    SELECT * FROM talent_schedule_rules
    WHERE talent_id = ${talent.talentId}
      AND (status IN ('active', 'pending_approval') OR (status = 'rejected' AND updated_at > now() - interval '30 days'))
      AND (valid_until IS NULL OR valid_until >= CURRENT_DATE)
    ORDER BY created_at
  `;
  return rows.map((r: any) => {
    const rule = mapRule(r);
    const mine = r.created_by === talent.userId;
    return {
      id: rule.id,
      weekdays: rule.weekdays,
      startTime: rule.startTime,
      endTime: rule.endTime,
      validFrom: rule.validFrom,
      validUntil: rule.validUntil,
      category: rule.category,
      status: rule.status,
      isMine: mine,
    isOwnCalendar: r.source_type === 'external_calendar',
      note: mine ? rule.privateReason : null,
    };
  });
}

export async function requestPolicy(talentId: string): Promise<RequestPolicy> {
  const rows = await sql`SELECT schedule_request_policy(${talentId}::uuid) AS p`;
  return (rows[0]?.p as RequestPolicy) ?? 'when_conflicting';
}

/** How many bookings a time would affect, and whether it would wait for approval */
export async function previewTimeOff(talentId: string, start: Date, end: Date): Promise<{ affected: number; needsApproval: boolean }> {
  const [rows, policy] = await Promise.all([
    sql`SELECT count(*)::int AS n FROM schedule_work_overlapping(${talentId}::uuid, ${start.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz)`,
    requestPolicy(talentId),
  ]);
  const affected = Number(rows[0]?.n ?? 0);
  return { affected, needsApproval: policy === 'always' || (policy === 'when_conflicting' && affected > 0) };
}

export interface TimeOffResult {
  id: string;
  status: ScheduleStatus;
  affected: number;
}

export async function addTimeOff(
  talent: { userId: string; talentId: string },
  input: { start: Date; end: Date; allDay: boolean; category: 'holiday' | 'personal' | 'unavailable'; note: string | null; emergency?: boolean }
): Promise<TimeOffResult> {
  const rows = await asActor(
    { userId: talent.userId },
    sql`
      SELECT * FROM schedule_portal_time_off(
        ${talent.talentId}::uuid, ${input.start.toISOString()}::timestamptz, ${input.end.toISOString()}::timestamptz,
        ${input.allDay}, ${input.category}, ${input.note}, ${talent.userId}::uuid, ${input.emergency ?? false}
      )
    `
  );
  return { id: rows[0].entry_id, status: rows[0].entry_status, affected: Number(rows[0].affected) };
}

async function ownEntry(talentId: string, id: string): Promise<any | null> {
  const rows = await sql`SELECT * FROM talent_schedule_entries WHERE id = ${id} AND talent_id = ${talentId}`;
  return rows[0] ?? null;
}

export async function getPortalEntry(talent: { userId: string; talentId: string }, id: string): Promise<PortalScheduleEntry | null> {
  const row = await ownEntry(talent.talentId, id);
  return row ? mapPortalEntry(row, talent.userId, new Date()) : null;
}

/** Withdraw their own time off (a request, or one of their old "days off") */
export async function cancelTimeOff(talent: { userId: string; talentId: string }, id: string): Promise<void> {
  const row = await ownEntry(talent.talentId, id);
  if (!row) throw new ScheduleError('NOT_FOUND');
  if (!mapPortalEntry(row, talent.userId, new Date()).canCancel) throw new ScheduleError('NOT_EDITABLE');
  if (row.source_type === 'unavailability') {
    // Their old "days off": removing the row releases the entry (trigger from 049)
    await sql`DELETE FROM talent_availability WHERE id = ${row.source_id}::uuid AND talent_id = ${talent.talentId}`;
    return;
  }
  await asActor({ userId: talent.userId }, sql`SELECT schedule_set_status(${id}::uuid, 'cancelled', NULL)`);
}

/** Yes or no to provisional work the team pencilled in */
export async function replyToProvisional(
  talent: { userId: string; talentId: string },
  id: string,
  response: 'accepted' | 'declined',
  note: string | null
): Promise<PortalScheduleEntry> {
  const row = await ownEntry(talent.talentId, id);
  if (!row) throw new ScheduleError('NOT_FOUND');
  if (!mapPortalEntry(row, talent.userId, new Date()).canReply) throw new ScheduleError('NOT_EDITABLE');
  const rows = await asActor(
    { userId: talent.userId },
    sql`
      UPDATE talent_schedule_entries
      SET talent_response = ${response}, talent_response_note = ${note}, talent_responded_at = now()
      WHERE id = ${id} AND status = 'provisional'
      RETURNING *
    `
  );
  if (!rows[0]) throw new ScheduleError('NOT_EDITABLE');
  return mapPortalEntry(rows[0], talent.userId, new Date());
}

/**
 * "I can't make it": an emergency block over the work's time, saved at once.
 * The work stays as it is; the clash goes to the team as a conflict.
 */
export async function reportEmergency(
  talent: { userId: string; talentId: string },
  id: string,
  note: string | null
): Promise<{ result: TimeOffResult; work: PortalScheduleEntry }> {
  const row = await ownEntry(talent.talentId, id);
  if (!row) throw new ScheduleError('NOT_FOUND');
  const work = mapPortalEntry(row, talent.userId, new Date());
  if (!work.canReportEmergency) throw new ScheduleError('NOT_EDITABLE');
  const result = await addTimeOff(talent, {
    start: new Date(row.starts_at),
    end: new Date(row.ends_at),
    allDay: row.all_day,
    category: 'unavailable',
    note,
    emergency: true,
  });
  return { result, work };
}

export interface NewPortalRule {
  weekdays: number[];
  startTime: string | null;
  endTime: string | null;
  validFrom: string;
  validUntil: string | null;
  category: 'unavailable' | 'personal';
  note: string | null;
}

/** Upcoming work (next 12 months) a recurring restriction would cover */
export async function ruleAffectedWork(talentId: string, rule: Omit<NewPortalRule, 'category' | 'note'>): Promise<number> {
  const rows = await sql`
    SELECT count(*)::int AS n FROM schedule_rule_affected_work(
      ${talentId}::uuid, ${[...new Set(rule.weekdays)].sort()}::smallint[], ${rule.startTime}::time, ${rule.endTime}::time,
      ${rule.validFrom}::date, ${rule.validUntil}::date
    )
  `;
  return Number(rows[0]?.n ?? 0);
}

/** A recurring restriction from the portal: active, or waiting for approval by the talent's rule */
export async function addPortalRule(
  talent: { userId: string; talentId: string },
  rule: NewPortalRule
): Promise<{ id: string; status: 'active' | 'pending_approval'; affected: number }> {
  try {
    const [affected, policy] = await Promise.all([ruleAffectedWork(talent.talentId, rule), requestPolicy(talent.talentId)]);
    const status = policy === 'always' || (policy === 'when_conflicting' && affected > 0) ? 'pending_approval' : 'active';
    const rows = await sql`
      INSERT INTO talent_schedule_rules (talent_id, category, weekdays, start_time, end_time, valid_from, valid_until, status, private_reason, created_by)
      VALUES (${talent.talentId}, ${rule.category}, ${[...new Set(rule.weekdays)].sort()}::smallint[], ${rule.startTime}::time, ${rule.endTime}::time,
        ${rule.validFrom}::date, ${rule.validUntil}::date, ${status}, ${rule.note}, ${talent.userId})
      RETURNING id
    `;
    return { id: rows[0].id, status, affected };
  } catch (error) {
    rethrow(error);
  }
}

/** Stop or withdraw one of their own recurring restrictions */
export async function endPortalRule(talent: { userId: string; talentId: string }, id: string): Promise<void> {
  const rows = await sql`
    UPDATE talent_schedule_rules SET status = 'ended', updated_at = now()
    WHERE id = ${id} AND talent_id = ${talent.talentId} AND created_by = ${talent.userId}
      AND status IN ('active', 'pending_approval')
    RETURNING id
  `;
  if (!rows[0]) throw new ScheduleError('NOT_FOUND');
}
