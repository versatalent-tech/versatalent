import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { createTalent, createTeamUser, sql } from '../support/db';
import { adminApi, anonymousApi, teamApi } from '../support/auth';
import { ADMIN_STATE } from '../support/env';

// One test file changes the home page's photos, so its tests run one after another
test.describe.configure({ mode: 'serial' });

const photo = (title: string) => ({ id: randomUUID(), type: 'image', title, description: '', url: `https://images.example.com/${randomUUID()}.jpg` });

async function talentWithPhotos(titles: string[]) {
  const talent = await createTalent();
  const photos = titles.map(photo);
  // Saved through the shared portfolio, as the talent editor does
  await sql`SELECT save_talent_portfolio(${talent.id}::uuid, ${JSON.stringify(photos)}::jsonb)`;
  return { ...talent, photos };
}

async function homeHtml() {
  const api = await anonymousApi();
  return (await api.get('/')).text();
}

test.describe('Home page photos', () => {
  test.afterAll(async () => {
    // Hand the choice back to the site for other tests
    await (await adminApi()).put('/api/admin/home-photos', { data: { picks: [] } });
  });

  test('admins choose the photos and their order; the home page follows at once', async () => {
    const a = await talentWithPhotos(['Runway', 'Studio']);
    const b = await talentWithPhotos(['Stage']);
    const admin = await adminApi();

    const options = (await (await admin.get('/api/admin/home-photos')).json()).data;
    expect(options.talents.find((t: { id: string }) => t.id === a.id).photos.map((p: { src: string }) => p.src)).toEqual(a.photos.map((p) => p.url));

    const saved = await admin.put('/api/admin/home-photos', {
      data: { picks: [{ talentId: b.id, url: b.photos[0].url }, { talentId: a.id, url: a.photos[1].url }] },
    });
    expect(saved.ok()).toBe(true);
    expect((await saved.json()).data.chosen.map((p: { alt: string }) => p.alt)).toEqual([`${b.name}, Stage`, `${a.name}, Studio`]);

    const html = await homeHtml();
    const first = html.indexOf(b.photos[0].url);
    const second = html.indexOf(a.photos[1].url);
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
    // Only the chosen photos: the talent's other photo isn't used
    expect(html).not.toContain(a.photos[0].url);
  });

  test('photos not in an active portfolio are dropped; a removed photo stops showing', async () => {
    const a = await talentWithPhotos(['One', 'Two']);
    const admin = await adminApi();

    const sneaky = await admin.put('/api/admin/home-photos', {
      data: { picks: [{ talentId: a.id, url: 'https://elsewhere.example.com/x.jpg' }, { talentId: a.id, url: a.photos[0].url }, { talentId: a.id, url: a.photos[1].url }] },
    });
    expect((await sneaky.json()).data.chosen.map((p: { src: string }) => p.src)).toEqual(a.photos.map((p) => p.url));

    // The talent removes one photo from their portfolio
    await sql`SELECT save_talent_portfolio(${a.id}::uuid, ${JSON.stringify([a.photos[1]])}::jsonb)`;
    const options = (await (await admin.get('/api/admin/home-photos')).json()).data;
    expect(options.chosen.map((p: { src: string }) => p.src)).toEqual([a.photos[1].url]);
    expect(options.missing).toBe(1);

    // Nothing chosen still available: the site chooses again
    await sql`UPDATE talents SET is_active = false WHERE id = ${a.id}`;
    const after = (await (await admin.get('/api/admin/home-photos')).json()).data;
    expect(after.chosen).toEqual([]);
  });

  test('only admins can see or change the choice', async () => {
    const manager = await createTeamUser('manager');
    const asManager = await teamApi(manager.email, manager.password);
    expect((await asManager.get('/api/admin/home-photos')).status()).toBe(403);
    expect((await asManager.put('/api/admin/home-photos', { data: { picks: [] } })).status()).toBe(403);
    expect((await (await anonymousApi()).get('/api/admin/home-photos')).status()).toBe(401);
    // Too many photos is refused
    const tooMany = Array.from({ length: 13 }, () => ({ talentId: randomUUID(), url: 'https://x.example.com/a.jpg' }));
    expect((await (await adminApi()).put('/api/admin/home-photos', { data: { picks: tooMany } })).status()).toBe(400);
  });

  test.describe('the picker', () => {
    test.use({ storageState: ADMIN_STATE });

    test('pick, reorder and save; "Let the site choose" clears it', async ({ page }) => {
      const a = await talentWithPhotos(['Alpha', 'Beta']);
      await (await adminApi()).put('/api/admin/home-photos', { data: { picks: [] } });

      await page.goto('/admin/home-photos');
      await expect(page.getByText(/Nothing chosen: the site is picking the photos itself/)).toBeVisible();
      const section = page.getByRole('region', { name: a.name });
      await section.getByRole('button', { name: `${a.name}, Alpha` }).click();
      await section.getByRole('button', { name: `${a.name}, Beta` }).click();
      await expect(section.getByRole('button', { name: `${a.name}, Beta, chosen as photo 2` })).toHaveAttribute('aria-pressed', 'true');

      await page.getByRole('button', { name: `Move ${a.name}, Beta up` }).click();
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('status')).toHaveText('Saved');

      const chosen = (await (await (await adminApi()).get('/api/admin/home-photos')).json()).data.chosen;
      expect(chosen.map((p: { alt: string }) => p.alt)).toEqual([`${a.name}, Beta`, `${a.name}, Alpha`]);

      await page.getByRole('button', { name: 'Let the site choose' }).click();
      await expect(page.getByRole('status')).toHaveText('Saved: the site will choose the photos');
      await expect(page.getByText(/Nothing chosen/)).toBeVisible();
    });
  });
});
