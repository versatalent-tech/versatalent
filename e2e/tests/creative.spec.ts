/**
 * VersaTalent Creative.
 *
 * Step 3a: catalogue, production days and costing.
 *
 * Covers the feature switch and admin-only access (Spec A test 31), package
 * versions so agreed terms never change (tests 18, 19, 33), add-on margin
 * warnings, models reserved through the central schedule so they can't be
 * double-booked, even at the same moment (tests 20, 21), moving a day,
 * costing and the confirmation rules (tests 22–25), a day across the clock
 * change (test 32), the admin pages, and scripts/sql/test-creative-catalogue.sql.
 *
 * Step 3b: the public /creative pages. Hidden until switched on; only
 * published packages and days appear, never rates or internal notes;
 * production statuses come from real figures; private production enquiries
 * and availability requests are saved for admins (Spec A test 3), checked,
 * throttled and never reserve anything; testimonials and portfolio need a
 * recorded consent; page content is editable by admins only.
 *
 * One file, run in order, because it switches Creative on and off.
 */
import { test, expect, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createTalent, createTalentLogin, createTeamUser, sql, uniq } from '../support/db';
import { adminApi, anonymousApi, portalApi, teamApi } from '../support/auth';
import { settle } from '../support/sumup';
import { runCreativeChecks } from '../../src/lib/db/repositories/creative-production';
import sharp from 'sharp';
import { S3_MOCK } from '../support/env';

const setFlag = (enabled: boolean, key = 'creative_admin') => sql`UPDATE feature_flags SET enabled = ${enabled} WHERE key = ${key}`;

// 2031 keeps these days clear of the availability tests (2030, 2032) and of real data
let dayCounter = 0;
const testDate = () => {
  const d = new Date(Date.UTC(2031, 0, 5) + (Math.floor(Math.random() * 100) * 3 + (dayCounter++ % 3)) * 86_400_000);
  return d.toISOString().slice(0, 10);
};

async function runSqlChecks(file: string, notice: string) {
  const script = readFileSync(file, 'utf8');
  const block = script.slice(script.indexOf('DO $$'), script.lastIndexOf('END $$;') + 'END $$;'.length);
  const sentinel = block.replace(`RAISE NOTICE '${notice}';`, "RAISE EXCEPTION 'ALL_CHECKS_PASSED';");
  expect(sentinel).not.toBe(block);
  await expect(sql.query(sentinel)).rejects.toThrow('ALL_CHECKS_PASSED');
}

const version = (over: Record<string, unknown> = {}) => ({
  name: uniq('E2E Package'),
  summary: 'Test package',
  description: null,
  pricing: 'fixed',
  price_pence: 39900,
  promo_price_pence: null,
  promo_starts_at: null,
  promo_ends_at: null,
  model_count: 1,
  session_minutes: 45,
  outfits: 2,
  photos: 5,
  videos: 1,
  campaign_film: false,
  creative_direction: false,
  consultation: false,
  studio_included: true,
  exclusive: false,
  licence: 'Standard',
  delivery_days: 10,
  methods: ['in_person', 'remote'],
  deposit_bp: null,
  vat_treatment: 'not_registered',
  min_margin_bp: null,
  min_bookings_half_day: 3,
  min_bookings_full_day: null,
  inclusions: ['One model', 'Five photos'],
  addon_ids: [],
  image_url: null,
  visibility: 'public',
  ...over,
});

const profile = (over: Record<string, unknown> = {}) => ({
  eligible: true,
  categories: ['Womenswear'],
  measurements: { Height: '175cm' },
  experience: null,
  public_bio: null,
  portfolio_urls: [],
  hourly_pence: null,
  half_day_pence: null,
  full_day_pence: null,
  overtime_hourly_pence: null,
  commission_bp: null,
  usage_policy: 'uncommissioned',
  usage_pence: null,
  direct_engagement: false,
  base_location: null,
  travel_notes: null,
  package_ids: [],
  internal_notes: null,
  ...over,
});

async function rates() {
  const rows = await sql`
    SELECT r.id, s.category FROM creative_supplier_rates r JOIN creative_suppliers s ON s.id = r.supplier_id
    WHERE r.label = 'Eight hours' ORDER BY s.created_at
  `;
  return {
    photo: rows.find((r) => r.category === 'photographer')!.id as string,
    video: rows.find((r) => r.category === 'videographer')!.id as string,
  };
}

const dayBody = (date: string, over: Record<string, unknown> = {}) => ({
  title: uniq('E2E Day'),
  theme: 'Streetwear Edition',
  public_description: null,
  internal_notes: null,
  location_id: null,
  when: { date, start: '09:00', end: '13:00' },
  format: 'half_day',
  setup_minutes: 30,
  changeover_minutes: 15,
  pack_down_minutes: 30,
  package_ids: [],
  methods: ['in_person', 'remote'],
  casting_policy: 'admin_led',
  capacity: null,
  min_bookings: null,
  min_revenue_pence: null,
  min_margin_bp: null,
  auto_confirm: false,
  booking_deadline: null,
  payment_deadline: null,
  garment_deadline: null,
  deposit_bp: null,
  photographer_rate_id: null,
  videographer_rate_id: null,
  studio_pence: 18000,
  equipment_pence: 0,
  management_pence: 0,
  shipping_pence: 0,
  other_pence: 0,
  margin_override_reason: null,
  ...over,
});

async function createDay(admin: APIRequestContext, date: string, over: Record<string, unknown> = {}) {
  const res = await admin.post('/api/admin/creative/days', { data: dayBody(date, over) });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).data.id as string;
}

async function creativeModel(admin: APIRequestContext, over: Record<string, unknown> = {}) {
  const talent = await createTalent();
  // Creative is for models only
  await sql`UPDATE talents SET industry = 'modeling', profession = 'Model' WHERE id = ${talent.id}`;
  const res = await admin.put(`/api/admin/creative/models/${talent.id}`, { data: profile(over) });
  expect(res.ok(), await res.text()).toBeTruthy();
  // No travel or preparation buffers, so the tests are about the days themselves
  await sql`INSERT INTO talent_schedule_settings (talent_id, prep_minutes, travel_before_minutes, travel_after_minutes) VALUES (${talent.id}, 0, 0, 0)
            ON CONFLICT (talent_id) DO UPDATE SET prep_minutes = 0, travel_before_minutes = 0, travel_after_minutes = 0`;
  return talent;
}

const detail = async (admin: APIRequestContext, id: string) => (await (await admin.get(`/api/admin/creative/days/${id}`)).json()).data;

test.describe.configure({ mode: 'serial' });

// The test database is a copy of the live one, so its Creative switches and costing settings
// are whatever the team last saved. These tests start from the defaults (every Creative
// switch off, no contingency) and switch on what each needs, so reset both for this file
// and put the copied values back afterwards.
const CREATIVE_FLAGS = ['creative_admin', 'creative_public', 'creative_booking', 'creative_partnerships'];
let savedContingency: unknown = null;
let savedFlags: { key: string; enabled: boolean }[] = [];
test.beforeAll(async () => {
  const rows = await sql`SELECT value FROM platform_settings WHERE key = 'creative.contingency_bp'`;
  savedContingency = rows[0]?.value ?? null;
  await sql`INSERT INTO platform_settings (key, value) VALUES ('creative.contingency_bp', '0'::jsonb)
            ON CONFLICT (key) DO UPDATE SET value = '0'::jsonb`;
  savedFlags = (await sql`SELECT key, enabled FROM feature_flags WHERE key = ANY(${CREATIVE_FLAGS})`) as typeof savedFlags;
  await sql`UPDATE feature_flags SET enabled = false WHERE key = ANY(${CREATIVE_FLAGS})`;
});
test.afterAll(async () => {
  if (savedContingency !== null) {
    await sql`UPDATE platform_settings SET value = ${JSON.stringify(savedContingency)}::jsonb WHERE key = 'creative.contingency_bp'`;
  }
  for (const f of savedFlags) await setFlag(f.enabled, f.key);
});

