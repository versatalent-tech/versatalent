import { test, expect } from '@playwright/test';
import { createEvent, createFoundingMember, createMember, createTicketType, sql, ticketOrder } from '../support/db';
import { checkoutsForOrder, settle } from '../support/sumup';
import { fakeIp, orderStatus, placeOrder, startOrder } from '../support/tickets';

/**
 * Founding early access: active Founding members can buy up to 2 tickets per
 * event in the 48 hours before general sale (set below: the test database is a
 * copy of the live one, where the team changes these),
 * identified by their card or member pass, never by an email typed on the form.
 */
const NOT_ON_SALE = 'One of these tickets is no longer on sale';

test.describe('Founding early ticket access', () => {
  // Not put back afterwards: the copy is deleted, and another worker may still be using it
  test.beforeAll(async () => {
    await sql`UPDATE programme_settings SET value = '48' WHERE key = 'founding_presale_hours'`;
    await sql`UPDATE programme_settings SET value = '2' WHERE key = 'founding_presale_limit'`;
  });

  test('only an active Founding member, from their pass, can buy before general sale, up to 2 per event', async ({ request }) => {
    const founding = await createFoundingMember();
    const regular = await createMember({ tier: 'black' });
    const event = await createEvent();
    const type = await createTicketType(event.id, { salesStartInDays: 1 }); // general sale in 24h: inside the 48h window
    const item = (quantity: number) => [{ ticket_type_id: type.id, quantity }];

    // Not on sale to the public, nor to a regular member, nor by typing a Founding member's email
    expect((await (await placeOrder(request, event.id, item(1), { email: 'public@example.com' })).json()).error).toBe(NOT_ON_SALE);
    expect((await (await placeOrder(request, event.id, item(1), { email: regular.email, member: regular.id })).json()).error).toBe(NOT_ON_SALE);
    expect((await (await placeOrder(request, event.id, item(1), { email: founding.email })).json()).error).toBe(NOT_ON_SALE);
    expect(
      (await (await placeOrder(request, event.id, item(1), { email: 'other@example.com', member_email: founding.email })).json()).error
    ).toBe(NOT_ON_SALE);

    // The public listing says when Founding members can buy; the member's own listing opens it
    const publicListing = (await (await request.get(`/api/events/${event.id}/tickets`)).json()).data;
    expect(publicListing.ticket_types[0]).toMatchObject({ on_sale: false, early: false });
    expect(publicListing.ticket_types[0].note).toContain('Founding members can buy now');
    const memberListing = (await (await request.get(`/api/events/${event.id}/tickets?member=${founding.id}`)).json()).data;
    expect(memberListing.ticket_types[0]).toMatchObject({ on_sale: true, early: true, max_per_order: 2 });
    expect(memberListing.early_access).toMatchObject({ hours: 48, limit: 2, member_left: 2 });

    // Up to 2 early tickets for this event, across orders
    const tooMany = await placeOrder(request, event.id, item(3), { email: founding.email, member: founding.id });
    expect((await tooMany.json()).error).toBe('Founding early access is up to 2 tickets per member for this event: you can add 2 more');
    const first = await startOrder(request, event.id, item(1), { email: founding.email, member: founding.id });
    const second = await startOrder(request, event.id, item(1), { email: 'friend@example.com', member: founding.id });
    const third = await placeOrder(request, event.id, item(1), { email: founding.email, member: founding.id });
    expect((await third.json()).error).toBe("You've had your 2 Founding early-access tickets for this event. More go on general sale soon.");

    // Paid early orders are marked as early access and linked to the member
    const [checkout] = await checkoutsForOrder(first.id);
    await settle(checkout.id, 'paid');
    expect((await orderStatus(request, first.id, first.token)).body.data.status).toBe('paid');
    expect(await ticketOrder(first.id)).toMatchObject({ status: 'paid', presale: true, member_user_id: founding.id });
    const [item1] = await sql`SELECT presale FROM ticket_order_items WHERE order_id = ${second.id}`;
    expect(item1.presale).toBe(true);

    // The member pass lists the event as early access
    const onSale = (await (await request.get(`/api/tickets/on-sale?member=${founding.id}&limit=50`)).json()).data;
    expect(onSale.find((e: { id: string }) => e.id === event.id)).toMatchObject({ early: true });
    const onSalePublic = (await (await request.get('/api/tickets/on-sale?limit=50')).json()).data;
    expect(onSalePublic.find((e: { id: string }) => e.id === event.id)).toBeUndefined();
  });

  test('early access opens 48 hours before general sale, and its allocation can run out', async ({ request }) => {
    const [a, b] = [await createFoundingMember(), await createFoundingMember()];
    const event = await createEvent();
    const later = await createTicketType(event.id, { name: 'Later', salesStartInDays: 3 }); // outside the window
    const limited = await createTicketType(event.id, { name: 'Limited', salesStartInDays: 1, presaleCapacity: 3, capacity: 100 });

    const tooEarly = await placeOrder(request, event.id, [{ ticket_type_id: later.id, quantity: 1 }], { email: a.email, member: a.id });
    expect((await tooEarly.json()).error).toBe(NOT_ON_SALE);
    const listing = (await (await request.get(`/api/events/${event.id}/tickets?member=${a.id}`)).json()).data;
    expect(listing.ticket_types.find((t: { name: string }) => t.name === 'Later').note).toMatch(/Founding members from/);

    await startOrder(request, event.id, [{ ticket_type_id: limited.id, quantity: 2 }], { email: a.email, member: a.id });
    const over = await placeOrder(request, event.id, [{ ticket_type_id: limited.id, quantity: 2 }], { email: b.email, member: b.id });
    expect((await over.json()).error).toBe('Only 1 early-access "Limited" ticket left');
    await startOrder(request, event.id, [{ ticket_type_id: limited.id, quantity: 1 }], { email: b.email, member: b.id });
    const gone = await placeOrder(request, event.id, [{ ticket_type_id: limited.id, quantity: 1 }], { email: b.email, member: b.id });
    expect((await gone.json()).error).toBe('Founding early access for "Limited" has sold out. General sale opens soon.');
  });

  test('a Founding member buys early on the website from their member pass', async ({ page }) => {
    const founding = await createFoundingMember();
    const event = await createEvent();
    await createTicketType(event.id, { name: 'Early bird', priceCents: 2000, salesStartInDays: 1 });
    await page.setExtraHTTPHeaders({ 'x-nf-client-connection-ip': fakeIp() });

    await page.goto(`/events/${event.id}/tickets?from=pass&member=${founding.id}`);
    await expect(page.getByText('Founding early access.')).toBeVisible();
    await page.getByRole('button', { name: 'One more' }).click();
    await page.getByRole('button', { name: 'One more' }).click();
    await expect(page.getByRole('button', { name: 'One more' })).toBeDisabled(); // 2 per member

    await page.getByLabel('First name').fill('Fay');
    await page.getByLabel('Last name').fill('Founder');
    await page.getByLabel('Email', { exact: true }).fill(founding.email);
    await page.getByLabel('Instagram').fill('@fay.founder');
    await page.getByLabel('I accept the').check();
    await page.getByRole('button', { name: 'Continue to pay £40' }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:4010\/pay\//);
    await page.getByRole('link', { name: 'Pay' }).click();
    await expect(page.getByRole('heading', { name: /You're going, Fay!/ })).toBeVisible();

    const orderId = page.url().match(/order\/([0-9a-f-]{36})/)![1];
    expect(await ticketOrder(orderId)).toMatchObject({ status: 'paid', presale: true, quantity: 2, member_user_id: founding.id });
  });

  test('without a Founding Membership the page shows when general sale opens', async ({ page }) => {
    const regular = await createMember();
    const event = await createEvent();
    await createTicketType(event.id, { salesStartInDays: 1 });
    await page.goto(`/events/${event.id}/tickets?from=pass&member=${regular.id}`);
    await expect(page.getByText(/On sale from .* · Founding members can buy now/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'One more' })).toHaveCount(0);
  });
});
