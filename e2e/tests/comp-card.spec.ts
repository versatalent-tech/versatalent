/**
 * Talent comp cards: made by the team from a talent's own photos and
 * measurements, downloaded as a PDF or saved to the talent's documents.
 */
import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { createTalent, createTalentLogin, createTeamUser, sql } from '../support/db';
import { adminApi, portalApi, teamApi } from '../support/auth';

async function model() {
  const talent = await createTalent();
  await sql`UPDATE talents SET industry = 'modeling', profession = 'Model', image_src = '/deejaywg/IMG_8976.jpg',
              industry_details = ${JSON.stringify({ height: '180cm', waist: '76cm', eye_colour: 'Brown' })}::jsonb
            WHERE id = ${talent.id}`;
  await sql`SELECT save_talent_portfolio(${talent.id}::uuid, ${JSON.stringify([
    { id: 'c1', title: 'One', description: '', type: 'image', url: '/deejaywg/IMG_8987.jpg' },
    { id: 'c2', title: 'Two', description: '', type: 'image', url: '/deejaywg/IMG_8996.jpg' },
    { id: 'c3', title: 'Clip', description: '', type: 'video', url: 'https://example.com/clip.mp4' },
  ])}::jsonb)`;
  return talent;
}

test.describe('Talent comp cards', () => {
  test('the team picks photos, downloads the card and saves it to the documents', async ({ page }) => {
    const admin = await adminApi();
    const talent = await model();

    // The photos to pick from: the main picture first, then the portfolio's images (no videos)
    const source = (await (await admin.get(`/api/talents/${talent.id}/comp-card`)).json()).data;
    expect(source.photos).toEqual(['/deejaywg/IMG_8976.jpg', '/deejaywg/IMG_8987.jpg', '/deejaywg/IMG_8996.jpg']);
    expect(source.measurements).toMatchObject({ Height: '180cm', Waist: '76cm', Eyes: 'Brown' });
    expect(source.subtitle).toBe('Model · Leeds, UK');

    const res = await admin.post(`/api/talents/${talent.id}/comp-card`, { data: { cover: source.photos[0], photos: source.photos.slice(1) } });
    expect(res.status(), await res.text()).toBe(200);
    expect(res.headers()['content-type']).toBe('application/pdf');
    expect(res.headers()['content-disposition']).toContain('comp%20card.pdf');
    const pdf = await PDFDocument.load(await res.body());
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getTitle()).toBe(`${talent.name} - comp card`);

    // Only the talent's own photos, at most four on the back
    const foreign = await admin.post(`/api/talents/${talent.id}/comp-card`, { data: { cover: 'https://example.com/not-theirs.jpg', photos: [] } });
    expect(foreign.status()).toBe(400);
    expect((await foreign.json()).error).toContain("talent's own photos");
    const many = await admin.post(`/api/talents/${talent.id}/comp-card`, { data: { cover: source.photos[0], photos: Array(5).fill(source.photos[1]) } });
    expect(many.status()).toBe(400);

    // In the admin: choose photos, save to documents; it shows in the list
    await page.context().addCookies((await admin.storageState()).cookies);
    await page.goto(`/admin/bookings/talent-documents?talent=${talent.id}`);
    await page.getByRole('button', { name: 'Choose photos' }).click();
    const maker = page.getByTestId('comp-card-maker');
    await expect(maker.getByRole('button', { name: 'Photo, Cover' })).toBeVisible();
    await expect(maker.getByRole('button', { name: 'Photo, Back 1' })).toBeVisible();
    await expect(maker.getByText('Measurements: Height 180cm, Waist 76cm, Eyes Brown.')).toBeVisible();
    await maker.getByRole('button', { name: 'Save to documents' }).click();
    await expect(maker.getByRole('status')).toContainText('Saved to the documents below');
    const saved = await sql`SELECT kind, content_type, filename, visible_to_talent FROM documents WHERE talent_id = ${talent.id}`;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ kind: 'comp_card', content_type: 'application/pdf', filename: `${talent.name} comp card.pdf`, visible_to_talent: false });
    await expect(page.getByText(`${talent.name} comp card.pdf`)).toBeVisible();
  });

  test('only the team can make one', async () => {
    const talent = await model();
    const login = await createTalentLogin(talent.id);
    const portal = await portalApi(login.email, login.password);
    expect((await portal.get(`/api/talents/${talent.id}/comp-card`)).status()).toBe(401);

    // A road manager can't change bookings, so can't make one
    const road = await createTeamUser('road_manager');
    const roadApi = await teamApi(road.email, road.password);
    const res = await roadApi.post(`/api/talents/${talent.id}/comp-card`, { data: { cover: '/deejaywg/IMG_8976.jpg', photos: [] } });
    expect([403, 404]).toContain(res.status());
  });
});
