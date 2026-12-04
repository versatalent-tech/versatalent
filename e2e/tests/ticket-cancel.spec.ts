import { test, expect, type Page } from '@playwright/test';
import { createEvent, createTicketType, ticketOrder, uniq } from '../support/db';
import { checkouts, settle } from '../support/sumup';
import { fakeIp, orderStatus, startOrder } from '../support/tickets';

/** Fill the buying form for one £15 ticket and go to the pretend SumUp page */
async function goToPayment(page: Page, eventId: string) {
  await page.setExtraHTTPHeaders({ 'x-nf-client-connection-ip': fakeIp() });
  await page.goto(`/events/${eventId}/tickets`);
  await page.getByRole('button', { name: 'One more' }).click();
  await page.getByLabel('First name').fill('Bea');
  await page.getByLabel('Last name').fill('Back');
  await page.getByLabel('Email', { exact: true }).fill(`${uniq('bea')}@example.com`); // the per-email order limit
  await page.getByLabel('Instagram').fill('@bea.back');
  await page.getByLabel('I accept the').check();
  await page.getByRole('button', { name: 'Continue to pay £15' }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:4010\/pay\//);
  const checkoutId = page.url().match(/\/pay\/([^/?]+)/)![1];
  const checkout = (await checkouts()).find((c) => c.id === checkoutId)!;
  const orderId = checkout.checkout_reference.match(/vttix-([0-9a-f-]{36})-/)![1];
  return { checkoutId, orderId };
}

test.describe('Leaving the payment page with the Back button', () => {
  test('the order is cancelled, its tickets released, and the form says so', async ({ page }) => {
    const event = await createEvent();
    const type = await createTicketType(event.id, { capacity: 1 });
    const { checkoutId, orderId } = await goToPayment(page, event.id);

    await page.goBack();
    await expect(page.getByRole('status')).toContainText("Payment cancelled. You haven't been charged");
    // Not stuck "processing": the form can be sent again, and the details are kept
    // (filled in again if the browser reloaded the page on the way back)
    await expect(page.getByRole('button', { name: 'Continue to pay £15' })).toBeEnabled();
    await expect(page.getByLabel('First name')).toHaveValue('Bea');
    await expect(page.getByLabel('Instagram')).toHaveValue('@bea.back');
    await page.getByLabel('I accept the').check(); // terms are accepted again each time

    expect(await ticketOrder(orderId)).toMatchObject({ status: 'cancelled' });
    expect((await checkouts()).find((c) => c.id === checkoutId)?.status).toBe('EXPIRED'); // SumUp page closed
    // The only ticket is back on sale
    const listing = (await (await page.request.get(`/api/events/${event.id}/tickets`)).json()).data;
    expect(listing.ticket_types.find((t: { id: string }) => t.id === type.id)).toMatchObject({ on_sale: true, remaining: 1 });

    // Buying again works
    await page.getByRole('button', { name: 'Continue to pay £15' }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:4010\/pay\//);
    await page.getByRole('link', { name: 'Pay' }).click();
    await expect(page.getByRole('heading', { name: /You're going, Bea!/ })).toBeVisible();
  });

  test('paid on SumUp, then Back: the buyer is shown their tickets, not a cancellation', async ({ page }) => {
    const event = await createEvent();
    await createTicketType(event.id);
    const { checkoutId, orderId } = await goToPayment(page, event.id);
    await settle(checkoutId, 'paid'); // paid, but came back before SumUp sent them on

    await page.goBack();
    await expect(page.getByRole('heading', { name: /You're going, Bea!/ })).toBeVisible();
    expect(await ticketOrder(orderId)).toMatchObject({ status: 'paid' });

    // Opening the buying page again later doesn't bounce them to the old order
    await page.goto(`/events/${event.id}/tickets`);
    await expect(page.getByRole('button', { name: 'Choose your tickets' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0);
  });

  test('a payment that arrives after cancelling still counts', async ({ request }) => {
    const event = await createEvent();
    const type = await createTicketType(event.id);
    const order = await startOrder(request, event.id, [{ ticket_type_id: type.id, quantity: 1 }], { email: 'late@example.com' });
    const checkout = (await checkouts()).find((c) => c.checkout_reference.includes(order.id))!;

    const cancel = await request.post(`/api/tickets/orders/${order.id}/cancel`, { data: { k: order.token } });
    expect((await cancel.json()).data.status).toBe('cancelled');
    // Without the private link nothing happens
    const stranger = await request.post(`/api/tickets/orders/${order.id}/cancel`, { data: { k: 'x'.repeat(32) } });
    expect(stranger.status()).toBe(404);

    // SumUp says it was paid after all (e.g. a second tab): the order becomes paid
    await settle(checkout.id, 'paid');
    await request.post('/api/webhooks/sumup-online', { data: { event_type: 'CHECKOUT_STATUS_CHANGED', id: checkout.id } });
    expect((await orderStatus(request, order.id, order.token)).body.data.status).toBe('paid');
  });
});