test.describe('Creative admin', () => {
  test('is hidden until switched on; managers get it without money, road managers not at all', async () => {
    const admin = await adminApi();
    const manager = await createTeamUser('manager');
    const managerApi = await teamApi(manager.email, manager.password);
    const anon = await anonymousApi();

    await setFlag(false);
    const off = await admin.get('/api/admin/creative/catalogue');
    expect(off.status()).toBe(404);
    expect((await off.json()).code).toBe('FEATURE_OFF');

    await setFlag(true);
    expect((await admin.get('/api/admin/creative/catalogue')).status()).toBe(200);
    expect((await anon.get('/api/admin/creative/catalogue')).status()).toBe(401);
    // Step 4e: managers read the catalogue without commission, margins or model rates; setup stays with admins
    const forManager = await managerApi.get('/api/admin/creative/catalogue');
    expect(forManager.status()).toBe(200);
    expect((await forManager.json()).data.defaults).toMatchObject({ commissionBp: null, targetMarginBp: null, hourlyPence: null });
    expect((await managerApi.post('/api/admin/creative/days', { data: dayBody(testDate()) })).status()).toBe(403);
    const road = await createTeamUser('road_manager');
    expect((await (await teamApi(road.email, road.password)).get('/api/admin/creative/catalogue')).status()).toBe(403);
  });

  test('the launch catalogue is seeded from the spec, with estimates marked', async () => {
    const admin = await adminApi();
    const data = (await (await admin.get('/api/admin/creative/catalogue')).json()).data;
    const prices = Object.fromEntries(data.packages.map((p: any) => [p.slug, [p.current.pricing, p.current.pricePence]]));
    expect(prices['vt-launch']).toEqual(['fixed', 29900]);
    expect(prices['vt-social']).toEqual(['fixed', 39900]);
    expect(prices['vt-collection']).toEqual(['fixed', 69500]);
    expect(prices['private-social']).toEqual(['from', 105000]);
    expect(prices['vt-campaign']).toEqual(['from', 169500]);
    expect(data.addons.find((a: any) => a.slug === 'photos-10').pricePence).toBe(16000);
    expect(data.addons.find((a: any) => a.slug === 'extra-video').pricing).toBe('quote');
    const studio = data.locations.find((l: any) => l.name === 'Emma Stone Photo Studio');
    expect(studio.full_day_pence).toBe(18000);
    expect(studio.costs_confirmed).toBe(false);
    const video = data.suppliers.find((s: any) => s.category === 'videographer');
    expect(video.rates.every((r: any) => r.extra_video_pence === null)).toBeTruthy();
    expect(data.defaults).toMatchObject({ hourlyPence: 3500, commissionBp: 3500, depositBp: 5000, targetMarginBp: 2500, warningMarginBp: 2000, vatRegistered: false });
  });

  test('editing a package adds a version; the earlier version never changes', async () => {
    const admin = await adminApi();
    const slug = uniq('e2e-pkg');
    const created = await admin.post('/api/admin/creative/packages', { data: { slug, version: version({ price_pence: 39900 }) } });
    expect(created.status(), await created.text()).toBe(201);
    const id = (await created.json()).data.id;

    const v1 = (await (await admin.get(`/api/admin/creative/packages/${id}`)).json()).data.current;
    expect(v1.version).toBe(1);

    expect((await admin.put(`/api/admin/creative/packages/${id}`, { data: version({ name: v1.name, price_pence: 45000 }) })).ok()).toBeTruthy();
    const pkg = (await (await admin.get(`/api/admin/creative/packages/${id}`)).json()).data;
    expect(pkg.current.version).toBe(2);
    expect(pkg.current.pricePence).toBe(45000);
    // What a booking made on version 1 points at is untouched
    expect(pkg.versions.find((v: any) => v.id === v1.id).pricePence).toBe(39900);
    const stored = await sql`SELECT price_pence FROM creative_package_versions WHERE id = ${v1.id}`;
    expect(stored[0].price_pence).toBe(39900);
    await expect(sql`UPDATE creative_package_versions SET price_pence = 1 WHERE id = ${v1.id}`).rejects.toThrow('PACKAGE_VERSION_IMMUTABLE');

    // Archived packages keep their history
    expect((await admin.patch(`/api/admin/creative/packages/${id}`, { data: { status: 'archived' } })).ok()).toBeTruthy();
    const archived = (await (await admin.get(`/api/admin/creative/packages/${id}`)).json()).data;
    expect(archived.status).toBe('archived');
    expect(archived.versions).toHaveLength(2);

    // Copies get their own address; reusing one is refused
    expect((await admin.post(`/api/admin/creative/packages/${id}/duplicate`, { data: { slug: `${slug}-b` } })).status()).toBe(201);
    expect((await admin.post(`/api/admin/creative/packages/${id}/duplicate`, { data: { slug: `${slug}-b` } })).status()).toBe(409);

    // Bad input is refused with a message
    const bad = await admin.post('/api/admin/creative/packages', { data: { slug: 'Bad Slug', version: version() } });
    expect(bad.status()).toBe(400);
    const promo = await admin.put(`/api/admin/creative/packages/${id}`, { data: version({ price_pence: 1000, promo_price_pence: 2000 }) });
    expect(promo.status()).toBe(400);
  });

  test('add-ons priced below cost or the target margin are flagged', async () => {
    const admin = await adminApi();
    const base = {
      name: 'E2E add-on', description: null, pricing: 'fixed', cost_confirmed: true, max_quantity: 1, package_ids: [], methods: ['in_person'],
      extra_minutes: 0, extra_photos: 0, extra_videos: 0, landscape_edits: 0, needs_approval: false, status: 'hidden', image_url: null, display_order: 99,
    };
    const below = uniq('e2e-addon');
    const thin = uniq('e2e-addon');
    expect((await admin.post('/api/admin/creative/addons', { data: { ...base, slug: below, price_pence: 900, supplier_cost_pence: 1000 } })).status()).toBe(201);
    expect((await admin.post('/api/admin/creative/addons', { data: { ...base, slug: thin, price_pence: 1100, supplier_cost_pence: 1000 } })).status()).toBe(201);
    const addons = (await (await admin.get('/api/admin/creative/catalogue')).json()).data.addons;
    expect(addons.find((a: any) => a.slug === below).warning).toBe('Price is below the supplier cost');
    expect(addons.find((a: any) => a.slug === thin).warning).toBe('Below the target margin');
    expect(addons.find((a: any) => a.slug === 'photos-10').warning).toBeNull();
  });

  test('models are reserved in the central schedule and never double-booked', async () => {
    const admin = await adminApi();
    const date = testDate();
    const model = await creativeModel(admin);
    const notSetUp = await createTalent();
    await sql`UPDATE talents SET industry = 'modeling' WHERE id = ${notSetUp.id}`;

    const morning = await createDay(admin, date);
    const overlapping = await createDay(admin, date, { when: { date, start: '12:00', end: '16:00' } });

    // Only talents set up for Creative
    const refused = await admin.post(`/api/admin/creative/days/${morning}/roster`, { data: { talent_id: notSetUp.id } });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).code).toBe('NOT_ELIGIBLE');

    const added = await admin.post(`/api/admin/creative/days/${morning}/roster`, { data: { talent_id: model.id } });
    expect(added.status(), await added.text()).toBe(201);
    const entry = await sql`
      SELECT e.status, e.category FROM creative_production_roster r JOIN talent_schedule_entries e ON e.id = r.schedule_entry_id
      WHERE r.id = ${(await added.json()).data.id}
    `;
    expect(entry[0]).toEqual({ status: 'provisional', category: 'creative_production' });

    // Another day at an overlapping time is refused, and shown as not free
    const clash = await admin.post(`/api/admin/creative/days/${overlapping}/roster`, { data: { talent_id: model.id } });
    expect(clash.status()).toBe(409);
    expect((await clash.json()).code).toBe('SCHEDULE_CONFLICT');
    const candidates = (await detail(admin, overlapping)).candidates;
    expect(candidates.find((c: any) => c.talentId === model.id).busy).toBe(true);

    // Other work blocks too: an external booking in the afternoon
    const other = await creativeModel(admin);
    await sql`SELECT schedule_reserve(${other.id}, ${`${date}T13:00:00Z`}, ${`${date}T15:00:00Z`}, 'external_booking', 'confirmed', 'manual',
      NULL, NULL, NULL, 'Other job', NULL, NULL, NULL, 0, 0, 0)`;
    expect((await admin.post(`/api/admin/creative/days/${overlapping}/roster`, { data: { talent_id: other.id } })).status()).toBe(409);
    expect((await admin.post(`/api/admin/creative/days/${morning}/roster`, { data: { talent_id: other.id } })).status()).toBe(201);

    // Removing frees the time
    const rosterId = (await added.json()).data.id;
    expect((await admin.delete(`/api/admin/creative/days/${morning}/roster/${rosterId}`)).ok()).toBeTruthy();
    expect((await admin.post(`/api/admin/creative/days/${overlapping}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
  });

  test('two admins adding the same model to clashing days at once: only one wins', async () => {
    const admin = await adminApi();
    const date = testDate();
    const model = await creativeModel(admin);
    const days = await Promise.all([
      createDay(admin, date, { when: { date, start: '09:00', end: '13:00' } }),
      createDay(admin, date, { when: { date, start: '10:00', end: '14:00' } }),
      createDay(admin, date, { when: { date, start: '11:00', end: '15:00' } }),
    ]);
    const results = await Promise.all(days.map((d) => admin.post(`/api/admin/creative/days/${d}/roster`, { data: { talent_id: model.id } })));
    expect(results.map((r) => r.status()).sort()).toEqual([201, 409, 409]);
    const active = await sql`
      SELECT count(*)::int AS n FROM talent_schedule_entries
      WHERE talent_id = ${model.id} AND category = 'creative_production' AND status IN ('provisional', 'confirmed')
    `;
    expect(active[0].n).toBe(1);
  });

  test('a model’s pay terms are fixed when added; later rate changes apply to new days only', async () => {
    const admin = await adminApi();
    const model = await creativeModel(admin, { hourly_pence: 4000 });
    const day = await createDay(admin, testDate());
    expect((await admin.post(`/api/admin/creative/days/${day}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
    expect((await admin.put(`/api/admin/creative/models/${model.id}`, { data: profile({ hourly_pence: 6000 }) })).ok()).toBeTruthy();
    expect((await detail(admin, day)).roster[0].hourlyPence).toBe(4000);
    const later = await createDay(admin, testDate());
    expect((await admin.post(`/api/admin/creative/days/${later}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
    expect((await detail(admin, later)).roster[0].hourlyPence).toBe(6000);
  });

  test('sessions are planned around setup, changeovers and breaks, and move with the day', async () => {
    const admin = await adminApi();
    const date = testDate();
    const model = await creativeModel(admin);
    const day = await createDay(admin, date);
    const planned = await admin.put(`/api/admin/creative/days/${day}/slots`, { data: { session_minutes: 45, breaks: [] } });
    expect(planned.ok(), await planned.text()).toBeTruthy();
    expect((await planned.json()).data.sessions).toBe(3); // 09:30, 10:30, 11:30 (pack-down from 12:30)
    expect((await admin.post(`/api/admin/creative/days/${day}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);

    // Move it a week later, an hour earlier: sessions and the model move with it
    const next = new Date(Date.parse(`${date}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
    const moved = await admin.put(`/api/admin/creative/days/${day}`, { data: dayBody(next, { when: { date: next, start: '08:00', end: '12:00' } }) });
    expect(moved.ok(), await moved.text()).toBeTruthy();
    const d = await detail(admin, day);
    const london = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
    expect(d.slots.map((s: any) => london(s.startsAt))).toEqual(['08:30', '09:30', '10:30']);
    const entry = await sql`
      SELECT e.starts_at FROM creative_production_roster r JOIN talent_schedule_entries e ON e.id = r.schedule_entry_id WHERE r.day_id = ${day}
    `;
    expect(new Date(entry[0].starts_at).toISOString()).toBe(d.day.startsAt);

    // A move onto the model's other work is refused and nothing changes
    await sql`SELECT schedule_reserve(${model.id}, ${`${date}T10:00:00Z`}, ${`${date}T11:00:00Z`}, 'external_booking', 'confirmed', 'manual',
      NULL, NULL, NULL, 'Other job', NULL, NULL, NULL, 0, 0, 0)`;
    const refused = await admin.put(`/api/admin/creative/days/${day}`, { data: dayBody(date) });
    expect(refused.status()).toBe(409);
    expect((await detail(admin, day)).day.startsAt).toBe(d.day.startsAt);
  });

  test('a day across the spring clock change keeps real session lengths', async () => {
    const admin = await adminApi();
    // Clocks go forward at 01:00 on Sunday 30 March 2031
    const day = await createDay(admin, '2031-03-30', { when: { date: '2031-03-30', start: '00:00', end: '04:00' }, setup_minutes: 0, changeover_minutes: 0, pack_down_minutes: 0 });
    const d0 = (await detail(admin, day)).day;
    expect((Date.parse(d0.endsAt) - Date.parse(d0.startsAt)) / 3_600_000).toBe(3);
    const planned = await admin.put(`/api/admin/creative/days/${day}/slots`, { data: { session_minutes: 60, breaks: [] } });
    expect((await planned.json()).data.sessions).toBe(3);
    const slots = (await detail(admin, day)).slots;
    for (const s of slots) expect(Date.parse(s.endsAt) - Date.parse(s.startsAt)).toBe(3_600_000);
  });

  test('costing: mixed fixed costs, scenarios per package, and confirmation rules', async () => {
    const admin = await adminApi();
    const { photo, video } = await rates();
    const pkgs = (await (await admin.get('/api/admin/creative/catalogue')).json()).data.packages;
    const collection = pkgs.find((p: any) => p.slug === 'vt-collection');
    const model = await creativeModel(admin);
    const day = await createDay(admin, testDate(), {
      when: { date: testDate(), start: '09:00', end: '17:00' },
      format: 'full_day',
      package_ids: [collection.id],
      photographer_rate_id: photo,
      videographer_rate_id: video,
      studio_pence: 18000,
      min_bookings: 4,
    });
    expect((await admin.put(`/api/admin/creative/days/${day}/slots`, { data: { session_minutes: 75, breaks: [{ start: '12:30', minutes: 30 }] } })).ok()).toBeTruthy();
    expect((await admin.post(`/api/admin/creative/days/${day}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);

    const d = await detail(admin, day);
    // £180 studio + £300 photography + £300 videography + one model 8h at £35 less 35% = £182
    expect(d.costing.studioPence).toBe(18000);
    expect(d.costing.photographyPence).toBe(30000);
    expect(d.costing.videographyPence).toBe(30000);
    expect(d.costing.netModelPaymentsPence).toBe(18200);
    expect(d.costing.modelCommissionPence).toBe(9800);
    expect(d.costing.totalCostsPence).toBe(18000 + 30000 + 30000 + 18200);

    // Four VT Collection bookings: 40 photos (20 over the allowance, +£200) and 8 videos (2 over, price not agreed)
    const four = d.scenarios.find((s: any) => s.bookings === 4);
    expect(four).toBeTruthy();
    expect(d.breakEven[0].packageName).toBe('VT Collection');
    // Revenue £2,780 − costs (£180 + £500 + £300 + £182 + £100 usage + £69.50 card fees) = £1,448.50
    expect(four.contributionPence).toBe(278000 - (18000 + 50000 + 30000 + 18200 + 10000 + 6950));

    // Nothing is paid yet, so the rules aren't met
    expect(d.confirmation.met).toBe(false);
    expect(d.confirmation.missing.join(' ')).toContain('4 more paid booking');
  });

  test('confirming needs models, and a recorded reason below the warning margin', async () => {
    const admin = await adminApi();
    const empty = await createDay(admin, testDate());
    expect((await admin.patch(`/api/admin/creative/days/${empty}`, { data: { status: 'open' } })).ok()).toBeTruthy();
    const noModels = await admin.patch(`/api/admin/creative/days/${empty}`, { data: { status: 'confirmed' } });
    expect(noModels.status()).toBe(400);

    // Publishing needs sessions and packages
    const unpublishable = await admin.patch(`/api/admin/creative/days/${empty}`, { data: { published: true } });
    expect(unpublishable.status()).toBe(400);

    const model = await creativeModel(admin);
    const day = await createDay(admin, testDate(), { other_pence: 500000 });
    expect((await admin.post(`/api/admin/creative/days/${day}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
    expect((await admin.patch(`/api/admin/creative/days/${day}`, { data: { status: 'open' } })).ok()).toBeTruthy();
    const noReason = await admin.patch(`/api/admin/creative/days/${day}`, { data: { status: 'confirmed' } });
    expect(noReason.status()).toBe(400);
    expect((await noReason.json()).code).toBe('MARGIN_REASON_REQUIRED');

    const withReason = await admin.patch(`/api/admin/creative/days/${day}`, { data: { status: 'confirmed', override_reason: 'Launch showcase' } });
    expect(withReason.ok(), await withReason.text()).toBeTruthy();
    const d = await detail(admin, day);
    expect(d.day.status).toBe('confirmed');
    expect(d.day.marginOverrideReason).toBe('Launch showcase');
    expect(d.roster[0].entryStatus).toBe('confirmed');
    const audit = await sql`SELECT count(*)::int AS n FROM audit_log WHERE entity = 'creative_day' AND entity_id = ${day} AND action = 'creative_day_status_changed'`;
    expect(audit[0].n).toBeGreaterThanOrEqual(2);

    // Cancelling frees the model and can't be undone
    expect((await admin.patch(`/api/admin/creative/days/${day}`, { data: { status: 'cancelled' } })).ok()).toBeTruthy();
    expect((await detail(admin, day)).roster[0].entryStatus).toBe('cancelled');
    expect((await admin.patch(`/api/admin/creative/days/${day}`, { data: { status: 'open' } })).status()).toBe(409);
  });

  test('the admin pages show the catalogue and a day', async ({ page }) => {
    const admin = await adminApi();
    const day = await createDay(admin, testDate());
    await page.context().addCookies((await admin.storageState()).cookies);

    await page.goto('/admin/creative/packages');
    await expect(page.getByRole('heading', { name: 'Packages' })).toBeVisible();
    await expect(page.getByTestId('package-vt-collection')).toContainText('£695');

    await page.goto(`/admin/creative/days/${day}`);
    await expect(page.getByRole('heading', { name: 'Profitability' })).toBeVisible();
    await page.getByLabel('Session length (min)').fill('45'); // 09:30, 10:30, 11:30 between setup and pack-down
    await page.getByRole('button', { name: 'Plan sessions' }).click();
    await expect(page.getByRole('status')).toHaveText('Sessions planned');
    await expect(page.getByTestId('slots').getByRole('listitem')).toHaveCount(3);
  });

  test('database checks pass on the test copy', async () => {
    await runSqlChecks('scripts/sql/test-creative-catalogue.sql', 'All Creative catalogue checks passed');
  });
});


// ---------------------------------------------------------------------------
// Step 3b: public pages
// ---------------------------------------------------------------------------

/** A page's HTML without React's text separators (<!-- -->), so phrases can be searched */
const html = async (api: APIRequestContext, path: string) => (await (await api.get(path)).text()).replace(/<!-- -->/g, '');

const fromIp = () => ({ 'x-nf-client-connection-ip': `203.0.113.${Math.floor(Math.random() * 250) + 1}-${uniq('ip')}` });

const privateBody = (over: Record<string, unknown> = {}) => ({
  kind: 'private_production',
  name: 'E2E Brand Owner',
  email: `${uniq('brand')}@example.com`,
  brand: uniq('E2E Label'),
  preferred_date: '2031-09-10',
  alternative_dates: ['2031-09-17'],
  model_count: 2,
  objectives: 'Autumn lookbook',
  ...over,
});

async function publishedPackage(admin: APIRequestContext, slug = 'vt-collection') {
  const pkgs = (await (await admin.get('/api/admin/creative/catalogue')).json()).data.packages;
  const pkg = pkgs.find((p: any) => p.slug === slug);
  expect((await admin.patch(`/api/admin/creative/packages/${pkg.id}`, { data: { status: 'published' } })).ok()).toBeTruthy();
  return pkg;
}

/** An open, published production day with sessions */
async function publishedDay(admin: APIRequestContext, packageId: string, over: Record<string, unknown> = {}) {
  const date = testDate();
  const id = await createDay(admin, date, { package_ids: [packageId], public_description: 'E2E public description', ...over });
  expect((await admin.put(`/api/admin/creative/days/${id}/slots`, { data: { session_minutes: 45, breaks: [] } })).ok()).toBeTruthy();
  expect((await admin.patch(`/api/admin/creative/days/${id}`, { data: { status: 'open' } })).ok()).toBeTruthy();
  const pub = await admin.patch(`/api/admin/creative/days/${id}`, { data: { published: true } });
  expect(pub.ok(), await pub.text()).toBeTruthy();
  return { id, date, ...(await detail(admin, id)).day };
}

test.describe('Creative public pages', () => {
  test('each public page has its own title, description, canonical address and link preview', async () => {
    const anon = await anonymousApi();
    await setFlag(true, 'creative_public');
    const pages = ['/creative', '/creative/packages', '/creative/models', '/creative/calendar', '/creative/how-it-works', '/creative/portfolio', '/creative/private-production', '/creative/availability'];
    const meta = (page: string, attr: 'name' | 'property', key: string) =>
      page.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1] ?? null;
    const seen = { titles: new Set<string>(), descriptions: new Set<string>() };
    for (const path of pages) {
      const page = await html(anon, path);
      const title = page.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
      const description = meta(page, 'name', 'description');
      // One title each, ending with the brand once (the section's template doesn't add it again)
      expect(title, path).toMatch(/VersaTalent Creative/);
      expect(title.match(/VersaTalent Creative/g), path).toHaveLength(1);
      expect(description, path).toBeTruthy();
      expect(description!.length, path).toBeLessThanOrEqual(160);
      seen.titles.add(title);
      seen.descriptions.add(description!);
      // Canonical address, and a link preview that matches the page
      expect(page.match(/<link rel="canonical" href="([^"]*)"/)?.[1], path).toMatch(new RegExp(`${path.replace(/\//g, '\\/')}$`));
      expect(meta(page, 'property', 'og:title'), path).toBe(title.replace(/&amp;/g, '&'));
      expect(meta(page, 'property', 'og:url'), path).toMatch(new RegExp(`${path.replace(/\//g, '\\/')}$`));
      expect(meta(page, 'property', 'og:image'), path).toBeTruthy();
    }
    expect(seen.titles.size).toBe(pages.length);
    expect(seen.descriptions.size).toBe(pages.length);

    // A filtered address points search engines at the page itself
    const filtered = await html(anon, '/creative/calendar?package=vt-launch');
    expect(filtered.match(/<link rel="canonical" href="([^"]*)"/)?.[1]).toMatch(/\/creative\/calendar$/);
    // Account and booking pages stay out of search
    expect(await html(anon, '/creative/account')).toMatch(/<meta name="robots" content="noindex/);
  });

  test('are hidden until switched on, and the menu follows the switch', async () => {
    const anon = await anonymousApi();
    await setFlag(true);
    await setFlag(false, 'creative_public');
    expect((await anon.get('/creative')).status()).toBe(404);
    expect((await anon.get('/creative/calendar')).status()).toBe(404);
    expect((await (await anon.get('/api/creative/status')).json()).public).toBe(false);
    expect((await anon.post('/api/creative/enquiries', { data: privateBody(), headers: fromIp() })).status()).toBe(404);

    await setFlag(true, 'creative_public');
    for (const path of ['/creative', '/creative/packages', '/creative/calendar', '/creative/models', '/creative/how-it-works', '/creative/portfolio', '/creative/private-production', '/creative/availability']) {
      expect((await anon.get(path)).status(), path).toBe(200);
    }
    expect(await (await anon.get('/api/creative/status')).json()).toEqual({ public: true, booking: false });
  });

  test('show published packages and days only, with honest statuses', async () => {
    const admin = await adminApi();
    const anon = await anonymousApi();
    const pkg = await publishedPackage(admin);
    const draftSlug = uniq('e2e-draft');
    const draftName = uniq('E2E Draft Package');
    expect((await admin.post('/api/admin/creative/packages', { data: { slug: draftSlug, version: version({ name: draftName }) } })).status()).toBe(201);

    const day = await publishedDay(admin, pkg.id);
    const hidden = await createDay(admin, testDate(), { package_ids: [pkg.id], title: uniq('E2E Unpublished Day') });
    const hiddenTitle = (await detail(admin, hidden)).day.title;

    const packages = await html(anon, '/creative/packages');
    expect(packages).toContain('VT Collection');
    expect(packages).toContain('£695');
    expect(packages).not.toContain(draftName);

    const calendar = await html(anon, '/creative/calendar');
    expect(calendar).toContain(day.title);
    expect(calendar).toContain('E2E public description');
    // Online booking is off: the day waits for demand, and isn't called confirmed
    expect(calendar).toContain('Awaiting confirmation');
    expect(calendar).not.toContain(hiddenTitle);
    expect(calendar).toContain('3 of 3 available');

    // Confirmed by an admin: the public status follows
    const model = await creativeModel(admin);
    expect((await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
    expect((await admin.patch(`/api/admin/creative/days/${day.id}`, { data: { status: 'confirmed', override_reason: 'E2E' } })).ok()).toBeTruthy();
    const after = await html(anon, '/creative/calendar');
    const start = after.indexOf(`data-testid="public-day-${day.id}"`);
    expect(start).toBeGreaterThan(-1);
    const card = after.slice(start, after.indexOf('</article>', start));
    expect(card).toContain('>Confirmed<');
    expect(card).not.toContain('Awaiting confirmation');
    expect(card).toContain(model.name);
  });

  test('never show model rates, commission or internal notes', async () => {
    const admin = await adminApi();
    const anon = await anonymousApi();
    const secret = uniq('SECRET-NOTE');
    const model = await creativeModel(admin, {
      hourly_pence: 4321,
      commission_bp: 3333,
      internal_notes: secret,
      travel_notes: secret,
      base_location: secret,
      public_bio: 'E2E public bio',
      measurements: { Height: '181cm' },
      featured: true,
    });
    const page = await html(anon, '/creative/models');
    expect(page).toContain(model.name);
    expect(page).toContain('E2E public bio');
    expect(page).toContain('181cm');
    expect(page).not.toContain(secret);
    expect(page).not.toContain('43.21');
    expect(page).not.toContain('33.33');
    // Featured models are on the landing page
    expect(await html(anon, '/creative')).toContain(model.name);
  });

  test('list active models only: other talents can’t be set up, and old profiles stay hidden', async () => {
    const admin = await adminApi();
    const anon = await anonymousApi();
    await setFlag(true);
    await setFlag(true, 'creative_public');
    // A DJ can't be switched on for Creative
    const dj = await createTalent();
    const refused = await admin.put(`/api/admin/creative/models/${dj.id}`, { data: profile() });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).code).toBe('NOT_A_MODEL');
    // Switching them off is always allowed
    expect((await admin.put(`/api/admin/creative/models/${dj.id}`, { data: profile({ eligible: false }) })).ok()).toBeTruthy();

    // A profile left over from before (or a model whose industry changed) is hidden everywhere customers look
    const model = await creativeModel(admin, { featured: true });
    expect(await html(anon, '/creative/models')).toContain(model.name);
    await sql`UPDATE talents SET industry = 'music' WHERE id = ${model.id}`;
    expect(await html(anon, '/creative/models')).not.toContain(model.name);
    expect(await html(anon, '/creative')).not.toContain(model.name);
    expect((await (await anon.get(`/api/talents/${model.id}`)).json()).in_creative).toBe(false);
    const { day } = await bookableDay(admin);
    const add = await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } });
    expect((await add.json()).code).toBe('NOT_A_MODEL');
    // The admin still lists them, marked, so the profile can be switched off; other non-models aren't listed
    const models = (await (await admin.get('/api/admin/creative/catalogue')).json()).data.models as any[];
    expect(models.find((m) => m.talentId === model.id)).toMatchObject({ isModel: false });
    expect(models.some((m) => m.talentId === dj.id)).toBe(false);

    // Inactive models are hidden too
    await sql`UPDATE talents SET industry = 'modeling', is_active = false WHERE id = ${model.id}`;
    expect(await html(anon, '/creative/models')).not.toContain(model.name);
  });

  test('take blank model details from the talent profile, and the talent page links to Creative', async () => {
    const admin = await adminApi();
    const anon = await anonymousApi();
    await setFlag(true);
    await setFlag(true, 'creative_public');
    const bio = uniq('E2E profile bio');
    const model = await creativeModel(admin, { measurements: {}, public_bio: null, portfolio_urls: [] });
    await sql`UPDATE talents SET bio = ${bio}, industry = 'modeling',
                industry_details = ${JSON.stringify({ height: '177cm', waist: '71cm', eye_colour: 'Hazel' })}::jsonb
              WHERE id = ${model.id}`;
    await sql`SELECT save_talent_portfolio(${model.id}::uuid,
                ${JSON.stringify([{ id: 'p1', title: 'Shoot', description: '', type: 'image', url: '/images/e2e-profile-shot.jpg' }])}::jsonb)`;

    // Blank in Creative: the profile's bio, measurements and photos show
    let page = await html(anon, '/creative/models');
    expect(page).toContain(bio);
    expect(page).toContain('177cm');
    expect(page).toContain('Hazel');
    expect(page).toContain('/images/e2e-profile-shot.jpg');

    // The admin form gets the profile's values to show greyed
    const catalogue = await (await admin.get('/api/admin/creative/catalogue')).json();
    const row = catalogue.data.models.find((m: { talentId: string }) => m.talentId === model.id);
    expect(row.fromTalent).toMatchObject({ bio, measurements: { Height: '177cm', Waist: '71cm', Eyes: 'Hazel' }, location: 'Leeds, UK' });

    // A Creative value overrides that field only
    const res = await admin.put(`/api/admin/creative/models/${model.id}`, { data: profile({ measurements: { Height: '178cm' }, public_bio: 'Brand bio' }) });
    expect(res.ok(), await res.text()).toBeTruthy();
    page = await html(anon, '/creative/models');
    expect(page).toContain('178cm');
    expect(page).not.toContain('177cm');
    expect(page).toContain('71cm');
    expect(page).toContain('Brand bio');
    expect(page).not.toContain(bio);

    // The talent page links to Creative while the model is listed there
    expect((await (await anon.get(`/api/talents/${model.id}`)).json()).in_creative).toBe(true);
    await setFlag(false, 'creative_public');
    expect((await (await anon.get(`/api/talents/${model.id}`)).json()).in_creative).toBe(false);
    await setFlag(true, 'creative_public');
    expect((await admin.put(`/api/admin/creative/models/${model.id}`, { data: profile({ eligible: false }) })).ok()).toBeTruthy();
    expect((await (await anon.get(`/api/talents/${model.id}`)).json()).in_creative).toBe(false);
  });

  test('a private production enquiry is saved for admins, who are told', async () => {
    const anon = await anonymousApi();
    const body = privateBody();
    const res = await anon.post('/api/creative/enquiries', { data: body, headers: fromIp() });
    expect(res.status(), await res.text()).toBe(201);
    const reference = (await res.json()).data.reference;
    expect(reference).toMatch(/^[0-9A-F]{8}$/);

    const rows = await sql`SELECT id, kind, status, brand, details, earliest_date::text, latest_date::text FROM creative_enquiries WHERE email = ${body.email}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'private_production', status: 'new', brand: body.brand, earliest_date: '2031-09-10', latest_date: '2031-09-17' });
    expect(rows[0].details).toMatchObject({ model_count: 2, objectives: 'Autumn lookbook' });
    expect(String(rows[0].id).slice(0, 8).toUpperCase()).toBe(reference);

    const told = await sql`
      SELECT count(*)::int AS n FROM notifications n JOIN users u ON u.id = n.user_id
      WHERE n.kind = 'creative_enquiry' AND n.link LIKE ${`%${rows[0].id}`} AND u.role = 'admin'
    `;
    expect(told[0].n).toBeGreaterThan(0);
  });

  test('bad, robotic and repeated submissions are refused', async () => {
    const anon = await anonymousApi();
    const bad = await anon.post('/api/creative/enquiries', { data: privateBody({ email: 'not-an-email' }), headers: fromIp() });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).details.field).toBe('email');

    const empty = await anon.post('/api/creative/enquiries', { data: privateBody({ preferred_date: null, alternative_dates: [], objectives: null }), headers: fromIp() });
    expect(empty.status()).toBe(400);

    const noDates = await anon.post('/api/creative/enquiries', { data: { kind: 'availability', name: 'E2E', email: `${uniq('a')}@example.com` }, headers: fromIp() });
    expect(noDates.status()).toBe(400);
    expect((await noDates.json()).details.field).toBe('preferred_dates');

    // The hidden field only bots fill: told it worked, nothing saved
    const botEmail = `${uniq('bot')}@example.com`;
    const bot = await anon.post('/api/creative/enquiries', { data: privateBody({ email: botEmail, company_url: 'http://spam.example' }), headers: fromIp() });
    expect(bot.status()).toBe(201);
    expect(await sql`SELECT 1 FROM creative_enquiries WHERE email = ${botEmail}`).toHaveLength(0);

    // Five an hour from one connection
    const ip = fromIp();
    for (let i = 0; i < 5; i++) expect((await anon.post('/api/creative/enquiries', { data: privateBody(), headers: ip })).status()).toBe(201);
    const sixth = await anon.post('/api/creative/enquiries', { data: privateBody(), headers: ip });
    expect(sixth.status()).toBe(429);
  });

  test('availability requests keep the dates for matching, and reserve nothing', async () => {
    const anon = await anonymousApi();
    const admin = await adminApi();
    const email = `${uniq('avail')}@example.com`;
    const res = await anon.post('/api/creative/enquiries', {
      data: { kind: 'availability', name: 'E2E Waiting', email, preferred_dates: ['2031-10-14'], from_date: '2031-10-01', to_date: '2031-10-31', weekdays: ['tue', 'sat'], method: 'remote', package_slug: 'vt-social', remote_ok: true },
      headers: fromIp(),
    });
    expect(res.status(), await res.text()).toBe(201);
    const other = await anon.post('/api/creative/enquiries', {
      data: { kind: 'availability', name: 'E2E Waiting Too', email: `${uniq('avail')}@example.com`, from_date: '2031-10-20', to_date: '2031-11-05' },
      headers: fromIp(),
    });
    expect(other.status()).toBe(201);

    const row = (await sql`SELECT id, earliest_date::text, latest_date::text FROM creative_enquiries WHERE email = ${email}`)[0];
    expect(row).toMatchObject({ earliest_date: '2031-10-01', latest_date: '2031-10-31' });
    // Nothing is reserved for anyone
    expect(await sql`SELECT 1 FROM talent_schedule_entries WHERE source_id = ${row.id}`).toHaveLength(0);

    // Admins filter by dates and see the overlap
    const listed = (await (await admin.get('/api/admin/creative/enquiries?kind=availability&from=2031-10-10&to=2031-10-12')).json()).data;
    const mine = listed.find((e: any) => e.id === row.id);
    expect(mine).toBeTruthy();
    expect(mine.overlaps).toBeGreaterThanOrEqual(1);
    expect(mine.details.package_name).toBe('VT Social');
    expect((await (await admin.get('/api/admin/creative/enquiries?kind=availability&from=2032-06-01&to=2032-06-30')).json()).data.some((e: any) => e.id === row.id)).toBe(false);

    // Status and notes, audited
    expect((await admin.patch(`/api/admin/creative/enquiries/${row.id}`, { data: { status: 'in_review', internal_notes: 'Call back Tuesday' } })).ok()).toBeTruthy();
    const saved = (await sql`SELECT status, internal_notes, handled_by FROM creative_enquiries WHERE id = ${row.id}`)[0];
    expect(saved).toMatchObject({ status: 'in_review', internal_notes: 'Call back Tuesday' });
    expect((await sql`SELECT 1 FROM audit_log WHERE entity = 'creative_enquiry' AND entity_id = ${row.id}`).length).toBeGreaterThan(0);
    // A status change alone keeps the notes
    expect((await admin.patch(`/api/admin/creative/enquiries/${row.id}`, { data: { status: 'closed' } })).ok()).toBeTruthy();
    expect((await sql`SELECT internal_notes FROM creative_enquiries WHERE id = ${row.id}`)[0].internal_notes).toBe('Call back Tuesday');
  });

  test('page content is edited by admins only; testimonials and portfolio need consent', async () => {
    const admin = await adminApi();
    const anon = await anonymousApi();
    const manager = await createTeamUser('manager');
    const managerApi = await teamApi(manager.email, manager.password);
    // Managers read it (quotes use the booking terms) and answer enquiries, but don't edit the website
    expect((await managerApi.get('/api/admin/creative/content')).status()).toBe(200);
    expect((await managerApi.put('/api/admin/creative/content', { data: { key: 'intro', value: { heading: 'x', text: 'y' } } })).status()).toBe(403);
    expect((await managerApi.get('/api/admin/creative/enquiries')).status()).toBe(200);
    expect((await anon.put('/api/admin/creative/content', { data: { key: 'intro', value: { heading: 'x', text: 'y' } } })).status()).toBe(401);

    // Edit the introduction
    const heading = uniq('E2E Intro');
    const put = await admin.put('/api/admin/creative/content', { data: { key: 'intro', value: { heading, text: 'E2E intro text' } } });
    expect(put.ok(), await put.text()).toBeTruthy();
    expect(await html(anon, '/creative')).toContain(heading);
    expect((await admin.put('/api/admin/creative/content', { data: { key: 'intro', value: { heading: '' } } })).status()).toBe(400);

    // No consent, no publishing: in the API and in the database
    const quote = uniq('E2E quote');
    const noConsent = await admin.post('/api/admin/creative/content/testimonials', { data: { quote, name: 'E2E Customer', consent_confirmed: false, published: true } });
    expect(noConsent.status()).toBe(400);
    await expect(sql`INSERT INTO creative_testimonials (quote, name, published, consent_confirmed) VALUES ('x', 'y', true, false)`).rejects.toThrow();
    const hidden = await admin.post('/api/admin/creative/content/testimonials', { data: { quote, name: 'E2E Customer', consent_confirmed: true, published: false } });
    expect(hidden.status()).toBe(201);
    expect(await html(anon, '/creative')).not.toContain(quote);
    const id = (await hidden.json()).data.id;
    expect((await admin.put(`/api/admin/creative/content/testimonials/${id}`, { data: { quote, name: 'E2E Customer', brand: 'E2E Label', consent_confirmed: true, published: true } })).ok()).toBeTruthy();
    expect(await html(anon, '/creative')).toContain(quote);

    const noImage = await admin.post('/api/admin/creative/content/portfolio', { data: { title: 'E2E', consent_confirmed: true, published: true } });
    expect(noImage.status()).toBe(400);

    // FAQs appear once published, and can be deleted
    const question = uniq('E2E question');
    const faq = await admin.post('/api/admin/creative/content/faqs', { data: { question, answer: 'E2E answer', published: true } });
    expect(faq.status()).toBe(201);
    expect(await html(anon, '/creative/how-it-works')).toContain(question);
    expect((await admin.delete(`/api/admin/creative/content/faqs/${(await faq.json()).data.id}`)).ok()).toBeTruthy();
    expect(await html(anon, '/creative/how-it-works')).not.toContain(question);
  });

  test('one shared portfolio: Creative productions appear on the models in them, and talent photos go on Creative', async () => {
    const admin = await adminApi();
    const anon = await anonymousApi();
    await setFlag(true);
    await setFlag(true, 'creative_public');
    const a = await creativeModel(admin);
    const b = await creativeModel(admin);
    const portfolioOf = async (id: string) => (await (await anon.get(`/api/talents/${id}`)).json()).portfolio as Record<string, any>[];
    const titles = async (id: string) => (await portfolioOf(id)).map((p) => p.title);

    // A's own photos, saved from the talent editor
    const own = uniq('E2E own photo');
    const saved = await admin.put(`/api/talents/${a.id}`, {
      data: { portfolio: [{ id: 'new-1', title: own, description: '', type: 'image', url: '/images/e2e-own.jpg', client: 'E2E Client', tags: ['studio'] }] },
    });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    const ownItem = (await portfolioOf(a.id))[0];
    expect(ownItem).toMatchObject({ title: own, client: 'E2E Client', tags: ['studio'], type: 'image' });
    expect(ownItem.id).toMatch(/^[0-9a-f-]{36}$/);

    // A Creative production with both models: hidden everywhere until the brand's consent and publishing
    const title = uniq('E2E production');
    const created = await admin.post('/api/admin/creative/content/portfolio', {
      data: { title, brand: 'E2E Brand', image_url: '/images/e2e-production.jpg', consent_confirmed: false, published: false, talent_ids: [a.id, b.id] },
    });
    expect(created.status(), await created.text()).toBe(201);
    const productionId = (await created.json()).data.id;
    expect(await titles(a.id)).not.toContain(title);
    expect(await html(anon, '/creative/portfolio')).not.toContain(title);
    const unknown = await admin.post('/api/admin/creative/content/portfolio', {
      data: { title, image_url: '/images/x.jpg', consent_confirmed: false, published: false, talent_ids: [randomUUID()] },
    });
    expect(unknown.status()).toBe(400);
    // Creative is for models only
    const dj = await createTalent();
    const notModel = await admin.post('/api/admin/creative/content/portfolio', {
      data: { title, image_url: '/images/x.jpg', consent_confirmed: false, published: false, talent_ids: [dj.id] },
    });
    expect(notModel.status()).toBe(400);
    expect((await notModel.json()).code).toBe('NOT_A_MODEL');

    const publish = await admin.put(`/api/admin/creative/content/portfolio/${productionId}`, {
      data: { title, brand: 'E2E Brand', image_url: '/images/e2e-production.jpg', consent_confirmed: true, published: true, talent_ids: [a.id, b.id] },
    });
    expect(publish.ok(), await publish.text()).toBeTruthy();
    // On both models' pages, after their own photos, marked as Creative work
    for (const id of [a.id, b.id]) {
      const item = (await portfolioOf(id)).find((p) => p.id === productionId);
      expect(item).toMatchObject({ title, client: 'E2E Brand', creative: true, url: '/images/e2e-production.jpg' });
    }
    expect(await titles(a.id)).toEqual([own, title]);
    // On Creative, linking to the models
    const creativePage = await html(anon, '/creative/portfolio');
    expect(creativePage).toContain(title);
    expect(creativePage).toContain(`href="/talents/${a.id}"`);
    expect(creativePage).toContain(`href="/talents/${b.id}"`);

    // A's editor renames it: B sees the same item. Leaving it out unlinks A only
    const editorList = await portfolioOf(a.id);
    const renamed = `${title} (renamed)`;
    expect((await admin.put(`/api/talents/${a.id}`, {
      data: { portfolio: editorList.map((p) => (p.id === productionId ? { ...p, title: renamed } : p)) },
    })).ok()).toBeTruthy();
    expect(await titles(b.id)).toContain(renamed);
    expect((await admin.put(`/api/talents/${a.id}`, { data: { portfolio: editorList.filter((p) => p.id !== productionId) } })).ok()).toBeTruthy();
    expect(await titles(a.id)).toEqual([own]);
    expect(await titles(b.id)).toContain(renamed);

    // A talent's own photo goes on Creative without uploading it again: shared, hidden until consent
    const content = (await (await admin.get('/api/admin/creative/content')).json()).data;
    expect(content.talentPhotos.some((p: { id: string }) => p.id === ownItem.id)).toBeTruthy();
    expect((await admin.post('/api/admin/creative/portfolio/from-talent', { data: { item_id: ownItem.id } })).status()).toBe(201);
    expect((await admin.post('/api/admin/creative/portfolio/from-talent', { data: { item_id: ownItem.id } })).status()).toBe(404);
    const listed = (await (await admin.get('/api/admin/creative/content')).json()).data.portfolio.find((p: { id: string }) => p.id === ownItem.id);
    expect(listed).toMatchObject({ source: 'talent', published: false, talents: [{ id: a.id, name: a.name }] });
    expect(await html(anon, '/creative/portfolio')).not.toContain(own);
    // Taking it off Creative leaves it in A's portfolio
    expect((await admin.delete(`/api/admin/creative/content/portfolio/${ownItem.id}`)).ok()).toBeTruthy();
    expect(await titles(a.id)).toEqual([own]);

    // Deleting the Creative production takes it off B's page too
    expect((await admin.delete(`/api/admin/creative/content/portfolio/${productionId}`)).ok()).toBeTruthy();
    expect(await titles(b.id)).not.toContain(renamed);
    expect((await sql`SELECT 1 FROM portfolio_items WHERE id = ${productionId}`).length).toBe(0);
    // Removing A's own photo from their editor deletes it (nothing else uses it)
    expect((await admin.put(`/api/talents/${a.id}`, { data: { portfolio: [] } })).ok()).toBeTruthy();
    expect((await sql`SELECT 1 FROM portfolio_items WHERE id = ${ownItem.id}`).length).toBe(0);
    // Publishing without consent is refused by the database too
    await expect(sql`INSERT INTO portfolio_items (title, url, on_creative, creative_published, consent_confirmed) VALUES ('x', '/x.jpg', true, true, false)`).rejects.toThrow();
    expect((await sql`SELECT 1 FROM audit_log WHERE entity = 'portfolio_item' AND entity_id = ${productionId} AND action = 'creative_portfolio_deleted'`).length).toBe(1);
  });

  test('a visitor registers their availability from a production date', async ({ page }) => {
    const admin = await adminApi();
    const pkg = await publishedPackage(admin, 'vt-social');
    const day = await publishedDay(admin, pkg.id);

    await page.goto('/');
    await expect(page.getByRole('navigation', { name: 'Global' }).getByRole('link', { name: 'Creative', exact: true })).toBeVisible();

    await page.goto('/creative/calendar');
    await expect(page.getByRole('heading', { level: 1, name: 'Production dates' })).toBeVisible();
    const card = page.getByTestId(`public-day-${day.id}`);
    await card.getByRole('link', { name: 'Register interest for this date' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Register your availability' })).toBeVisible();
    await expect(page.getByLabel('Preferred date')).toHaveValue(day.date);
    const email = `${uniq('visitor')}@example.com`;
    await page.getByLabel('Your name').fill('E2E Visitor');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Package').selectOption('vt-social');
    await page.getByRole('button', { name: 'Register my availability' }).click();
    await expect(page.getByTestId('enquiry-sent')).toContainText('doesn’t reserve');
    expect((await sql`SELECT earliest_date::text AS d FROM creative_enquiries WHERE email = ${email}`)[0].d).toBe(day.date);
  });
});

// ---------------------------------------------------------------------------
// Step 3c: customer accounts, online booking and payment (pretend SumUp)
// ---------------------------------------------------------------------------

// Made up for each run (throwaway accounts on the temporary database copy)
const testPassword = () => `E2e-${randomUUID()}`;
const CUSTOMER_PASSWORD = testPassword();

/** A new customer, signed in (registers through the API) */
async function customer(name = 'E2E Customer') {
  // Sign-ups are limited per connection; the tests all come from one
  await sql`DELETE FROM login_attempts WHERE email LIKE 'creative-register:%'`;
  const api = await anonymousApi();
  const email = `${uniq('customer')}@example.com`;
  const res = await api.post('/api/creative/account/register', { data: { name, email, password: CUSTOMER_PASSWORD, brand: 'E2E Brand' } });
  expect(res.status(), await res.text()).toBe(201);
  return { api, email };
}

/** A published package and an open, published day offering it, with its session ids */
async function bookableDay(admin: APIRequestContext, over: Record<string, unknown> = {}, pkgOver: Record<string, unknown> = {}) {
  const slug = uniq('e2e-book');
  const created = await admin.post('/api/admin/creative/packages', { data: { slug, version: version(pkgOver) } });
  expect(created.status(), await created.text()).toBe(201);
  const pkgId = (await created.json()).data.id as string;
  expect((await admin.patch(`/api/admin/creative/packages/${pkgId}`, { data: { status: 'published' } })).ok()).toBeTruthy();
  const day = await publishedDay(admin, pkgId, over);
  const sessions = (await sql`SELECT id FROM creative_time_slots WHERE day_id = ${day.id} AND kind = 'session' ORDER BY starts_at`).map((r) => r.id as string);
  expect(sessions.length).toBeGreaterThan(1);
  return { slug, pkgId, day, sessions };
}

const bookingBody = (slug: string, slotId: string, over: Record<string, unknown> = {}) => ({
  package_slug: slug,
  method: 'in_person',
  slot_id: slotId,
  models: [],
  model_preferences: null,
  details: { brand: 'E2E Brand', outfits: 2 },
  addons: [],
  payment_choice: 'deposit',
  accept_terms: true,
  ...over,
});

async function book(api: APIRequestContext, body: Record<string, unknown>) {
  const res = await api.post('/api/creative/bookings', { data: body });
  expect(res.status(), await res.text()).toBe(201);
  const { reference } = (await res.json()).data as { reference: string };
  return (await (await api.get(`/api/creative/bookings/${reference}`)).json()).data as {
    id: string; reference: string; reservationStatus: string; totalPence: number; depositPence: number; dueNowPence: number;
  };
}

/** Open the payment page, settle it at the pretend SumUp, and send SumUp's webhook */
async function payAtSumUp(api: APIRequestContext, reference: string, result: 'paid' | 'failed' = 'paid') {
  const res = await api.post(`/api/creative/bookings/${reference}/pay`);
  expect(res.ok(), await res.text()).toBeTruthy();
  const checkoutId = (await res.json()).data.url.split('/pay/')[1] as string;
  await settle(checkoutId, result);
  return checkoutId;
}

async function webhook(checkoutId: string) {
  const anon = await anonymousApi();
  const res = await anon.post('/api/webhooks/sumup-online', { data: { event_type: 'CHECKOUT_STATUS_CHANGED', id: checkoutId } });
  expect(res.ok(), await res.text()).toBeTruthy();
}

const getBooking = async (api: APIRequestContext, reference: string) => (await (await api.get(`/api/creative/bookings/${reference}`)).json()).data;

test.describe('Creative online booking', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('is hidden until switched on', async () => {
    const anon = await anonymousApi();
    await setFlag(false, 'creative_booking');
    expect((await anon.get('/api/creative/booking-options')).status()).toBe(404);
    expect((await anon.post('/api/creative/account/register', { data: {} })).status()).toBe(404);
    expect((await anon.get('/creative/book')).status()).toBe(404);
    expect((await anon.get('/creative/account')).status()).toBe(404);
    expect(await html(anon, '/creative')).not.toContain('href="/creative/book"');

    await setFlag(true, 'creative_booking');
    expect((await anon.get('/api/creative/booking-options')).ok()).toBeTruthy();
    expect((await anon.get('/creative/book')).ok()).toBeTruthy();
    expect(await html(anon, '/creative')).toContain('href="/creative/book"');
  });

  test('customers create an account, sign in and out, and repeated wrong passwords are stopped', async () => {
    const { api, email } = await customer();
    expect((await (await api.get('/api/creative/account/me')).json()).data.email).toBe(email);

    const anon = await anonymousApi();
    const again = await anon.post('/api/creative/account/register', { data: { name: 'Again', email: email.toUpperCase(), password: CUSTOMER_PASSWORD } });
    expect(again.status()).toBe(409);
    const weak = await anon.post('/api/creative/account/register', { data: { name: 'Weak', email: `${uniq('weak')}@example.com`, password: 'short' } });
    expect(weak.status()).toBe(400);

    expect((await api.post('/api/creative/account/logout')).ok()).toBeTruthy();
    expect((await (await api.get('/api/creative/account/me')).json()).data).toBeNull();
    // A customer is not a member of the team
    expect((await api.get('/api/admin/creative/bookings')).status()).toBeGreaterThanOrEqual(401);

    for (let i = 0; i < 5; i++) {
      expect((await anon.post('/api/creative/account/login', { data: { email, password: testPassword() } })).status()).toBe(401);
    }
    const throttled = await anon.post('/api/creative/account/login', { data: { email, password: CUSTOMER_PASSWORD } });
    expect(throttled.status()).toBe(429);
    await sql`DELETE FROM login_attempts WHERE email = ${`creative:${email}`}`;
    expect((await anon.post('/api/creative/account/login', { data: { email, password: CUSTOMER_PASSWORD } })).ok()).toBeTruthy();
  });

  test('a customer books a session and pays a deposit; the session is theirs and the day stays unconfirmed', async () => {
    const admin = await adminApi();
    const { slug, day, sessions } = await bookableDay(admin);
    const first = await customer('First Customer');
    const second = await customer('Second Customer');

    // The price comes from the server, never the browser
    const booking = await book(first.api, bookingBody(slug, sessions[0], { total_pence: 1 }));
    expect(booking.reference).toMatch(/^VTC-[A-Z0-9]{6}$/);
    expect(booking.reservationStatus).toBe('held');
    expect(booking.totalPence).toBe(39900);
    expect(booking.dueNowPence).toBe(19950);

    // While it's held nobody else can take that session
    const taken = await second.api.post('/api/creative/bookings', { data: bookingBody(slug, sessions[0]) });
    expect(taken.status()).toBe(409);
    expect(await taken.text()).toContain('someone has just taken');
    const options = (await (await second.api.get('/api/creative/booking-options')).json()).data;
    const listed = options.days.find((d: any) => d.id === day.id);
    expect(listed.sessions.find((s: any) => s.id === sessions[0]).free).toBe(false);
    expect(listed.sessions.find((s: any) => s.id === sessions[1]).free).toBe(true);
    // Supplier costs never reach the public
    expect(JSON.stringify(options)).not.toMatch(/cost_pence|costPence|supplier/i);

    // Returning from SumUp alone proves nothing; the payment is read back from SumUp
    const checkoutId = await payAtSumUp(first.api, booking.reference);
    expect((await getBooking(first.api, booking.reference)).paidPence).toBe(0);
    await webhook(checkoutId);
    const paid = await getBooking(first.api, booking.reference);
    expect(paid.reservationStatus).toBe('reserved');
    expect(paid.paymentStatus).toBe('deposit_paid');
    expect(paid.paidPence).toBe(19950);
    expect(paid.balancePence).toBe(19950);

    // The same webhook again counts nothing twice
    await webhook(checkoutId);
    expect((await getBooking(first.api, booking.reference)).paidPence).toBe(19950);
    expect((await sql`SELECT count(*)::int AS n FROM creative_payments WHERE checkout_id = ${checkoutId} AND counted`)[0].n).toBe(1);

    // Payment never confirms the production day
    expect((await detail(admin, day.id)).day.status).toBe('open');
    const page = await html(first.api, `/creative/bookings/${booking.reference}`);
    expect(page).toContain('Deposit received');
    expect(page).toContain('Awaiting confirmation');

    // The team sees it in Bookings
    const list = (await (await admin.get('/api/admin/creative/bookings')).json()).data;
    expect(list.find((b: any) => b.reference === booking.reference).paidPence).toBe(19950);

    // Customers only ever see their own bookings
    expect((await second.api.get(`/api/creative/bookings/${booking.reference}`)).status()).toBe(404);
    expect((await second.api.post(`/api/creative/bookings/${booking.reference}/pay`)).status()).toBe(404);
    expect((await (await anonymousApi()).get(`/api/creative/bookings/${booking.reference}`)).status()).toBe(401);
    expect(await html(second.api, '/creative/account')).not.toContain(booking.reference);
    expect(await html(first.api, '/creative/account')).toContain(booking.reference);

    // The day's sessions can't be replanned under a booking
    const replan = await admin.put(`/api/admin/creative/days/${day.id}/slots`, { data: { session_minutes: 60, breaks: [] } });
    expect(replan.status()).toBe(409);
    expect(await replan.text()).toContain('booked');
  });

  test('paying in full, and a declined payment leaves the session held', async () => {
    const admin = await adminApi();
    const { slug, sessions } = await bookableDay(admin);
    const { api } = await customer();
    const booking = await book(api, bookingBody(slug, sessions[1], { payment_choice: 'full' }));
    expect(booking.dueNowPence).toBe(39900);

    const declined = await payAtSumUp(api, booking.reference, 'failed');
    await webhook(declined);
    const after = await getBooking(api, booking.reference);
    expect(after.reservationStatus).toBe('held');
    expect(after.paidPence).toBe(0);

    await webhook(await payAtSumUp(api, booking.reference));
    const paid = await getBooking(api, booking.reference);
    expect(paid.paymentStatus).toBe('paid');
    expect(paid.balancePence).toBe(0);
  });

  test('chosen models are held with the session and kept once it is paid', async () => {
    const admin = await adminApi();
    const model = await creativeModel(admin);
    const { slug, day, sessions } = await bookableDay(admin, { casting_policy: 'customer_choice' });
    expect((await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
    const { api } = await customer();

    const none = await api.post('/api/creative/bookings', { data: bookingBody(slug, sessions[0]) });
    expect(none.status()).toBe(400);
    const booking = await book(api, bookingBody(slug, sessions[0], { models: [model.id] }));
    const entry = async () =>
      (await sql`SELECT e.status, e.category FROM creative_booking_models m JOIN talent_schedule_entries e ON e.id = m.schedule_entry_id WHERE m.booking_id = ${booking.id}`)[0];
    expect(await entry()).toMatchObject({ status: 'hold', category: 'creative_session' });

    await webhook(await payAtSumUp(api, booking.reference));
    expect((await entry()).status).toBe('provisional');
  });

  test('a payment after the hold ran out and someone else took the session needs the team', async () => {
    const admin = await adminApi();
    const { slug, sessions } = await bookableDay(admin);
    const late = await customer('Late Payer');
    const other = await customer('Other Customer');

    const booking = await book(late.api, bookingBody(slug, sessions[0]));
    const res = await late.api.post(`/api/creative/bookings/${booking.reference}/pay`);
    const checkoutId = (await res.json()).data.url.split('/pay/')[1];
    // The 15 minutes pass before the customer pays
    await sql`UPDATE creative_bookings SET hold_expires_at = now() - interval '1 minute' WHERE id = ${booking.id}`;
    const taker = await book(other.api, bookingBody(slug, sessions[0]));
    expect(taker.reservationStatus).toBe('held');

    await settle(checkoutId, 'paid');
    await webhook(checkoutId);
    const after = await getBooking(late.api, booking.reference);
    expect(after.reservationStatus).toBe('needs_resolution');
    expect(after.paidPence).toBe(19950);
    expect(await html(late.api, `/creative/bookings/${booking.reference}`)).toContain('full refund');
    // The other customer keeps the session
    expect((await getBooking(other.api, taker.reference)).reservationStatus).toBe('held');
    const needs = (await (await admin.get('/api/admin/creative/bookings?status=needs_resolution')).json()).data;
    expect(needs.map((b: any) => b.reference)).toContain(booking.reference);
  });

  test('a hold that ran out can be held again while the session is free, a few times at most', async () => {
    const admin = await adminApi();
    const { slug, sessions } = await bookableDay(admin);
    const { api } = await customer();
    const booking = await book(api, bookingBody(slug, sessions[2] ?? sessions[1]));
    for (let attempt = 2; attempt <= 4; attempt++) {
      await sql`UPDATE creative_bookings SET hold_expires_at = now() - interval '1 minute' WHERE id = ${booking.id}`;
      expect((await api.post(`/api/creative/bookings/${booking.reference}/pay`)).ok()).toBeTruthy();
      const b = await getBooking(api, booking.reference);
      expect(b.holdLive).toBe(true);
    }
    expect((await sql`SELECT hold_count FROM creative_bookings WHERE id = ${booking.id}`)[0].hold_count).toBe(4);
    await sql`UPDATE creative_bookings SET hold_expires_at = now() - interval '1 minute' WHERE id = ${booking.id}`;
    const limit = await api.post(`/api/creative/bookings/${booking.reference}/pay`);
    expect(limit.status()).toBe(409);
  });

  test('a forgotten password is reset with a one-time link from an admin, which signs out other sessions', async () => {
    const admin = await adminApi();
    const { api, email } = await customer();
    const id = (await sql`SELECT id FROM creative_customers WHERE email = ${email}`)[0].id as string;

    const manager = await createTeamUser('manager');
    const managerApi = await teamApi(manager.email, manager.password);
    expect((await managerApi.post(`/api/admin/creative/customers/${id}/reset-link`)).ok()).toBeFalsy();

    const first = await admin.post(`/api/admin/creative/customers/${id}/reset-link`);
    expect(first.status()).toBe(201);
    const firstToken = new URL((await first.json()).data.url).searchParams.get('token')!;
    const created = await admin.post(`/api/admin/creative/customers/${id}/reset-link`);
    const token = new URL((await created.json()).data.url).searchParams.get('token')!;
    // Only a hash is kept, and a new link stops the earlier one
    expect((await sql`SELECT count(*)::int AS n FROM creative_customer_tokens WHERE token_hash = ${token}`)[0].n).toBe(0);
    await sql`DELETE FROM login_attempts WHERE email LIKE 'creative-reset:%'`;
    const anon = await anonymousApi();
    expect((await anon.get(`/api/creative/account/reset?token=${firstToken}`)).status()).toBe(400);
    expect((await anon.get(`/api/creative/account/reset?token=${token}`)).ok()).toBeTruthy();
    expect(await html(anon, `/creative/account/reset?token=${token}`)).toContain('Set a new password');

    const newPassword = testPassword();
    expect((await anon.post('/api/creative/account/reset', { data: { token, password: newPassword } })).ok()).toBeTruthy();
    // Used once only, and the customer's other sessions are signed out
    expect((await anon.post('/api/creative/account/reset', { data: { token, password: testPassword() } })).status()).toBe(400);
    expect((await (await api.get('/api/creative/account/me')).json()).data).toBeNull();
    const fresh = await anonymousApi();
    expect((await fresh.post('/api/creative/account/login', { data: { email, password: CUSTOMER_PASSWORD } })).status()).toBe(401);
    expect((await fresh.post('/api/creative/account/login', { data: { email, password: newPassword } })).ok()).toBeTruthy();

    // A link older than 24 hours no longer works
    const old = await admin.post(`/api/admin/creative/customers/${id}/reset-link`);
    const oldToken = new URL((await old.json()).data.url).searchParams.get('token')!;
    await sql`UPDATE creative_customer_tokens SET expires_at = now() - interval '1 minute' WHERE customer_id = ${id} AND used_at IS NULL`;
    expect((await anon.get(`/api/creative/account/reset?token=${oldToken}`)).status()).toBe(400);
    expect((await sql`SELECT count(*)::int AS n FROM audit_log WHERE entity_id = ${id} AND action LIKE '%reset%'`)[0].n).toBeGreaterThan(0);
    await sql`DELETE FROM login_attempts WHERE email LIKE 'creative-reset:%' OR email = ${`creative:${email}`}`;
  });

  test('a disabled account is signed out and cannot sign in until enabled', async () => {
    const admin = await adminApi();
    const { api, email } = await customer();
    const id = (await sql`SELECT id FROM creative_customers WHERE email = ${email}`)[0].id as string;
    expect((await admin.patch(`/api/admin/creative/customers/${id}`, { data: { status: 'disabled' } })).ok()).toBeTruthy();
    expect((await (await api.get('/api/creative/account/me')).json()).data).toBeNull();
    const anon = await anonymousApi();
    expect((await anon.post('/api/creative/account/login', { data: { email, password: CUSTOMER_PASSWORD } })).status()).toBe(401);
    expect((await admin.patch(`/api/admin/creative/customers/${id}`, { data: { status: 'active' } })).ok()).toBeTruthy();
    expect((await anon.post('/api/creative/account/login', { data: { email, password: CUSTOMER_PASSWORD } })).ok()).toBeTruthy();
    const found = (await (await admin.get(`/api/admin/creative/customers?q=${encodeURIComponent(email)}`)).json()).data;
    expect(found).toHaveLength(1);
    expect(JSON.stringify(found)).not.toContain('password');
    await sql`DELETE FROM login_attempts WHERE email = ${`creative:${email}`}`;
  });
});

// ---------------------------------------------------------------------------
// Step 3d: production control (confirm, postpone and offer, cancel, refunds)
// ---------------------------------------------------------------------------

/** A booking paid at the pretend SumUp (deposit unless said otherwise) */
async function paidBooking(api: APIRequestContext, slug: string, slotId: string, over: Record<string, unknown> = {}) {
  const booking = await book(api, bookingBody(slug, slotId, over));
  await webhook(await payAtSumUp(api, booking.reference));
  const paid = await getBooking(api, booking.reference);
  expect(paid.reservationStatus).toBe('reserved');
  return paid as { id: string; reference: string; paidPence: number; totalPence: number; sessionStartsAt: string };
}

const londonDay = (msFromNow: number) => new Date(Date.now() + msFromNow).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const adminBooking = async (admin: APIRequestContext, id: string) => (await (await admin.get(`/api/admin/creative/bookings/${id}`)).json()).data;
const notificationsFor = async (userId: string, prefix: string) =>
  (await sql`SELECT count(*)::int AS n FROM notifications WHERE user_id = ${userId} AND dedupe_key LIKE ${`${prefix}%`}`)[0].n as number;

test.describe('Creative production control', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('two customers trying for the same session at once: exactly one gets it (Spec A 6)', async () => {
    const admin = await adminApi();
    const { slug, sessions } = await bookableDay(admin);
    const [a, b] = await Promise.all([customer(), customer()]);
    const results = await Promise.all([a, b].map((c) => c.api.post('/api/creative/bookings', { data: bookingBody(slug, sessions[0]) })));
    expect(results.map((r) => r.status()).sort()).toEqual([201, 409]);
  });

  test('remote production, and models who are no longer on the day can’t be chosen (Spec A 2, 5, 20)', async () => {
    const admin = await adminApi();
    const model = await creativeModel(admin);
    const { slug, day, sessions } = await bookableDay(admin, { casting_policy: 'customer_choice', garment_deadline: `${day0()}` });
    const added = await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } });
    const { api } = await customer();
    const stranger = await createTalent();
    const wrong = await api.post('/api/creative/bookings', { data: bookingBody(slug, sessions[0], { models: [stranger.id] }) });
    expect(wrong.status()).toBe(409);

    // The team takes the model off the day: they disappear from the options and can't be booked
    expect((await admin.delete(`/api/admin/creative/days/${day.id}/roster/${(await added.json()).data.id}`)).ok()).toBeTruthy();
    const options = (await (await api.get('/api/creative/booking-options')).json()).data;
    expect(options.days.find((d: any) => d.id === day.id).models.map((m: any) => m.id)).not.toContain(model.id);
    expect((await api.post('/api/creative/bookings', { data: bookingBody(slug, sessions[0], { models: [model.id] }) })).status()).toBe(409);

    // Remote: the customer sends products; the page says by when
    await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } });
    const remote = await book(api, bookingBody(slug, sessions[1], { method: 'remote', models: [model.id] }));
    expect((await getBooking(api, remote.reference)).method).toBe('remote');
    expect(await html(api, `/creative/bookings/${remote.reference}`)).toContain('Send products by');
  });

  test('minimums: a reservation before the minimum, then reaching it; confirming reaches the bookings (Spec A 11, 12, 13)', async () => {
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const model = await creativeModel(admin);
    const { slug, day, sessions } = await bookableDay(admin, { casting_policy: 'customer_choice', min_bookings: 2 });
    expect((await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
    const first = await customer();
    const second = await customer();

    const one = await paidBooking(first.api, slug, sessions[0], { models: [model.id] });
    let d = await detail(admin, day.id);
    expect(d.bookingSummary.reserved).toBe(1);
    expect(d.confirmation.missing.join()).toContain('1 more paid booking');
    expect(d.day.status).toBe('open');
    expect(await notificationsFor(watcher.id, `creative_day_minimum:${day.id}`)).toBe(0);
    expect(await html(first.api, `/creative/bookings/${one.reference}`)).toContain('Awaiting confirmation');

    await paidBooking(second.api, slug, sessions[1], { models: [model.id] });
    d = await detail(admin, day.id);
    expect(d.confirmation.missing.join()).not.toContain('paid booking');
    expect(d.costing.netRevenuePence).toBeGreaterThan(0);
    if (d.confirmation.met) expect(await notificationsFor(watcher.id, `creative_day_minimum:${day.id}`)).toBe(1);
    // Still never confirmed by payments alone
    expect(d.day.status).toBe('open');

    const confirm = await admin.patch(`/api/admin/creative/days/${day.id}`, { data: { status: 'confirmed', override_reason: 'E2E: checked suppliers' } });
    expect(confirm.ok(), await confirm.text()).toBeTruthy();
    const entries = await sql`
      SELECT e.status FROM creative_booking_models m JOIN talent_schedule_entries e ON e.id = m.schedule_entry_id
      JOIN creative_bookings b ON b.id = m.booking_id WHERE b.day_id = ${day.id}
    `;
    expect(entries.map((e) => e.status)).toEqual(['confirmed', 'confirmed']);
    const page = await html(first.api, `/creative/bookings/${one.reference}`);
    expect(page).toContain('VersaTalent has confirmed this production');
    const ics = await (await first.api.get(`/api/creative/bookings/${one.reference}/calendar`)).text();
    expect(ics).toContain('STATUS:CONFIRMED');
  });

  test('a day short of its minimum at the booking deadline is flagged to the team once (Spec A 14)', async () => {
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { day } = await bookableDay(admin, { min_bookings: 3 });
    await sql`UPDATE creative_production_days SET booking_deadline = now() - interval '1 minute' WHERE id = ${day.id}`;
    await runCreativeChecks();
    await runCreativeChecks();
    expect(await notificationsFor(watcher.id, `creative_day_short:${day.id}`)).toBe(1);
  });

  test('postponing: customers are offered another session, accept or decline, and offers lapse (Spec A 15, 16)', async () => {
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { slug, pkgId, day, sessions } = await bookableDay(admin, { when: { date: testDate(), start: '09:00', end: '17:00' } });
    expect(sessions.length).toBeGreaterThanOrEqual(4);
    // A later day offering the same package
    const laterDay = await publishedDay(admin, pkgId);
    const later = {
      day: laterDay,
      sessions: (await sql`SELECT id FROM creative_time_slots WHERE day_id = ${laterDay.id} AND kind = 'session' ORDER BY starts_at`).map((r) => r.id as string),
    };
    const [accepter, decliner, slow, paying] = await Promise.all([customer('Accepter'), customer('Decliner'), customer('Slow'), customer('Paying')]);
    const a = await paidBooking(accepter.api, slug, sessions[0]);
    const b = await paidBooking(decliner.api, slug, sessions[1], { payment_choice: 'full' });
    const c = await paidBooking(slow.api, slug, sessions[2]);
    const unpaid = await book(paying.api, bookingBody(slug, sessions[3]));

    // A booked day can't be moved: postpone it instead
    const moved = await admin.put(`/api/admin/creative/days/${day.id}`, { data: dayBody(testDate(), { package_ids: day.packageIds }) });
    expect(moved.status()).toBe(409);

    expect((await admin.patch(`/api/admin/creative/days/${day.id}`, { data: { status: 'postponed' } })).ok()).toBeTruthy();
    expect((await getBooking(accepter.api, a.reference)).reservationStatus).toBe('postponed');
    expect(['expired', 'cancelled']).toContain((await getBooking(paying.api, unpaid.reference)).reservationStatus);
    expect(await html(accepter.api, `/creative/bookings/${a.reference}`)).toContain('We’ll offer you another session');

    const candidates = (await (await admin.get(`/api/admin/creative/bookings/${a.id}/offers`)).json()).data;
    expect(candidates.map((x: any) => x.slotId)).toContain(later.sessions[0]);
    const replyBy = { reply_by_date: londonDay(3 * 86_400_000), reply_by_time: '18:00' };

    // The reply-by date can't be after the session
    const late = await admin.post(`/api/admin/creative/bookings/${a.id}/offers`, { data: { slot_id: later.sessions[0], reply_by_date: later.day.date, reply_by_time: '23:00' } });
    expect(late.status()).toBe(400);
    const offered = await admin.post(`/api/admin/creative/bookings/${a.id}/offers`, { data: { slot_id: later.sessions[0], ...replyBy, note: 'Same team, later date' } });
    expect(offered.status(), await offered.text()).toBe(201);

    // While it's offered, nobody else can book that session
    const other = await customer();
    expect((await other.api.post('/api/creative/bookings', { data: bookingBody(slug, later.sessions[0]) })).status()).toBe(409);
    const opts = (await (await other.api.get('/api/creative/booking-options')).json()).data;
    expect(opts.days.find((x: any) => x.id === later.day.id).sessions.find((s: any) => s.id === later.sessions[0]).free).toBe(false);

    // Another customer can't answer it; the customer accepts and the booking moves with its payment
    expect((await decliner.api.post(`/api/creative/bookings/${a.reference}/offer`, { data: { accept: true } })).ok()).toBeFalsy();
    const seen = await getBooking(accepter.api, a.reference);
    expect(seen.offer.note).toBe('Same team, later date');
    expect((await accepter.api.post(`/api/creative/bookings/${a.reference}/offer`, { data: { accept: true } })).ok()).toBeTruthy();
    const moved1 = await getBooking(accepter.api, a.reference);
    expect(moved1.reservationStatus).toBe('reserved');
    expect(moved1.dayId).toBe(later.day.id);
    expect(moved1.paidPence).toBe(a.paidPence);
    expect(await notificationsFor(watcher.id, 'creative_offer:')).toBeGreaterThan(0);

    // Declining cancels the booking with everything paid due back
    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/offers`, { data: { slot_id: later.sessions[1], ...replyBy } })).status()).toBe(201);
    expect((await decliner.api.post(`/api/creative/bookings/${b.reference}/offer`, { data: { accept: false } })).ok()).toBeTruthy();
    const declined = await adminBooking(admin, b.id);
    expect(declined.reservationStatus).toBe('cancelled');
    expect(declined.refundDuePence).toBe(b.paidPence);
    const due = (await (await admin.get('/api/admin/creative/bookings?status=refund_due')).json()).data;
    expect(due.map((x: any) => x.reference)).toContain(b.reference);

    // An offer can be extended, and lapses when its date passes: the session is free again
    const third = await admin.post(`/api/admin/creative/bookings/${c.id}/offers`, { data: { slot_id: later.sessions[1], ...replyBy } });
    const offerId = (await third.json()).data.id;
    expect((await admin.patch(`/api/admin/creative/offers/${offerId}`, { data: { reply_by_date: londonDay(4 * 86_400_000), reply_by_time: '12:00' } })).ok()).toBeTruthy();
    await sql`UPDATE creative_booking_offers SET reply_by = now() - interval '1 minute' WHERE id = ${offerId}`;
    expect((await slow.api.post(`/api/creative/bookings/${c.reference}/offer`, { data: { accept: true } })).status()).toBe(409);
    await runCreativeChecks();
    expect((await sql`SELECT status FROM creative_booking_offers WHERE id = ${offerId}`)[0].status).toBe('lapsed');
    expect((await getBooking(slow.api, c.reference)).reservationStatus).toBe('postponed');
    expect(await notificationsFor(watcher.id, `creative_offer:${offerId}:lapsed`)).toBe(1);
    const freeAgain = (await (await other.api.get('/api/creative/booking-options')).json()).data;
    expect(freeAgain.days.find((x: any) => x.id === later.day.id).sessions.find((s: any) => s.id === later.sessions[1]).free).toBe(true);

    // Withdrawing frees the session straight away
    const fourth = await admin.post(`/api/admin/creative/bookings/${c.id}/offers`, { data: { slot_id: later.sessions[1], ...replyBy } });
    expect((await admin.delete(`/api/admin/creative/offers/${(await fourth.json()).data.id}`)).ok()).toBeTruthy();
    expect((await getBooking(slow.api, c.reference)).offer).toBeNull();
  });

  test('refunds are recorded, never more than was paid and never twice (Spec A 17)', async () => {
    const admin = await adminApi();
    const { slug, sessions } = await bookableDay(admin);
    const { api } = await customer();
    const b = await paidBooking(api, slug, sessions[0], { payment_choice: 'full' });

    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/cancel`, { data: { reason: 'Customer asked to cancel' } })).ok()).toBeTruthy();
    // The session is free for someone else
    const other = await customer();
    await book(other.api, bookingBody(slug, sessions[0]));

    const ref = uniq('SUMUP-R');
    const tooMuch = await admin.post(`/api/admin/creative/bookings/${b.id}/refunds`, { data: { amount_pence: b.paidPence + 1, reference: ref, reason: 'Cancelled' } });
    expect(tooMuch.status()).toBe(400);
    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/refunds`, { data: { amount_pence: 10000, reference: ref, reason: 'Part refund' } })).status()).toBe(201);
    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/refunds`, { data: { amount_pence: 100, reference: ref, reason: 'Again' } })).status()).toBe(409);
    let seen = await getBooking(api, b.reference);
    expect(seen.paymentStatus).toBe('partially_refunded');
    expect(await html(api, `/creative/bookings/${b.reference}`)).toContain('to be refunded');
    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/refunds`, { data: { amount_pence: b.paidPence - 10000, reference: uniq('SUMUP-R'), reason: 'Rest' } })).status()).toBe(201);
    seen = await getBooking(api, b.reference);
    expect(seen.paymentStatus).toBe('refunded');
    expect(seen.refundedPence).toBe(b.paidPence);
    expect((await adminBooking(admin, b.id)).refundDuePence).toBe(0);
    const receipt = await html(api, `/creative/bookings/${b.reference}/receipt`);
    expect(receipt).toContain('Refund');
    expect(receipt).toContain('not VAT registered');
  });

  test('cancelling a day cancels its bookings, frees the models and shows refunds due', async () => {
    const admin = await adminApi();
    const model = await creativeModel(admin);
    const { slug, day, sessions } = await bookableDay(admin, { casting_policy: 'customer_choice' });
    await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } });
    const { api } = await customer();
    const b = await paidBooking(api, slug, sessions[0], { models: [model.id] });
    expect((await admin.patch(`/api/admin/creative/days/${day.id}`, { data: { status: 'cancelled', published: false } })).ok()).toBeTruthy();
    const after = await adminBooking(admin, b.id);
    expect(after.reservationStatus).toBe('cancelled');
    expect(after.refundDuePence).toBe(b.paidPence);
    const entries = await sql`SELECT e.status FROM talent_schedule_entries e WHERE e.source_type = 'creative_session' AND e.source_id LIKE ${`${b.id}:%`}`;
    expect(entries.every((e) => ['cancelled', 'released'].includes(e.status))).toBeTruthy();
    expect(await html(api, `/creative/bookings/${b.reference}`)).toContain('VersaTalent cancelled the production day');
  });

  test('the balance is paid online or recorded by staff; receipts and calendar files stay private (Spec A 30, 31)', async () => {
    const admin = await adminApi();
    const { slug, sessions } = await bookableDay(admin);
    const owner = await customer();
    const stranger = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0]);
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('Pay the balance');

    await webhook(await payAtSumUp(owner.api, b.reference));
    const full = await getBooking(owner.api, b.reference);
    expect(full.paymentStatus).toBe('paid');
    expect(full.balancePence).toBe(0);
    expect((await owner.api.post(`/api/creative/bookings/${b.reference}/pay`)).status()).toBe(409);
    const receipt = await html(owner.api, `/creative/bookings/${b.reference}/receipt`);
    expect(receipt).toContain('Reservation deposit');
    expect(receipt).toContain('Balance');
    expect((await owner.api.get(`/api/creative/bookings/${b.reference}/calendar`)).headers()['content-type']).toContain('text/calendar');

    // Nobody else sees the receipt or calendar file, or can act as staff
    expect((await stranger.api.get(`/creative/bookings/${b.reference}/receipt`)).status()).toBe(404);
    expect((await stranger.api.get(`/api/creative/bookings/${b.reference}/calendar`)).status()).toBe(404);
    expect((await (await anonymousApi()).get(`/api/creative/bookings/${b.reference}/calendar`)).status()).toBe(401);
    expect((await stranger.api.post(`/api/admin/creative/bookings/${b.id}/refunds`, { data: { amount_pence: 100, reference: 'X-1', reason: 'nope' } })).status()).toBeGreaterThanOrEqual(401);
    const manager = await createTeamUser('manager');
    const managerApi = await teamApi(manager.email, manager.password);
    expect((await managerApi.post(`/api/admin/creative/bookings/${b.id}/cancel`, { data: { reason: 'nope' } })).ok()).toBeFalsy();
    expect((await adminBooking(admin, b.id)).reservationStatus).toBe('reserved');

    // Staff record money received another way, never more than the total
    const c = await paidBooking(stranger.api, slug, sessions[1]);
    expect((await admin.post(`/api/admin/creative/bookings/${c.id}/payments`, { data: { amount_pence: c.totalPence, reference: uniq('BACS') } })).status()).toBe(400);
    expect((await admin.post(`/api/admin/creative/bookings/${c.id}/payments`, { data: { amount_pence: c.totalPence - c.paidPence, reference: uniq('BACS') } })).status()).toBe(201);
    expect((await getBooking(stranger.api, c.reference)).paymentStatus).toBe('paid');
  });

  test('bookings keep their price after the package changes or is archived (Spec A 18, 19, 33)', async () => {
    const admin = await adminApi();
    const { slug, pkgId, sessions } = await bookableDay(admin);
    const { api } = await customer();
    const b = await paidBooking(api, slug, sessions[0]);
    expect((await admin.put(`/api/admin/creative/packages/${pkgId}`, { data: version({ price_pence: 59900 }) })).ok()).toBeTruthy();
    expect((await admin.patch(`/api/admin/creative/packages/${pkgId}`, { data: { status: 'archived' } })).ok()).toBeTruthy();
    const after = await getBooking(api, b.reference);
    expect(after.totalPence).toBe(39900);
    expect(await html(api, `/creative/bookings/${b.reference}/receipt`)).toContain('£399');
    expect((await adminBooking(admin, b.id)).totalPence).toBe(39900);
  });

  test('a session on the night the clocks go back keeps the right times (Spec A 32)', async () => {
    const admin = await adminApi();
    // Last Sunday of October 2031: the clocks go back at 02:00 BST
    const d = new Date(Date.UTC(2031, 9, 31));
    while (d.getUTCDay() !== 0) d.setUTCDate(d.getUTCDate() - 1);
    const date = d.toISOString().slice(0, 10);
    const { slug, sessions } = await bookableDay(admin, { when: { date, start: '00:30', end: '04:30' } });
    const first = (await sql`SELECT starts_at, ends_at FROM creative_time_slots WHERE id = ${sessions[0]}`)[0];
    const { api } = await customer();
    const b = await paidBooking(api, slug, sessions[0]);
    expect(new Date(b.sessionStartsAt).getTime()).toBe(new Date(first.starts_at).getTime());
    // The day starts 00:30 BST; after 30 minutes' setup the first session is 01:00 BST (00:00 UTC)
    expect(new Date(b.sessionStartsAt).toISOString()).toBe(new Date(`${date}T01:00:00+01:00`).toISOString());
    // Every session lasts 45 real minutes, including those after the clocks go back at 02:00 BST
    const slots = await sql`SELECT starts_at, ends_at FROM creative_time_slots WHERE id = ANY(${sessions}::uuid[]) ORDER BY starts_at`;
    for (const sl of slots) expect(new Date(sl.ends_at).getTime() - new Date(sl.starts_at).getTime()).toBe(45 * 60_000);
    expect(new Date(slots[1].starts_at).getTime() - new Date(slots[0].starts_at).getTime()).toBe(60 * 60_000);
    const ics = await (await api.get(`/api/creative/bookings/${b.reference}/calendar`)).text();
    expect(ics).toContain(`DTSTART:${new Date(first.starts_at).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`);
  });
});

