import { test, expect } from '@playwright/test';
import { sql, uniq } from '../support/db';
import { anonymousApi } from '../support/auth';

/**
 * While the card delivery fee is £0, people who sign up have nothing to pay:
 * the fee is waived, their membership starts, and their card goes straight
 * to the "To post" list.
 */

const setting = (key: string, value: unknown) => sql`
  INSERT INTO programme_settings (key, value) VALUES (${key}, ${JSON.stringify(value)})
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
`;

function application() {
  return {
    first_name: 'Free',
    last_name: 'Fee',
    email: `${uniq('free-fee')}@example.com`,
    phone: '07700 900123',
    date_of_birth: '1990-05-01',
    address_line1: '1 Test Street',
    city: 'Leeds',
    postcode: 'LS1 1AA',
    accept_terms: true,
  };
}

async function requestOf(email: string) {
  const [row] = await sql`
    SELECT r.id, r.status, r.payment_status, r.fee_cents, r.user_id,
      (SELECT status FROM vip_memberships m WHERE m.user_id = r.user_id) AS membership
    FROM card_requests r JOIN users u ON u.id = r.user_id WHERE u.email = ${email}
  `;
  return row;
}

test.describe.configure({ mode: 'serial' });

test.describe('£0 card delivery fee', () => {
  test.beforeAll(async () => {
    await setting('signup_open', true);
    await setting('card_delivery_fee_cents', 0);
  });

  test('sign-up is waived and fully processed, with no payment page', async () => {
    const visitor = await anonymousApi();
    const input = application();
    const response = await visitor.post('/api/membership/apply', { data: input });
    expect(response.status(), await response.text()).toBe(200);
    const body = await response.json();
    expect(body.data.paymentUrl).toBeNull();

    const request = await requestOf(input.email);
    expect(request).toMatchObject({ status: 'to_post', payment_status: 'waived', fee_cents: 0, membership: 'active' });

    const status = await (await visitor.get(`/api/membership/status?r=${request.id}`)).json();
    expect(status.data).toMatchObject({ status: 'to_post', payment_status: 'waived', can_retry_payment: false });
  });

  test('a £0 application left waiting for payment is waived when they press Pay', async () => {
    const visitor = await anonymousApi();
    const input = application();
    expect((await visitor.post('/api/membership/apply', { data: input })).status()).toBe(200);
    const request = await requestOf(input.email);
    // Applied at £0 before sign-ups were waived automatically, so still waiting
    await sql`UPDATE card_requests SET status = 'awaiting_payment', payment_status = 'pending' WHERE id = ${request.id}`;
    await sql`DELETE FROM vip_memberships WHERE user_id = ${request.user_id}`;

    const response = await visitor.post('/api/membership/pay', { data: { request_id: request.id } });
    expect(response.status(), await response.text()).toBe(200);
    expect((await response.json()).data.paymentUrl).toContain(`/membership/welcome?r=${request.id}`);
    expect(await requestOf(input.email)).toMatchObject({ status: 'to_post', payment_status: 'waived', membership: 'active' });
  });

  test('someone who applied when there was a fee still pays it', async () => {
    const visitor = await anonymousApi();
    const input = application();
    expect((await visitor.post('/api/membership/apply', { data: input })).status()).toBe(200);
    const request = await requestOf(input.email);
    await sql`UPDATE card_requests SET status = 'awaiting_payment', payment_status = 'pending', fee_cents = 299 WHERE id = ${request.id}`;

    const response = await visitor.post('/api/membership/pay', { data: { request_id: request.id } });
    expect(response.status(), await response.text()).toBe(200);
    expect((await response.json()).data.paymentUrl).not.toContain('/membership/welcome');
    expect(await requestOf(input.email)).toMatchObject({ status: 'awaiting_payment', payment_status: 'pending' });
  });
});
