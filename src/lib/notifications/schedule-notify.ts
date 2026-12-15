/**
 * Schedule notifications. Like notify.ts, nothing here throws: the change is
 * already saved, so a failure is logged and the item still shows in the
 * admin lists. Relative imports only (the hourly job uses it).
 *
 * Who hears what:
 * - Requests, emergencies and replies: admins and the talent's managers and
 *   road managers
 * - New conflicts: the same, once each (claimed in the database, so the
 *   request that caused one and the hourly sweep never both send it)
 * - Decisions and provisional work: the talent
 */
import { sql } from '../db/client';
import { activeAdmins, talentTeam, type TeamRecipient } from '../db/repositories/notifications';
import { notify, notifyTalent } from './notify';
import {
  conflictsDetected,
  emergencyReported,
  provisionalAdded,
  provisionalReplied,
  requestDecided,
  ruleLabel,
  ruleRequested,
  timeOffRequested,
  type Span,
} from './schedule-messages';
import type { NotificationMessage } from './types';

async function teamFor(talentId: string): Promise<TeamRecipient[]> {
  const [admins, team] = await Promise.all([activeAdmins(), talentTeam(talentId, ['manager', 'road_manager'])]);
  return [...admins, ...team];
}

async function tellTeam(talentId: string, actorUserId: string | null, m: NotificationMessage): Promise<void> {
  const ids = [...new Set((await teamFor(talentId)).map((r) => r.id))].filter((id) => id !== actorUserId);
  await notify(ids, m);
}

const guard = async (work: () => Promise<void>) => {
  try {
    await work();
  } catch (error) {
    console.error('Schedule notification failed:', error);
  }
};

type TalentRef = { talentId: string; talentName: string };
const ref = (t: TalentRef) => ({ id: t.talentId, name: t.talentName });

export const notifyTimeOffRequest = (talent: TalentRef, span: Span, category: string, status: string, affected: number) =>
  guard(() => tellTeam(talent.talentId, null, timeOffRequested(ref(talent), span, category, status, affected)));

export const notifyEmergency = (talent: TalentRef, span: Span) => guard(() => tellTeam(talent.talentId, null, emergencyReported(ref(talent), span)));

export const notifyRuleRequest = (
  talent: TalentRef,
  rule: { weekdays: number[]; startTime: string | null; endTime: string | null },
  status: string,
  affected: number
) => guard(() => tellTeam(talent.talentId, null, ruleRequested(ref(talent), ruleLabel(rule), status, affected)));

export const notifyProvisionalReply = (talent: TalentRef, span: Span, response: 'accepted' | 'declined') =>
  guard(() => tellTeam(talent.talentId, null, provisionalReplied(ref(talent), span, response)));

/** An admin decided a talent's request: tell the talent */
export const notifyRequestDecided = (talentId: string, what: 'time_off' | 'rule', label: string, approved: boolean) =>
  guard(() => notifyTalent(talentId, requestDecided(what, label, approved)));

/** Provisional work pencilled in for a talent: ask them (only once they can reply in the portal) */
export const notifyProvisionalAdded = (talentId: string, span: Span) =>
  guard(async () => {
    const flags = await sql`SELECT count(*)::int AS n FROM feature_flags WHERE key IN ('availability_central', 'availability_portal') AND enabled`;
    if (Number(flags[0]?.n) === 2) await notifyTalent(talentId, provisionalAdded(span));
  });

/**
 * Announce conflicts nobody has been told about yet, one message per talent.
 * Safe to call after any change and from the hourly job.
 */
export async function announceNewConflicts(limit = 100): Promise<number> {
  try {
    // While Talent Availability is switched off nobody is told (the page isn't
    // open to them yet). Those conflicts are marked as seen, so switching it
    // on doesn't send a backlog; they're all on the conflicts list.
    const flag = await sql`SELECT enabled FROM feature_flags WHERE key = 'availability_central'`;
    if (!flag[0]?.enabled) {
      await sql`SELECT count(*) FROM schedule_claim_unnotified_conflicts(10000)`;
      return 0;
    }
    const rows = await sql`
      SELECT c.talent_id, t.name AS talent_name, c.kind
      FROM schedule_claim_unnotified_conflicts(${limit}) claimed(id)
      JOIN talent_schedule_conflicts c ON c.id = claimed.id
      JOIN talents t ON t.id = c.talent_id
    `;
    const byTalent = new Map<string, { name: string; kinds: string[] }>();
    for (const r of rows as any[]) {
      const item = byTalent.get(r.talent_id) ?? { name: r.talent_name, kinds: [] };
      item.kinds.push(r.kind);
      byTalent.set(r.talent_id, item);
    }
    await Promise.allSettled(
      [...byTalent].map(([talentId, item]) =>
        tellTeam(talentId, null, conflictsDetected({ id: talentId, name: item.name }, item.kinds.length, item.kinds))
      )
    );
    return rows.length;
  } catch (error: any) {
    // Before migration 050 is applied there's nothing to announce
    if (!/does not exist/.test(String(error?.message))) console.error('Announcing schedule conflicts failed:', error);
    return 0;
  }
}
