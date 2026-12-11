import { test, expect, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { createMember, createTeamUser, sql } from '../support/db';
import { adminApi, anonymousApi, teamApi } from '../support/auth';
import { ADMIN_STATE } from '../support/env';

/**
 * The VIP welcome letter: the designed A5 page with the member's first name
 * and a QR code to their member pass, one page per card request.
 */
async function memberToPost(name: string) {
  const member = await createMember();
  await sql`UPDATE users SET name = ${name} WHERE id = ${member.id}`;
  const [request] = await sql`
    INSERT INTO card_requests (user_id, status, recipient_name, address_line1, city, postcode, fee_cents, payment_status)
    VALUES (${member.id}, 'to_post', ${name}, '1 Test Street', 'Leeds', 'LS1 1AA', 0, 'waived')
    RETURNING id
  `;
  return { ...member, requestId: request.id as string };
}

const lettersUrl = (ids: string[]) => `/api/admin/card-requests/letters?ids=${ids.join(',')}`;

test.describe('VIP welcome letters', () => {
  test('one A5 page per request, in the order asked', async () => {
    const maria = await memberToPost('Maria Silva');
    const joao = await memberToPost('João Pereira');
    const admin = await adminApi();
    const response = await admin.get(lettersUrl([joao.requestId, maria.requestId]));
    expect(response.status(), await response.text()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/pdf');
    const pdf = await PDFDocument.load(await response.body());
    expect(pdf.getPageCount()).toBe(2);
    for (const page of pdf.getPages()) {
      const { width, height } = page.getSize();
      expect([Math.round(width), Math.round(height)]).toEqual([420, 595]);
    }
    // Who each page is for, in order, with the pass its QR opens
    expect(pdf.getKeywords()).toMatch(new RegExp(`^João \\S+/vip/${joao.id} \\| Maria \\S+/vip/${maria.id}$`));
  });

  test('one request downloads as that member’s letter', async () => {
    const member = await memberToPost('Ana Costa');
    const admin = await adminApi();
    const response = await admin.get(lettersUrl([member.requestId]));
    expect(response.status()).toBe(200);
    expect(response.headers()['content-disposition']).toContain('VersaTalent-VIP-welcome-Ana.pdf');
    const pdf = await PDFDocument.load(await response.body());
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getKeywords()).toContain(`/vip/${member.id}`);
  });

  test('unknown requests are left out; none at all is 404', async () => {
    const member = await memberToPost('Rui Santos');
    const admin = await adminApi();
    const unknown = '00000000-0000-4000-8000-000000000000';
    const response = await admin.get(lettersUrl([unknown, member.requestId, 'not-an-id']));
    expect(response.status()).toBe(200);
    expect((await PDFDocument.load(await response.body())).getPageCount()).toBe(1);
    expect((await admin.get(lettersUrl([unknown]))).status()).toBe(404);
  });

  test('only admins can make letters', async () => {
    const member = await memberToPost('Lia Moreira');
    const manager = await createTeamUser('manager');
    expect((await (await teamApi(manager.email, manager.password)).get(lettersUrl([member.requestId]))).status()).toBe(403);
    expect((await (await anonymousApi()).get(lettersUrl([member.requestId]))).status()).toBe(401);
  });

  test.describe('on the card queue', () => {
    test.use({ storageState: ADMIN_STATE });

    async function openQueue(page: Page) {
      await page.goto('/admin/membership-cards');
    }

    test('Letter on a request downloads its letter', async ({ page }) => {
      const member = await memberToPost('Beatriz Lopes');
      await openQueue(page);
      const row = page.locator('li', { hasText: 'Beatriz Lopes' });
      const downloading = page.waitForEvent('download');
      await row.getByRole('button', { name: 'Letter' }).click();
      expect((await downloading).suggestedFilename()).toBe('VersaTalent-VIP-welcome-Beatriz.pdf');
      expect(member.id).toBeTruthy();
    });

    test('Letters downloads the ticked requests in one PDF', async ({ page }) => {
      await memberToPost('Carla Nunes');
      await memberToPost('Duarte Reis');
      await openQueue(page);
      for (const name of ['Carla Nunes', 'Duarte Reis']) {
        await page.locator('li', { hasText: name }).getByRole('checkbox').check();
      }
      const downloading = page.waitForEvent('download');
      await page.getByRole('button', { name: /Print 2 letters/ }).click();
      const file = await downloading;
      expect(file.suggestedFilename()).toBe('VersaTalent-VIP-welcome-letters.pdf');
      const pdf = await PDFDocument.load(await (await import('node:fs/promises')).readFile((await file.path())!));
      expect(pdf.getPageCount()).toBe(2);
    });
  });
});
