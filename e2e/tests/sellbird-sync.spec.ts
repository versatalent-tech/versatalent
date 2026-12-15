import { createHmac, randomUUID } from 'crypto';
import { test, expect } from '@playwright/test';
import { anonymousApi } from '../support/auth';
import { createOrganisation, sql, uniq } from '../support/db';

/**
 * Sellbird (outreach) reports to /api/webhooks/sellbird: an approved email
 * becomes a client, a contact and a Lead deal; a yes moves the deal to
 * Qualified; a booked call becomes a CRM meeting. Deliveries are retried, so
 * repeating one must not duplicate anything.
 */

const SECRET = process.env.SELLBIRD_WEBHOOK_SECRET!;

function sign(body: string, timestamp = Math.floor(Date.now() / 1000), secret = SECRET) {
  const mac = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${mac}`;
}

async function send(type: string, data: Record<string, unknown>, opts: { id?: string; signature?: string | null } = {}) {
  const body = JSON.stringify({ id: opts.id ?? `evt_${randomUUID()}`, type, created_at: new Date().toISOString(), data });
  const api = await anonymousApi();
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const signature = opts.signature === undefined ? sign(body) : opts.signature;
  if (signature !== null) headers['sellbird-signature'] = signature;
  return api.post('/api/webhooks/sellbird', { data: body, headers });
}

function person(overrides: Record<string, unknown> = {}) {
  const tag = uniq('sb');
  return {
    email: `${tag}@${tag}.example`,
    first_name: 'Sam',
    last_name: 'Example',
    title: 'Creative Director',
    company: `E2E ${tag} Creative Agency`,
    website: `https://www.${tag}.example/`,
    industry: 'Marketing, Advertising & Creative Agencies',
    city: 'Leeds',
    ...overrides,
  };
}

const approved = (p: ReturnType<typeof person>, step = 1) => ({
  person: p,
  email: { subject: 'Your spring campaign', body: `Hi Sam, step ${step}`, step },
});

async function crmFor(email: string) {
  const contacts = await sql`SELECT * FROM contacts WHERE lower(email) = ${email}`;
  const contact = contacts[0];
  const orgs = contact?.organisation_id ? await sql`SELECT * FROM organisations WHERE id = ${contact.organisation_id}` : [];
  const deals = contact ? await sql`SELECT * FROM deals WHERE contact_id = ${contact.id}` : [];
  const emails = contact ? await sql`SELECT * FROM activities WHERE contact_id = ${contact.id} AND type = 'email'` : [];
  return { contacts, contact, org: orgs[0], deals, emails };
}

