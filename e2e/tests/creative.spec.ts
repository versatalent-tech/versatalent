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
import { readFileSync } from 'node:fs';
import { createTalent, createTeamUser, sql, uniq } from '../support/db';
import { adminApi, anonymousApi, teamApi } from '../support/auth';
import { settle } from '../support/sumup';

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

  test('page content is admin-only; testimonials and portfolio need consent', async () => {
    const admin = await adminApi();
    const anon = await anonymousApi();
    const manager = await createTeamUser('manager');
    const managerApi = await teamApi(manager.email, manager.password);
    expect((await managerApi.get('/api/admin/creative/content')).status()).toBe(403);
    expect((await managerApi.get('/api/admin/creative/enquiries')).status()).toBe(403);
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

const CUSTOMER_PASSWORD = 'E2e-Booking-2031';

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
      expect((await anon.post('/api/creative/account/login', { data: { email, password: 'Wrong-Password-1' } })).status()).toBe(401);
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

    const newPassword = 'E2e-Reset-2031';
    expect((await anon.post('/api/creative/account/reset', { data: { token, password: newPassword } })).ok()).toBeTruthy();
    // Used once only, and the customer's other sessions are signed out
    expect((await anon.post('/api/creative/account/reset', { data: { token, password: 'E2e-Again-2031' } })).status()).toBe(400);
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
