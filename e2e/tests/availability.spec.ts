/**
 * Central talent availability.
 * Phase 1: feature switch, who can see and change what, privacy of
 * reasons, double-booking protection under concurrency, and the database
 * checks in scripts/sql/test-talent-schedule.sql.
 * Phase 2: talents' own time off, regular restrictions, "I can't make it"
 * and replies in the portal, approvals, notifications, and the checks in
 * scripts/sql/test-talent-schedule-portal.sql.
 *
 * One file, run in order, because the tests switch features on and off.
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createBooking, createTalent, createTalentLogin, createTeamUser, sql } from '../support/db';
import { adminApi, anonymousApi, portalApi, teamApi } from '../support/auth';

// Far-off dates keep these tests clear of each other and of real data
let dayCounter = 0;
const testDay = () => {
  const d = new Date(Date.UTC(2030, 0, 1) + (Math.floor(Math.random() * 300) * 3 + (dayCounter++ % 3)) * 86_400_000);
  return d.toISOString().slice(0, 10);
};
const timed = (date: string, start = '10:00', end = '14:00') => ({ all_day: false, start_date: date, start_time: start, end_date: date, end_time: end });
const allDay = (date: string) => ({ all_day: true, start_date: date, end_date: date });
const window = (date: string) => `from=${date}T00:00:00Z&to=${date}T23:59:59Z`;

const setFlag = (enabled: boolean, key = 'availability_central') => sql`UPDATE feature_flags SET enabled = ${enabled} WHERE key = ${key}`;

/** The SQL script's DO block, ending in an exception so nothing it did is kept */
async function runSqlChecks(file: string, notice: string) {
  const script = readFileSync(file, 'utf8');
  const block = script.slice(script.indexOf('DO $$'), script.lastIndexOf('END $$;') + 'END $$;'.length);
  expect(block.length).toBeGreaterThan(1000);
  const sentinel = block.replace(`RAISE NOTICE '${notice}';`, "RAISE EXCEPTION 'ALL_CHECKS_PASSED';");
  expect(sentinel).not.toBe(block);
  await expect(sql.query(sentinel)).rejects.toThrow('ALL_CHECKS_PASSED');
}

const notificationsFor = (userId: string, kind: string) =>
  sql`SELECT title, body, link FROM notifications WHERE user_id = ${userId} AND kind = ${kind} ORDER BY created_at`;

/** A talent with a portal login and a manager */
async function talentWithLogin() {
  const talent = await createTalent();
  const login = await createTalentLogin(talent.id);
  const manager = await createTeamUser('manager', [talent.id]);
  return { talent, login, manager, portal: await portalApi(login.email, login.password) };
}

test.describe.configure({ mode: 'serial' });