function day0() {
  return `${testDate()}T12:00:00Z`;
}

// ---------------------------------------------------------------------------
// Step 4a: creative briefs and reference files
// ---------------------------------------------------------------------------

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const briefOf = async (api: APIRequestContext, ref: string) => (await (await api.get(`/api/creative/bookings/${ref}/brief`)).json()).data;
const adminBrief = async (admin: APIRequestContext, id: string) => (await (await admin.get(`/api/admin/creative/bookings/${id}/brief`)).json()).data;
const upload = (api: APIRequestContext, url: string, name: string, buffer: Buffer, mimeType = 'image/png') =>
  api.post(url, { multipart: { file: { name, mimeType, buffer }, caption: 'E2E reference' } });

test.describe('Creative briefs', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('a brief starts from the booking, is sent, sent back, approved, and later changes keep the approved version (Spec A 22)', async () => {
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { slug, day, sessions } = await bookableDay(admin);
    const owner = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0], { details: { brand: 'E2E Brand', outfits: 2, objectives: 'Spring launch', usage: 'Website' } });
    const url = `/api/creative/bookings/${b.reference}/brief`;

    let brief = await briefOf(owner.api, b.reference);
    expect(brief.status).toBe('missing');
    expect(brief.open).toBe(true);
    expect(brief.content.objectives).toBe('Spring launch');
    expect(brief.content.usage).toBe('Website');
    // Due 7 days before the day, same UK time
    const start = (await sql`SELECT starts_at FROM creative_production_days WHERE id = ${day.id}`)[0].starts_at;
    expect(londonClock(brief.dueAt)).toBe(ukDaysBefore(start, 7));
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('Fill in your brief');

    // Objectives and a shot list are needed to send it
    expect((await owner.api.post(`${url}/submit`, { data: { content: brief.content } })).status()).toBe(400);
    const content = { ...brief.content, shot_list: 'Full length\nDetail', style: 'Bright and clean' };
    expect((await owner.api.put(url, { data: { content } })).ok()).toBeTruthy();
    expect((await briefOf(owner.api, b.reference)).status).toBe('draft');
    expect((await owner.api.post(`${url}/submit`, { data: { content } })).ok()).toBeTruthy();
    expect(await notificationsFor(watcher.id, `creative_brief:${b.id}:1`)).toBe(1);
    const review = (await (await admin.get('/api/admin/creative/bookings?status=brief_review')).json()).data;
    expect(review.map((x: any) => x.reference)).toContain(b.reference);
    // Sending it again unchanged does nothing
    expect((await owner.api.post(`${url}/submit`, { data: { content } })).status()).toBe(409);

    // Sent back with a comment (a comment is required), then approved
    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/brief/decision`, { data: { approve: false } })).status()).toBe(400);
    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/brief/decision`, { data: { approve: false, comment: 'Add flat lays please' } })).ok()).toBeTruthy();
    brief = await briefOf(owner.api, b.reference);
    expect(brief.status).toBe('changes_requested');
    expect(brief.staffComment).toBe('Add flat lays please');
    expect(brief.versions[0].decidedBy).toBeNull();
    const v2 = { ...content, shot_list: 'Full length\nDetail\nFlat lay' };
    expect((await owner.api.post(`${url}/submit`, { data: { content: v2 } })).ok()).toBeTruthy();
    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/brief/decision`, { data: { approve: true } })).ok()).toBeTruthy();
    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/brief/decision`, { data: { approve: true } })).status()).toBe(409);
    brief = await briefOf(owner.api, b.reference);
    expect(brief.status).toBe('approved');
    expect(brief.versions.map((v: any) => v.decision)).toEqual(['approved', 'changes_requested']);
    expect((await adminBrief(admin, b.id)).versions[0].decidedBy).toBeTruthy();
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('The team will plan your session from it');
    expect((await detail(admin, day.id)).briefSummary.approved).toBe(1);

    // A change after approval is a draft; the approved version stays
    expect((await owner.api.put(url, { data: { content: { ...v2, style: 'Moody' } } })).ok()).toBeTruthy();
    brief = await briefOf(owner.api, b.reference);
    expect(brief.status).toBe('draft');
    expect(brief.approved.version).toBe(2);
    expect(brief.changedSinceApproved).toEqual(['style']);

    // Nobody else sees it
    const stranger = await customer();
    expect((await stranger.api.get(url)).status()).toBe(404);
    expect((await stranger.api.put(url, { data: { content } })).status()).toBe(404);
    expect((await (await anonymousApi()).get(url)).status()).toBe(401);
  });

  test('briefs lock at their deadline; change requests, reopening and the missing-brief alert (Spec A 23)', async () => {
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { slug, day, sessions } = await bookableDay(admin);
    const owner = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0]);
    const url = `/api/creative/bookings/${b.reference}/brief`;
    const content = { ...(await briefOf(owner.api, b.reference)).content, objectives: 'Launch', shot_list: 'Detail' };

    // Not sent 2 days before the deadline: the team hears once
    await sql`UPDATE creative_production_days SET brief_deadline = now() + interval '2 days' WHERE id = ${day.id}`;
    await runCreativeChecks();
    await runCreativeChecks();
    expect(await notificationsFor(watcher.id, `creative_brief_missing:${b.id}`)).toBe(1);
    const missing = (await (await admin.get(`/api/admin/creative/bookings?status=brief_missing&day=${day.id}`)).json()).data;
    expect(missing.map((x: any) => x.reference)).toEqual([b.reference]);

    // Past the deadline: locked, but a change can be requested
    await sql`UPDATE creative_production_days SET brief_deadline = now() - interval '1 minute' WHERE id = ${day.id}`;
    expect((await owner.api.put(url, { data: { content } })).status()).toBe(409);
    expect((await owner.api.post(`${url}/submit`, { data: { content } })).status()).toBe(409);
    expect(await html(owner.api, `/creative/bookings/${b.reference}/brief`)).toContain('Need to change something?');
    expect((await owner.api.post(`${url}/change-request`, { data: { message: 'Can we add a jacket?' } })).ok()).toBeTruthy();
    expect((await adminBrief(admin, b.id)).changeRequest).toBe('Can we add a jacket?');
    expect(await notificationsFor(watcher.id, `creative_brief_change:${b.id}:`)).toBe(1);

    // Staff reopen it (never into the past), the customer sends it, staff lock it again
    const unlock = `/api/admin/creative/bookings/${b.id}/brief/unlock`;
    expect((await admin.post(unlock, { data: { until_date: '2020-01-01', until_time: '12:00' } })).status()).toBe(409);
    expect((await admin.post(unlock, { data: { until_date: londonDay(2 * 86_400_000), until_time: '18:00' } })).ok()).toBeTruthy();
    let brief = await briefOf(owner.api, b.reference);
    expect(brief.open).toBe(true);
    expect(brief.changeRequest).toBeNull();
    expect((await owner.api.post(`${url}/submit`, { data: { content } })).ok()).toBeTruthy();
    expect((await admin.post(unlock, { data: { lock: true } })).ok()).toBeTruthy();
    brief = await briefOf(owner.api, b.reference);
    expect(brief.open).toBe(false);
    expect(brief.status).toBe('submitted');
  });

  test('reference files are checked by content, limited, private, and closed with the booking (Spec A 24, 34)', async () => {
    const admin = await adminApi();
    const { slug, sessions } = await bookableDay(admin);
    const owner = await customer();
    const stranger = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0]);
    const files = `/api/creative/bookings/${b.reference}/brief/files`;

    expect((await upload(owner.api, files, 'look.png', PNG)).status()).toBe(201);
    // A web page or SVG named .png is refused; so is anything over 5 MB
    expect((await upload(owner.api, files, 'trick.png', Buffer.from('<html><script>alert(1)</script></html>'))).status()).toBe(400);
    expect((await upload(owner.api, files, 'x.svg', Buffer.from('<svg onload="alert(1)"/>'), 'image/svg+xml')).status()).toBe(400);
    expect((await upload(owner.api, files, 'big.png', Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]))).status()).toBe(400);
    // Someone else can't add to it
    expect((await upload(stranger.api, files, 'mine.png', PNG)).status()).toBe(404);

    const brief = await briefOf(owner.api, b.reference);
    expect(brief.files).toHaveLength(1);
    const fileUrl = `/api/creative/brief-files/${brief.files[0].id}`;
    const download = await owner.api.get(fileUrl);
    expect(download.status()).toBe(200);
    expect(download.headers()['content-disposition']).toContain('attachment');
    expect(download.headers()['x-content-type-options']).toBe('nosniff');
    expect(download.headers()['content-type']).toBe('image/png');
    expect((await admin.get(fileUrl)).status()).toBe(200);
    expect((await stranger.api.get(fileUrl)).status()).toBe(404);
    expect((await (await anonymousApi()).get(fileUrl)).status()).toBe(404);

    // Ten at most
    for (let i = 0; i < 9; i++) expect((await upload(owner.api, files, `ref-${i}.png`, PNG)).status()).toBe(201);
    expect((await upload(owner.api, files, 'eleven.png', PNG)).status()).toBe(409);
    expect((await owner.api.delete(`${files}/${brief.files[0].id}`)).ok()).toBeTruthy();
    expect((await briefOf(owner.api, b.reference)).files).toHaveLength(9);

    // A cancelled booking's brief can't be changed
    expect((await admin.post(`/api/admin/creative/bookings/${b.id}/cancel`, { data: { reason: 'E2E cancel' } })).ok()).toBeTruthy();
    expect((await briefOf(owner.api, b.reference)).available).toBe(false);
    expect((await owner.api.put(`/api/creative/bookings/${b.reference}/brief`, { data: { content: {} } })).status()).toBe(409);
    expect((await upload(owner.api, files, 'late.png', PNG)).status()).toBe(409);
  });
});

