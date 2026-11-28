import { test, expect } from '@playwright/test';
import { createMember, sql } from '../support/db';
import { adminApi } from '../support/auth';

/**
 * The welcome gives a new member their member pass link, to use before their
 * card arrives. It's a service message, so every new member is listed,
 * whatever they chose about marketing.
 */

async function welcomeList() {
  const admin = await adminApi();
  const response = await admin.get('/api/admin/outreach?campaign=welcome');
  expect(response.status()).toBe(200);
  return (await response.json()).data.candidates as { user_id: string; values: Record<string, string> }[];
}

test.describe('Welcome message', () => {
  test('lists a new member who agreed to no marketing, with their pass link', async () => {
    const member = await createMember();
    await sql`
      INSERT INTO vip_profiles (user_id, consent_email, consent_sms) VALUES (${member.id}, false, false)
      ON CONFLICT (user_id) DO UPDATE SET consent_email = false, consent_sms = false
    `;
    const candidate = (await welcomeList()).find((c) => c.user_id === member.id);
    expect(candidate, 'member without consent should be on the welcome list').toBeTruthy();
    expect(candidate!.values.pass_link).toMatch(new RegExp(`/vip/${member.id}$`));
  });

  test('still leaves out members who joined more than 14 days ago', async () => {
    const member = await createMember();
    await sql`UPDATE vip_memberships SET created_at = NOW() - INTERVAL '15 days' WHERE user_id = ${member.id}`;
    expect((await welcomeList()).some((c) => c.user_id === member.id)).toBe(false);
  });
});
