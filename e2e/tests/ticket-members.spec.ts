import { test, expect } from '@playwright/test';
import { adminApi } from '../support/auth';
import { createEvent, createFoundingMember, createMember, createTicketType, sql } from '../support/db';
import { placeOrder, startOrder } from '../support/tickets';

/**
 * Members' tickets (migration 071): kept for some tiers and/or Founding
 * members. Everyone else doesn't see them, and the server refuses the order.
 */
const MEMBERS_ONLY = 'One of these tickets is for certain members only. Buy it from your member pass or by tapping your membership card.';

test.describe("Members' tickets", () => {
  test('a Gold ticket is hidden from, and refused to, everyone but Gold members', async ({ request }) => {
    const gold = await createMember({ tier: 'gold' });
    const silver = await createMember({ tier: 'silver' });
    const event = await createEvent();
    const type = await createTicketType(event.id, { name: 'Gold ticket', memberTiers: ['gold'] });
    const items = [{ ticket_type_id: type.id, quantity: 1 }];
    const listing = async (member?: string) =>
      (await (await request.get(`/api/events/${event.id}/tickets${member ? `?member=${member}` : ''}`)).json()).data;

    for (const id of [undefined, silver.id]) {
      const seen = await listing(id);
      expect(seen).toMatchObject({ ticket_types: [], hidden_member_tickets: true });
      expect(JSON.stringify(seen)).not.toContain('Gold');
    }
    expect((await listing(gold.id)).ticket_types[0]).toMatchObject({ name: 'Gold ticket', on_sale: true, members: 'Gold members' });

    // Sent straight to the server, including with a Gold member's email typed in
    const tries = [
      { email: 'public@example.com' },
      { email: silver.email, member: silver.id },
      { email: gold.email },
      { email: 'public@example.com', member_email: gold.email },
    ];
    for (const buyer of tries) {
      expect((await (await placeOrder(request, event.id, items, buyer)).json()).error).toBe(MEMBERS_ONLY);
    }
    await startOrder(request, event.id, items, { email: gold.email, member: gold.id });

    // The member pass lists the event only for Gold
    const passHas = async (id: string) =>
      (await (await request.get(`/api/tickets/on-sale?member=${id}&limit=50`)).json()).data.some((e: { id: string }) => e.id === event.id);
    expect(await passHas(gold.id)).toBe(true);
    expect(await passHas(silver.id)).toBe(false);
  });

  test('Gold and Founding together need both; a Gold Founding member also gets early access to a Gold ticket', async ({ request }) => {
    const gold = await createMember({ tier: 'gold' });
    const founder = await createFoundingMember();
    const goldFounder = await createFoundingMember({ tier: 'gold' });
    const event = await createEvent();
    const both = await createTicketType(event.id, { name: 'Both', memberTiers: ['gold'], foundingOnly: true });
    const early = await createTicketType(event.id, { name: 'Gold later', memberTiers: ['gold'], salesStartInDays: 0.2 });

    const order = (type: string, m: { id: string; email: string }) =>
      placeOrder(request, event.id, [{ ticket_type_id: type, quantity: 1 }], { email: m.email, member: m.id });
    expect((await (await order(both.id, gold)).json()).error).toBe(MEMBERS_ONLY);
    expect((await (await order(both.id, founder)).json()).error).toBe(MEMBERS_ONLY);
    expect((await order(both.id, goldFounder)).ok()).toBe(true);

    expect((await (await order(early.id, gold)).json()).error).toBe('One of these tickets is no longer on sale');
    expect((await (await order(early.id, founder)).json()).error).toBe(MEMBERS_ONLY);
    expect((await order(early.id, goldFounder)).ok()).toBe(true);
  });

  test('the team chooses who can buy, and only those members see the ticket', async ({ page, browser }) => {
    const gold = await createMember({ tier: 'gold' });
    const event = await createEvent();
    await createTicketType(event.id, { name: 'General admission' });
    const admin = await adminApi();
    await page.context().addCookies((await admin.storageState()).cookies);
    await page.goto('/admin/tickets');
    await page.getByLabel('Event').selectOption(event.id);
    await page.getByRole('button', { name: 'Add ticket type' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Inner circle');
    await page.getByLabel('Price (£, 0 = free)').fill('25');
    await page.getByLabel('gold', { exact: true }).check();
    await expect(page.getByText('Gold members only.')).toBeVisible();
    await page.getByRole('button', { name: 'Add ticket', exact: true }).click();
    await expect(page.getByText('Gold members only', { exact: true })).toBeVisible();
    const [saved] = await sql`SELECT member_tiers, founding_only FROM ticket_types WHERE event_id = ${event.id} AND name = 'Inner circle'`;
    expect(saved).toMatchObject({ member_tiers: ['gold'], founding_only: false });

    // Editing keeps the choice
    await page.getByRole('button', { name: 'Edit Inner circle' }).click();
    await expect(page.getByLabel('gold', { exact: true })).toBeChecked();

    const visitor = await browser.newPage();
    await visitor.goto(`/events/${event.id}/tickets`);
    await expect(visitor.getByText('Some tickets are for certain members only.')).toBeVisible();
    await expect(visitor.getByText('Inner circle')).toHaveCount(0);
    await visitor.goto(`/events/${event.id}/tickets?from=pass&member=${gold.id}`);
    await expect(visitor.getByText('Inner circle')).toBeVisible();
    // Unlinking the card takes the ticket away again
    await visitor.getByRole('button', { name: 'Not you?' }).click();
    await expect(visitor.getByText('Inner circle')).toHaveCount(0);
    await visitor.close();
  });
});