const londonClock = (t: string | Date) => new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/London' });
/** The UK date and clock time `days` before `t` (deadlines keep the clock time across a clock change) */
const ukDaysBefore = (t: string | Date, days: number) => {
  const [date, time] = londonClock(t).split(', ');
  const [d, m, y] = date.split('/').map(Number);
  const back = new Date(Date.UTC(y, m - 1, d - days));
  return `${back.toLocaleDateString('en-GB', { timeZone: 'UTC' })}, ${time}`;
};

const garmentsOf = async (api: APIRequestContext, ref: string) => (await (await api.get(`/api/creative/bookings/${ref}/garments`)).json()).data;
const adminGarments = async (admin: APIRequestContext, id: string) => (await (await admin.get(`/api/admin/creative/bookings/${id}/garments`)).json()).data;
const item = (over: Record<string, unknown> = {}) => ({ name: 'Linen jacket', sku: 'LJ-01', size: 'M', colour: 'Sand', quantity: 2, declared_value_pence: 15_000, handling_notes: 'Steam only', ...over });

test.describe('Creative garments', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('a remote customer registers and sends items; staff check them in, handle issues and return them (Spec A 24, 25)', async () => {
    test.slow(); // one long flow: about 60 requests
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { slug, day, sessions } = await bookableDay(admin);
    const owner = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0], { method: 'remote' });
    const url = `/api/creative/bookings/${b.reference}/garments`;

    let g = await garmentsOf(owner.api, b.reference);
    expect(g.applies).toBe(true);
    expect(g.status).toBe('not_registered');
    // The cover comes from the saved setting (£350 on live since 21 Dec)
    const cap = (await sql`SELECT (value->>'liability_cap_pence')::int AS c FROM creative_site_content WHERE key = 'garment_terms'`)[0]?.c ?? 35_000;
    expect(g.settings.liabilityCapPence).toBe(cap);
    // Due the configured 5 days before the day, same UK time
    const start = (await sql`SELECT starts_at FROM creative_production_days WHERE id = ${day.id}`)[0].starts_at;
    expect(londonClock(g.dueAt)).toBe(ukDaysBefore(start, 5));
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('Add your items');

    // Nothing to send yet
    expect((await owner.api.post(`${url}/sent`, { data: { tracking: 'TRK123', accept_terms: true } })).status()).toBe(400);

    // Items: added, changed, removed; totals against the cover
    expect((await owner.api.post(url, { data: item() })).status()).toBe(201);
    expect((await owner.api.post(url, { data: item({ name: 'Silk dress', sku: null, quantity: 1, declared_value_pence: 30_000 }) })).status()).toBe(201);
    expect((await owner.api.post(url, { data: item({ name: 'Scarf', quantity: 1 }) })).status()).toBe(201);
    expect((await owner.api.post(url, { data: item({ name: '', quantity: 0 }) })).status()).toBe(400);
    g = await garmentsOf(owner.api, b.reference);
    const [jacket, dress, scarf] = g.items;
    expect((await owner.api.delete(`${url}/items/${scarf.id}`)).ok()).toBeTruthy();
    expect((await owner.api.put(`${url}/items/${dress.id}`, { data: item({ name: 'Silk dress', quantity: 1, declared_value_pence: 30_000, colour: 'Ivory' }) })).ok()).toBeTruthy();
    g = await garmentsOf(owner.api, b.reference);
    expect(g.status).toBe('awaiting_shipment');
    expect(g.items.map((i: any) => i.name)).toEqual(['Linen jacket', 'Silk dress']);
    expect(g.declaredTotalPence).toBe(60_000);
    expect(g.uncoveredPence).toBe(Math.max(0, 60_000 - cap));

    // Product photos: images only
    expect((await upload(owner.api, `${url}/items/${jacket.id}/photos`, 'jacket.png', PNG)).status()).toBe(201);
    expect((await upload(owner.api, `${url}/items/${jacket.id}/photos`, 'x.pdf', Buffer.from('%PDF-1.7 hello'), 'application/pdf')).status()).toBe(400);
    const productPhoto = (await garmentsOf(owner.api, b.reference)).photos[0];
    expect((await owner.api.get(`/api/creative/garment-photos/${productPhoto.id}`)).status()).toBe(200);

    // Sent: the terms must be accepted; the team is told once
    expect((await owner.api.post(`${url}/sent`, { data: { tracking: 'TRK123' } })).status()).toBe(400);
    expect((await owner.api.post(`${url}/sent`, { data: { courier: 'Royal Mail', tracking: 'TRK123', accept_terms: true } })).ok()).toBeTruthy();
    expect((await owner.api.post(`${url}/sent`, { data: { courier: 'Royal Mail', tracking: 'TRK124', accept_terms: true } })).ok()).toBeTruthy();
    expect(await notificationsFor(watcher.id, `creative_garments_sent:${b.id}`)).toBe(1);
    g = await garmentsOf(owner.api, b.reference);
    expect(g.status).toBe('in_transit');
    expect(g.shipment.inboundTracking).toBe('TRK124');
    const terms = (await sql`SELECT terms_text FROM creative_garment_shipments WHERE booking_id = ${b.id}`)[0].terms_text as string;
    expect(terms).toContain(`Cover limit for this booking: £${(cap / 100).toFixed(2)}.`);
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('On the way to us');
    const due = (await (await admin.get('/api/admin/creative/bookings?status=garments_due')).json()).data;
    expect(due.map((x: any) => x.reference)).toContain(b.reference);

    // Staff check them in: one jacket missing, the dress damaged
    const received = await admin.post(`/api/admin/creative/bookings/${b.id}/garments/receive`, {
      data: {
        items: [
          { id: jacket.id, received_quantity: 1, condition: 'good', condition_notes: null, storage_location: 'Rail A' },
          { id: dress.id, received_quantity: 1, condition: 'damaged', condition_notes: 'Pulled seam', storage_location: 'Rail A' },
        ],
      },
    });
    expect(received.ok(), await received.text()).toBeTruthy();
    g = await garmentsOf(owner.api, b.reference);
    expect(g.status).toBe('issue');
    expect(g.items[1].conditionNotes).toBe('Pulled seam');
    expect(g.items[0].storageLocation).toBeNull(); // staff only
    expect((await adminGarments(admin, b.id)).items[0].storageLocation).toBe('Rail A');
    expect((await adminGarments(admin, b.id)).shipment.receivedBy).toBeTruthy();

    // Customers can't change the list now
    expect((await owner.api.post(url, { data: item() })).status()).toBe(409);
    expect((await owner.api.put(`${url}/items/${jacket.id}`, { data: item() })).status()).toBe(409);
    expect((await owner.api.delete(`${url}/photos/${productPhoto.id}`)).status()).toBe(409);
    expect((await upload(owner.api, `${url}/items/${jacket.id}/photos`, 'late.png', PNG)).status()).toBe(409);

    // A condition photo; only the customer and staff can open it
    const cond = await upload(admin, `/api/admin/creative/bookings/${b.id}/garments/photos`, 'seam.png', PNG);
    expect(cond.status(), await cond.text()).toBe(201);
    const condId = (await cond.json()).data.id;
    expect((await owner.api.get(`/api/creative/garment-photos/${condId}`)).status()).toBe(200);
    const stranger = await customer();
    expect((await stranger.api.get(`/api/creative/garment-photos/${condId}`)).status()).toBe(404);

    // Issues: the documented process
    const issues = `/api/admin/creative/bookings/${b.id}/garments/issues`;
    const missing = await admin.post(issues, { data: { garment_id: jacket.id, kind: 'missing', description: 'Only one jacket in the parcel' } });
    expect(missing.status(), await missing.text()).toBe(201);
    const missingId = (await missing.json()).data.id;
    const damaged = (await (await admin.post(issues, { data: { garment_id: dress.id, kind: 'damaged', description: 'Seam pulled on arrival' } })).json()).data.id;
    let open = (await (await admin.get('/api/admin/creative/bookings?status=garment_issues')).json()).data;
    expect(open.map((x: any) => x.reference)).toContain(b.reference);
    expect((await admin.patch(`${issues}/${missingId}`, { data: { status: 'closed' } })).status()).toBe(400); // needs an outcome
    expect((await admin.patch(`${issues}/${missingId}`, { data: { outcome: 'compensate', status: 'agreed' } })).status()).toBe(400); // needs an amount
    expect((await admin.patch(`${issues}/${missingId}`, { data: { outcome: 'compensate', agreed_pence: 35_000, status: 'agreed' } })).status()).toBe(400); // above £300 declared
    expect((await admin.patch(`${issues}/${missingId}`, { data: { outcome: 'compensate', agreed_pence: 35_000, over_value_reason: 'Sample, no longer made', status: 'agreed', notes: 'Agreed by phone' } })).ok()).toBeTruthy();
    g = await garmentsOf(owner.api, b.reference);
    const shown = g.issues.find((i: any) => i.id === missingId);
    expect(shown.outcome).toBe('compensate');
    expect(shown.agreedPence).toBe(35_000);
    expect(shown.notes).toBeNull(); // staff only
    expect(shown.declaredValuePence).toBe(30_000);
    const closed = await admin.patch(`${issues}/${missingId}`, { data: { status: 'closed' } });
    expect(closed.ok(), await closed.text()).toBeTruthy();
    expect((await admin.patch(`${issues}/${damaged}`, { data: { outcome: 'repair', status: 'closed' } })).ok()).toBeTruthy();
    expect((await garmentsOf(owner.api, b.reference)).status).toBe('received');
    open = (await (await admin.get('/api/admin/creative/bookings?status=garment_issues')).json()).data;
    expect(open.map((x: any) => x.reference)).not.toContain(b.reference);

    // Items used, then the return
    expect((await admin.patch(`/api/admin/creative/bookings/${b.id}/garments`, { data: { used: [{ id: dress.id, used: true }] } })).ok()).toBeTruthy();
    expect((await admin.patch(`/api/admin/creative/bookings/${b.id}/garments`, { data: { return_confirmed: true } })).status()).toBe(409);
    const held = (await (await admin.get('/api/admin/creative/bookings?status=garments_held')).json()).data;
    expect(held.map((x: any) => x.reference)).toContain(b.reference);
    expect((await admin.patch(`/api/admin/creative/bookings/${b.id}/garments`, { data: { return: { packaging: 'Original box', courier: 'DPD', tracking: 'RET999' } } })).ok()).toBeTruthy();
    g = await garmentsOf(owner.api, b.reference);
    expect(g.status).toBe('returning');
    expect(g.items[1].usedInProduction).toBe(true);
    expect(await html(owner.api, `/creative/bookings/${b.reference}/garments`)).toContain('RET999');
    expect((await admin.patch(`/api/admin/creative/bookings/${b.id}/garments`, { data: { return_confirmed: true } })).ok()).toBeTruthy();
    expect((await garmentsOf(owner.api, b.reference)).status).toBe('returned');
    expect((await detail(admin, day.id)).garmentSummary).toMatchObject({ remote: 1, returned: 1, issues: 0 });

    // Nobody else sees it
    expect((await stranger.api.get(url)).status()).toBe(404);
    expect((await stranger.api.post(url, { data: item() })).status()).toBe(404);
    expect((await (await anonymousApi()).get(url)).status()).toBe(401);
  });

  test('in-person bookings have no garment tracking; late garments alert the team once (Spec A 24)', async () => {
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { slug, day, sessions } = await bookableDay(admin);
    const inPerson = await customer();
    const a = await paidBooking(inPerson.api, slug, sessions[0]);
    expect((await garmentsOf(inPerson.api, a.reference)).applies).toBe(false);
    expect((await inPerson.api.post(`/api/creative/bookings/${a.reference}/garments`, { data: item() })).status()).toBe(409);
    expect(await html(inPerson.api, `/creative/bookings/${a.reference}`)).not.toContain('data-testid="garments-card"');

    const remote = await customer();
    const b = await paidBooking(remote.api, slug, sessions[1], { method: 'remote' });
    // The day's own date wins over the default
    await sql`UPDATE creative_production_days SET garment_deadline = now() + interval '1 day' WHERE id = ${day.id}`;
    await runCreativeChecks();
    expect(await notificationsFor(watcher.id, `creative_garments_late:${b.id}`)).toBe(0);
    await sql`UPDATE creative_production_days SET garment_deadline = now() - interval '1 minute' WHERE id = ${day.id}`;
    await runCreativeChecks();
    await runCreativeChecks();
    expect(await notificationsFor(watcher.id, `creative_garments_late:${b.id}`)).toBe(1);
    expect(await notificationsFor(watcher.id, `creative_garments_late:${a.id}`)).toBe(0);
    expect((await detail(admin, day.id)).garmentSummary).toMatchObject({ remote: 1, notSent: 1 });
  });

  test('staff edit the garment settings; customers see them (Spec A 24)', async () => {
    const admin = await adminApi();
    const before = (await sql`SELECT value FROM creative_site_content WHERE key = 'garment_terms'`)[0].value;
    try {
      const value = { ...before, address: 'VersaTalent Creative, 1 Test Street, London', liability_cap_pence: 75_000, return_charge_pence: 1_200 };
      expect((await admin.put('/api/admin/creative/content', { data: { key: 'garment_terms', value: { ...value, terms: 'Too short' } } })).status()).toBe(400);
      const saved = await admin.put('/api/admin/creative/content', { data: { key: 'garment_terms', value } });
      expect(saved.ok(), await saved.text()).toBeTruthy();
      const { slug, sessions } = await bookableDay(admin);
      const owner = await customer();
      const b = await paidBooking(owner.api, slug, sessions[0], { method: 'remote' });
      const g = await garmentsOf(owner.api, b.reference);
      expect(g.settings.liabilityCapPence).toBe(75_000);
      const page = await html(owner.api, `/creative/bookings/${b.reference}/garments`);
      expect(page).toContain('1 Test Street');
      expect(page).toContain('Returning your items costs £12');
    } finally {
      await sql`UPDATE creative_site_content SET value = ${JSON.stringify(before)}::jsonb WHERE key = 'garment_terms'`;
    }
  });
});

// ---------------------------------------------------------------------------
// Step 4c: running the day (crew, expenses, model pay, call sheet, substitutions)
// ---------------------------------------------------------------------------

const running = async (admin: APIRequestContext, dayId: string) => (await (await admin.get(`/api/admin/creative/days/${dayId}/running`)).json()).data;
const crewBody = (date: string, over: Record<string, unknown> = {}) => ({
  supplier_id: null,
  user_id: null,
  name: uniq('E2E Photographer'),
  role: 'photographer',
  start_date: date,
  start_time: '08:30',
  end_date: date,
  end_time: '13:30',
  fee_pence: 25_000,
  status: 'proposed',
  phone: '07700 900123',
  share_phone: false,
  notes: null,
  ...over,
});
const dayDate = async (dayId: string) =>
  (await sql`SELECT to_char(starts_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD') AS d FROM creative_production_days WHERE id = ${dayId}`)[0].d as string;
const modelsOn = async (bookingId: string) =>
  (await sql`SELECT talent_id FROM creative_booking_models WHERE booking_id = ${bookingId} ORDER BY talent_id`).map((r) => r.talent_id as string);

test.describe('Creative running the day', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('booked crew become committed costs; expenses carry stages and private receipts', async () => {
    test.slow();
    const admin = await adminApi();
    const { day } = await bookableDay(admin);
    const date = await dayDate(day.id);
    const base = `/api/admin/creative/days/${day.id}`;

    // Proposed crew cost nothing yet; booking them commits their fee
    const added = await admin.post(`${base}/crew`, { data: crewBody(date) });
    expect(added.status(), await added.text()).toBe(201);
    const crewId = (await added.json()).data.id as string;
    let r = await running(admin, day.id);
    expect(r.expenses).toHaveLength(0);
    expect(r.finance.committed.linesPence).toBe(0);
    const booked = crewBody(date, { status: 'booked' });
    expect((await admin.put(`${base}/crew/${crewId}`, { data: booked })).ok()).toBeTruthy();
    r = await running(admin, day.id);
    expect(r.expenses).toHaveLength(1);
    expect(r.expenses[0]).toMatchObject({ category: 'photography', amountPence: 25_000, stage: 'committed', assignmentId: crewId });
    expect(r.finance.committed.linesPence).toBe(25_000);
    expect(r.finance.actual.linesPence).toBe(0);

    // A changed fee follows; cancelling removes the committed line; an end before the start is refused
    await admin.put(`${base}/crew/${crewId}`, { data: { ...booked, fee_pence: 30_000 } });
    expect((await running(admin, day.id)).expenses[0].amountPence).toBe(30_000);
    await admin.put(`${base}/crew/${crewId}`, { data: { ...booked, status: 'cancelled' } });
    expect((await running(admin, day.id)).expenses).toHaveLength(0);
    expect((await admin.put(`${base}/crew/${crewId}`, { data: { ...booked, end_time: '08:00' } })).status()).toBe(400);

    // Once paid (actual), the recorded amount stays even if the assignment changes
    await admin.put(`${base}/crew/${crewId}`, { data: booked });
    const line = (await running(admin, day.id)).expenses[0];
    expect((await admin.put(`${base}/expenses/${line.id}`, { data: { supplier_id: null, category: line.category, description: line.description, amount_pence: 24_000, stage: 'actual' } })).ok()).toBeTruthy();
    await admin.put(`${base}/crew/${crewId}`, { data: { ...booked, fee_pence: 99_000 } });
    r = await running(admin, day.id);
    expect(r.expenses[0]).toMatchObject({ amountPence: 24_000, stage: 'actual' });
    expect(r.finance.actual.linesPence).toBe(24_000);

    // Other expenses: estimated lines are planning notes, not committed
    const est = await admin.post(`${base}/expenses`, { data: { category: 'catering', description: 'Lunch', amount_pence: 4_000, stage: 'estimated' } });
    expect(est.status(), await est.text()).toBe(201);
    r = await running(admin, day.id);
    expect(r.finance.estimatedLinesPence).toBe(4_000);
    expect(r.finance.committed.linesPence).toBe(24_000);

    // Receipts: checked by content, private, downloaded never shown inline
    const expenseId = (await est.json()).data.id as string;
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
    const up = await admin.post(`${base}/expenses/${expenseId}/receipt`, { multipart: { file: { name: 'lunch.pdf', mimeType: 'application/pdf', buffer: pdf } } });
    expect(up.status(), await up.text()).toBe(201);
    const fake = await admin.post(`${base}/expenses/${expenseId}/receipt`, { multipart: { file: { name: 'evil.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<script>alert(1)</script>') } } });
    expect(fake.status()).toBe(400);
    const got = await admin.get(`${base}/expenses/${expenseId}/receipt`);
    expect(got.status()).toBe(200);
    expect(got.headers()['content-disposition']).toContain('attachment');
    expect(got.headers()['content-type']).toBe('application/pdf');
    const manager = await createTeamUser('manager');
    const mgr = await teamApi(manager.email, manager.password);
    expect((await mgr.get(`${base}/expenses/${expenseId}/receipt`)).status()).toBe(403);
    expect((await (await anonymousApi()).get(`${base}/expenses/${expenseId}/receipt`)).status()).toBe(401);
    const key = (await sql`SELECT receipt_key FROM creative_expenses WHERE id = ${expenseId}`)[0].receipt_key as string;
    expect((await admin.delete(`${base}/expenses/${expenseId}`)).ok()).toBeTruthy();
    expect((await sql`SELECT 1 FROM creative_expenses WHERE receipt_key = ${key}`).length).toBe(0);
  });

  test('model pay is worked out per day and becomes the actual cost once confirmed', async () => {
    const admin = await adminApi();
    const model = await creativeModel(admin, { hourly_pence: 7_000, commission_bp: 3_500, usage_policy: 'uncommissioned', usage_pence: 5_000 });
    const { slug, day, sessions } = await bookableDay(admin);
    const add = await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } });
    expect(add.status(), await add.text()).toBe(201);
    const { api } = await customer();
    await paidBooking(api, slug, sessions[0]);

    let r = await running(admin, day.id);
    const line = r.modelPay.find((m: any) => m.talentId === model.id);
    // 4 hours at £70 = £280 gross, 35% commission £98, usage £50 for one paid booking: £232
    expect(line.workedOut).toEqual({ grossPence: 28_000, commissionPence: 9_800, usagePence: 5_000, netPence: 23_200 });
    expect(line.confirmed).toBeNull();
    expect(r.finance.committed.modelPence).toBe(23_200);
    expect(r.finance.actual.modelPence).toBe(0);

    const ok = await admin.post(`/api/admin/creative/days/${day.id}/model-pay`, { data: { roster_id: line.rosterId, confirm: true } });
    expect(ok.ok(), await ok.text()).toBeTruthy();
    r = await running(admin, day.id);
    expect(r.modelPay[0].confirmed).toMatchObject({ netPence: 23_200, customers: 1 });
    expect(r.finance.actual.modelPence).toBe(23_200);
    expect(r.finance.actualContributionPence).toBe(r.finance.netRevenuePence - r.finance.actual.totalPence);

    await admin.post(`/api/admin/creative/days/${day.id}/model-pay`, { data: { roster_id: line.rosterId, confirm: false } });
    expect((await running(admin, day.id)).finance.actual.modelPence).toBe(0);
    const manager = await createTeamUser('manager');
    const mgr = await teamApi(manager.email, manager.password);
    // Managers run the day without model pay, expenses or costs
    const forManager = (await (await mgr.get(`/api/admin/creative/days/${day.id}/running`)).json()).data;
    expect(forManager).toMatchObject({ modelPay: [], expenses: [], finance: null });
    expect((await mgr.post(`/api/admin/creative/days/${day.id}/model-pay`, { data: { roster_id: line.rosterId, confirm: true } })).status()).toBe(403);
  });

  test('confirmed model pay is owed in Payouts once the day ends, is paid there, and the model sees it', async () => {
    test.slow();
    const admin = await adminApi();
    const model = await creativeModel(admin, { hourly_pence: 7_000, commission_bp: 3_500, usage_policy: 'uncommissioned', usage_pence: 5_000 });
    const login = await createTalentLogin(model.id, model.name);
    const { slug, day, sessions } = await bookableDay(admin);
    expect((await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
    const { api } = await customer();
    await paidBooking(api, slug, sessions[0]);
    const line = (await running(admin, day.id)).modelPay.find((m: any) => m.talentId === model.id);
    expect((await admin.post(`/api/admin/creative/days/${day.id}/model-pay`, { data: { roster_id: line.rosterId, confirm: true } })).ok()).toBeTruthy();

    const owed = async () => ((await (await admin.get('/api/payouts/creative?view=owed')).json()).data as any[]).filter((l) => l.rosterId === line.rosterId);
    // Not owed while the day is still to come
    expect(await owed()).toHaveLength(0);

    // The day happened
    // Test days are years ahead: move it to a month ago. Sessions must stay inside
    // their day (checked at commit), so move both together by the same amount.
    const [{ shift }] = await sql`SELECT EXTRACT(EPOCH FROM starts_at - (now() - interval '30 days'))::bigint AS shift FROM creative_production_days WHERE id = ${day.id}`;
    await sql.transaction([
      sql`UPDATE creative_production_days SET starts_at = starts_at - make_interval(secs => ${shift}), ends_at = ends_at - make_interval(secs => ${shift}) WHERE id = ${day.id}`,
      sql`UPDATE creative_time_slots SET starts_at = starts_at - make_interval(secs => ${shift}), ends_at = ends_at - make_interval(secs => ${shift}) WHERE day_id = ${day.id}`,
    ]);
    expect(await owed()).toEqual([expect.objectContaining({ netPence: 23_200, dayTitle: day.title, talent: { id: model.id, name: model.name } })]);
    const dashboard = (await (await admin.get('/api/admin/dashboard')).json()).data;
    expect(dashboard.attention.some((i: any) => i.key === 'creative-pay-owed' && i.href === '/admin/bookings/payouts')).toBe(true);
    expect(dashboard.creative_takings).toEqual(expect.objectContaining({ current: expect.any(Number) }));
    const portal = await portalApi(login.email, login.password);
    let earnings = (await (await portal.get('/api/portal/earnings')).json()).data;
    expect(earnings.creative_days).toEqual([expect.objectContaining({ id: line.rosterId, payout: 'owed', net_cents: 23_200 })]);

    // Managers manage talent payouts but not Creative model pay
    const manager = await createTeamUser('manager');
    const mgr = await teamApi(manager.email, manager.password);
    expect((await mgr.get('/api/payouts/creative')).status()).toBe(403);
    expect((await mgr.post('/api/payouts/creative/paid', { data: { roster_ids: [line.rosterId], paid_on: '2026-01-01' } })).status()).toBe(403);
    expect((await (await mgr.get('/api/bookings/options')).json()).data.can.creativePayouts).toBe(false);
    expect((await (await admin.get('/api/bookings/options')).json()).data.can.creativePayouts).toBe(true);

    // Paid: no longer owed, listed as paid, locked on the day, and in the model's earnings
    const today = new Date().toISOString().slice(0, 10);
    expect((await admin.post('/api/payouts/creative/paid', { data: { roster_ids: [line.rosterId], paid_on: '2999-01-01' } })).status()).toBe(400);
    const paid = await admin.post('/api/payouts/creative/paid', { data: { roster_ids: [line.rosterId], paid_on: today, reference: 'BACS 42' } });
    expect(paid.ok(), await paid.text()).toBeTruthy();
    expect((await paid.json()).data).toMatchObject({ skipped: 0, paid: [{ rosterId: line.rosterId, paidPence: 23_200, paidReference: 'BACS 42' }] });
    expect(await owed()).toHaveLength(0);
    const recent = ((await (await admin.get('/api/payouts/creative?view=paid')).json()).data as any[]).find((l) => l.rosterId === line.rosterId);
    expect(recent).toMatchObject({ paidPence: 23_200, paidReference: 'BACS 42' });
    // Paying twice does nothing
    expect((await (await admin.post('/api/payouts/creative/paid', { data: { roster_ids: [line.rosterId], paid_on: today } })).json()).data.skipped).toBe(1);
    const unconfirm = await admin.post(`/api/admin/creative/days/${day.id}/model-pay`, { data: { roster_id: line.rosterId, confirm: false } });
    expect(unconfirm.status()).toBe(409);
    expect((await running(admin, day.id)).modelPay.find((m: any) => m.rosterId === line.rosterId).paidAt).not.toBeNull();
    earnings = (await (await portal.get('/api/portal/earnings')).json()).data;
    expect(earnings.creative_days).toEqual([expect.objectContaining({ payout: 'paid', paid_cents: 23_200 })]);
    expect(earnings.currency_totals.find((t: any) => t.currency === 'GBP').paid_this_year).toBeGreaterThanOrEqual(23_200);
    const notes = await sql`SELECT 1 FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.id = ${login.id} AND n.kind = 'payout_paid'`;
    expect(notes.length).toBe(1);

    // Undone by mistake: owed again
    expect((await admin.delete(`/api/payouts/creative/${line.rosterId}`)).ok()).toBeTruthy();
    expect(await owed()).toHaveLength(1);
    expect((await admin.delete(`/api/payouts/creative/${line.rosterId}`)).status()).toBe(404);
  });

  test('the call sheet: admins and the day’s crew only, with no customer contact details', async () => {
    const admin = await adminApi();
    const { slug, day, sessions } = await bookableDay(admin);
    const date = await dayDate(day.id);
    const { api, email } = await customer('Sheet Customer');
    await paidBooking(api, slug, sessions[0]);
    const crewUser = await createTeamUser('road_manager');
    const crew = await teamApi(crewUser.email, crewUser.password);
    const sheet = `/admin/call-sheets/${day.id}`;

    // Crew is picked from the team only: a VIP member is neither offered nor accepted
    const vipId = (await sql`INSERT INTO users (name, email, role, is_active) VALUES ('E2E Crew VIP', ${`crew-vip-${Date.now()}@example.com`}, 'vip', true) RETURNING id`)[0].id as string;
    const offered = (await running(admin, day.id)).team as { id: string; role: string }[];
    expect(offered.map((u) => u.id)).toContain(crewUser.id);
    expect(offered.map((u) => u.id)).not.toContain(vipId);
    expect(offered.every((u) => ['admin', 'manager', 'road_manager', 'staff'].includes(u.role))).toBe(true);
    const vipCrew = await admin.post(`/api/admin/creative/days/${day.id}/crew`, { data: crewBody(date, { user_id: vipId, name: 'E2E Crew VIP', role: 'runner' }) });
    expect(vipCrew.status()).toBe(404);

    expect((await crew.get(sheet)).status()).toBe(404);
    const hidden = await admin.post(`/api/admin/creative/days/${day.id}/crew`, { data: crewBody(date, { name: 'Ana Runner', role: 'runner', phone: '07700 900111', share_phone: false }) });
    expect(hidden.status()).toBe(201);
    await admin.post(`/api/admin/creative/days/${day.id}/crew`, { data: crewBody(date, { user_id: crewUser.id, name: 'Rui Road', role: 'production_manager', phone: '07700 900222', share_phone: true, status: 'booked' }) });

    const page = await html(crew, sheet);
    expect(page).toContain('data-testid="call-sheet"');
    expect(page).toContain('Rui Road');
    expect(page).toContain('07700 900222');
    expect(page).toContain('Ana Runner');
    expect(page).not.toContain('07700 900111');
    expect(page).toContain('E2E Brand');
    expect(page).not.toContain(email);
    expect(page).not.toContain('Sheet Customer');
    expect((await html(admin, sheet))).toContain('Rui Road');
    // Someone not on the crew can't open it
    const other = await createTeamUser('road_manager');
    expect((await (await teamApi(other.email, other.password)).get(sheet)).status()).toBe(404);
  });

  test('a model who can’t make it: team-cast bookings are swapped, customers who chose them are asked', async () => {
    test.slow();
    await sql`UPDATE feature_flags SET enabled = true WHERE key IN ('availability_central', 'availability_portal')`;
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const away = await creativeModel(admin);
    const stand = await creativeModel(admin);
    const login = await createTalentLogin(away.id);
    const portal = await portalApi(login.email, login.password);

    // A day where customers choose their model by name: two customers choose the same model
    const chosen = await bookableDay(admin, { casting_policy: 'customer_choice' });
    await admin.post(`/api/admin/creative/days/${chosen.day.id}/roster`, { data: { talent_id: away.id } });
    const yes = await customer();
    const no = await customer();
    const a = await paidBooking(yes.api, chosen.slug, chosen.sessions[0], { models: [away.id] });
    const b = await paidBooking(no.api, chosen.slug, chosen.sessions[1], { models: [away.id] });

    // The model reports they can't make it from their portal
    const entry = (await sql`SELECT schedule_entry_id FROM creative_production_roster WHERE day_id = ${chosen.day.id} AND talent_id = ${away.id}`)[0].schedule_entry_id as string;
    const report = await portal.patch(`/api/portal/schedule/${entry}`, { data: { action: 'cant_make_it', note: 'Flu' } });
    expect(report.status(), await report.text()).toBe(201);
    let r = await running(admin, chosen.day.id);
    expect(r.substitutions).toHaveLength(1);
    const sub = r.substitutions[0];
    expect(sub).toMatchObject({ reason: 'cant_make_it', status: 'open', replacement: null });
    expect(sub.bookings.map((x: any) => x.needsConsent)).toEqual([true, true]);
    expect(await notificationsFor(watcher.id, `creative_substitution:${sub.id}`)).toBe(1);
    // The hourly check doesn't flag it again
    await runCreativeChecks();
    expect((await running(admin, chosen.day.id)).substitutions).toHaveLength(1);

    // Replacements on offer: the free model is one of them; choosing needs a reply-by time for these customers
    const option = r.replacementOptions[sub.id].find((o: any) => o.talentId === stand.id);
    expect(option).toMatchObject({ free: true, onDay: false });
    const url = `/api/admin/creative/days/${chosen.day.id}/substitutions/${sub.id}`;
    expect((await admin.post(url, { data: { replacement_talent_id: stand.id } })).status()).toBe(400);
    const replyBy = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    const chose = await admin.post(url, { data: { replacement_talent_id: stand.id, reply_by_date: replyBy, reply_by_time: '18:00' } });
    expect(chose.ok(), await chose.text()).toBeTruthy();
    // Nothing changes for these customers until they answer; the model is off the day, the replacement on it
    expect(await modelsOn(a.id)).toEqual([away.id]);
    const roster = await sql`SELECT talent_id, status FROM creative_production_roster WHERE day_id = ${chosen.day.id}`;
    expect(roster.find((x) => x.talent_id === away.id)!.status).not.toBe('active');
    expect(roster.find((x) => x.talent_id === stand.id)!.status).toBe('active');

    // The customers see the question on their booking page
    const pageA = await html(yes.api, `/creative/bookings/${a.reference}`);
    expect(pageA).toContain('data-testid="swap-question"');
    expect(pageA).toContain(stand.name);
    const qA = (await sql`SELECT id FROM creative_substitution_bookings WHERE booking_id = ${a.id}`)[0].id as string;
    const qB = (await sql`SELECT id FROM creative_substitution_bookings WHERE booking_id = ${b.id}`)[0].id as string;
    // Not someone else's question
    expect((await no.api.post(`/api/creative/bookings/${a.reference}/swaps/${qA}`, { data: { accept: true } })).status()).toBe(404);

    // One accepts: their booking now has the replacement; the other declines and the team is told
    const acc = await yes.api.post(`/api/creative/bookings/${a.reference}/swaps/${qA}`, { data: { accept: true } });
    expect(acc.ok(), await acc.text()).toBeTruthy();
    expect(await modelsOn(a.id)).toEqual([stand.id]);
    expect((await yes.api.post(`/api/creative/bookings/${a.reference}/swaps/${qA}`, { data: { accept: false } })).status()).toBe(409);
    expect(await html(yes.api, `/creative/bookings/${a.reference}`)).not.toContain('data-testid="swap-question"');
    const dec = await no.api.post(`/api/creative/bookings/${b.reference}/swaps/${qB}`, { data: { accept: false } });
    expect(dec.ok(), await dec.text()).toBeTruthy();
    expect(await modelsOn(b.id)).toEqual([away.id]);
    expect(await notificationsFor(watcher.id, `creative_swap_answer:${qB}`)).toBe(1);
    expect((await running(admin, chosen.day.id)).substitutions[0].status).toBe('open');

    // The team sorts the declined booking another way, which resolves it
    const closed = await admin.post(`${url}/close`, { data: { booking_id: b.id, resolution: 'Moved to another day' } });
    expect(closed.ok(), await closed.text()).toBeTruthy();
    r = await running(admin, chosen.day.id);
    expect(r.substitutions[0].status).toBe('resolved');
    expect(r.substitutions[0].bookings.map((x: any) => x.status).sort()).toEqual(['accepted', 'resolved']);
    expect((await admin.post(url, { data: { replacement_talent_id: stand.id } })).status()).toBe(409);
  });

  test('a fixed cast: taking a model off the day flags their bookings, and the replacement is swapped straight in', async () => {
    const admin = await adminApi();
    const away = await creativeModel(admin);
    const stand = await creativeModel(admin);
    const fixed = await bookableDay(admin, { casting_policy: 'fixed' });
    const added = await admin.post(`/api/admin/creative/days/${fixed.day.id}/roster`, { data: { talent_id: away.id } });
    const { api } = await customer();
    const c = await paidBooking(api, fixed.slug, fixed.sessions[0]);
    expect(await modelsOn(c.id)).toEqual([away.id]);

    const removed = await admin.delete(`/api/admin/creative/days/${fixed.day.id}/roster/${(await added.json()).data.id}`);
    expect(removed.ok(), await removed.text()).toBeTruthy();
    const subId = (await removed.json()).data.substitutionId as string;
    expect(subId).toBeTruthy();
    let r = await running(admin, fixed.day.id);
    expect(r.substitutions[0]).toMatchObject({ reason: 'removed', status: 'open' });
    expect(r.substitutions[0].bookings[0].needsConsent).toBe(false);

    const chose = await admin.post(`/api/admin/creative/days/${fixed.day.id}/substitutions/${subId}`, { data: { replacement_talent_id: stand.id } });
    expect(chose.ok(), await chose.text()).toBeTruthy();
    expect(await modelsOn(c.id)).toEqual([stand.id]);
    r = await running(admin, fixed.day.id);
    expect(r.substitutions[0].status).toBe('resolved');
    expect(r.substitutions[0].bookings[0].status).toBe('swapped');
    // The replacement's session is in the central schedule under their day
    const held = await sql`
      SELECT e.status FROM talent_schedule_entries e WHERE e.talent_id = ${stand.id} AND e.source_type = 'creative_session'
        AND e.status NOT IN ('released', 'cancelled')
    `;
    expect(held).toHaveLength(1);
    expect(await html(api, `/creative/bookings/${c.reference}`)).not.toContain('data-testid="swap-question"');
  });
});

