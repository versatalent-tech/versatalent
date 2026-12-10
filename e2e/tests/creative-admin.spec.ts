/**
 * VersaTalent Creative, step 3a: catalogue, production days and costing.
 *
 * Covers the feature switch and admin-only access (Spec A test 31), package
 * versions so agreed terms never change (tests 18, 19, 33), add-on margin
 * warnings, models reserved through the central schedule so they can't be
 * double-booked, even at the same moment (tests 20, 21), moving a day,
 * costing and the confirmation rules (tests 22–25), a day across the clock
 * change (test 32), the admin pages, and scripts/sql/test-creative-catalogue.sql.
 *
 * One file, run in order, because it switches Creative on and off.
 */
import { test, expect, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createTalent, createTeamUser, sql, uniq } from '../support/db';
import { adminApi, anonymousApi, teamApi } from '../support/auth';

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
  const res = await admin.put(`/api/admin/creative/models/${talent.id}`, { data: profile(over) });
  expect(res.ok(), await res.text()).toBeTruthy();
  // No travel or preparation buffers, so the tests are about the days themselves
  await sql`INSERT INTO talent_schedule_settings (talent_id, prep_minutes, travel_before_minutes, travel_after_minutes) VALUES (${talent.id}, 0, 0, 0)
            ON CONFLICT (talent_id) DO UPDATE SET prep_minutes = 0, travel_before_minutes = 0, travel_after_minutes = 0`;
  return talent;
}

const detail = async (admin: APIRequestContext, id: string) => (await (await admin.get(`/api/admin/creative/days/${id}`)).json()).data;

test.describe.configure({ mode: 'serial' });

test.describe('Creative admin', () => {
  test('is hidden until switched on, and only admins reach it', async () => {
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
    expect((await managerApi.get('/api/admin/creative/catalogue')).status()).toBe(403);
    expect((await managerApi.post('/api/admin/creative/days', { data: dayBody(testDate()) })).status()).toBe(403);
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
