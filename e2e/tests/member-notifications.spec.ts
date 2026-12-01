import { test, expect } from '@playwright/test';
import { createTeamUser, sql, uniq } from '../support/db';
import { adminApi, anonymousApi, teamApi } from '../support/auth';
import { notifyNewMember } from '../../src/lib/notifications/notify';

/**
 * Admins hear about new members: a new VIP programme member (their first
 * card paid for or waived) and Founding Memberships (new or renewed).
 * Managers and road managers don't (these are admin-only sections).
 */

const setting = (key: string, value: unknown) => sql`
  INSERT INTO programme_settings (key, value) VALUES (${key}, ${JSON.stringify(value)})
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
`;

type Row = { kind: string; title: string; body: string; link: string | null };

/** This member's notifications for one admin (other tests' members are left out) */
async function aboutMember(adminId: string, lastName: string): Promise<Row[]> {
  return (await sql`
    SELECT kind, title, body, link FROM notifications
    WHERE user_id = ${adminId} AND body LIKE ${`%${lastName}%`} ORDER BY created_at, id
  `) as Row[];
}

const randomIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

/** Sign up through the website form (fee £0: they're a member straight away) */
async function join() {
  const lastName = uniq('Member');
  const email = `${uniq('member')}@example.com`;
  const visitor = await anonymousApi();
  const res = await visitor.post('/api/membership/apply', {
    headers: { 'x-forwarded-for': randomIp() },
    data: {
      first_name: 'New',
      last_name: lastName,
      email,
      phone: '07700 900123',
      date_of_birth: '1990-05-01',
      address_line1: '1 Test Street',
      city: 'Leeds',
      postcode: 'LS1 1AA',
      accept_terms: true,
    },
  });
  expect(res.status(), await res.text()).toBe(200);
  const [row] = await sql`SELECT r.id AS request_id, u.id AS user_id FROM card_requests r JOIN users u ON u.id = r.user_id WHERE u.email = ${email}`;
  return { lastName, email, requestId: row.request_id as string, userId: row.user_id as string };
}

async function sellFounding(email: string) {
  const res = await (await adminApi()).post('/api/admin/founding/sales', { data: { email, method: 'cash', price_cents: 2999 } });
  expect(res.status(), await res.text()).toBe(200);
}

test.describe.configure({ mode: 'serial' });

test.describe('New member notifications', () => {
  test.beforeAll(async () => {
    await setting('signup_open', true);
    await setting('card_delivery_fee_cents', 0);
    // Only on the test copy: make sure there are Founding places left
    await setting('founding_cap', 1_000_000);
  });

  test('a new VIP member: admins told once; managers and road managers not', async () => {
    const admin = await createTeamUser('admin');
    const manager = await createTeamUser('manager');
    const roadManager = await createTeamUser('road_manager');
    const member = await join();

    expect(await aboutMember(admin.id, member.lastName)).toEqual([
      { kind: 'member_joined', title: 'New VIP member', body: `New ${member.lastName} · Leeds · card to post`, link: '/admin/membership-cards' },
    ]);
    // Confirming again (webhook and welcome page) doesn't repeat it
    await notifyNewMember(member.requestId);
    expect(await aboutMember(admin.id, member.lastName)).toHaveLength(1);
    expect(await aboutMember(manager.id, member.lastName)).toEqual([]);
    expect(await aboutMember(roadManager.id, member.lastName)).toEqual([]);
  });

  test('an admin waiving the fee tells the other admins; a replacement card isn’t a new member', async () => {
    const admin = await createTeamUser('admin');
    const member = await join();
    // Their first application was waiting on a fee; the membership hasn't started
    await sql`UPDATE card_requests SET status = 'awaiting_payment', payment_status = 'pending', fee_cents = 299 WHERE id = ${member.requestId}`;
    await sql`DELETE FROM notifications WHERE body LIKE ${`%${member.lastName}%`}`;

    const waive = (id: string) => adminApi().then((api) => api.post(`/api/admin/card-requests/${id}`, { data: { action: 'waive_fee' } }));
    const first = await waive(member.requestId);
    expect(first.status(), await first.text()).toBe(200);
    expect((await aboutMember(admin.id, member.lastName)).map((r) => r.title)).toEqual(['New VIP member']);

    // A second card for the same member, once the first is closed (only one may be open)
    await sql`UPDATE card_requests SET status = 'cancelled' WHERE id = ${member.requestId}`;
    const [replacement] = await sql`
      INSERT INTO card_requests (user_id, recipient_name, address_line1, city, postcode, fee_cents)
      VALUES (${member.userId}, ${`New ${member.lastName}`}, '1 Test Street', 'Leeds', 'LS1 1AA', 299)
      RETURNING id
    `;
    const second = await waive(replacement.id);
    expect(second.status(), await second.text()).toBe(200);
    expect(await aboutMember(admin.id, member.lastName)).toHaveLength(1);
  });

  test('a Founding Membership sold in person: “New Founding Member” for admins', async () => {
    const admin = await createTeamUser('admin');
    const member = await join();
    await sellFounding(member.email);
    const founding = (await aboutMember(admin.id, member.lastName)).filter((r) => r.kind === 'founding_joined');
    expect(founding).toEqual([
      expect.objectContaining({ title: 'New Founding Member', body: expect.stringContaining('paid in person'), link: '/admin/founding-members' }),
    ]);
  });

  test('a member who had an earlier Founding year: “Founding Membership renewed”', async () => {
    const admin = await createTeamUser('admin');
    const member = await join();
    await sql`
      INSERT INTO paid_memberships (user_id, status, price_cents, source, starts_at, ends_at, paid_at)
      VALUES (${member.userId}, 'expired', 2999, 'online', NOW() - INTERVAL '2 years', NOW() - INTERVAL '1 year', NOW() - INTERVAL '2 years')
    `;
    await sellFounding(member.email);
    expect((await aboutMember(admin.id, member.lastName)).filter((r) => r.kind === 'founding_joined').map((r) => r.title)).toEqual([
      'Founding Membership renewed',
    ]);
  });
});

test.describe('Dashboard', () => {
  test('the dashboard links to Notifications', async ({ page }) => {
    const manager = await createTeamUser('manager');
    const api = await teamApi(manager.email, manager.password);
    await page.context().addCookies((await api.storageState()).cookies);
    await page.goto('/admin');
    await page.getByRole('link', { name: 'Notifications' }).first().click();
    await expect(page).toHaveURL(/\/admin\/notifications$/);
    await expect(page.getByRole('heading', { name: /Your\s*Notifications/ })).toBeVisible();
  });
});