// ---------------------------------------------------------------------------
// Step 4d: private quotations and extra payment requests
// ---------------------------------------------------------------------------

const QUOTE_TERMS = 'Quotation terms for the end-to-end tests. Long enough to pass the minimum length check easily.';
const quoteVersion = (date: string, over: Record<string, unknown> = {}) => ({
  title: 'Spring lookbook',
  date,
  start_time: '10:00',
  end_time: '14:00',
  location_id: null,
  method: 'in_person',
  model_talent_ids: [],
  requirements: 'Stills and short video',
  deliverables: '40 edited images',
  usage_rights: 'Web and social, 12 months',
  lines: [
    { description: 'Half-day private production', quantity: 1, unit_pence: 150_000 },
    { description: 'Extra edited images', quantity: 10, unit_pence: 1_500 },
  ],
  internal_costs: [{ description: 'SECRET-COST photographer', amount_pence: 50_000 }],
  discount_pence: 5_000,
  deposit_bp: 3_000,
  expires_date: londonDay(10 * 86_400_000),
  terms: QUOTE_TERMS,
  ...over,
});

async function quotePackage(admin: APIRequestContext) {
  const res = await admin.post('/api/admin/creative/packages', { data: { slug: uniq('e2e-private'), version: version({ pricing: 'from', methods: ['private'] }) } });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).data.id as string;
}

/** A quote for this customer's email, saved (not sent) */
async function draftQuote(admin: APIRequestContext, email: string, v: Record<string, unknown>, over: Record<string, unknown> = {}) {
  const created = await admin.post('/api/admin/creative/quotes', {
    data: { package_id: await quotePackage(admin), customer_name: 'Quote Customer', customer_email: email, customer_brand: 'E2E Brand', hold_models: true, ...over },
  });
  expect(created.status(), await created.text()).toBe(201);
  const id = (await created.json()).data.id as string;
  const saved = await admin.put(`/api/admin/creative/quotes/${id}/version`, { data: v });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const reference = (await sql`SELECT reference FROM creative_quotations WHERE id = ${id}`)[0].reference as string;
  return { id, reference };
}
const sendQuote = async (admin: APIRequestContext, id: string) => admin.post(`/api/admin/creative/quotes/${id}/send`);
const quoteHolds = async (quoteId: string) =>
  (await sql`SELECT source_id, status FROM talent_schedule_entries WHERE source_type = 'creative_hold' AND source_id LIKE ${quoteId + ':%'} ORDER BY created_at`) as { source_id: string; status: string }[];

test.describe('Creative quotations', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('a quote is sent, amended, accepted and paid: a booking and a private, unconfirmed day', async () => {
    test.slow();
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const model = await creativeModel(admin);
    const date = testDate();
    const owner = await customer('Quote Customer');
    const q = await draftQuote(admin, owner.email, quoteVersion(date, { model_talent_ids: [model.id] }));

    // Not visible before it's sent; staff see the margin
    expect((await owner.api.get(`/api/creative/quotes/${q.reference}`)).status()).toBe(404);
    const staff = (await (await admin.get(`/api/admin/creative/quotes/${q.id}`)).json()).data;
    expect(staff.versions[0]).toMatchObject({ subtotalPence: 165_000, discountPence: 5_000, totalPence: 160_000, depositPence: 48_000 });
    expect(staff.versions[0].margin).toEqual({ costsPence: 50_000, contributionPence: 110_000, marginBp: 6_875 });

    // Sending holds the model until the expiry, and returns the link for the mailto
    const sent = await sendQuote(admin, q.id);
    expect(sent.ok(), await sent.text()).toBeTruthy();
    expect((await sent.json()).data.url).toContain(`/creative/quotes/${q.reference}`);
    expect((await quoteHolds(q.id)).map((h) => h.status)).toEqual(['hold']);

    // Only the customer with the quote's email sees it, and never the internal costs
    expect((await (await anonymousApi()).get(`/api/creative/quotes/${q.reference}`)).status()).toBe(401);
    const stranger = await customer();
    expect((await stranger.api.get(`/api/creative/quotes/${q.reference}`)).status()).toBe(404);
    const mine = await owner.api.get(`/api/creative/quotes/${q.reference}`);
    expect(mine.ok()).toBeTruthy();
    const text = await mine.text();
    expect(text).not.toContain('SECRET-COST');
    expect(text).not.toContain('margin');
    const page = await html(owner.api, `/creative/quotes/${q.reference}`);
    expect(page).toContain('data-testid="quote"');
    expect(page).toContain('not VAT registered');
    expect(page).not.toContain('SECRET-COST');

    // An amendment before acceptance: a new version; the customer sees it once sent; the old hold is released
    const v2 = await admin.put(`/api/admin/creative/quotes/${q.id}/version`, {
      data: quoteVersion(date, { model_talent_ids: [model.id], discount_pence: 10_000 }),
    });
    expect((await v2.json()).data.version).toBe(2);
    expect((await (await owner.api.get(`/api/creative/quotes/${q.reference}`)).json()).data.version.totalPence).toBe(160_000);
    expect((await sendQuote(admin, q.id)).ok()).toBeTruthy();
    expect((await (await owner.api.get(`/api/creative/quotes/${q.reference}`)).json()).data.version).toMatchObject({ version: 2, totalPence: 155_000 });
    expect((await quoteHolds(q.id)).map((h) => `${h.source_id.split(':')[1]}:${h.status}`)).toEqual(['1:released', '2:hold']);

    // Accepting needs the terms; then the booking and private day exist
    expect((await owner.api.post(`/api/creative/quotes/${q.reference}`, { data: { accept: true } })).status()).toBe(400);
    const acc = await owner.api.post(`/api/creative/quotes/${q.reference}`, { data: { accept: true, accept_terms: true } });
    expect(acc.ok(), await acc.text()).toBeTruthy();
    const bookingRef = (await acc.json()).data.bookingReference as string;
    expect(await notificationsFor(watcher.id, `creative_quote_answer:${q.id}:2`)).toBe(1);
    const booking = await getBooking(owner.api, bookingRef);
    expect(booking).toMatchObject({ reservationStatus: 'held', totalPence: 155_000, depositPence: 46_500 });
    const day = (await sql`SELECT d.* FROM creative_production_days d JOIN creative_bookings b ON b.day_id = d.id WHERE b.reference = ${bookingRef}`)[0];
    expect(day).toMatchObject({ published: false, status: 'open', quotation_id: q.id });
    expect((await sql`SELECT 1 FROM creative_production_roster WHERE day_id = ${day.id} AND talent_id = ${model.id} AND status = 'active'`).length).toBe(1);
    expect((await quoteHolds(q.id)).every((h) => h.status === 'released')).toBe(true);
    const options = (await (await owner.api.get('/api/creative/booking-options')).json()).data;
    expect(options.days.map((d: any) => d.id)).not.toContain(day.id);
    expect((await owner.api.post(`/api/creative/quotes/${q.reference}`, { data: { accept: true, accept_terms: true } })).status()).toBe(409);

    // The reservation payment through SumUp; the day stays unconfirmed for staff to check
    await webhook(await payAtSumUp(owner.api, bookingRef));
    expect((await getBooking(owner.api, bookingRef)).reservationStatus).toBe('reserved');
    expect((await sql`SELECT status FROM creative_production_days WHERE id = ${day.id}`)[0].status).toBe('open');

    // After acceptance the date and models are locked; a price change is an amendment the customer accepts again
    const moved = await admin.put(`/api/admin/creative/quotes/${q.id}/version`, { data: quoteVersion(testDate(), { model_talent_ids: [model.id] }) });
    expect(moved.status()).toBe(409);
    const amended = await admin.put(`/api/admin/creative/quotes/${q.id}/version`, {
      data: quoteVersion(date, { model_talent_ids: [model.id], discount_pence: 0, lines: [{ description: 'Half-day private production', quantity: 1, unit_pence: 170_000 }] }),
    });
    expect(amended.ok(), await amended.text()).toBeTruthy();
    expect((await sendQuote(admin, q.id)).ok()).toBeTruthy();
    const amendment = (await (await owner.api.get(`/api/creative/quotes/${q.reference}`)).json()).data;
    expect(amendment).toMatchObject({ amendment: true, open: true, bookingReference: bookingRef });
    expect((await owner.api.post(`/api/creative/quotes/${q.reference}`, { data: { accept: true, accept_terms: true } })).ok()).toBeTruthy();
    const after = await getBooking(owner.api, bookingRef);
    expect(after).toMatchObject({ totalPence: 170_000, paidPence: 46_500 });
    expect(after.items.map((i: any) => i.name)).toEqual(['Half-day private production']);

    // A total below what's been paid can't be accepted
    await admin.put(`/api/admin/creative/quotes/${q.id}/version`, {
      data: quoteVersion(date, { model_talent_ids: [model.id], discount_pence: 0, lines: [{ description: 'Smaller', quantity: 1, unit_pence: 40_000 }] }),
    });
    await sendQuote(admin, q.id);
    expect((await owner.api.post(`/api/creative/quotes/${q.reference}`, { data: { accept: true, accept_terms: true } })).status()).toBe(409);
    expect((await getBooking(owner.api, bookingRef)).totalPence).toBe(170_000);
  });

  test('declined, expired, and a model taken before acceptance', async () => {
    test.slow();
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const model = await creativeModel(admin);
    const date = testDate();
    const owner = await customer();

    // Declined: the team is told, the hold released
    const a = await draftQuote(admin, owner.email, quoteVersion(date, { model_talent_ids: [model.id] }));
    await sendQuote(admin, a.id);
    const dec = await owner.api.post(`/api/creative/quotes/${a.reference}`, { data: { accept: false, reason: 'Over budget' } });
    expect(dec.ok(), await dec.text()).toBeTruthy();
    expect((await sql`SELECT status FROM creative_quotations WHERE id = ${a.id}`)[0].status).toBe('declined');
    expect((await quoteHolds(a.id)).map((h) => h.status)).toEqual(['released']);
    expect(await notificationsFor(watcher.id, `creative_quote_answer:${a.id}:1`)).toBe(1);
    expect((await owner.api.post(`/api/creative/quotes/${a.reference}`, { data: { accept: true, accept_terms: true } })).status()).toBe(409);

    // Expired: can't be accepted, and the hourly job marks it
    const b = await draftQuote(admin, owner.email, quoteVersion(date, { model_talent_ids: [] }));
    await sendQuote(admin, b.id);
    await sql`UPDATE creative_quotation_versions SET expires_at = now() - interval '1 minute' WHERE quotation_id = ${b.id}`;
    expect((await owner.api.post(`/api/creative/quotes/${b.reference}`, { data: { accept: true, accept_terms: true } })).status()).toBe(409);
    await runCreativeChecks();
    expect((await sql`SELECT status FROM creative_quotations WHERE id = ${b.id}`)[0].status).toBe('expired');

    // Not held, and the model is booked elsewhere meanwhile: accepting creates nothing and tells the team
    const c = await draftQuote(admin, owner.email, quoteVersion(date, { model_talent_ids: [model.id] }), { hold_models: false });
    await sendQuote(admin, c.id);
    expect(await quoteHolds(c.id)).toHaveLength(0);
    const other = await createDay(admin, date, { when: { date, start: '09:00', end: '13:00' } });
    expect((await admin.post(`/api/admin/creative/days/${other}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
    const lost = await owner.api.post(`/api/creative/quotes/${c.reference}`, { data: { accept: true, accept_terms: true } });
    expect(lost.status()).toBe(409);
    expect((await lost.json()).code).toBe('QUOTE_MODEL_UNAVAILABLE');
    expect(await sql`SELECT 1 FROM creative_bookings WHERE quotation_id = ${c.id}`).toHaveLength(0);
    expect(await sql`SELECT 1 FROM creative_production_days WHERE quotation_id = ${c.id}`).toHaveLength(0);
    expect(await notificationsFor(watcher.id, `creative_quote_model_lost:${c.id}`)).toBe(1);

    // With holds, sending fails while the model isn't free, and names them
    const d = await draftQuote(admin, owner.email, quoteVersion(date, { model_talent_ids: [model.id] }));
    const busy = await sendQuote(admin, d.id);
    expect(busy.status()).toBe(409);
    expect((await busy.json()).error).toContain(model.name);
    expect((await sql`SELECT sent_at FROM creative_quotation_versions WHERE quotation_id = ${d.id}`)[0].sent_at).toBeNull();

    // Staff only
    // Managers make quotations; road managers don't
    const road = await createTeamUser('road_manager');
    expect((await (await teamApi(road.email, road.password)).get('/api/admin/creative/quotes')).status()).toBe(403);
  });

  test('extra payment requests: paid once by card, shown on the receipt; cancelled ones can’t be paid', async () => {
    test.slow();
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { slug, sessions } = await bookableDay(admin);
    const owner = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0], { method: 'remote' });
    const base = `/api/admin/creative/bookings/${b.id}/payment-requests`;

    const made = await admin.post(base, { data: { reason: 'Return postage for your garments', amount_pence: 1_200, due_date: londonDay(7 * 86_400_000) } });
    expect(made.status(), await made.text()).toBe(201);
    const requestId = (await made.json()).data.id as string;
    const road = await createTeamUser('road_manager');
    expect((await (await teamApi(road.email, road.password)).post(base, { data: { reason: 'Nope', amount_pence: 1_000 } })).status()).toBe(403);
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('data-testid="payment-request"');

    // Two payment pages opened, both paid: counted once, the second flagged for a refund
    const pay = `/api/creative/bookings/${b.reference}/payment-requests/${requestId}`;
    const open = async () => {
      const res = await owner.api.post(pay);
      expect(res.ok(), await res.text()).toBeTruthy();
      return (await res.json()).data.url.split('/pay/')[1] as string;
    };
    const first = await open();
    const second = await open();
    await settle(first, 'paid');
    await webhook(first);
    await webhook(first);
    let now = await getBooking(owner.api, b.reference);
    expect(now.totalPence).toBe(b.totalPence + 1_200);
    expect(now.paidPence).toBe(b.paidPence + 1_200);
    expect(now.items.filter((i: any) => i.kind === 'extra')).toHaveLength(1);
    expect(await notificationsFor(watcher.id, `creative_extra_paid:${requestId}`)).toBe(1);
    expect((await owner.api.post(pay)).status()).toBe(409);
    await settle(second, 'paid');
    await webhook(second);
    now = await getBooking(owner.api, b.reference);
    expect(now.items.filter((i: any) => i.kind === 'extra')).toHaveLength(1);
    expect(now.totalPence).toBe(b.totalPence + 1_200);
    expect((await sql`SELECT resolution_note FROM creative_bookings WHERE id = ${b.id}`)[0].resolution_note).toMatch(/Refund/);

    const receipt = await html(owner.api, `/creative/bookings/${b.reference}/receipt`);
    expect(receipt).toContain('Return postage for your garments');
    expect(receipt).toContain('Additional payment');
    expect((await admin.delete(`${base}/${requestId}`)).status()).toBe(409);

    // Cancelled before paying
    const other = (await (await admin.post(base, { data: { reason: 'Additional edit', amount_pence: 3_000 } })).json()).data.id as string;
    expect((await admin.delete(`${base}/${other}`)).ok()).toBeTruthy();
    expect((await owner.api.post(`/api/creative/bookings/${b.reference}/payment-requests/${other}`)).status()).toBe(409);
    // Someone else's booking
    const stranger = await customer();
    expect((await stranger.api.post(`/api/creative/bookings/${b.reference}/payment-requests/${requestId}`)).status()).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Step 4e: team access and money owed
// ---------------------------------------------------------------------------

test.describe('Creative team access', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('managers run productions without refunds, margins or model pay', async () => {
    test.slow();
    const admin = await adminApi();
    const managerUser = await createTeamUser('manager');
    const mgr = await teamApi(managerUser.email, managerUser.password);
    const { slug, day, sessions, pkgId } = await bookableDay(admin);
    const owner = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0]);
    const model = await creativeModel(admin);
    expect((await mgr.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);

    // The day: no costing, prices, model rates or takings for managers
    const forAdmin = (await (await admin.get(`/api/admin/creative/days/${day.id}`)).json()).data;
    expect(forAdmin.costing).not.toBeNull();
    const forMgr = (await (await mgr.get(`/api/admin/creative/days/${day.id}`)).json()).data;
    expect(forMgr).toMatchObject({ costing: null, scenarios: [], breakEven: [] });
    expect(forMgr.day).toMatchObject({ studioPence: null, equipmentPence: null, minMarginBp: null, depositBp: null });
    expect(forMgr.roster[0]).toMatchObject({ name: model.name, hourlyPence: null, commissionBp: null });
    expect(forMgr.bookingSummary.paidPence).toBeNull();
    expect(JSON.stringify(forMgr.confirmation)).not.toMatch(/margin|revenue/i);
    const around = (ms: number) => encodeURIComponent(new Date(new Date(forAdmin.day.startsAt).getTime() + ms).toISOString());
    const list = (await (await mgr.get(`/api/admin/creative/days?from=${around(-86_400_000)}&to=${around(86_400_000)}`)).json()).data;
    expect(list.find((d: any) => d.id === day.id)).toMatchObject({ studioPence: null, minRevenuePence: null });

    // Setup and money are refused on the server
    const date = forAdmin.day.startsAt.slice(0, 10);
    expect((await mgr.put(`/api/admin/creative/days/${day.id}`, { data: dayBody(date) })).status()).toBe(403);
    expect((await mgr.patch(`/api/admin/creative/days/${day.id}`, { data: { published: false } })).status()).toBe(403);
    expect((await mgr.patch(`/api/admin/creative/days/${day.id}`, { data: { status: 'postponed' } })).status()).toBe(403);
    expect((await mgr.patch(`/api/admin/creative/days/${day.id}`, { data: { status: 'confirmed', override_reason: 'Because' } })).status()).toBe(403);
    expect((await mgr.put(`/api/admin/creative/days/${day.id}/slots`, { data: { session_minutes: 45, breaks: [] } })).status()).toBe(403);
    expect((await mgr.post(`/api/admin/creative/days/${day.id}/duplicate`, { data: { date: testDate() } })).status()).toBe(403);
    expect((await mgr.patch(`/api/admin/creative/packages/${pkgId}`, { data: { status: 'archived' } })).status()).toBe(403);
    expect((await mgr.post(`/api/admin/creative/days/${day.id}/expenses`, { data: { category: 'catering', description: 'Lunch', amount_pence: 1000, stage: 'actual' } })).status()).toBe(403);
    expect((await mgr.post(`/api/admin/creative/bookings/${b.id}/refunds`, { data: { amount_pence: 100, reference: uniq('R'), reason: 'nope' } })).status()).toBe(403);
    expect((await mgr.post(`/api/admin/creative/bookings/${b.id}/payments`, { data: { amount_pence: 100, reference: uniq('BACS') } })).status()).toBe(403);
    expect((await mgr.post(`/api/admin/creative/bookings/${b.id}/cancel`, { data: { reason: 'nope' } })).status()).toBe(403);

    // A booking without its refunds
    const booking = (await (await mgr.get(`/api/admin/creative/bookings/${b.id}`)).json()).data;
    expect(booking.reference).toBe(b.reference);
    expect(booking.refunds).toBeUndefined();
    expect(booking).toMatchObject({ refundedPence: null, refundDuePence: null });

    // Confirming: a day whose costs need checking goes to an admin, without showing the margin
    await sql`UPDATE creative_production_days SET studio_pence = 5000000, margin_override_reason = NULL WHERE id = ${day.id}`;
    const blocked = await mgr.patch(`/api/admin/creative/days/${day.id}`, { data: { status: 'confirmed' } });
    expect(blocked.status()).toBe(409);
    const blockedBody = await blocked.json();
    expect(blockedBody.code).toBe('ADMIN_NEEDED');
    expect(JSON.stringify(blockedBody)).not.toMatch(/\d+%|£/);
    await sql`UPDATE creative_production_days SET studio_pence = 0 WHERE id = ${day.id}`;
    const confirmed = await mgr.patch(`/api/admin/creative/days/${day.id}`, { data: { status: 'confirmed' } });
    expect(confirmed.ok(), await confirmed.text()).toBeTruthy();

    // Quotations: no internal costs or margin; a manager's save keeps the admin's costs
    const q = await draftQuote(admin, owner.email, quoteVersion(testDate()));
    const quote = (await (await mgr.get(`/api/admin/creative/quotes/${q.id}`)).json()).data;
    expect(quote.versions[0]).toMatchObject({ internalCosts: [], margin: null });
    expect(JSON.stringify(quote)).not.toContain('SECRET-COST');
    const saved = await mgr.put(`/api/admin/creative/quotes/${q.id}/version`, { data: { ...quoteVersion(testDate()), internal_costs: [], discount_pence: 0 } });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    const kept = (await sql`SELECT internal_costs FROM creative_quotation_versions WHERE quotation_id = ${q.id} ORDER BY version DESC LIMIT 1`)[0].internal_costs;
    expect(JSON.stringify(kept)).toContain('SECRET-COST');

    // Call sheets for every day
    expect((await mgr.get(`/admin/call-sheets/${day.id}`)).status()).toBe(200);
    // Who the screens are for
    expect((await (await mgr.get('/api/admin/creative/viewer')).json()).data).toMatchObject({ role: 'manager', setup: false, money: false });
  });

  test('road managers see only the call sheets and garments of their crew days', async () => {
    test.slow();
    const admin = await adminApi();
    const roadUser = await createTeamUser('road_manager');
    const road = await teamApi(roadUser.email, roadUser.password);
    const a = await bookableDay(admin);
    const b = await bookableDay(admin);
    const owner = await customer();
    const mine = await paidBooking(owner.api, a.slug, a.sessions[0], { method: 'remote' });
    const other = await paidBooking(owner.api, b.slug, b.sessions[0], { method: 'remote' });
    const date = (await sql`SELECT to_char(starts_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD') AS d FROM creative_production_days WHERE id = ${a.day.id}`)[0].d as string;
    const crew = await admin.post(`/api/admin/creative/days/${a.day.id}/crew`, { data: crewBody(date, { user_id: roadUser.id, name: 'Rita Road', role: 'runner', status: 'booked' }) });
    expect(crew.status(), await crew.text()).toBe(201);

    // My productions: their day only, garments by reference and brand, no customer details
    const days = (await (await road.get('/api/admin/creative/my-days')).json()).data;
    expect(days.map((d: any) => d.id)).toEqual([a.day.id]);
    expect(days[0].garments.map((g: any) => g.reference)).toEqual([mine.reference]);
    expect(JSON.stringify(days)).not.toContain(owner.email);
    expect(await html(road, '/admin/productions')).not.toContain('Not found');

    // Garments on their day: see and handle; adding items stays with managers; another day: refused
    const base = (id: string) => `/api/admin/creative/bookings/${id}/garments`;
    expect((await road.get(base(mine.id))).status()).toBe(200);
    expect((await road.patch(base(mine.id), { data: { expected_on: date } })).status()).toBe(200);
    expect((await road.post(base(mine.id), { data: { name: 'Coat', sku: null, size: null, colour: null, quantity: 1, declared_value_pence: 1000, handling_notes: null } })).status()).toBe(403);
    expect((await road.get(base(other.id))).status()).toBe(403);
    expect((await road.patch(base(other.id), { data: { expected_on: date } })).status()).toBe(403);

    // Call sheets: their day only
    expect((await road.get(`/admin/call-sheets/${a.day.id}`)).status()).toBe(200);
    expect((await road.get(`/admin/call-sheets/${b.day.id}`)).status()).toBe(404);

    // Nothing else of Creative
    for (const path of [`/api/admin/creative/bookings/${mine.id}`, '/api/admin/creative/bookings', `/api/admin/creative/days/${a.day.id}`, '/api/admin/creative/quotes', '/api/admin/creative/money-owed', '/api/admin/creative/viewer', '/api/admin/creative/enquiries']) {
      expect((await road.get(path)).status(), path).toBe(403);
    }
    // Taken off the crew: the day goes too
    const assignmentId = (await sql`SELECT id FROM creative_assignments WHERE day_id = ${a.day.id} AND user_id = ${roadUser.id}`)[0].id as string;
    await sql`UPDATE creative_assignments SET status = 'cancelled' WHERE id = ${assignmentId}`;
    expect((await (await road.get('/api/admin/creative/my-days')).json()).data).toEqual([]);
    expect((await road.get(base(mine.id))).status()).toBe(403);
  });

  test('money owed: balances and requests for managers, refunds due for admins too', async () => {
    test.slow();
    const admin = await adminApi();
    const managerUser = await createTeamUser('manager');
    const mgr = await teamApi(managerUser.email, managerUser.password);
    const { slug, sessions } = await bookableDay(admin);
    const owner = await customer();
    const late = await paidBooking(owner.api, slug, sessions[0]);
    const soon = await paidBooking(owner.api, slug, sessions[1]);
    const gone = await paidBooking(owner.api, slug, sessions[2]);
    await sql`UPDATE creative_bookings SET payment_deadline = now() - interval '1 day' WHERE id = ${late.id}`;
    await sql`UPDATE creative_bookings SET payment_deadline = now() + interval '3 days' WHERE id = ${soon.id}`;
    const req = await admin.post(`/api/admin/creative/bookings/${soon.id}/payment-requests`, { data: { reason: 'Additional edit', amount_pence: 2_500, due_date: londonDay(-2 * 86_400_000) } });
    expect(req.status(), await req.text()).toBe(201);
    expect((await admin.post(`/api/admin/creative/bookings/${gone.id}/cancel`, { data: { reason: 'Customer asked' } })).ok()).toBeTruthy();

    const mine = (lines: any[]) => lines.filter((l) => [late.reference, soon.reference, gone.reference].includes(l.reference));
    const forAdmin = (await (await admin.get('/api/admin/creative/money-owed')).json()).data;
    expect(forAdmin.refundsShown).toBe(true);
    const lines = mine(forAdmin.lines);
    expect(lines.find((l: any) => l.kind === 'balance' && l.reference === late.reference)).toMatchObject({ state: 'overdue', amountPence: late.totalPence - late.paidPence });
    expect(lines.find((l: any) => l.kind === 'balance' && l.reference === soon.reference)).toMatchObject({ state: 'due_soon' });
    expect(lines.find((l: any) => l.kind === 'request')).toMatchObject({ reference: soon.reference, amountPence: 2_500, state: 'overdue', reason: 'Additional edit' });
    expect(lines.find((l: any) => l.kind === 'refund')).toMatchObject({ reference: gone.reference, amountPence: gone.paidPence });
    expect(lines.find((l: any) => l.kind === 'balance' && l.reference === gone.reference)).toBeUndefined();

    const forMgr = (await (await mgr.get('/api/admin/creative/money-owed')).json()).data;
    expect(forMgr.refundsShown).toBe(false);
    expect(forMgr.lines.filter((l: any) => l.kind === 'refund')).toEqual([]);
    expect(mine(forMgr.lines).map((l: any) => l.kind).sort()).toEqual(['balance', 'balance', 'request']);

    // Paying clears it
    const pay = await owner.api.post(`/api/creative/bookings/${late.reference}/pay`);
    expect(pay.ok(), await pay.text()).toBeTruthy();
    const checkoutId = (await pay.json()).data.url.split('/pay/')[1] as string;
    await settle(checkoutId, 'paid');
    await webhook(checkoutId);
    const after = mine((await (await admin.get('/api/admin/creative/money-owed')).json()).data.lines);
    expect(after.find((l: any) => l.reference === late.reference)).toBeUndefined();
  });

  test('the customer’s progress runs to Ready for production, then Production completed', async () => {
    const admin = await adminApi();
    const { slug, day, sessions } = await bookableDay(admin);
    const owner = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0], { payment_choice: 'full' });
    const page = () => html(owner.api, `/creative/bookings/${b.reference}`);
    let text = await page();
    expect(text).toContain('Ready for production');
    expect(text).not.toContain('Done: </span>Ready for production');
    // Confirmed, paid in full and the brief approved: ready
    await sql`UPDATE creative_production_days SET status = 'confirmed' WHERE id = ${day.id}`;
    await sql`INSERT INTO creative_briefs (booking_id, status) VALUES (${b.id}, 'approved') ON CONFLICT (booking_id) DO UPDATE SET status = 'approved'`;
    text = await page();
    expect(text).toContain('Done: </span>Ready for production');
    expect(text).not.toContain('Done: </span>Production completed');
    await sql`UPDATE creative_production_days SET status = 'completed' WHERE id = ${day.id}`;
    text = await page();
    expect(text).toContain('Done: </span>Production completed');
  });
});

// ---------------------------------------------------------------------------
// Step 5a: media storage and proof galleries
// ---------------------------------------------------------------------------

/** A JPEG of this size, as the editor's browser would make it */
const jpegOf = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 180, g: 160, b: 120 } } }).jpeg({ quality: 80 }).toBuffer();
const VIDEO_HEAD = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
const storedKeys = async () => ((await (await fetch(`${S3_MOCK}/__objects`)).json()) as { key: string }[]).map((o) => o.key);
const putTo = (url: string, body: Buffer, type: string) => fetch(url, { method: 'PUT', body: new Uint8Array(body), headers: { 'content-type': type } });