test.describe('Talent availability', () => {
  test('is hidden until switched on, and only admins can switch it', async () => {
    const admin = await adminApi();
    const manager = await createTeamUser('manager');
    const managerApi = await teamApi(manager.email, manager.password);

    await setFlag(false);
    const off = await admin.get(`/api/admin/availability?${window('2030-01-01')}`);
    expect(off.status()).toBe(404);
    expect((await off.json()).code).toBe('FEATURE_OFF');

    // Managers can't reach platform settings
    expect((await managerApi.put('/api/admin/platform-settings', { data: { type: 'flag', key: 'availability_central', enabled: true } })).status()).toBe(403);

    const on = await admin.put('/api/admin/platform-settings', { data: { type: 'flag', key: 'availability_central', enabled: true } });
    expect(on.ok()).toBeTruthy();
    expect((await admin.get(`/api/admin/availability?${window('2030-01-01')}`)).status()).toBe(200);
  });

  test('signed-out visitors get nothing', async () => {
    const api = await anonymousApi();
    expect((await api.get(`/api/admin/availability?${window('2030-01-01')}`)).status()).toBe(401);
    expect((await api.get('/api/admin/availability/export?from=2030-01-01T00:00:00Z&to=2030-01-02T00:00:00Z')).status()).toBe(401);
  });

  test('a manager sees only their own talents and never private reasons', async () => {
    const mine = await createTalent();
    const other = await createTalent();
    const manager = await createTeamUser('manager', [mine.id]);
    const managerApi = await teamApi(manager.email, manager.password);
    const admin = await adminApi();
    const date = testDay();

    const saved = await admin.post('/api/admin/availability/entries', {
      data: { talent_ids: [mine.id, other.id], category: 'holiday', status: 'confirmed', when: allDay(date), private_reason: 'Medical appointment' },
    });
    expect(saved.status()).toBe(201);
    const ids = (await saved.json()).data.results.map((r: { id: string }) => r.id);

    // The admin sees the reason
    const adminView = (await (await admin.get(`/api/admin/availability/entries/${ids[0]}`)).json()).data;
    expect(adminView.entry.privateReason).toBe('Medical appointment');

    // The manager sees their talent's holiday, without the reason (history included)
    const roster = (await (await managerApi.get(`/api/admin/availability?${window(date)}`)).json()).data;
    expect(roster.talents.map((t: { id: string }) => t.id)).toEqual([mine.id]);
    expect(roster.entries.every((e: { talentId: string }) => e.talentId === mine.id)).toBeTruthy();
    const ownEntry = (await (await managerApi.get(`/api/admin/availability/entries/${ids[0]}`)).json()).data;
    expect(ownEntry.entry.privateReason).toBeNull();
    expect(JSON.stringify(ownEntry)).not.toContain('Medical appointment');

    // Someone else's talent is out of reach
    expect([403, 404]).toContain((await managerApi.get(`/api/admin/availability/entries/${ids[1]}`)).status());
    expect(
      (await managerApi.post('/api/admin/availability/entries', { data: { talent_ids: [other.id], category: 'holiday', status: 'confirmed', when: allDay(date) } })).status()
    ).toBe(403);

    // Admin-only: buffers and suspension
    expect((await managerApi.put(`/api/admin/availability/talents/${mine.id}`, { data: { suspended: true } })).status()).toBe(403);
  });

  test('two bookings for the same talent at the same time: only one is saved', async () => {
    const talent = await createTalent();
    const admin = await adminApi();
    const date = testDay();
    const body = { talent_ids: [talent.id], category: 'external_booking', status: 'confirmed', when: timed(date), prep_minutes: 0, travel_before_minutes: 0, travel_after_minutes: 0 };

    const responses = await Promise.all([1, 2, 3].map(() => admin.post('/api/admin/availability/entries', { data: body })));
    const results = await Promise.all(responses.map(async (r) => (await r.json()).data.results[0]));
    expect(results.filter((r) => r.saved)).toHaveLength(1);

    const rows = await sql`
      SELECT count(*)::int AS n FROM talent_schedule_entries
      WHERE talent_id = ${talent.id} AND status = 'confirmed' AND category = 'external_booking'`;
    expect(rows[0].n).toBe(1);
  });

  test('preparation and travel time count as busy', async () => {
    const talent = await createTalent();
    const admin = await adminApi();
    const date = testDay();
    const first = await admin.post('/api/admin/availability/entries', {
      data: { talent_ids: [talent.id], category: 'external_booking', status: 'confirmed', when: timed(date, '10:00', '12:00'), prep_minutes: 0, travel_before_minutes: 0, travel_after_minutes: 60 },
    });
    expect((await first.json()).data.results[0].saved).toBeTruthy();

    // 12:30 is inside the hour of travel after the first job
    const check = await admin.post('/api/admin/availability/entries', {
      data: { talent_ids: [talent.id], category: 'external_booking', status: 'confirmed', when: timed(date, '12:30', '14:00'), prep_minutes: 0, travel_before_minutes: 0, travel_after_minutes: 0, dry_run: true },
    });
    const result = (await check.json()).data.results[0];
    expect(result.wouldSave).toBe(false);
    expect(result.clashes).toHaveLength(1);
  });

  test('a holiday over existing work is saved and flagged as a conflict', async () => {
    const talent = await createTalent();
    const admin = await adminApi();
    const booking = await createBooking(talent.id, { status: 'confirmed', startsInDays: 400 });
    const bookingDay = (await sql`SELECT (starts_at AT TIME ZONE 'Europe/London')::date::text AS d FROM bookings WHERE id = ${booking.id}`)[0].d as string;

    const saved = await admin.post('/api/admin/availability/entries', {
      data: { talent_ids: [talent.id], category: 'holiday', status: 'confirmed', when: allDay(bookingDay) },
    });
    const result = (await saved.json()).data.results[0];
    expect(result.saved).toBeTruthy();
    expect(result.flagged).toBeGreaterThanOrEqual(1);

    const conflicts = (await (await admin.get('/api/admin/availability/conflicts?status=open')).json()).data;
    const mine = conflicts.filter((c: { entry: { talentId: string } }) => c.entry.talentId === talent.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].kind).toBe('unavailable_vs_work');

    // Cancelling the holiday clears it by itself
    expect((await admin.patch(`/api/admin/availability/entries/${result.id}`, { data: { status: 'cancelled' } })).ok()).toBeTruthy();
    const after = (await (await admin.get('/api/admin/availability/conflicts?status=open')).json()).data;
    expect(after.filter((c: { entry: { talentId: string } }) => c.entry.talentId === talent.id)).toHaveLength(0);
  });

  test('a road manager can view and add, but not approve or change settings', async () => {
    const talent = await createTalent();
    const road = await createTeamUser('road_manager', [talent.id]);
    const api = await teamApi(road.email, road.password);
    const date = testDay();

    const roster = await api.get(`/api/admin/availability?${window(date)}`);
    expect(roster.status()).toBe(200);
    expect((await roster.json()).data.permissions).toEqual({ edit: true, manage: false });
    expect((await api.get('/api/admin/platform-settings')).status()).toBe(403);
    expect((await api.put(`/api/admin/availability/talents/${talent.id}`, { data: { prep_minutes: 10 } })).status()).toBe(403);
  });

  test('the export is CSV and safe to open in a spreadsheet', async () => {
    const talent = await createTalent({ name: `=HYPERLINK("x") ${Date.now()}` });
    const admin = await adminApi();
    const date = testDay();
    await admin.post('/api/admin/availability/entries', { data: { talent_ids: [talent.id], category: 'holiday', status: 'confirmed', when: allDay(date) } });

    const res = await admin.get(`/api/admin/availability/export?${window(date)}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    const text = await res.text();
    expect(text).toContain("'=HYPERLINK");
    expect(text).not.toMatch(/(^|,)"?=HYPERLINK/m);
  });

  test('the admin page shows the roster', async ({ page }) => {
    await page.context().addCookies((await (await adminApi()).storageState()).cookies);
    await page.goto('/admin/availability');
    await expect(page.getByRole('heading', { name: /Talent\s*Availability/ })).toBeVisible();
    await expect(page.getByRole('table', { name: /Availability by talent and day/ })).toBeVisible();
    await page.getByRole('tab', { name: /Conflicts/ }).click();
    await expect(page.getByRole('button', { name: 'Open' })).toBeVisible();
  });

  test('database behaviour checks pass on the test copy', async () => {
    await runSqlChecks('scripts/sql/test-talent-schedule.sql', 'All talent schedule checks passed');
  });
});

test.describe('Talent availability in the portal', () => {
  const book = async (talentId: string, date: string, opts: { status?: string; title?: string } = {}) => {
    const admin = await adminApi();
    const res = await admin.post('/api/admin/availability/entries', {
      data: {
        talent_ids: [talentId], category: 'external_booking', status: opts.status ?? 'confirmed', when: timed(date),
        title: opts.title ?? null, prep_minutes: 0, travel_before_minutes: 0, travel_after_minutes: 0,
      },
    });
    const result = (await res.json()).data.results[0];
    expect(result.saved).toBeTruthy();
    return result.id as string;
  };

  test('stays on the old Days off page until switched on', async ({ page }) => {
    const { portal } = await talentWithLogin();
    await setFlag(true, 'availability_central');
    await setFlag(false, 'availability_portal');
    const off = await portal.get('/api/portal/schedule');
    expect(off.status()).toBe(404);
    expect((await off.json()).code).toBe('FEATURE_OFF');
    // The old page and API still work
    expect((await portal.get('/api/portal/availability')).status()).toBe(200);
    await page.context().addCookies((await portal.storageState()).cookies);
    await page.goto('/portal/availability');
    await expect(page.getByRole('heading', { name: 'Days off' })).toBeVisible();

    await setFlag(true, 'availability_portal');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your availability' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add time off' })).toBeVisible();
  });

  test('time off clear of work is confirmed; over work it waits for approval', async () => {
    const { talent, portal, manager } = await talentWithLogin();
    const date = testDay();
    const nextDay = new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    await book(talent.id, date);

    const clear = await portal.post('/api/portal/schedule/time-off', { data: { category: 'holiday', when: allDay(nextDay), note: 'Wedding' } });
    expect(clear.status()).toBe(201);
    expect((await clear.json()).data.status).toBe('confirmed');

    const check = await portal.post('/api/portal/schedule/time-off', { data: { category: 'holiday', when: allDay(date), dry_run: true } });
    expect((await check.json()).data).toEqual({ affected: 1, needsApproval: true });

    const over = await portal.post('/api/portal/schedule/time-off', { data: { category: 'holiday', when: allDay(date) } });
    const saved = (await over.json()).data;
    expect(saved.status).toBe('pending_approval');
    expect(saved.affected).toBe(1);

    // The manager hears about both, and about the clash (once)
    const requests = await notificationsFor(manager.id, 'schedule_request');
    expect(requests.map((n) => n.title)).toEqual([`${talent.name} added holiday`, `${talent.name} asked for holiday: needs approval`]);
    expect(JSON.stringify(requests)).not.toContain('Wedding');
    expect(await notificationsFor(manager.id, 'schedule_conflict')).toHaveLength(1);

    // An admin approves; the talent is told
    const admin = await adminApi();
    expect((await admin.patch(`/api/admin/availability/entries/${saved.id}`, { data: { status: 'confirmed' } })).ok()).toBeTruthy();
    const talentUser = (await sql`SELECT id FROM users WHERE talent_id = ${talent.id}`)[0].id as string;
    const decided = await notificationsFor(talentUser, 'schedule_decided');
    expect(decided).toHaveLength(1);
    expect(decided[0].title).toBe('Your time off is approved');
  });

  test("a manager can't approve; a request can be withdrawn and its clash clears", async () => {
    const { talent, portal, manager } = await talentWithLogin();
    const date = testDay();
    await book(talent.id, date);
    const saved = (await (await portal.post('/api/portal/schedule/time-off', { data: { category: 'personal', when: allDay(date) } })).json()).data;

    const managerApi = await teamApi(manager.email, manager.password);
    expect((await managerApi.patch(`/api/admin/availability/entries/${saved.id}`, { data: { status: 'confirmed' } })).status()).toBe(403);

    expect((await portal.patch(`/api/portal/schedule/${saved.id}`, { data: { action: 'cancel' } })).ok()).toBeTruthy();
    const open = await sql`SELECT count(*)::int AS n FROM talent_schedule_conflicts WHERE status = 'open' AND (entry_id = ${saved.id} OR other_entry_id = ${saved.id})`;
    expect(open[0].n).toBe(0);
  });

  test("talents see when they're busy, never the team's details, and only their own schedule", async () => {
    const { talent, portal } = await talentWithLogin();
    const other = await talentWithLogin();
    const date = testDay();
    const workId = await book(talent.id, date, { title: 'Secret client shoot' });
    const otherWork = await book(other.talent.id, date);

    const mine = await portal.get(`/api/portal/schedule?${window(date)}`);
    const body = await mine.json();
    expect(body.data.entries.map((e: { id: string }) => e.id)).toEqual([workId]);
    expect(JSON.stringify(body)).not.toContain('Secret client');

    expect((await portal.patch(`/api/portal/schedule/${otherWork}`, { data: { action: 'cant_make_it' } })).status()).toBe(404);
    expect((await (await anonymousApi()).get('/api/portal/schedule')).status()).toBe(401);
  });

  test("I can't make it: saved at once, and the team is told urgently", async () => {
    const { talent, portal, manager } = await talentWithLogin();
    const date = testDay();
    const workId = await book(talent.id, date);

    const res = await portal.patch(`/api/portal/schedule/${workId}`, { data: { action: 'cant_make_it', note: 'Flu' } });
    expect(res.status()).toBe(201);
    expect((await res.json()).data.status).toBe('confirmed');

    const urgent = await notificationsFor(manager.id, 'schedule_emergency');
    expect(urgent).toHaveLength(1);
    expect(urgent[0].title).toMatch(/^Urgent/);
    expect(urgent[0].body).not.toContain('Flu');

    const admin = await adminApi();
    const conflicts = (await (await admin.get('/api/admin/availability/conflicts?status=open')).json()).data;
    expect(conflicts.filter((c: { entry: { talentId: string } }) => c.entry.talentId === talent.id)).toHaveLength(1);
  });

  test('provisional work asks the talent, and their answer reaches the team', async () => {
    const { talent, portal, manager } = await talentWithLogin();
    const date = testDay();
    const workId = await book(talent.id, date, { status: 'provisional' });
    const talentUser = (await sql`SELECT id FROM users WHERE talent_id = ${talent.id}`)[0].id as string;
    expect(await notificationsFor(talentUser, 'schedule_provisional')).toHaveLength(1);

    const entry = (await (await portal.get(`/api/portal/schedule?${window(date)}`)).json()).data.entries[0];
    expect(entry.canReply).toBe(true);
    const reply = await portal.patch(`/api/portal/schedule/${workId}`, { data: { action: 'decline', note: 'Exams' } });
    expect(reply.ok()).toBeTruthy();
    expect((await reply.json()).data.response).toBe('declined');
    expect((await notificationsFor(manager.id, 'schedule_reply'))[0].title).toBe(`${talent.name} declined provisional work`);

    const admin = await adminApi();
    const seen = (await (await admin.get(`/api/admin/availability/entries/${workId}`)).json()).data.entry;
    expect(seen.talentResponse).toBe('declined');
    expect(seen.talentResponseNote).toBe('Exams');
  });

  test('regular restrictions: clear ones are active, ones covering work wait for approval', async () => {
    const { talent, portal } = await talentWithLogin();
    // Within the 12 months a restriction is checked against (a new talent, so no real bookings)
    const date = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    await book(talent.id, date);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const otherDay = (weekday + 3) % 7;

    const clear = await portal.post('/api/portal/schedule/rules', {
      data: { weekdays: [otherDay], start_time: null, end_time: null, valid_from: date, valid_until: null },
    });
    expect((await clear.json()).data.status).toBe('active');

    const covering = await portal.post('/api/portal/schedule/rules', {
      data: { weekdays: [weekday], start_time: '09:00', end_time: '11:00', valid_from: date, valid_until: null, note: 'School run' },
    });
    const pending = (await covering.json()).data;
    expect(pending).toMatchObject({ status: 'pending_approval', affected: 1 });

    const admin = await adminApi();
    const review = (await (await admin.get('/api/admin/availability/review')).json()).data;
    const listed = review.awaitingRules.find((r: { id: string }) => r.id === pending.id);
    expect(listed.affectedWork).toBe(1);
    expect(listed.privateReason).toBe('School run');

    expect((await admin.patch(`/api/admin/availability/rules/${pending.id}`, { data: { status: 'rejected' } })).ok()).toBeTruthy();
    const talentUser = (await sql`SELECT id FROM users WHERE talent_id = ${talent.id}`)[0].id as string;
    expect((await notificationsFor(talentUser, 'schedule_decided'))[0].title).toBe("Your regular restriction wasn't approved");

    // Talents stop their own
    const rules = (await (await portal.get('/api/portal/schedule')).json()).data.rules;
    const active = rules.find((r: { status: string }) => r.status === 'active');
    expect((await portal.delete(`/api/portal/schedule/rules/${active.id}`)).ok()).toBeTruthy();
  });

  test('a talent can be set to always need approval', async () => {
    const { talent, portal } = await talentWithLogin();
    const admin = await adminApi();
    expect(
      (await admin.put(`/api/admin/availability/talents/${talent.id}`, {
        data: { prep_minutes: null, travel_before_minutes: null, travel_after_minutes: null, suspended: false, request_approval: 'always' },
      })).ok()
    ).toBeTruthy();
    const saved = (await (await portal.post('/api/portal/schedule/time-off', { data: { category: 'holiday', when: allDay(testDay()) } })).json()).data;
    expect(saved.status).toBe('pending_approval');
    expect((await (await portal.get('/api/portal/schedule')).json()).data.policy).toBe('always');
  });

  test('portal database checks pass on the test copy', async () => {
    await runSqlChecks('scripts/sql/test-talent-schedule-portal.sql', 'All portal schedule checks passed');
  });
});

/**
 * 6d: talents' own calendars by private iCal link, read from the pretend
 * calendar host (e2e/mocks/calendar.mjs).
 */
test.describe("Talents' own calendars", () => {
  const CAL = 'http://127.0.0.1:4014';
  const setFeed = async (name: string, body: string, opts: { type?: string; status?: number } = {}) => {
    const q = new URLSearchParams();
    if (opts.type) q.set('type', opts.type);
    if (opts.status) q.set('status', String(opts.status));
    const res = await fetch(`${CAL}/__feeds/${name}?${q}`, { method: 'PUT', body });
    expect(res.status).toBe(204);
  };
  const ics = (...events: string[][]) =>
    ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//e2e//EN', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
  const stamp = (date: string, time: string) => `${date.replace(/-/g, '')}T${time.replace(':', '')}00Z`;
  // Within the six months the portal shows by default
  const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const calendarEntries = (talentId: string) =>
    sql`SELECT source_id, starts_at, ends_at, all_day, status, category, title, private_reason FROM talent_schedule_entries
        WHERE talent_id = ${talentId} AND source_type = 'external_calendar' ORDER BY starts_at`;
  const live = async (talentId: string) => (await calendarEntries(talentId)).filter((e) => e.status === 'confirmed');

  test('switched off: nothing to see', async () => {
    const { portal } = await talentWithLogin();
    await setFlag(true, 'availability_central');
    await setFlag(true, 'availability_portal');
    await setFlag(false, 'availability_external_calendars');
    const off = await portal.get('/api/portal/schedule/calendar');
    expect(off.status()).toBe(404);
    expect((await off.json()).code).toBe('FEATURE_OFF');
    await setFlag(true, 'availability_external_calendars');
  });

  test('links that are unsafe or not calendars are refused and nothing is saved', async () => {
    test.setTimeout(60_000);
    const { talent, portal } = await talentWithLogin();
    await setFeed('webpage', '<html>Sign in</html>', { type: 'text/html' });
    await setFeed('notcal', 'hello', { type: 'text/calendar' });
    await setFeed('gone', 'nope', { status: 404, type: 'text/plain' });
    const tryLink = async (url: string) => {
      const res = await portal.post('/api/portal/schedule/calendar', { data: { url } });
      return { status: res.status(), error: (await res.json()).error as string };
    };
    expect(await tryLink('http://calendar.example.com/a.ics')).toMatchObject({ status: 400, error: expect.stringMatching(/https/) });
    expect(await tryLink('https://169.254.169.254/latest/meta-data')).toMatchObject({ status: 400, error: expect.stringMatching(/private network/) });
    // Redirects are checked too: to a private address, to plain http, and too many
    expect(await tryLink(`${CAL}/to?url=${encodeURIComponent('https://10.0.0.1/a.ics')}`)).toMatchObject({ error: expect.stringMatching(/private network/) });
    expect(await tryLink(`${CAL}/to?url=${encodeURIComponent('http://127.0.0.1:4013/__health')}`)).toMatchObject({ error: expect.stringMatching(/https/) });
    expect(await tryLink(`${CAL}/redirect/4/webpage`)).toMatchObject({ error: expect.stringMatching(/redirects too many/) });
    expect(await tryLink(`${CAL}/cal/webpage`)).toMatchObject({ error: expect.stringMatching(/didn’t return a calendar/) });
    expect(await tryLink(`${CAL}/cal/notcal`)).toMatchObject({ error: expect.stringMatching(/isn’t a calendar/) });
    expect(await tryLink(`${CAL}/cal/gone`)).toMatchObject({ error: expect.stringMatching(/refused/) });
    expect(await tryLink(`${CAL}/big`)).toMatchObject({ error: expect.stringMatching(/too big/) });
    expect(await tryLink(`${CAL}/slow`)).toMatchObject({ error: expect.stringMatching(/too long/) });
    expect((await (await portal.get('/api/portal/schedule/calendar')).json()).data.connected).toBe(false);
    expect(await sql`SELECT 1 FROM talent_external_calendars WHERE talent_id = ${talent.id}`).toHaveLength(0);
    // 10 tries this hour: the next is refused without reading
    const tooMany = await portal.post('/api/portal/schedule/calendar', { data: { url: `${CAL}/cal/webpage` } });
    expect(tooMany.status()).toBe(429);
  });

  test('connect, import busy times, clash with work, update, keep on failure, and disconnect', async ({ page }) => {
    test.setTimeout(90_000);
    const { talent, portal, manager } = await talentWithLogin();
    const other = await talentWithLogin();
    const admin = await adminApi();
    const workDay = ahead(120);
    const weeklyDay = ahead(130);
    const holidayDay = ahead(140);

    // Work 10:00–14:00 London on workDay
    const booked = await admin.post('/api/admin/availability/entries', {
      data: {
        talent_ids: [talent.id], category: 'external_booking', status: 'confirmed', when: timed(workDay),
        title: null, prep_minutes: 0, travel_before_minutes: 0, travel_after_minutes: 0,
      },
    });
    const workId = (await booked.json()).data.results[0].id as string;

    const feed = `own-${talent.id}`;
    await setFeed(
      feed,
      ics(
        ['UID:dentist@e2e', 'SUMMARY:Dentist appointment', 'LOCATION:Harley Street', `DTSTART:${stamp(workDay, '11:00')}`, `DTEND:${stamp(workDay, '12:00')}`],
        ['UID:gym@e2e', 'SUMMARY:Gym', `DTSTART:${stamp(weeklyDay, '18:00')}`, 'DURATION:PT1H', 'RRULE:FREQ=WEEKLY;COUNT=3'],
        ['UID:trip@e2e', 'SUMMARY:Family trip', `DTSTART;VALUE=DATE:${holidayDay.replace(/-/g, '')}`],
        ['UID:free@e2e', 'SUMMARY:Maybe lunch', 'TRANSP:TRANSPARENT', `DTSTART:${stamp(workDay, '13:00')}`, `DTEND:${stamp(workDay, '13:30')}`]
      )
    );
    const link = `${CAL}/cal/${feed}`;
    const connected = await portal.post('/api/portal/schedule/calendar', { data: { url: link } });
    expect(connected.status()).toBe(200);
    const status = (await connected.json()).data;
    expect(status).toMatchObject({ connected: true, host: '127.0.0.1', busyCount: 5, lastError: null });
    expect(JSON.stringify(status)).not.toContain(feed);

    // Times only: no titles, places or notes from the calendar
    const entries = await live(talent.id);
    expect(entries).toHaveLength(5);
    expect(entries.every((e) => e.title === 'Busy (own calendar)' && e.category === 'personal' && e.private_reason === null)).toBe(true);
    expect(JSON.stringify(await sql`SELECT * FROM talent_schedule_entries WHERE talent_id = ${talent.id}`)).not.toMatch(/Dentist|Harley|Gym|Family trip|lunch/);
    // The link is stored encrypted
    const stored = (await sql`SELECT url_encrypted, url_hint FROM talent_external_calendars WHERE talent_id = ${talent.id}`)[0];
    expect(stored.url_encrypted).toMatch(/^v1\./);
    expect(stored.url_encrypted).not.toContain(feed);
    expect(stored.url_hint).toBe('127.0.0.1');

    // The dentist clashes with work: a conflict, and the manager is told
    const open = await sql`SELECT count(*)::int AS n FROM talent_schedule_conflicts WHERE status = 'open' AND (entry_id = ${workId} OR other_entry_id = ${workId})`;
    expect(open[0].n).toBe(1);
    expect(await notificationsFor(manager.id, 'schedule_conflict')).toHaveLength(1);

    // The talent sees their busy times; the team sees them as "Busy (own calendar)"
    const mine = (await (await portal.get('/api/portal/schedule')).json()).data.entries.filter((e: { isOwnCalendar: boolean }) => e.isOwnCalendar);
    expect(mine).toHaveLength(5);
    expect(mine.every((e: { canCancel: boolean; note: string | null }) => !e.canCancel && e.note === null)).toBe(true);
    const teamView = (await (await admin.get(`/api/admin/availability/talents/${talent.id}/calendar`)).json()).data;
    expect(teamView).toMatchObject({ connected: true, host: '127.0.0.1', busyCount: 5 });
    expect(JSON.stringify(teamView)).not.toContain(feed);
    // Another talent's manager can't see it; another talent has none
    const otherManager = await teamApi(other.manager.email, other.manager.password);
    expect((await otherManager.get(`/api/admin/availability/talents/${talent.id}/calendar`)).status()).toBe(404);
    expect((await (await other.portal.get('/api/portal/schedule/calendar')).json()).data.connected).toBe(false);

    // Reading again straight away from the portal waits a little
    expect((await portal.post('/api/portal/schedule/calendar', { data: { action: 'refresh' } })).status()).toBe(429);

    // The talent changes their calendar: the dentist moves clear of work, one gym session is skipped, the trip is deleted
    await setFeed(
      feed,
      ics(
        ['UID:dentist@e2e', 'SUMMARY:Dentist appointment', `DTSTART:${stamp(workDay, '16:00')}`, `DTEND:${stamp(workDay, '17:00')}`],
        ['UID:gym@e2e', 'SUMMARY:Gym', `DTSTART:${stamp(weeklyDay, '18:00')}`, 'DURATION:PT1H', 'RRULE:FREQ=WEEKLY;COUNT=3', `EXDATE:${stamp(ahead(137), '18:00')}`]
      )
    );
    const before = new Map(entries.map((e) => [e.source_id, e]));
    const reread = await admin.post(`/api/admin/availability/talents/${talent.id}/calendar`);
    expect((await reread.json()).data).toMatchObject({ busyCount: 3, lastError: null });
    const after = await live(talent.id);
    expect(after).toHaveLength(3);
    // The moved event kept its identity (updated in place)
    const dentist = after.find((e) => new Date(e.starts_at).toISOString() === `${workDay}T16:00:00.000Z`);
    expect(dentist && before.has(dentist.source_id)).toBe(true);
    expect((await calendarEntries(talent.id)).filter((e) => e.status === 'released')).toHaveLength(2);
    const stillOpen = await sql`SELECT count(*)::int AS n FROM talent_schedule_conflicts WHERE status = 'open' AND (entry_id = ${workId} OR other_entry_id = ${workId})`;
    expect(stillOpen[0].n).toBe(0);

    // The hourly read fails: busy times are kept and the error is shown
    await setFeed(feed, 'down', { status: 503, type: 'text/plain' });
    const { syncExternalCalendars } = await import('../../src/lib/availability/external-calendars');
    const hourly = await syncExternalCalendars(new Date(Date.now() + 61 * 60_000));
    expect(hourly.skipped).toBe(false);
    expect(hourly.failed).toBeGreaterThanOrEqual(1);
    const failedStatus = (await (await portal.get('/api/portal/schedule/calendar')).json()).data;
    expect(failedStatus.lastError).toMatch(/refused/);
    expect(failedStatus.failures).toBe(1);
    expect(await live(talent.id)).toHaveLength(3);

    // The portal page shows it, without the link
    await page.context().addCookies((await portal.storageState()).cookies);
    await page.goto('/portal/availability');
    const section = page.getByRole('region', { name: 'My other calendar' });
    await expect(section.getByText('Connected to')).toContainText('127.0.0.1');
    await expect(section.getByRole('alert')).toContainText('keeping the busy times');
    await expect(section.getByText('Busy', { exact: true })).toHaveCount(3);
    expect(await page.content()).not.toContain(feed);

    // Disconnecting releases its busy times and forgets the link
    await section.getByRole('button', { name: 'Disconnect' }).click();
    await section.getByRole('button', { name: 'Disconnect' }).click();
    await expect(section.getByRole('button', { name: 'Connect', exact: true })).toBeVisible();
    expect(await live(talent.id)).toHaveLength(0);
    expect(await sql`SELECT 1 FROM talent_external_calendars WHERE talent_id = ${talent.id}`).toHaveLength(0);
  });

  test('switched off again, the hourly read does nothing', async () => {
    await setFlag(false, 'availability_external_calendars');
    const { syncExternalCalendars } = await import('../../src/lib/availability/external-calendars');
    expect((await syncExternalCalendars()).skipped).toBe(true);
  });
});