test.describe('Sellbird to CRM', () => {
  test('refuses unsigned, wrongly signed and stale deliveries', async () => {
    const p = person();
    expect((await send('email.approved', approved(p), { signature: null })).status()).toBe(401);
    expect((await send('email.approved', approved(p), { signature: sign('{}') })).status()).toBe(401);
    const old = Math.floor(Date.now() / 1000) - 3600;
    const body = JSON.stringify({ id: 'evt_old', type: 'email.approved', data: approved(p) });
    const api = await anonymousApi();
    const stale = await api.post('/api/webhooks/sellbird', {
      data: body,
      headers: { 'content-type': 'application/json', 'sellbird-signature': sign(body, old) },
    });
    expect(stale.status()).toBe(401);
    expect((await crmFor(p.email)).contacts).toHaveLength(0);
  });

  test('an approved email becomes a client, a contact and a Lead deal, once', async () => {
    const p = person();
    const id = `evt_${randomUUID()}`;
    expect((await send('email.approved', approved(p), { id })).status()).toBe(200);
    expect((await send('email.approved', approved(p), { id })).status()).toBe(200); // Sellbird retried

    const crm = await crmFor(p.email);
    expect(crm.contacts).toHaveLength(1);
    expect(crm.contact.name).toBe('Sam Example');
    expect(crm.contact.job_title).toBe('Creative Director');
    expect(crm.contact.lawful_basis).toBe('legitimate_interest');
    expect(crm.org.name).toBe(p.company);
    expect(crm.org.type).toBe('agency');
    expect(crm.org.city).toBe('Leeds');
    expect(crm.deals).toHaveLength(1);
    expect(crm.deals[0]).toMatchObject({ stage: 'lead', source: 'outreach' });
    expect(crm.emails).toHaveLength(1);
    expect(crm.emails[0].subject).toBe('Sent: Your spring campaign');

    // A follow-up lands on the same deal
    await send('email.approved', approved(p, 2));
    const after = await crmFor(p.email);
    expect(after.deals).toHaveLength(1);
    expect(after.emails).toHaveLength(2);
  });

  test('matches a client already in the CRM by its website', async () => {
    const p = person({ company: 'Different Name Ltd', industry: 'Fashion & Apparel Brands' });
    const host = new URL(p.website as string).hostname.replace(/^www\./, '');
    const existing = await createOrganisation(uniq('E2E Existing Brand'));
    await sql`UPDATE organisations SET website = ${`http://${host}/about`} WHERE id = ${existing.id}`;

    await send('email.approved', approved(p));
    const crm = await crmFor(p.email);
    expect(crm.contact.organisation_id).toBe(existing.id);
    expect(crm.org.name).toBe(existing.name); // the CRM's own name is kept
  });

  test('a yes moves the deal to Qualified; later news does not move it back', async () => {
    const p = person();
    await send('email.approved', approved(p));
    const reply = { person: p, intent: 'accepted_offer', text: 'Yes please, send the casting brief.' };
    expect((await send('reply.received', reply)).status()).toBe(200);
    await send('reply.received', reply); // retried

    const crm = await crmFor(p.email);
    expect(crm.deals[0].stage).toBe('qualified');
    expect(crm.emails.filter((e: any) => e.subject.startsWith('Reply from'))).toHaveLength(1);
    const moves = await sql`SELECT subject FROM activities WHERE deal_id = ${crm.deals[0].id} AND type = 'stage_change'`;
    expect(moves.map((m: any) => m.subject)).toEqual(['Lead → Qualified']);

    await sql`UPDATE deals SET stage = 'proposal' WHERE id = ${crm.deals[0].id}`;
    await send('reply.received', { person: p, intent: 'interested', text: 'Any update?' });
    expect((await crmFor(p.email)).deals[0].stage).toBe('proposal');
  });

  test('a question leaves the deal at Lead; an opt-out marks do not contact', async () => {
    const p = person();
    await send('email.approved', approved(p));
    await send('reply.received', { person: p, intent: 'question', text: 'Who are you?' });
    expect((await crmFor(p.email)).deals[0].stage).toBe('lead');

    await send('reply.received', { person: p, intent: 'unsubscribe', text: 'Please remove me.' });
    const crm = await crmFor(p.email);
    expect(crm.contact.do_not_contact).toBe(true);
    expect(crm.deals[0].stage).toBe('lead');
  });

  test('a booked call qualifies the deal and adds one CRM meeting', async () => {
    const p = person();
    await send('email.approved', approved(p));
    const startsAt = new Date(Date.now() + 3 * 86400000).toISOString();
    const booked = { person: p, meeting: { starts_at: startsAt } };
    expect((await send('meeting.booked', booked)).status()).toBe(200);
    await send('meeting.booked', booked); // retried

    const crm = await crmFor(p.email);
    expect(crm.deals[0].stage).toBe('qualified');
    const meetings = await sql`SELECT * FROM meetings WHERE deal_id = ${crm.deals[0].id}`;
    expect(meetings).toHaveLength(1);
    expect(meetings[0].title).toBe(`Call with Sam Example (${p.company})`);
    expect(meetings[0].organisation_id).toBe(crm.org.id);
  });

  test('acknowledges events it does not act on', async () => {
    const response = await send('test.ping', {});
    expect(response.status()).toBe(200);
    expect((await response.json()).ignored).toBe('test.ping');
  });
});