async function addImageProof(staff: APIRequestContext, bookingId: string, name = 'look.jpg') {
  const preview = await jpegOf(1600, 1200);
  const thumb = await jpegOf(600, 450);
  const reg = await staff.post(`/api/admin/creative/bookings/${bookingId}/gallery/proofs`, {
    data: { kind: 'image', filename: name, content_type: 'image/jpeg', size: preview.length, width: 1600, height: 1200, thumb_size: thumb.length },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  const r = (await reg.json()).data;
  expect((await putTo(r.upload.url, preview, 'image/jpeg')).status).toBe(200);
  expect((await putTo(r.thumbUpload.url, thumb, 'image/jpeg')).status).toBe(200);
  const done = await staff.post(`/api/admin/creative/bookings/${bookingId}/gallery/proofs/${r.id}/confirm`);
  expect(done.status(), await done.text()).toBe(200);
  return { id: r.id as string, reference: r.reference as string, gallery: (await done.json()).data };
}

test.describe('Creative proof galleries', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('staff upload previews straight to storage, and the site checks what arrived', async () => {
    test.slow();
    const admin = await adminApi();
    const { slug, sessions } = await bookableDay(admin);
    const owner = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0]);
    const base = `/api/admin/creative/bookings/${b.id}/gallery`;

    // An image: preview and thumbnail go to storage, never through the site
    const first = await addImageProof(admin, b.id);
    expect(first.reference).toBe(`${b.reference}-001`);
    const p = first.gallery.proofs[0];
    expect(p).toMatchObject({ reference: `${b.reference}-001`, kind: 'image', status: 'ready', width: 1600, height: 1200, hidden: false });
    expect(new URL(p.url).origin).toBe(S3_MOCK);
    expect(first.gallery.editingStatus).toBe('editing');
    const shown = await fetch(p.url);
    expect(shown.status).toBe(200);
    expect(shown.headers.get('content-type')).toBe('image/jpeg');
    // Links are signed: changed or unsigned ones are refused by storage
    expect((await fetch(p.url.replace('X-Amz-Expires=900', 'X-Amz-Expires=99999'))).status).toBe(403);
    expect((await fetch(p.url.split('?')[0])).status).toBe(403);

    // A video preview, recognised by its first bytes
    const video = Buffer.concat([VIDEO_HEAD, Buffer.alloc(2048, 1)]);
    const vreg = (await (await admin.post(`${base}/proofs`, { data: { kind: 'video', filename: 'reel.mp4', content_type: 'video/mp4', size: video.length } })).json()).data;
    expect(vreg.thumbUpload).toBeNull();
    // The upload link only takes the declared size and type
    expect((await putTo(vreg.upload.url, Buffer.concat([video, Buffer.alloc(10)]), 'video/mp4')).status).toBe(403);
    expect((await putTo(vreg.upload.url, video, 'text/html')).status).toBe(403);
    expect((await putTo(vreg.upload.url, video, 'video/mp4')).status).toBe(200);
    expect((await admin.post(`${base}/proofs/${vreg.id}/confirm`)).status()).toBe(200);

    // Something else dressed as a JPEG is refused, and removed with its files
    const fake = Buffer.from('<html><script>alert(1)</script></html>'.padEnd(5000, ' '));
    const freg = (await (await admin.post(`${base}/proofs`, { data: { kind: 'image', filename: 'x.jpg', content_type: 'image/jpeg', size: fake.length, width: 800, height: 600, thumb_size: fake.length } })).json()).data;
    await putTo(freg.upload.url, fake, 'image/jpeg');
    await putTo(freg.thumbUpload.url, fake, 'image/jpeg');
    const refused = await admin.post(`${base}/proofs/${freg.id}/confirm`);
    expect(refused.status()).toBe(400);
    expect((await refused.json()).code).toBe('PROOF_UPLOAD_INVALID');
    expect((await sql`SELECT count(*)::int AS n FROM creative_proofs WHERE id = ${freg.id}`)[0].n).toBe(0);
    expect((await storedKeys()).some((k) => k.includes(freg.id))).toBe(false);
    // Declared dimensions that don't match the file are refused too
    const wrong = await jpegOf(1000, 1000);
    const thumb = await jpegOf(600, 600);
    const wreg = (await (await admin.post(`${base}/proofs`, { data: { kind: 'image', filename: 'w.jpg', content_type: 'image/jpeg', size: wrong.length, width: 1200, height: 1000, thumb_size: thumb.length } })).json()).data;
    await putTo(wreg.upload.url, wrong, 'image/jpeg');
    await putTo(wreg.thumbUpload.url, thumb, 'image/jpeg');
    expect((await admin.post(`${base}/proofs/${wreg.id}/confirm`)).status()).toBe(400);
    // Never uploaded
    const nreg = (await (await admin.post(`${base}/proofs`, { data: { kind: 'video', filename: 'n.mp4', content_type: 'video/mp4', size: 100 } })).json()).data;
    expect((await admin.post(`${base}/proofs/${nreg.id}/confirm`)).status()).toBe(400);
    // Full-size images and other types are refused before any upload
    expect((await admin.post(`${base}/proofs`, { data: { kind: 'image', filename: 'big.jpg', content_type: 'image/jpeg', size: 1000, width: 6000, height: 4000, thumb_size: 100 } })).status()).toBe(400);
    expect((await admin.post(`${base}/proofs`, { data: { kind: 'image', filename: 'p.png', content_type: 'image/png', size: 1000, width: 100, height: 100, thumb_size: 100 } })).status()).toBe(400);
    expect((await admin.post(`${base}/proofs`, { data: { kind: 'video', filename: 'big.mp4', content_type: 'video/mp4', size: 600 * 1024 * 1024 } })).status()).toBe(400);

    // Managers upload too; road managers don't
    const mgr = await createTeamUser('manager');
    await addImageProof(await teamApi(mgr.email, mgr.password), b.id, 'by-manager.jpg');
    const road = await createTeamUser('road_manager');
    const roadApi = await teamApi(road.email, road.password);
    expect((await roadApi.get(base)).status()).toBe(403);
    expect((await roadApi.post(`${base}/proofs`, { data: { kind: 'video', filename: 'r.mp4', content_type: 'video/mp4', size: 100 } })).status()).toBe(403);

    // Order, hide and remove (removing deletes the files)
    const g = (await (await admin.get(base)).json()).data;
    expect(g.proofs.map((x: any) => x.number)).toEqual([1, 2, 3]);
    const moved = (await (await admin.patch(`${base}/proofs/${g.proofs[2].id}`, { data: { move: 'earlier' } })).json()).data;
    expect(moved.proofs.map((x: any) => x.number)).toEqual([1, 3, 2]);
    const key = (await sql`SELECT object_key FROM creative_proofs WHERE id = ${g.proofs[1].id}`)[0].object_key as string;
    expect(await storedKeys()).toContain(key);
    expect((await admin.delete(`${base}/proofs/${g.proofs[1].id}`)).ok()).toBeTruthy();
    expect(await storedKeys()).not.toContain(key);

    // Uploads never confirmed are cleared by the hourly job after a day
    const stale = (await (await admin.post(`${base}/proofs`, { data: { kind: 'video', filename: 's.mp4', content_type: 'video/mp4', size: video.length } })).json()).data;
    await putTo(stale.upload.url, video, 'video/mp4');
    await sql`UPDATE creative_proofs SET created_at = now() - interval '2 days' WHERE id = ${stale.id}`;
    expect((await runCreativeChecks()).proofUploadsRemoved).toBeGreaterThanOrEqual(1);
    expect((await sql`SELECT count(*)::int AS n FROM creative_proofs WHERE id = ${stale.id}`)[0].n).toBe(0);
    expect((await storedKeys()).some((k) => k.includes(stale.id))).toBe(false);
  });

  test('the customer sees an open gallery on their own booking only, and can favourite and comment', async () => {
    test.slow();
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { slug, day, sessions } = await bookableDay(admin);
    const owner = await customer();
    const b = await paidBooking(owner.api, slug, sessions[0]);
    const base = `/api/admin/creative/bookings/${b.id}/gallery`;
    const mine = `/api/creative/bookings/${b.reference}/gallery`;
    const one = await addImageProof(admin, b.id);
    const two = await addImageProof(admin, b.id);

    // Not before the production is completed, and not to the customer until opened
    const early = await admin.patch(base, { data: { action: 'open' } });
    expect(early.status()).toBe(409);
    expect((await early.json()).error).toMatch(/completed/);
    expect((await owner.api.get(mine)).status()).toBe(409);
    expect(await html(owner.api, `/creative/bookings/${b.reference}/proofs`)).toContain('aren’t open at the moment');

    await sql`UPDATE creative_production_days SET status = 'completed' WHERE id = ${day.id}`;
    await sql`INSERT INTO creative_briefs (booking_id, status) VALUES (${b.id}, 'approved') ON CONFLICT (booking_id) DO UPDATE SET status = 'approved'`;
    await admin.patch(`${base}/proofs/${two.id}`, { data: { hidden: true } });
    expect((await admin.patch(base, { data: { action: 'open', selection_due_at: new Date(Date.now() - 1000).toISOString() } })).status()).toBe(409);
    const opened = await admin.patch(base, { data: { action: 'open' } });
    expect(opened.ok(), await opened.text()).toBeTruthy();
    const og = (await opened.json()).data;
    expect(og).toMatchObject({ status: 'open', editingStatus: 'proofs_ready' });
    expect(Math.abs(new Date(og.selectionDueAt).getTime() - (Date.now() + 7 * 86_400_000))).toBeLessThan(120_000);

    // The customer sees only what's shown to them, through signed links
    const g = (await (await owner.api.get(mine)).json()).data;
    expect(g.proofs.map((p: any) => p.reference)).toEqual([one.reference]);
    expect(JSON.stringify(g)).not.toMatch(/filename|object_key|look\.jpg/);
    expect((await fetch(g.proofs[0].url)).status).toBe(200);
    expect((await fetch(g.proofs[0].thumbUrl)).status).toBe(200);
    const page = await html(owner.api, `/creative/bookings/${b.reference}`);
    expect(page).toContain('data-testid="proofs-card"');
    expect(page).toContain('Done: </span>Editing in progress');
    expect(page).toContain('Now: </span>Proof gallery available');
    expect(await html(owner.api, `/creative/bookings/${b.reference}/proofs`)).toContain('watermarked previews');

    // Favourites and comments; a comment tells the team
    const pid = g.proofs[0].id;
    const fav = (await (await owner.api.patch(`${mine}/proofs/${pid}`, { data: { favourite: true } })).json()).data;
    expect(fav.proofs[0].favourite).toBe(true);
    expect((await owner.api.patch(`${mine}/proofs/${pid}`, { data: { comment: 'x'.repeat(1001) } })).status()).toBe(400);
    const commented = (await (await owner.api.patch(`${mine}/proofs/${pid}`, { data: { comment: 'Love this one, a little brighter please' } })).json()).data;
    expect(commented.proofs[0].comment).toBe('Love this one, a little brighter please');
    expect(await notificationsFor(watcher.id, `creative_proof_comment:${one.reference}:`)).toBe(1);
    const staffView = (await (await admin.get(base)).json()).data;
    expect(staffView.proofs.find((p: any) => p.id === pid)).toMatchObject({ favourite: true, comment: 'Love this one, a little brighter please' });
    // A hidden proof can't be touched by the customer
    expect((await owner.api.patch(`${mine}/proofs/${two.id}`, { data: { favourite: true } })).status()).toBe(404);

    // Nobody else (Spec A test 30)
    const stranger = await customer('E2E Stranger');
    expect((await stranger.api.get(mine)).status()).toBe(404);
    expect((await stranger.api.patch(`${mine}/proofs/${pid}`, { data: { favourite: false } })).status()).toBe(404);
    expect((await (await anonymousApi()).get(mine)).status()).toBe(401);
    const road = await createTeamUser('road_manager');
    expect((await (await teamApi(road.email, road.password)).get(base)).status()).toBe(403);
    // A stranger's booking page for it is not found either
    expect((await stranger.api.get(`/creative/bookings/${b.reference}/proofs`)).status()).toBe(404);

    // Closing takes it away again
    const closed = (await (await admin.patch(base, { data: { action: 'close' } })).json()).data;
    expect(closed).toMatchObject({ status: 'closed', editingStatus: 'editing' });
    expect((await owner.api.get(mine)).status()).toBe(409);
    expect((await owner.api.patch(`${mine}/proofs/${pid}`, { data: { favourite: false } })).status()).toBe(409);
  });
});

// ---------------------------------------------------------------------------
// Step 5b: selections and paid extra edits
// ---------------------------------------------------------------------------

/** A reserved booking whose day is completed, with `images` proofs (and a video) in an open gallery */
async function openGallery(admin: APIRequestContext, images: number, pkgOver: Record<string, unknown> = {}) {
  const { slug, day, sessions } = await bookableDay(admin, {}, pkgOver);
  const owner = await customer();
  const b = await paidBooking(owner.api, slug, sessions[0]);
  const proofs: string[] = [];
  for (let i = 0; i < images; i++) proofs.push((await addImageProof(admin, b.id, `look-${i + 1}.jpg`)).id);
  const video = Buffer.concat([VIDEO_HEAD, Buffer.alloc(512, 1)]);
  const base = `/api/admin/creative/bookings/${b.id}/gallery`;
  const v = (await (await admin.post(`${base}/proofs`, { data: { kind: 'video', filename: 'reel.mp4', content_type: 'video/mp4', size: video.length } })).json()).data;
  await putTo(v.upload.url, video, 'video/mp4');
  expect((await admin.post(`${base}/proofs/${v.id}/confirm`)).ok()).toBeTruthy();
  await sql`UPDATE creative_production_days SET status = 'completed' WHERE id = ${day.id}`;
  const opened = await admin.patch(base, { data: { action: 'open' } });
  expect(opened.ok(), await opened.text()).toBeTruthy();
  return { b, owner, proofs, videoId: v.id as string, base, mine: `/api/creative/bookings/${b.reference}/gallery` };
}

test.describe('Creative selections', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('choosing within and beyond the allowance, and paying for extra edits (Spec A tests 23, 27, 28)', async () => {
    test.slow();
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { b, owner, proofs, videoId, base, mine } = await openGallery(admin, 8);
    const choose = (id: string, selected = true) => owner.api.patch(`${mine}/proofs/${id}`, { data: { selected } });
    const view = async () => (await (await owner.api.get(mine)).json()).data;

    // The package includes 5 photographs
    let g = await view();
    expect(g.selection).toMatchObject({ allowance: { included: 5, paidExtras: 0, total: 5 }, selected: 0, over: 0, state: 'choosing', canChoose: true });
    expect((await choose(videoId)).status()).toBe(400);
    expect((await owner.api.post(`${mine}/selection`, { data: { action: 'send' } })).status()).toBe(400);

    // 7 chosen: 2 over, priced at the cheapest mix (2 × £20)
    for (const id of proofs.slice(0, 7)) expect((await choose(id)).ok()).toBeTruthy();
    g = await view();
    expect(g.selection).toMatchObject({ selected: 7, over: 2, estimate: { photos: 2, pence: 4000 } });
    // A complimentary proof doesn't count
    await admin.patch(`${base}/proofs/${proofs[0]}`, { data: { complimentary: true } });
    g = await view();
    expect(g.selection).toMatchObject({ selected: 6, complimentary: 1, over: 1, estimate: { pence: 2000 } });
    // What staff set replaces the package's allowance; and back again
    expect((await (await admin.patch(base, { data: { action: 'allowance', included: 3 } })).json()).data.selection).toMatchObject({ allowance: { included: 3 }, overridden: true, over: 3 });
    expect((await view()).selection.estimate.pence).toBe(6000);
    await admin.patch(base, { data: { action: 'allowance', included: null } });

    // Sent with 1 over: a payment request for it; nothing can change meanwhile
    const sent = await owner.api.post(`${mine}/selection`, { data: { action: 'send' } });
    expect(sent.ok(), await sent.text()).toBeTruthy();
    expect((await sent.json()).data.selection).toMatchObject({ state: 'awaiting_payment', extraPhotos: 1, extraPence: 2000, canChoose: false, canReopen: true });
    expect((await choose(proofs[7])).status()).toBe(409);
    expect(await notificationsFor(watcher.id, `creative_selection:${b.id}:`)).toBe(1);
    expect((await (await admin.get(base)).json()).data.editingStatus).toBe('selection_submitted');
    const firstRequest = (await sql`SELECT request_id FROM creative_galleries WHERE booking_id = ${b.id}`)[0].request_id as string;
    expect((await sql`SELECT reason, amount_pence, status FROM creative_payment_requests WHERE id = ${firstRequest}`)[0]).toMatchObject({ reason: '1 additional edited photograph', amount_pence: 2000, status: 'open' });
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('1 additional edited photograph');

    // Changing their mind cancels the unpaid request
    const changed = await owner.api.post(`${mine}/selection`, { data: { action: 'change' } });
    expect((await changed.json()).data.selection).toMatchObject({ state: 'choosing', canChoose: true, request: null });
    expect((await sql`SELECT status FROM creative_payment_requests WHERE id = ${firstRequest}`)[0].status).toBe('cancelled');

    // 8 chosen, none free: 3 over, £60; the extra editing waits for payment
    await admin.patch(`${base}/proofs/${proofs[0]}`, { data: { complimentary: false } });
    await choose(proofs[7]);
    const again = (await (await owner.api.post(`${mine}/selection`, { data: { action: 'send' } })).json()).data.selection;
    expect(again).toMatchObject({ state: 'awaiting_payment', extraPhotos: 3, extraPence: 6000, request: { status: 'open', amountPence: 6000 } });
    expect((await (await admin.get(base)).json()).data.selection.state).toBe('awaiting_payment');
    const before = await getBooking(owner.api, b.reference);
    const pay = await owner.api.post(`/api/creative/bookings/${b.reference}/payment-requests/${again.request.id}`);
    expect(pay.ok(), await pay.text()).toBeTruthy();
    const checkout = (await pay.json()).data.url.split('/pay/')[1] as string;
    await settle(checkout, 'paid');
    await webhook(checkout);
    g = await view();
    expect(g.selection).toMatchObject({ state: 'paid', canReopen: false, allowance: { total: 8, paidExtras: 3 } });
    const after = await getBooking(owner.api, b.reference);
    expect(after.totalPence).toBe(before.totalPence + 6000);
    expect(after.items.find((i: any) => i.kind === 'extra').name).toBe('3 additional edited photographs');
    // Paid can't be taken back by the customer
    expect((await owner.api.post(`${mine}/selection`, { data: { action: 'change' } })).status()).toBe(409);

    // Staff reopen: what was paid stays paid
    const reopened = (await (await admin.patch(base, { data: { action: 'reopen_selection' } })).json()).data;
    expect(reopened.selection).toMatchObject({ state: 'choosing', allowance: { total: 8, paidExtras: 3 }, over: 0 });
    expect(reopened.editingStatus).toBe('proofs_ready');
    const resent = (await (await owner.api.post(`${mine}/selection`, { data: { action: 'send' } })).json()).data.selection;
    expect(resent).toMatchObject({ state: 'sent', extraPhotos: 0, request: null });
  });

  test('deadlines, reminders, a price to confirm, and nobody else', async () => {
    test.slow();
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    // A package whose only add-on isn't photographs: going over can't be priced online
    const video = (await sql`SELECT id FROM creative_addons WHERE slug = 'extra-video'`)[0].id as string;
    const { b, owner, proofs, base, mine } = await openGallery(admin, 3, { photos: 1, addon_ids: [video] });
    await owner.api.patch(`${mine}/proofs/${proofs[0]}`, { data: { selected: true } });
    await owner.api.patch(`${mine}/proofs/${proofs[1]}`, { data: { selected: true } });
    let g = (await (await owner.api.get(mine)).json()).data;
    expect(g.selection).toMatchObject({ allowance: { total: 1 }, over: 1, estimate: null });

    // Nobody else
    const stranger = await customer('E2E Stranger');
    expect((await stranger.api.post(`${mine}/selection`, { data: { action: 'send' } })).status()).toBe(404);
    expect((await stranger.api.patch(`${mine}/proofs/${proofs[2]}`, { data: { selected: true } })).status()).toBe(404);
    const road = await createTeamUser('road_manager');
    expect((await (await teamApi(road.email, road.password)).patch(base, { data: { action: 'allowance', included: 50 } })).status()).toBe(403);
    await admin.patch(`${base}/proofs/${proofs[2]}`, { data: { hidden: true } });
    expect((await owner.api.patch(`${mine}/proofs/${proofs[2]}`, { data: { selected: true } })).status()).toBe(404);

    // Reminders: once within a day of the deadline, once when it passes
    await sql`UPDATE creative_galleries SET selection_due_at = now() + interval '2 hours' WHERE booking_id = ${b.id}`;
    await runCreativeChecks();
    await runCreativeChecks();
    expect(await notificationsFor(watcher.id, `creative_selection_due:${b.id}:`)).toBe(1);
    await sql`UPDATE creative_galleries SET selection_due_at = now() - interval '1 minute' WHERE booking_id = ${b.id}`;
    await runCreativeChecks();
    await runCreativeChecks();
    expect(await notificationsFor(watcher.id, `creative_selection_lapsed:${b.id}:`)).toBe(1);
    // After the deadline nothing changes
    expect((await owner.api.patch(`${mine}/proofs/${proofs[0]}`, { data: { selected: false } })).status()).toBe(409);
    expect((await owner.api.post(`${mine}/selection`, { data: { action: 'send' } })).status()).toBe(409);
    expect((await (await owner.api.get(mine)).json()).data.selection.canChoose).toBe(false);

    // Staff extend it: sent with a price to confirm, no payment asked
    const extended = await admin.patch(base, { data: { action: 'open', selection_due_at: new Date(Date.now() + 3 * 86_400_000).toISOString() } });
    expect(extended.ok(), await extended.text()).toBeTruthy();
    const sent = (await (await owner.api.post(`${mine}/selection`, { data: { action: 'send' } })).json()).data.selection;
    expect(sent).toMatchObject({ state: 'price_to_confirm', request: null, canReopen: true });
    expect((await sql`SELECT count(*)::int AS n FROM creative_payment_requests WHERE booking_id = ${b.id}`)[0].n).toBe(0);
    g = (await (await admin.get(base)).json()).data;
    expect(g.selection.state).toBe('price_to_confirm');
    // Staff give the extra one free instead: the customer sends again within the allowance
    await admin.patch(base, { data: { action: 'reopen_selection' } });
    await admin.patch(`${base}/proofs/${proofs[1]}`, { data: { complimentary: true } });
    const ok = (await (await owner.api.post(`${mine}/selection`, { data: { action: 'send' } })).json()).data.selection;
    expect(ok).toMatchObject({ state: 'sent', selected: 1, complimentary: 1, over: 0 });
  });
});

// ---------------------------------------------------------------------------
// Step 5c: final delivery
// ---------------------------------------------------------------------------

const TIFF = (n: number) => Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0x00]), Buffer.alloc(n, 9)]);

/** Upload a final; returns its id */
async function addFinal(staff: APIRequestContext, bookingId: string, filename: string, body: Buffer, type = 'image/tiff', extra: Record<string, unknown> = {}) {
  const base = `/api/admin/creative/bookings/${bookingId}/finals`;
  const reg = await staff.post(base, { data: { filename, content_type: type, size: body.length, ...extra } });
  expect(reg.status(), await reg.text()).toBe(201);
  const r = (await reg.json()).data;
  expect((await putTo(r.upload.url, body, type)).status).toBe(200);
  const done = await staff.post(`${base}/${r.id}/confirm`);
  return { id: r.id as string, res: done };
}

test.describe('Creative final delivery', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('finals are checked, reviewed, approved and downloaded only by their customer (Spec A tests 29, 30)', async () => {
    test.slow();
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { b, owner, proofs, mine } = await openGallery(admin, 3);
    // The customer chooses two and sends (within the allowance)
    for (const id of proofs.slice(0, 2)) await owner.api.patch(`${mine}/proofs/${id}`, { data: { selected: true } });
    expect((await owner.api.post(`${mine}/selection`, { data: { action: 'send' } })).ok()).toBeTruthy();
    const base = `/api/admin/creative/bookings/${b.id}/finals`;
    const content = `/api/creative/bookings/${b.reference}/content`;

    // A file that isn't what it says is refused and removed
    const before = await storedKeys();
    const fake = await addFinal(admin, b.id, 'fake.tif', Buffer.from('not really a tiff at all'));
    expect(fake.res.status()).toBe(400);
    expect((await storedKeys()).filter((k) => !before.includes(k))).toHaveLength(0);

    // Two finals, one named after its proof (linked automatically), one linked by hand
    const first = TIFF(4096);
    const one = await addFinal(admin, b.id, `${b.reference}-001 final.tif`, first);
    expect(one.res.ok(), await one.res.text()).toBeTruthy();
    const two = await addFinal(admin, b.id, 'DSC_0042.mp4', Buffer.concat([VIDEO_HEAD, Buffer.alloc(2048, 3)]), 'video/mp4');
    expect(two.res.ok()).toBeTruthy();
    let d = (await (await admin.get(base)).json()).data;
    expect(d.finals.map((f: any) => f.proofReference)).toEqual([`${b.reference}-001`, null]);
    expect(d.missing).toEqual([`${b.reference}-002`]);
    d = (await (await admin.patch(`${base}/${two.id}`, { data: { proof_id: proofs[1] } })).json()).data;
    expect(d.missing).toEqual([]);

    // Nothing for the customer before approval
    expect((await owner.api.get(content)).status()).toBe(409);
    expect((await owner.api.post(`${content}/${one.id}/link`)).status()).toBe(404);
    expect(await html(owner.api, `/creative/bookings/${b.reference}/content`)).toContain('isn’t ready yet');

    // Sent for review: the team is told; the journey shows the review
    expect((await admin.patch(base, { data: { action: 'request_review' } })).ok()).toBeTruthy();
    expect(await notificationsFor(watcher.id, `creative_finals_review:${b.id}:`)).toBe(1);
    expect((await (await admin.get(`/api/admin/creative/bookings/${b.id}/gallery`)).json()).data.editingStatus).toBe('final_review');

    // Not paid in full: refused
    await sql`UPDATE creative_bookings SET payment_status = 'deposit_paid' WHERE id = ${b.id}`;
    const refused = await admin.patch(base, { data: { action: 'approve' } });
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error).toContain('paid in full');
    await sql`UPDATE creative_bookings SET payment_status = 'paid' WHERE id = ${b.id}`;

    // Road managers can't touch finals
    const road = await createTeamUser('road_manager');
    const roadApi = await teamApi(road.email, road.password);
    expect((await roadApi.get(base)).status()).toBe(403);
    expect((await roadApi.patch(base, { data: { action: 'approve' } })).status()).toBe(403);

    const approved = await admin.patch(base, { data: { action: 'approve' } });
    expect(approved.ok(), await approved.text()).toBeTruthy();
    expect((await approved.json()).data).toMatchObject({ editingStatus: 'delivered', blocked: 'There are no new files to approve' });

    // The customer sees both and downloads the same bytes
    const mineNow = (await (await owner.api.get(content)).json()).data;
    expect(mineNow.files.map((f: any) => f.filename)).toEqual([`${b.reference}-001 final.tif`, 'DSC_0042.mp4']);
    const link = (await (await owner.api.post(`${content}/${one.id}/link`)).json()).data;
    const got = await fetch(link.url);
    expect(got.status).toBe(200);
    expect(Buffer.from(await got.arrayBuffer()).equals(first)).toBe(true);
    expect(got.headers.get('content-disposition')).toContain('attachment');
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('2 ready to download');

    // Another customer: nothing at all
    const stranger = await customer('E2E Stranger');
    expect((await stranger.api.get(content)).status()).toBe(404);
    expect((await stranger.api.post(`${content}/${one.id}/link`)).status()).toBe(404);
    expect((await stranger.api.post(`${content}/revisions`, { data: { comment: 'Let me in' } })).status()).toBe(404);
    expect((await stranger.api.get(`/api/creative/bookings/${b.reference}/gallery`)).status()).toBe(404);
    // A link from one booking's file through another booking's address is refused too
    const theirs = await openGallery(admin, 1);
    expect((await theirs.owner.api.post(`/api/creative/bookings/${theirs.b.reference}/content/${one.id}/link`)).status()).toBe(404);
  });

  test('a change request, a replacement kept back until approved, and the old file removed', async () => {
    test.slow();
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    const { b, owner } = await openGallery(admin, 1);
    await sql`UPDATE creative_bookings SET payment_status = 'paid' WHERE id = ${b.id}`; // the balance, as if paid
    const base = `/api/admin/creative/bookings/${b.id}/finals`;
    const content = `/api/creative/bookings/${b.reference}/content`;
    const original = await addFinal(admin, b.id, 'look.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(900, 1)]), 'image/png');
    // Not before the production day is marked completed
    await sql`UPDATE creative_production_days SET status = 'confirmed' WHERE id = (SELECT day_id FROM creative_bookings WHERE id = ${b.id})`;
    const early = await admin.patch(base, { data: { action: 'approve' } });
    expect(early.status()).toBe(409);
    expect((await early.json()).error).toContain('marked completed');
    await sql`UPDATE creative_production_days SET status = 'completed' WHERE id = (SELECT day_id FROM creative_bookings WHERE id = ${b.id})`;
    expect((await admin.patch(base, { data: { action: 'approve' } })).ok()).toBeTruthy();
    const oldKey = (await sql`SELECT object_key FROM creative_finals WHERE id = ${original.id}`)[0].object_key as string;

    // One open request at a time; the team is told
    const asked = await owner.api.post(`${content}/revisions`, { data: { comment: 'Could the background be a little warmer?', final_id: original.id } });
    expect(asked.status(), await asked.text()).toBe(201);
    expect((await asked.json()).data).toMatchObject({ canAskRevision: false, revisions: [{ about: 'look.png', status: 'open' }] });
    expect((await owner.api.post(`${content}/revisions`, { data: { comment: 'And another thing' } })).status()).toBe(409);
    const revisionId = (await sql`SELECT id FROM creative_revision_requests WHERE booking_id = ${b.id}`)[0].id as string;
    expect(await notificationsFor(watcher.id, `creative_revision:${revisionId}`)).toBe(1);

    // A replacement stays hidden until approved; the original is still there meanwhile
    const replacement = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(950, 2)]);
    const r = await addFinal(admin, b.id, 'look warmer.png', replacement, 'image/png', { replaces_id: original.id });
    expect(r.res.ok()).toBeTruthy();
    expect((await (await owner.api.get(content)).json()).data.files.map((f: any) => f.filename)).toEqual(['look.png']);
    expect((await owner.api.post(`${content}/${r.id}/link`)).status()).toBe(404);

    // Answered, approved: the customer has the new file only, and the old one is gone from storage
    expect((await admin.patch(`${base}/revisions/${revisionId}`, { data: { answer: 'Done: warmer background attached.' } })).ok()).toBeTruthy();
    expect((await admin.patch(`${base}/revisions/${revisionId}`, { data: { answer: 'Again' } })).status()).toBe(409);
    expect((await admin.patch(base, { data: { action: 'approve' } })).ok()).toBeTruthy();
    const now = (await (await owner.api.get(content)).json()).data;
    expect(now.files.map((f: any) => f.filename)).toEqual(['look warmer.png']);
    expect(now).toMatchObject({ canAskRevision: true, revisions: [{ status: 'answered', answer: 'Done: warmer background attached.' }] });
    expect(await storedKeys()).not.toContain(oldKey);
    const link = (await (await owner.api.post(`${content}/${r.id}/link`)).json()).data;
    expect(Buffer.from(await (await fetch(link.url)).arrayBuffer()).equals(replacement)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Step 5d: licences and completion
// ---------------------------------------------------------------------------

/** A completed day's booking, paid in full, with one final delivered */
async function deliveredBooking(admin: APIRequestContext, beforeApprove?: (g: Awaited<ReturnType<typeof openGallery>>) => Promise<void>) {
  const g = await openGallery(admin, 1);
  await sql`UPDATE creative_bookings SET payment_status = 'paid' WHERE id = ${g.b.id}`; // the balance, as if paid
  const f = await addFinal(admin, g.b.id, `${g.b.reference}-001.tif`, TIFF(2048));
  expect(f.res.ok()).toBeTruthy();
  if (beforeApprove) await beforeApprove(g);
  const ok = await admin.patch(`/api/admin/creative/bookings/${g.b.id}/finals`, { data: { action: 'approve' } });
  expect(ok.ok(), await ok.text()).toBeTruthy();
  return { ...g, finalId: f.id };
}

const londonToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const plusMonths = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  const t = m - 1 + n;
  const last = new Date(Date.UTC(y + Math.floor(t / 12), (t % 12) + 1, 0)).getUTCDate();
  return `${y + Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};

test.describe('Creative licences and completion', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('the licence starts at delivery, extended usage is priced and paid, and the booking completes', async () => {
    test.slow();
    const admin = await adminApi();
    const watcher = await createTeamUser('admin');
    let extraId = '';
    const { b, owner } = await deliveredBooking(admin, async (g) => {
      // Before delivery: no licence yet
      expect((await g.owner.api.get(`/api/creative/bookings/${g.b.reference}/licence`)).status()).toBe(409);
      // An extra payment still open holds completion back
      const req = await admin.post(`/api/admin/creative/bookings/${g.b.id}/payment-requests`, { data: { reason: 'Extra look', amount_pence: 2500 } });
      extraId = (await req.json()).data.id;
    });
    const mine = `/api/creative/bookings/${b.reference}/licence`;
    const staff = `/api/admin/creative/bookings/${b.id}/licence`;

    // Six months from today (London), from the package's licence text
    let l = (await (await owner.api.get(mine)).json()).data;
    expect(l).toMatchObject({ startsOn: londonToday(), endsOn: plusMonths(londonToday(), 6), active: true, licensor: 'VersaTalent Management Ltd', canAsk: true });
    expect(l.coverage).toBe('Standard'); // the test package's licence text
    const doc = await html(owner.api, `/creative/bookings/${b.reference}/licence`);
    expect(doc).toContain('Content usage licence');
    expect(doc).toContain('VersaTalent Management Ltd');
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('Active until');

    // Not completed while the extra payment is open; completed once it's cancelled (hourly)
    let v = (await (await admin.get(staff)).json()).data;
    expect(v.completedAt).toBeNull();
    expect((await admin.delete(`/api/admin/creative/bookings/${b.id}/payment-requests/${extraId}`)).ok()).toBeTruthy();
    await runCreativeChecks();
    v = (await (await admin.get(staff)).json()).data;
    expect(v.completedAt).not.toBeNull();
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('Booking completed');

    // Extended usage: one request at a time, the team is told
    const ask = await owner.api.post(`${mine}/requests`, { data: { kinds: ['paid_ads', 'longer_period'], details: 'Instagram and TikTok ads for a year' } });
    expect(ask.status(), await ask.text()).toBe(201);
    l = (await ask.json()).data;
    expect(l).toMatchObject({ canAsk: false, requests: [{ status: 'open', kindLabels: ['Paid advertising', 'A longer period'] }] });
    expect((await owner.api.post(`${mine}/requests`, { data: { kinds: ['print'], details: 'Posters too' } })).status()).toBe(409);
    const first = l.requests[0].id as string;
    expect(await notificationsFor(watcher.id, `creative_usage:${first}`)).toBe(1);

    // Priced: a payment request; not on the licence until paid
    const until = plusMonths(londonToday(), 12);
    v = (await (await admin.patch(`${staff}/requests/${first}`, { data: { action: 'quote', price_pence: 15000, grant_text: 'Paid social advertising in the UK', grant_ends_on: until } })).json()).data;
    const payId = v.licence.requests[0].paymentRequestId as string;
    expect((await sql`SELECT reason, amount_pence, status FROM creative_payment_requests WHERE id = ${payId}`)[0]).toMatchObject({ reason: 'Extended usage licence', amount_pence: 15000, status: 'open' });
    l = (await (await owner.api.get(mine)).json()).data;
    expect(l).toMatchObject({ endsOn: plusMonths(londonToday(), 6), extensions: [], requests: [{ status: 'quoted', pricePence: 15000 }] });
    expect((await admin.patch(`${staff}/requests/${first}`, { data: { action: 'decline', staff_note: 'Changed our mind' } })).status()).toBe(409);
    const pay = await owner.api.post(`/api/creative/bookings/${b.reference}/payment-requests/${payId}`);
    expect(pay.ok(), await pay.text()).toBeTruthy();
    const checkout = (await pay.json()).data.url.split('/pay/')[1] as string;
    await settle(checkout, 'paid');
    await webhook(checkout);
    l = (await (await owner.api.get(mine)).json()).data;
    expect(l).toMatchObject({ endsOn: until, canAsk: true, extensions: [{ text: 'Paid social advertising in the UK', endsOn: until }], requests: [{ status: 'granted' }] });
    expect(await html(owner.api, `/creative/bookings/${b.reference}/licence`)).toContain('Paid social advertising in the UK');

    // Withdrawing a priced request cancels its payment
    const second = (await (await owner.api.post(`${mine}/requests`, { data: { kinds: ['print'], details: 'Shop posters for 3 months' } })).json()).data.requests[0].id as string;
    const quoted = (await (await admin.patch(`${staff}/requests/${second}`, { data: { action: 'quote', price_pence: 5000, grant_text: 'Print in own shops' } })).json()).data;
    const secondPay = quoted.licence.requests[0].paymentRequestId as string;
    expect((await owner.api.delete(`${mine}/requests/${second}`)).ok()).toBeTruthy();
    expect((await sql`SELECT status FROM creative_payment_requests WHERE id = ${secondPay}`)[0].status).toBe('cancelled');

    // Granted free, and declined
    const third = (await (await owner.api.post(`${mine}/requests`, { data: { kinds: ['third_party'], details: 'Our stockist wants to post them' } })).json()).data.requests[0].id as string;
    expect((await admin.patch(`${staff}/requests/${third}`, { data: { action: 'grant', grant_text: 'Sharing by named stockists on organic social media' } })).ok()).toBeTruthy();
    const fourth = (await (await owner.api.post(`${mine}/requests`, { data: { kinds: ['exclusivity'], details: 'Nobody else may use this model' } })).json()).data.requests[0].id as string;
    expect((await admin.patch(`${staff}/requests/${fourth}`, { data: { action: 'decline', staff_note: 'Models work with other brands' } })).ok()).toBeTruthy();
    l = (await (await owner.api.get(mine)).json()).data;
    expect(l.extensions.map((x: any) => x.text)).toEqual(['Paid social advertising in the UK', 'Sharing by named stockists on organic social media']);
    expect(l.requests[0]).toMatchObject({ status: 'declined', staffNote: 'Models work with other brands' });

    // Staff change it; never ending before it starts
    v = (await (await admin.patch(staff, { data: { coverage: 'Website, organic social media and email newsletters', ends_on: plusMonths(londonToday(), 9) } })).json()).data;
    expect(v.licence).toMatchObject({ coverage: 'Website, organic social media and email newsletters', endsOn: until, updatedBy: expect.any(String) });
    expect((await admin.patch(staff, { data: { ends_on: '2020-01-01' } })).status()).toBe(409);

    // Nobody else
    const stranger = await customer('E2E Stranger');
    expect((await stranger.api.get(mine)).status()).toBe(404);
    expect((await stranger.api.post(`${mine}/requests`, { data: { kinds: ['print'], details: 'Let me' } })).status()).toBe(404);
    expect((await stranger.api.delete(`${mine}/requests/${first}`)).status()).toBe(404);
    expect(await html(stranger.api, `/creative/bookings/${b.reference}/licence`)).not.toContain('Content usage licence');
    const road = await createTeamUser('road_manager');
    const roadApi = await teamApi(road.email, road.password);
    expect((await roadApi.get(staff)).status()).toBe(403);
    expect((await roadApi.patch(`${staff}/requests/${fourth}`, { data: { action: 'grant', grant_text: 'Everything' } })).status()).toBe(403);
  });

  test('remote bookings complete once the garments are back; proofs and finals are removed on time', async () => {
    test.slow();
    const admin = await adminApi();
    const { b, owner, proofs } = await deliveredBooking(admin, async (g) => {
      await sql`UPDATE creative_bookings SET method = 'remote' WHERE id = ${g.b.id}`;
    });
    const staff = `/api/admin/creative/bookings/${b.id}/licence`;
    const content = `/api/creative/bookings/${b.reference}/content`;
    expect((await (await admin.get(staff)).json()).data.completedAt).toBeNull();
    await sql`
      INSERT INTO creative_garment_shipments (booking_id, terms_accepted_at, sent_at, received_at, returned_at, return_confirmed_at)
      VALUES (${b.id}, now(), now(), now(), now(), now())`;
    await runCreativeChecks();
    expect((await (await admin.get(staff)).json()).data.completedAt).not.toBeNull();

    // Proofs go 90 days after delivery; the finals stay
    const proofKeys = (await sql`SELECT object_key, thumb_key FROM creative_proofs WHERE booking_id = ${b.id}`).flatMap((r: any) => [r.object_key, r.thumb_key]);
    expect(proofKeys.length).toBeGreaterThan(0);
    await sql`UPDATE creative_galleries SET delivered_at = now() - interval '91 days' WHERE booking_id = ${b.id}`;
    await runCreativeChecks();
    expect((await sql`SELECT count(*)::int AS n FROM creative_proofs WHERE booking_id = ${b.id}`)[0].n).toBe(0);
    const stored = await storedKeys();
    expect(proofKeys.filter((k) => stored.includes(k))).toEqual([]);
    expect((await owner.api.get(`/api/creative/bookings/${b.reference}/gallery`)).status()).toBe(409);
    expect(proofs.length).toBe(1);
    expect((await (await owner.api.get(content)).json()).data.files).toHaveLength(1);

    // Within 30 days of the keep-until date the customer is warned; staff can move the date
    await sql`UPDATE creative_galleries SET keep_until = now() + interval '10 days' WHERE booking_id = ${b.id}`;
    expect((await (await owner.api.get(content)).json()).data.warning).toBe(true);
    expect(await html(owner.api, `/creative/bookings/${b.reference}`)).toContain('Download your files before');
    const later = new Date(Date.now() + 60 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    expect((await admin.patch(staff, { data: { keep_until: later } })).ok()).toBeTruthy();
    expect((await (await owner.api.get(content)).json()).data.warning).toBe(false);

    // On the date the files go; the licence stays
    const finalKeys = (await sql`SELECT object_key FROM creative_finals WHERE booking_id = ${b.id}`).map((r: any) => r.object_key);
    await sql`UPDATE creative_galleries SET keep_until = now() - interval '1 minute' WHERE booking_id = ${b.id}`;
    await runCreativeChecks();
    const after = (await (await owner.api.get(content)).json()).data;
    expect(after).toMatchObject({ files: [], canAskRevision: false });
    expect(after.removedAt).not.toBeNull();
    expect((await storedKeys()).filter((k) => finalKeys.includes(k))).toEqual([]);
    expect(await html(owner.api, `/creative/bookings/${b.reference}/content`)).toContain('were removed on');
    expect((await owner.api.get(`/api/creative/bookings/${b.reference}/licence`)).ok()).toBeTruthy();
    expect((await admin.patch(staff, { data: { keep_until: later } })).ok()).toBeTruthy();
    expect((await (await owner.api.get(content)).json()).data.removedAt).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Step 6a: reports and analytics
// ---------------------------------------------------------------------------

test.describe('Creative reports', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_booking');
  });

  test('revenue, bookings and production figures, filters, CSV, and money kept from managers (Spec A 24)', async () => {
    test.slow();
    const admin = await adminApi();
    const { slug, pkgId, day, sessions } = await bookableDay(admin);

    // Customer A heard about us on Instagram; B didn't say
    await sql`DELETE FROM login_attempts WHERE email LIKE 'creative-register:%'`;
    const aApi = await anonymousApi();
    const reg = await aApi.post('/api/creative/account/register', {
      data: { name: 'E2E Report A', email: `${uniq('report-a')}@example.com`, password: CUSTOMER_PASSWORD, acquisition_source: 'instagram' },
    });
    expect(reg.status(), await reg.text()).toBe(201);
    const b = await customer('E2E Report B');

    // A: paid in full, then an extra paid; B: deposit, part refunded; A again: cancelled and fully refunded
    const a1 = await paidBooking(aApi, slug, sessions[0], { payment_choice: 'full' });
    const extra = await admin.post(`/api/admin/creative/bookings/${a1.id}/payment-requests`, { data: { reason: 'Extra look', amount_pence: 2500 } });
    expect(extra.ok(), await extra.text()).toBeTruthy();
    const payExtra = await aApi.post(`/api/creative/bookings/${a1.reference}/payment-requests/${(await extra.json()).data.id}`);
    const extraCheckout = (await payExtra.json()).data.url.split('/pay/')[1] as string;
    await settle(extraCheckout, 'paid');
    await webhook(extraCheckout);
    const b1 = await paidBooking(b.api, slug, sessions[1]);
    expect((await admin.post(`/api/admin/creative/bookings/${b1.id}/refunds`, { data: { amount_pence: 1000, reference: uniq('SUMUP-R'), reason: 'Goodwill' } })).status()).toBe(201);
    const a2 = await paidBooking(aApi, slug, sessions[2]);
    expect((await admin.post(`/api/admin/creative/bookings/${a2.id}/cancel`, { data: { reason: 'Customer asked to cancel' } })).ok()).toBeTruthy();
    expect((await admin.post(`/api/admin/creative/bookings/${a2.id}/refunds`, { data: { amount_pence: a2.paidPence, reference: uniq('SUMUP-R'), reason: 'Cancelled' } })).status()).toBe(201);

    // A's first session has happened and was delivered 15 days later (target 10)
    await sql`UPDATE creative_bookings SET session_starts_at = now() - interval '20 days', session_ends_at = now() - interval '20 days' + interval '45 minutes' WHERE id = ${a1.id}`;
    await sql`INSERT INTO creative_galleries (booking_id, status, delivered_at) VALUES (${a1.id}, 'closed', now() - interval '5 days')`;

    const a1Total = (await adminBooking(admin, a1.id)).totalPence as number;
    expect(a1Total).toBe(a1.totalPence + 2500);
    // Test days are in 2031; A's first session is now in the past
    const q = `from=${londonDay(-60 * 86_400_000)}&to=2031-12-31&package_id=${pkgId}`;
    const group = async (api: APIRequestContext, g: string) => {
      const res = await api.get(`/api/admin/creative/reports?group=${g}&${q}`);
      expect(res.ok(), await res.text()).toBeTruthy();
      const tables = (await res.json()).data.tables as any[];
      return Object.fromEntries(tables.map((t) => [t.key, t]));
    };

    // Revenue: actual (session happened) and forecast apart; the cancelled booking kept nothing
    const money = await group(admin, 'money');
    expect(money.revenue_package.rows).toEqual([
      { name: expect.any(String), bookings: 2, actual: a1Total, forecast: b1.totalPence - 1000, total: a1Total + b1.totalPence - 1000 },
    ]);
    expect(money.revenue_method.rows).toEqual([expect.objectContaining({ name: 'In person', total: a1Total + b1.totalPence - 1000 })]);
    expect(money.revenue_date.rows).toHaveLength(2);
    expect(money.revenue_customer.rows.map((r: any) => r.name).sort()).toEqual(['E2E Report A', 'E2E Report B, E2E Brand']);
    expect(money.revenue_customer.note).toContain('Average booking value');
    expect(money.revenue_extras.rows).toEqual([{ name: 'Extra look', kind: 'Extra payment', quantity: 1, revenue: 2500 }]);
    expect(money.day_margins.rows).toEqual([expect.objectContaining({ date: day.date, basis: 'Expected' })]);

    const bookings = await group(admin, 'bookings');
    const measure = (m: string) => bookings.booking_summary.rows.find((r: any) => r.measure === m);
    expect(measure('Checkouts started that became bookings')).toMatchObject({ count: 3, outOf: 3, rate: 10000 });
    expect(measure('Reservations cancelled')).toMatchObject({ count: 1, outOf: 3, rate: 3333 });
    expect(measure('Customers who have booked before')).toMatchObject({ count: 1, outOf: 2, rate: 5000 });
    expect(measure('Bookings with a refund')).toMatchObject({ count: 2, outOf: 3 });
    expect(measure('Average booking value')).toMatchObject({ amount: Math.round((a1Total + b1.totalPence - 1000) / 2) });
    expect(bookings.sources.rows.find((r: any) => r.source === 'Instagram')).toMatchObject({ bookings: 1, revenue: a1Total });
    expect(bookings.sources.rows.find((r: any) => r.source === 'Instagram').accounts).toBeGreaterThanOrEqual(1);
    expect(bookings.sources.rows.find((r: any) => r.source === 'Not answered')).toMatchObject({ bookings: 1 });

    const production = await group(admin, 'production');
    const offered = (await sql`SELECT count(*)::int AS n FROM creative_time_slots WHERE day_id = ${day.id} AND kind = 'session'`)[0].n;
    expect(production.occupancy.rows).toEqual([expect.objectContaining({ date: day.date, sessions: offered, booked: 2, occupancy: Math.round((2 * 10000) / offered) })]);
    expect(production.delivery.rows).toEqual([expect.objectContaining({ reference: a1.reference, days: 15, targetDays: 10, state: 'Late' })]);
    expect(production.delivery.note).toContain('1 late');

    // Filters: status and customer narrow it down
    const cancelledOnly = await admin.get(`/api/admin/creative/reports?group=money&${q}&status=cancelled`);
    expect((await cancelledOnly.json()).data.tables.find((t: any) => t.key === 'revenue_package').rows).toEqual([expect.objectContaining({ bookings: 0, total: 0 })]);
    expect((await admin.get(`/api/admin/creative/reports?group=money&from=2027-01-01`)).status()).toBe(400);
    expect((await admin.get(`/api/admin/creative/reports?group=money&from=2020-01-01&to=2027-01-02`)).status()).toBe(400);
    expect((await admin.get(`/api/admin/creative/reports?group=nonsense&${q}`)).status()).toBe(400);

    // CSV: pounds, a total line, safe text
    const csv = await admin.get(`/api/admin/creative/reports/export?report=revenue_package&${q}`);
    expect(csv.headers()['content-type']).toContain('text/csv');
    expect(csv.headers()['content-disposition']).toContain('creative-revenue-package-');
    const lines = (await csv.text()).trim().split('\r\n');
    expect(lines[0]).toBe('"Package","Bookings","Actual (£)","Forecast (£)","Total (£)"');
    expect(lines[2]).toBe(`"Total",2,${(a1Total / 100).toFixed(2)},${((b1.totalPence - 1000) / 100).toFixed(2)},${((a1Total + b1.totalPence - 1000) / 100).toFixed(2)}`);

    // Managers: bookings and production without money; road managers: nothing
    const manager = await createTeamUser('manager');
    const mApi = await teamApi(manager.email, manager.password);
    expect((await mApi.get(`/api/admin/creative/reports?group=money&${q}`)).status()).toBe(403);
    expect((await mApi.get(`/api/admin/creative/reports/export?report=revenue_package&${q}`)).status()).toBe(403);
    expect((await mApi.get(`/api/admin/creative/reports/export?report=day_margins&${q}`)).status()).toBe(403);
    const mBookings = await group(mApi, 'bookings');
    expect(mBookings.booking_summary.columns.map((c: any) => c.key)).not.toContain('amount');
    expect(mBookings.booking_summary.rows.map((r: any) => r.measure)).not.toContain('Average booking value');
    expect(mBookings.booking_summary.rows.map((r: any) => r.measure)).not.toContain('Bookings with a refund');
    expect(mBookings.sources.columns.map((c: any) => c.key)).not.toContain('revenue');
    expect(JSON.stringify(mBookings)).not.toContain(String(a1Total));
    expect((await group(mApi, 'production')).occupancy.rows).toHaveLength(1);
    expect((await mApi.get(`/api/admin/creative/reports/export?report=occupancy&${q}`)).ok()).toBeTruthy();
    const road = await createTeamUser('road_manager');
    const roadApi = await teamApi(road.email, road.password);
    expect((await roadApi.get(`/api/admin/creative/reports?group=production&${q}`)).status()).toBe(403);

    // The page itself, and the enquiry forms keep the answer too
    expect(await html(admin, '/admin/creative/reports')).toContain('Reports');
    const enquiry = await (await anonymousApi()).post('/api/creative/enquiries', { data: privateBody({ acquisition_source: 'tiktok' }), headers: fromIp() });
    expect(enquiry.status(), await enquiry.text()).toBe(201);
    expect((await sql`SELECT acquisition_source FROM creative_enquiries ORDER BY created_at DESC LIMIT 1`)[0].acquisition_source).toBe('tiktok');
    expect((await (await anonymousApi()).post('/api/creative/enquiries', { data: privateBody({ acquisition_source: 'billboard' }), headers: fromIp() })).status()).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// Step 6b: matching suggestions (Spec A §18)
// ---------------------------------------------------------------------------

const plusDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const weekdayKey = (date: string) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(`${date}T12:00:00Z`).getUTCDay()];

async function availabilityRequest(over: Record<string, unknown>) {
  const anon = await anonymousApi();
  const res = await anon.post('/api/creative/enquiries', {
    data: { kind: 'availability', name: uniq('E2E Match'), email: `${uniq('match')}@example.com`, ...over },
    headers: fromIp(),
  });
  expect(res.status(), await res.text()).toBe(201);
  const email = (over.email as string | undefined) ?? null;
  const rows = email
    ? await sql`SELECT id, name FROM creative_enquiries WHERE email = ${email}`
    : await sql`SELECT id, name FROM creative_enquiries WHERE kind = 'availability' ORDER BY created_at DESC LIMIT 1`;
  return rows[0] as { id: string; name: string };
}

test.describe('Creative matching suggestions', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
  });

  test('suggestions, a draft day, invitations, the alert on publishing, consent and permissions', async ({ page }) => {
    test.slow();
    const admin = await adminApi();
    const adminUser = await createTeamUser('admin');
    const managerUser = await createTeamUser('manager');
    const mgr = await teamApi(managerUser.email, managerUser.password);
    const pkg = await publishedPackage(admin, 'vt-collection');
    const model = await creativeModel(admin);
    // An earlier day to take costs from for the estimate
    await createDay(admin, testDate());

    // A date two to five months ahead, inside the suggestions' window
    const date = londonDay((60 + Math.floor(Math.random() * 100)) * 86_400_000);
    const ask = (over: Record<string, unknown>) => availabilityRequest({ email: `${uniq('match')}@example.com`, ...over });
    const a = await ask({ preferred_dates: [date], method: 'in_person', package_slug: 'vt-collection', preferred_models: [model.name] });
    const b = await ask({ from_date: plusDays(date, -3), to_date: plusDays(date, 3), weekdays: [weekdayKey(date)], method: 'remote' });
    // Needs the content the day after: too late for a 14-day delivery
    const late = await ask({ preferred_dates: [date], content_deadline: plusDays(date, 1) });
    // Closed: one agreed to news about dates, one didn't
    const closedOk = await ask({ preferred_dates: [date], marketing_consent: true });
    const closedNo = await ask({ preferred_dates: [date] });
    await sql`UPDATE creative_enquiries SET status = 'closed' WHERE id IN (${closedOk.id}, ${closedNo.id})`;

    // The suggestion: only the open requests that fit, with reasons and free models
    const suggestionsFor = async (api: APIRequestContext) => {
      const res = await api.get('/api/admin/creative/matching');
      expect(res.ok(), await res.text()).toBeTruthy();
      return ((await res.json()).data.suggestions as any[]).find((s) => s.date === date);
    };
    const s = await suggestionsFor(admin);
    expect(s, 'a suggestion for the date').toBeTruthy();
    const ids = s.requests.map((r: any) => r.request.id);
    expect(ids).toEqual(expect.arrayContaining([a.id, b.id]));
    for (const id of [late.id, closedOk.id, closedNo.id]) expect(ids).not.toContain(id);
    const ra = s.requests.find((r: any) => r.request.id === a.id);
    expect(ra.reasons).toEqual(expect.arrayContaining(['Named this date', 'Wants VT Collection', `${model.name} free`]));
    expect(s.requests.find((r: any) => r.request.id === b.id).reasons).toEqual(expect.arrayContaining(['Inside their dates']));
    expect(s.methods).toEqual(['in_person', 'remote']);
    expect(s.package.slug).toBe('vt-collection');
    expect(s.freeModels[0]).toMatchObject({ talentId: model.id, preferred: true });
    expect(s.draftTalentIds[0]).toBe(model.id);
    expect(s.estimate).toMatchObject({ contributionPence: expect.any(Number), basis: expect.any(String) });

    // Managers see the suggestion but no money
    const forMgr = await suggestionsFor(mgr);
    expect(forMgr.requests.length).toBe(s.requests.length);
    expect(forMgr.estimate).toBeUndefined();
    expect(JSON.stringify(forMgr)).not.toMatch(/contributionPence|marginBp/);

    // A draft day: admins only; unpublished, models on the roster, requests linked, nobody reserved
    const draftBody = {
      date,
      start: s.times.start,
      end: s.times.end,
      format: s.times.format,
      methods: s.methods,
      package_id: s.package.packageId,
      talent_ids: s.draftTalentIds,
      enquiry_ids: s.requests.map((r: any) => r.request.id),
    };
    expect((await mgr.post('/api/admin/creative/matching/draft-day', { data: draftBody })).status()).toBe(403);
    const made = await admin.post('/api/admin/creative/matching/draft-day', { data: draftBody });
    expect(made.status(), await made.text()).toBe(201);
    const dayId = (await made.json()).data.id as string;
    const d = await detail(admin, dayId);
    expect(d.day).toMatchObject({ status: 'draft', published: false, packageIds: [pkg.id] });
    expect(d.roster.map((m: any) => m.talentId)).toContain(model.id);
    expect(d.bookingSummary.reserved + d.bookingSummary.held).toBe(0);
    expect((await sql`SELECT status, matched_day_id FROM creative_enquiries WHERE id = ${a.id}`)[0]).toMatchObject({ status: 'in_review', matched_day_id: dayId });
    // The date now shows the planned day
    expect((await suggestionsFor(admin)).existingDays.map((x: any) => x.id)).toContain(dayId);

    // The day's box: linked requests, and others that fit and may be contacted
    const matchesOf = async (api: APIRequestContext) => (await (await api.get(`/api/admin/creative/days/${dayId}/matching`)).json()).data;
    let m = await matchesOf(mgr);
    const byId = (id: string) => m.matches.find((x: any) => x.enquiryId === id);
    expect(byId(a.id)).toMatchObject({ linked: true, fits: true, contactable: true, mailto: null });
    expect(byId(closedOk.id)).toMatchObject({ linked: false, fits: true, contactable: true });
    expect(byId(closedNo.id)).toBeUndefined();
    expect(byId(late.id)).toBeUndefined();
    // Not published yet: no invitations
    const early = await mgr.post(`/api/admin/creative/days/${dayId}/matching/${a.id}`);
    expect(early.status()).toBe(409);
    expect((await early.json()).error).toMatch(/Publish the day/);

    // Publishing alerts the team once about the three waiting customers
    expect((await admin.put(`/api/admin/creative/days/${dayId}/slots`, { data: { session_minutes: 45, breaks: [] } })).ok()).toBeTruthy();
    expect((await admin.patch(`/api/admin/creative/days/${dayId}`, { data: { status: 'open' } })).ok()).toBeTruthy();
    expect((await admin.patch(`/api/admin/creative/days/${dayId}`, { data: { published: true } })).ok()).toBeTruthy();
    const alerts = await sql`SELECT title, link FROM notifications WHERE user_id = ${adminUser.id} AND dedupe_key LIKE ${`creative_day_matches:${dayId}%`}`;
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ title: '3 waiting customers fit a new day', link: `/admin/creative/days/${dayId}#matching` });
    expect((await admin.patch(`/api/admin/creative/days/${dayId}`, { data: { published: false } })).ok()).toBeTruthy();
    expect((await admin.patch(`/api/admin/creative/days/${dayId}`, { data: { published: true } })).ok()).toBeTruthy();
    expect(await notificationsFor(adminUser.id, `creative_day_matches:${dayId}`)).toBe(1);

    // Each invitation is a prefilled email staff send themselves, then mark sent
    m = await matchesOf(mgr);
    const mail = decodeURIComponent(byId(a.id).mailto);
    expect(mail).toContain(`/creative/book?day=${dayId}`);
    expect(mail).toContain('You asked about VT Collection');
    const sent = await mgr.post(`/api/admin/creative/days/${dayId}/matching/${a.id}`);
    expect(sent.ok(), await sent.text()).toBeTruthy();
    expect((await sql`SELECT status FROM creative_enquiries WHERE id = ${a.id}`)[0].status).toBe('invited');
    m = await matchesOf(admin);
    expect(byId(a.id).invitedAt).toBeTruthy();
    // A closed request without permission can be linked but never invited
    expect((await mgr.post(`/api/admin/creative/days/${dayId}/matching`, { data: { enquiry_ids: [closedNo.id] } })).ok()).toBeTruthy();
    m = await matchesOf(admin);
    expect(byId(closedNo.id)).toMatchObject({ linked: true, contactable: false, mailto: null });
    const refused = await mgr.post(`/api/admin/creative/days/${dayId}/matching/${closedNo.id}`);
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error).toMatch(/agreed to be contacted/);
    expect((await mgr.delete(`/api/admin/creative/days/${dayId}/matching/${closedNo.id}`)).ok()).toBeTruthy();
    // Nobody outside Creative sees any of it
    const staff = await createTeamUser('road_manager');
    const staffApi = await teamApi(staff.email, staff.password);
    expect((await staffApi.get('/api/admin/creative/matching')).status()).toBe(403);
    expect((await staffApi.get(`/api/admin/creative/days/${dayId}/matching`)).status()).toBe(403);

    // The screens
    await page.context().addCookies((await admin.storageState()).cookies);
    await page.goto('/admin/creative/enquiries?view=suggestions');
    const card = page.getByTestId(`suggestion-${date}`);
    await expect(card).toContainText(a.name);
    await expect(card).toContainText('Already planned on this date');
    await expect(card.getByTestId('suggestion-estimate')).toContainText('Estimated contribution');
    await page.goto(`/admin/creative/days/${dayId}`);
    const box = page.getByRole('region', { name: 'Matching requests' });
    await expect(box.getByTestId(`match-${a.id}`)).toContainText('Invited');
    await expect(box.getByTestId(`match-${b.id}`).getByRole('link', { name: 'Email invitation' })).toHaveAttribute('href', /^mailto:/);
  });
});

// ---------------------------------------------------------------------------
// Step 6c: brand partnerships (Spec A §19)
// ---------------------------------------------------------------------------

test.describe('Creative brand partnerships', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });
  test.afterAll(async () => {
    await setFlag(false, 'creative_partnerships');
    await setFlag(false, 'creative_booking');
  });

  test('plans, an accepted offer, payments that grant credits once, early booking, booking with a credit, returns, expiry and alerts', async () => {
    test.slow();
    const admin = await adminApi();
    const adminUser = await createTeamUser('admin');
    const managerUser = await createTeamUser('manager');
    const mgr = await teamApi(managerUser.email, managerUser.password);
    const { slug, pkgId, day, sessions } = await bookableDay(admin);
    const plan = {
      name: uniq('E2E Partnership'),
      description: 'Quarterly production for a brand',
      status: 'active',
      frequency: 'quarterly',
      price_pence: 69500,
      credits_per_period: 1,
      package_ids: [pkgId],
      deliverables: 'One VT Collection session a quarter',
      commitment_periods: 4,
      renewal_terms: 'Renews by agreement',
      cancellation_terms: 'Either side may end the partnership with 30 days notice; paid credits stay usable.',
      cancellation_notice_days: 14,
      credit_expiry_months: 6,
      early_booking_days: 7,
      repeat_discount_bp: 1000,
    };

    // Switched off: hidden, even for admins
    await setFlag(false, 'creative_partnerships');
    expect((await admin.get('/api/admin/creative/partnerships')).status()).toBe(404);
    expect((await (await admin.get('/api/admin/creative/viewer')).json()).data.partnerships).toBe(false);
    await setFlag(true, 'creative_partnerships');
    // Money: admins only
    expect((await mgr.get('/api/admin/creative/partnerships')).status()).toBe(403);
    expect((await mgr.post('/api/admin/creative/partnerships/plans', { data: plan })).status()).toBe(403);
    expect((await (await admin.get('/api/admin/creative/viewer')).json()).data.partnerships).toBe(true);

    // A bundle must be a single payment
    expect((await admin.post('/api/admin/creative/partnerships/plans', { data: { ...plan, frequency: 'bundle', commitment_periods: 3 } })).status()).toBe(400);
    const planRes = await admin.post('/api/admin/creative/partnerships/plans', { data: plan });
    expect(planRes.status(), await planRes.text()).toBe(201);
    const planId = (await planRes.json()).data.id as string;

    // A draft for a customer, offered with the plan's terms as they are now
    const partner = await customer('E2E Partner');
    const [{ id: customerId }] = await sql`SELECT id FROM creative_customers WHERE email = ${partner.email}`;
    const created = await admin.post('/api/admin/creative/partnerships', { data: { customer_id: customerId, plan_id: planId, starts_on: londonDay(0), internal_notes: 'Staff only note' } });
    expect(created.status(), await created.text()).toBe(201);
    const id = (await created.json()).data.id as string;
    expect((await partner.api.get('/api/creative/partnership')).ok()).toBeTruthy();
    expect((await (await partner.api.get('/api/creative/partnership')).json()).data).toBeNull(); // drafts aren't shown
    expect((await admin.post(`/api/admin/creative/partnerships/${id}`, { data: { action: 'offer' } })).ok()).toBeTruthy();
    // Only one live agreement per customer
    expect((await admin.post('/api/admin/creative/partnerships', { data: { customer_id: customerId, plan_id: planId, starts_on: londonDay(0) } })).status()).toBe(400);
    // Later edits to the plan never change what was offered
    expect((await admin.put(`/api/admin/creative/partnerships/plans/${planId}`, { data: { ...plan, price_pence: 99900 } })).ok()).toBeTruthy();

    let mine = (await (await partner.api.get('/api/creative/partnership')).json()).data;
    expect(mine.status).toBe('offered');
    expect(mine.plan.pricePence).toBe(69500);
    expect(mine.periods.map((p: { amountPence: number }) => p.amountPence)).toEqual([69500, 69500, 69500, 69500]);
    expect(mine.termsText).toContain('nothing is charged automatically');
    expect(mine.internalNotes).toBeUndefined();
    expect(JSON.stringify(mine)).not.toContain('Staff only note');
    // Accepting needs the terms; another customer can't accept it
    expect((await partner.api.post('/api/creative/partnership', { data: { action: 'accept', reference: mine.reference } })).status()).toBe(400);
    const other = await customer('E2E Not a partner');
    expect((await other.api.post('/api/creative/partnership', { data: { action: 'accept', reference: mine.reference, accept_terms: true } })).status()).toBe(409);
    expect((await partner.api.post('/api/creative/partnership', { data: { action: 'accept', reference: mine.reference, accept_terms: true } })).ok()).toBeTruthy();
    expect(await notificationsFor(adminUser.id, `creative_partnership_accepted:${id}`)).toBe(1);

    // Nothing to pay until staff ask; then the customer pays at SumUp
    mine = (await (await partner.api.get('/api/creative/partnership')).json()).data;
    const first = mine.periods[0];
    expect((await partner.api.post('/api/creative/partnership', { data: { action: 'pay', period_id: first.id } })).status()).toBe(409);
    expect((await admin.post(`/api/admin/creative/partnerships/${id}`, { data: { action: 'request_payment', period_id: first.id } })).ok()).toBeTruthy();
    expect((await admin.post(`/api/admin/creative/partnerships/${id}`, { data: { action: 'request_payment', period_id: first.id } })).status()).toBe(400);
    const reminder = (await (await admin.get(`/api/admin/creative/partnerships/${id}`)).json()).data.reminders[first.id] as string;
    expect(reminder).toMatch(/^mailto:/);
    const pay = await partner.api.post('/api/creative/partnership', { data: { action: 'pay', period_id: first.id } });
    expect(pay.ok(), await pay.text()).toBeTruthy();
    const checkoutId = (await pay.json()).data.url.split('/pay/')[1] as string;
    await settle(checkoutId, 'paid');
    await webhook(checkoutId);
    await webhook(checkoutId); // SumUp may send it twice: credits are granted once
    expect((await partner.api.get('/creative/account?paid=partnership')).ok()).toBeTruthy();
    mine = (await (await partner.api.get('/api/creative/partnership')).json()).data;
    expect(mine.periods[0].status).toBe('paid');
    expect(mine.credits.available).toBe(1);
    expect(await notificationsFor(adminUser.id, `creative_partnership_paid:${first.id}`)).toBe(1);
    const [{ n: grants }] = await sql`SELECT count(*)::int AS n FROM creative_partnership_credit_events WHERE partnership_id = ${id} AND kind = 'grant'`;
    expect(grants).toBe(1);

    // Early booking: the day opens to everyone in 5 days; partners (7 days early) can book now
    await sql`UPDATE creative_production_days SET public_booking_from = now() + interval '5 days' WHERE id = ${day.id}`;
    const everyone = (await (await other.api.get('/api/creative/booking-options')).json()).data;
    expect(everyone.days.some((d: { id: string }) => d.id === day.id)).toBe(false);
    expect(everyone.partner).toBeNull();
    const refused = await other.api.post('/api/creative/bookings', { data: bookingBody(slug, sessions[0]) });
    expect(refused.status()).toBe(409);
    expect((await refused.json()).code).toBe('NOT_YET_OPEN');
    const opts = (await (await partner.api.get('/api/creative/booking-options')).json()).data;
    const early = opts.days.find((d: { id: string }) => d.id === day.id);
    expect(early.earlyUntil).toBeTruthy();
    expect(opts.partner).toMatchObject({ credits: 1, packageIds: [pkgId], repeatDiscountBp: 1000 });
    const calendar = await html(await anonymousApi(), '/creative/calendar');
    expect(calendar).toContain('Booking opens');

    // A credit pays for the package: reserved at once, nothing to pay
    const res = await partner.api.post('/api/creative/bookings', { data: bookingBody(slug, sessions[0], { use_credit: true }) });
    expect(res.status(), await res.text()).toBe(201);
    expect((await res.json()).data.reserved).toBe(true);
    const withCredit = await getBooking(partner.api, (await res.json()).data.reference);
    expect(withCredit).toMatchObject({ reservationStatus: 'reserved', paymentStatus: 'paid', totalPence: 0 });
    mine = (await (await partner.api.get('/api/creative/partnership')).json()).data;
    expect(mine.credits).toMatchObject({ available: 0, used: 1 });
    // No credits left
    const none = await partner.api.post('/api/creative/bookings', { data: bookingBody(slug, sessions[1], { use_credit: true }) });
    expect((await none.json()).code).toBe('NO_CREDIT');
    // Paying by card: the partner discount
    const listPrice = opts.packages.find((p: { id: string }) => p.id === pkgId);
    const card = await book(partner.api, bookingBody(slug, sessions[1]));
    expect(card.totalPence).toBe(Math.round((listPrice.promoPricePence ?? listPrice.pricePence) * 0.9));

    // Cancelled with plenty of notice: the credit comes back
    expect((await admin.post(`/api/admin/creative/bookings/${withCredit.id}/cancel`, { data: { reason: 'Customer asked to move' } })).ok()).toBeTruthy();
    mine = (await (await partner.api.get('/api/creative/partnership')).json()).data;
    expect(mine.credits).toMatchObject({ available: 1, used: 0 });

    // Staff adjust credits, with a reason
    expect((await admin.post(`/api/admin/creative/partnerships/${id}`, { data: { action: 'adjust_credits', change: 1, reason: 'x' } })).status()).toBe(400);
    expect((await admin.post(`/api/admin/creative/partnerships/${id}`, { data: { action: 'adjust_credits', change: 2, reason: 'Goodwill for the reshoot' } })).ok()).toBeTruthy();
    expect((await admin.post(`/api/admin/creative/partnerships/${id}`, { data: { action: 'adjust_credits', change: -1, reason: 'Added one too many' } })).ok()).toBeTruthy();
    // Never more than there are: nothing removed
    expect((await admin.post(`/api/admin/creative/partnerships/${id}`, { data: { action: 'adjust_credits', change: -5, reason: 'More than there are' } })).status()).toBe(400);
    mine = (await (await partner.api.get('/api/creative/partnership')).json()).data;
    expect(mine.credits.available).toBe(2);

    // Cancelled late: the credit is used up
    const late = await partner.api.post('/api/creative/bookings', { data: bookingBody(slug, sessions[2] ?? sessions[0], { use_credit: true }) });
    expect(late.status(), await late.text()).toBe(201);
    const lateId = (await late.json()).data.id as string;
    await sql`UPDATE creative_bookings SET session_starts_at = now() + interval '2 days', session_ends_at = now() + interval '2 days 1 hour' WHERE id = ${lateId}`;
    expect((await admin.post(`/api/admin/creative/bookings/${lateId}/cancel`, { data: { reason: 'Customer cancelled late' } })).ok()).toBeTruthy();
    const [{ n: forfeits }] = await sql`SELECT count(*)::int AS n FROM creative_partnership_credit_events WHERE booking_id = ${lateId} AND kind = 'forfeit'`;
    expect(forfeits).toBe(1);
    mine = (await (await partner.api.get('/api/creative/partnership')).json()).data;
    expect(mine.credits).toMatchObject({ available: 1, used: 1 });

    // The hourly checks: credits run out; payments due or overdue are flagged once; nothing is charged
    await sql`UPDATE creative_partnership_credits SET expires_at = now() - interval '1 minute' WHERE partnership_id = ${id} AND status = 'available'`;
    const second = mine.periods[1];
    await sql`UPDATE creative_partnership_periods SET due_on = (now() - interval '2 days')::date WHERE id = ${second.id}`;
    const [{ n: paymentsBefore }] = await sql`SELECT count(*)::int AS n FROM creative_partnership_payments`;
    await runCreativeChecks();
    await runCreativeChecks();
    mine = (await (await partner.api.get('/api/creative/partnership')).json()).data;
    expect(mine.credits).toMatchObject({ available: 0, expired: 1 });
    expect(mine.periods[1].state).toBe('overdue');
    expect(await notificationsFor(adminUser.id, `creative_partnership_overdue:${second.id}`)).toBe(1);
    const [{ n: paymentsAfter }] = await sql`SELECT count(*)::int AS n FROM creative_partnership_payments`;
    expect(paymentsAfter).toBe(paymentsBefore);

    // Ending it: no more payments, no more partner terms
    expect((await admin.post(`/api/admin/creative/partnerships/${id}`, { data: { action: 'end', reason: 'Brand paused campaigns' } })).ok()).toBeTruthy();
    expect((await partner.api.post('/api/creative/partnership', { data: { action: 'pay', period_id: second.id } })).status()).toBe(409);
    expect((await (await partner.api.get('/api/creative/booking-options')).json()).data.partner).toBeNull();
    const audit = await sql`SELECT action FROM audit_log WHERE entity_id = ${id} ORDER BY created_at`;
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['creative_partnership_created', 'creative_partnership_offered', 'creative_partnership_accepted', 'creative_partnership_payment_requested', 'creative_partnership_credits_adjusted', 'creative_partnership_ended']));
  });
});

test.describe('Creative joined up with the bookings calendar and the CRM', () => {
  test('Creative days show on the bookings calendar, for the people who should see them', async () => {
    const admin = await adminApi();
    await setFlag(true);
    const model = await creativeModel(admin);
    const other = await creativeModel(admin);
    const { day } = await bookableDay(admin);
    expect((await admin.post(`/api/admin/creative/days/${day.id}/roster`, { data: { talent_id: model.id } })).status()).toBe(201);
    const draftDate = testDate();
    const draft = await createDay(admin, draftDate);

    const [{ starts_at }] = await sql`SELECT starts_at FROM creative_production_days WHERE id = ${day.id}`;
    const around = (at: Date | string) => {
      const t = new Date(at).getTime();
      return `from=${new Date(t - 86_400_000).toISOString()}&to=${new Date(t + 2 * 86_400_000).toISOString()}`;
    };
    const calendar = async (api: APIRequestContext, query: string) => {
      const res = await api.get(`/api/bookings?${query}`);
      expect(res.status(), await res.text()).toBe(200);
      return (await res.json()).data.creative as any[];
    };

    // Admins see the day, its models and a link to it
    expect((await calendar(admin, around(starts_at))).find((d) => d.id === day.id)).toMatchObject({
      title: day.title,
      status: 'open',
      models: [model.name],
      href: `/admin/creative/days/${day.id}`,
    });
    // Drafts aren't shown
    expect((await calendar(admin, around(`${draftDate}T12:00:00Z`))).some((d) => d.id === draft)).toBe(false);
    // Filtering by a talent shows only their days
    expect((await calendar(admin, `${around(starts_at)}&talentId=${model.id}`)).some((d) => d.id === day.id)).toBe(true);
    expect((await calendar(admin, `${around(starts_at)}&talentId=${other.id}`)).some((d) => d.id === day.id)).toBe(false);

    // A manager sees days with their own talents only
    const mine = await createTeamUser('manager', [model.id]);
    const notMine = await createTeamUser('manager', [other.id]);
    expect((await calendar(await teamApi(mine.email, mine.password), around(starts_at))).find((d) => d.id === day.id)).toMatchObject({ models: [model.name] });
    expect((await calendar(await teamApi(notMine.email, notMine.password), around(starts_at))).some((d) => d.id === day.id)).toBe(false);

    // With Creative off, the calendar still loads, without Creative days
    await setFlag(false);
    try {
      expect(await calendar(admin, around(starts_at))).toEqual([]);
    } finally {
      await setFlag(true);
    }
  });

  test('Creative customers are CRM contacts: matched by email, or added under their brand', async () => {
    const admin = await adminApi();
    await setFlag(true);
    await setFlag(true, 'creative_booking');
    const register = async (data: Record<string, unknown>) => {
      await sql`DELETE FROM login_attempts WHERE email LIKE 'creative-register:%'`;
      const res = await (await anonymousApi()).post('/api/creative/account/register', { data: { password: CUSTOMER_PASSWORD, ...data } });
      expect(res.status(), await res.text()).toBe(201);
      const [row] = await sql`SELECT id, crm_contact_id FROM creative_customers WHERE email = ${String(data.email).toLowerCase()}`;
      return row as { id: string; crm_contact_id: string | null };
    };

    // Someone already in the CRM keeps their contact, untouched
    const knownEmail = `${uniq('known')}@example.com`;
    const [known] = await sql`INSERT INTO contacts (name, email, notes) VALUES ('Known Person', ${knownEmail.toUpperCase()}, 'From prospecting') RETURNING id`;
    const knownCustomer = await register({ name: 'Known Person', email: knownEmail, brand: uniq('Another Brand') });
    expect(knownCustomer.crm_contact_id).toBe(known.id);
    const [knownAfter] = await sql`SELECT organisation_id, notes FROM contacts WHERE id = ${known.id}`;
    expect(knownAfter).toEqual({ organisation_id: null, notes: 'From prospecting' });

    // A new brand becomes a client, with the customer as its contact
    const brand = uniq('E2E Creative Brand');
    const email = `${uniq('brand-customer')}@example.com`;
    const customer = await register({ name: 'Brand Person', email, brand, website: 'https://example.com' });
    const [contact] = await sql`
      SELECT c.name, c.email, c.lawful_basis, c.do_not_contact, o.id AS org_id, o.name AS org_name, o.type, o.website, o.tags
      FROM contacts c JOIN organisations o ON o.id = c.organisation_id WHERE c.id = ${customer.crm_contact_id}
    `;
    expect(contact).toMatchObject({ name: 'Brand Person', email, lawful_basis: 'legitimate_interest', do_not_contact: false, org_name: brand, type: 'brand', website: 'https://example.com', tags: ['VersaTalent Creative'] });
    // A second customer from the same brand joins the same client; marketing consent is recorded as the basis
    const colleague = await register({ name: 'Colleague', email: `${uniq('colleague')}@example.com`, brand: brand.toUpperCase(), marketing_consent: true });
    const [colleagueContact] = await sql`SELECT organisation_id, lawful_basis FROM contacts WHERE id = ${colleague.crm_contact_id}`;
    expect(colleagueContact).toEqual({ organisation_id: contact.org_id, lawful_basis: 'consent' });

    // The CRM client shows them as Creative customers
    const client = (await (await admin.get(`/api/crm/organisations/${contact.org_id}`)).json()).data;
    expect(client.contacts.every((c: any) => c.is_creative_customer)).toBe(true);
    expect(client.creative).toHaveLength(2);
    expect(client.creative.find((c: any) => c.email === email)).toMatchObject({ id: customer.id, bookings: 0, paidPence: 0 });

    // And Creative's customer list links back to the client
    const listed = (await (await admin.get(`/api/admin/creative/customers?q=${encodeURIComponent(email)}`)).json()).data[0];
    expect(listed.crm).toEqual({ contactId: customer.crm_contact_id, organisationId: contact.org_id, organisationName: brand });

    // Deleting the contact in the CRM unlinks them; an admin can add them again
    await sql`DELETE FROM contacts WHERE id = ${customer.crm_contact_id}`;
    expect((await (await admin.get(`/api/admin/creative/customers?q=${encodeURIComponent(email)}`)).json()).data[0].crm).toBeNull();
    const relinked = await admin.patch(`/api/admin/creative/customers/${customer.id}`, { data: { crm: 'link' } });
    expect(relinked.status(), await relinked.text()).toBe(200);
    const [again] = await sql`SELECT c.organisation_id FROM creative_customers cc JOIN contacts c ON c.id = cc.crm_contact_id WHERE cc.id = ${customer.id}`;
    expect(again.organisation_id).toBe(contact.org_id);
    const audit = await sql`SELECT action FROM audit_log WHERE entity_id = ${customer.id} AND action = 'creative_customer_crm_linked'`;
    expect(audit).toHaveLength(1);
  });
});

test.describe('Creative waiting list', () => {
  test.beforeAll(async () => {
    await setFlag(true);
    await setFlag(true, 'creative_public');
    await setFlag(true, 'creative_booking');
  });

  test('a full day takes a waiting list; the team is told when a session frees up and records offers', async ({ page }) => {
    test.slow();
    const admin = await adminApi();
    const adminUser = await createTeamUser('admin');
    const anon = await anonymousApi();
    const { slug, day } = await bookableDay(admin);
    const join = (over: Record<string, unknown>) =>
      anon.post('/api/creative/waitlist', { data: { day_id: day.id, name: 'E2E Waiter', email: `${uniq('wait')}@example.com`, ...over }, headers: fromIp() });

    // A day with free sessions should be booked, not waited for
    const early = await join({});
    expect(early.status()).toBe(409);
    expect((await early.json()).error).toContain('A session is free');

    // Every session taken: the calendar offers the waiting list
    await sql`UPDATE creative_time_slots SET status = 'closed' WHERE day_id = ${day.id} AND kind = 'session'`;
    expect(await html(anon, '/creative/calendar')).toContain(`/creative/waitlist?day=${day.id}`);
    await page.goto(`/creative/waitlist?day=${day.id}`);
    await expect(page.getByText('is fully booked')).toBeVisible();

    // Joining through the form
    const firstEmail = `${uniq('wait-a')}@example.com`;
    const form = page.getByTestId('waitlist-form');
    await form.getByLabel('Your name').fill('Ana Waiting');
    await form.getByLabel('Email').fill(firstEmail);
    await form.getByLabel('Brand name').fill('Ana Brand');
    await form.getByLabel('Package').selectOption(slug);
    await form.getByRole('button', { name: 'Join the waiting list' }).click();
    await expect(page.getByTestId('enquiry-sent')).toContainText('number 1 in the queue');

    const second = await join({ name: 'Ben Waiting' });
    expect(second.status(), await second.text()).toBe(201);
    expect((await second.json()).data).toEqual({ place: 2, already: false });
    // The same email again keeps its place
    const again = await join({ email: firstEmail.toUpperCase() });
    expect(again.status()).toBe(200);
    expect((await again.json()).data).toEqual({ place: 1, already: true });
    // Bots get a thank-you and nothing is saved
    expect((await join({ company_url: 'https://spam.example' })).status()).toBe(201);
    expect((await join({ email: 'not-an-email' })).status()).toBe(400);
    expect((await sql`SELECT count(*)::int AS n FROM creative_waitlist WHERE day_id = ${day.id}`)[0].n).toBe(2);
    expect(await notificationsFor(adminUser.id, 'creative_waitlist_joined:')).toBe(2);

    // The team's list, in order; nothing to offer while the day is full
    const list = async () => (await (await admin.get(`/api/admin/creative/days/${day.id}/waitlist`)).json()).data;
    let w = await list();
    expect(w.free).toBe(0);
    expect(w.entries.map((e: any) => [e.name, e.place, e.status])).toEqual([['Ana Waiting', 1, 'waiting'], ['Ben Waiting', 2, 'waiting']]);
    expect(w.entries[0].packageName).toBeTruthy();
    expect(w.entries.every((e: any) => e.mailto === null)).toBe(true);

    // A session frees up: the admins are told once per free spell, and the email is ready
    const [freed] = await sql`UPDATE creative_time_slots SET status = 'open'
      WHERE id = (SELECT id FROM creative_time_slots WHERE day_id = ${day.id} AND kind = 'session' ORDER BY starts_at LIMIT 1) RETURNING id`;
    await runCreativeChecks();
    await runCreativeChecks();
    expect(await notificationsFor(adminUser.id, `creative_waitlist_free:${day.id}`)).toBe(1);
    w = await list();
    expect(w.free).toBe(1);
    expect(w.entries[0].mailto).toContain(`mailto:${firstEmail}?subject=`);
    expect(decodeURIComponent(w.entries[0].mailto)).toContain(`/creative/book?day=${day.id}`);

    // Full again, then free again: announced again
    await sql`UPDATE creative_time_slots SET status = 'closed' WHERE id = ${freed.id}`;
    await runCreativeChecks();
    await sql`UPDATE creative_time_slots SET status = 'open' WHERE id = ${freed.id}`;
    await runCreativeChecks();
    expect(await notificationsFor(adminUser.id, `creative_waitlist_free:${day.id}`)).toBe(2);

    // Recording offers: Ana is offered, then books; Ben moves up
    const [ana, ben] = w.entries;
    const patch = (data: Record<string, unknown>) => admin.patch(`/api/admin/creative/days/${day.id}/waitlist`, { data });
    expect((await patch({ entry_id: ana.id, action: 'offer' })).ok()).toBeTruthy();
    expect((await patch({ entry_id: ana.id, action: 'offer' })).status()).toBe(400);
    expect((await patch({ entry_id: ana.id, action: 'booked', staff_note: 'Booked the 10:00' })).ok()).toBeTruthy();
    w = await list();
    expect(w.entries.map((e: any) => [e.name, e.place, e.status])).toEqual([['Ana Waiting', null, 'booked'], ['Ben Waiting', 1, 'waiting']]);
    expect(w.entries[0].staffNote).toBe('Booked the 10:00');
    expect(w.entries[0].offeredAt).toBeTruthy();
    // Back in the queue keeps the original place
    expect((await patch({ entry_id: ana.id, action: 'requeue' })).ok()).toBeTruthy();
    w = await list();
    expect(w.entries.map((e: any) => e.place)).toEqual([1, 2]);
    // Another day's entry can't be changed through this day
    const other = await bookableDay(admin);
    expect((await admin.patch(`/api/admin/creative/days/${other.day.id}/waitlist`, { data: { entry_id: ben.id, action: 'remove' } })).status()).toBe(404);
    const audit = await sql`SELECT action FROM audit_log WHERE entity = 'creative_waitlist' AND entity_id = ${ana.id} ORDER BY created_at`;
    expect(audit.map((a) => a.action)).toEqual(['waitlist_offer', 'waitlist_booked', 'waitlist_requeue']);

    // The admin day page shows the list and the free session
    await page.context().addCookies((await admin.storageState()).cookies);
    await page.goto(`/admin/creative/days/${day.id}#waitlist`);
    await expect(page.getByRole('heading', { name: 'Waiting list (2)' })).toBeVisible();
    await expect(page.getByTestId('waitlist-free')).toContainText('A session is free');
    await expect(page.getByTestId(`waitlist-${ben.id}`).getByRole('link', { name: 'Email: a session is free' })).toBeVisible();
    await page.getByTestId(`waitlist-${ben.id}`).getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('Removed from the queue')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Waiting list (1)' })).toBeVisible();

    // Only the team sees it
    expect((await anon.get(`/api/admin/creative/days/${day.id}/waitlist`)).status()).toBe(401);
  });
});
