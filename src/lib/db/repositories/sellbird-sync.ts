import { sql } from '../client';
import { createActivity, createContact, createDeal, createOrganisation, updateDeal, type CrmActor, type CrmScope } from './crm';
import { createMeeting } from './meetings';
import { displayName, domainOf, organisationTypeFor, type SellbirdPerson } from '@/lib/integrations/sellbird';

/**
 * Writes what Sellbird reports into the CRM. Sellbird retries a delivery until
 * it gets a 2xx, so every write here is safe to repeat: people are matched by
 * email, companies by website then name, and an email, reply or meeting that
 * is already on the deal is not added twice.
 *
 * Records are created by "Sellbird" with no owner, so admins see them; a
 * person can take a deal over by setting its owner as usual.
 */

const SELLBIRD: CrmActor = { userId: null, name: 'Sellbird' };
const ADMIN_SCOPE: CrmScope = { all: true, userId: null, name: 'Sellbird', talentIds: [] };

export interface ProspectLinks {
  organisationId: string | null;
  contactId: string;
  dealId: string | null;
}

async function findOrganisation(person: SellbirdPerson): Promise<string | null> {
  const domain = domainOf(person);
  if (domain) {
    const rows = await sql`
      SELECT id FROM organisations
      WHERE website IS NOT NULL
        AND lower(split_part(regexp_replace(trim(website), '^([a-z]+://)?(www\\.)?', '', 'i'), '/', 1)) = ${domain}
      ORDER BY created_at
      LIMIT 1
    `;
    if (rows[0]) return rows[0].id;
  }
  if (person.company) {
    const rows = await sql`SELECT id FROM organisations WHERE lower(name) = lower(${person.company}) ORDER BY created_at LIMIT 1`;
    if (rows[0]) return rows[0].id;
  }
  return null;
}

async function ensureOrganisation(person: SellbirdPerson): Promise<string | null> {
  if (!person.company && !domainOf(person)) return null;
  const existing = await findOrganisation(person);
  if (existing) {
    // Fill gaps only: never overwrite what someone typed in the CRM
    await sql`
      UPDATE organisations SET
        website = COALESCE(website, ${person.website ?? (domainOf(person) ? `https://${domainOf(person)}` : null)}),
        city = COALESCE(city, ${person.city}),
        updated_at = NOW()
      WHERE id = ${existing}
    `;
    return existing;
  }
  const domain = domainOf(person);
  return createOrganisation(SELLBIRD, {
    name: person.company || domain!,
    type: organisationTypeFor(person),
    website: person.website ?? (domain ? `https://${domain}` : null),
    email: null,
    phone: null,
    city: person.city,
    country: null,
    notes: person.industry ? `Industry: ${person.industry}` : null,
    tags: ['sellbird'],
    owner_user_id: null,
  } as Parameters<typeof createOrganisation>[1]);
}

async function ensureContact(person: SellbirdPerson, organisationId: string | null): Promise<string> {
  const rows = await sql`SELECT id, organisation_id FROM contacts WHERE lower(email) = ${person.email} ORDER BY created_at LIMIT 1`;
  if (rows[0]) {
    await sql`
      UPDATE contacts SET
        organisation_id = COALESCE(organisation_id, ${organisationId}),
        job_title = COALESCE(job_title, ${person.title}),
        updated_at = NOW()
      WHERE id = ${rows[0].id}
    `;
    return rows[0].id;
  }
  return createContact(SELLBIRD, {
    organisation_id: organisationId,
    name: displayName(person),
    email: person.email,
    phone: null,
    job_title: person.title,
    // Business-to-business outreach to a company address (UK GDPR / PECR)
    lawful_basis: 'legitimate_interest',
    do_not_contact: false,
    is_sole_trader: false,
    linkedin_url: null,
    instagram: null,
    notes: 'Added by Sellbird outreach',
  } as Parameters<typeof createContact>[1]);
}

/** The contact's open deal, newest first, or null. */
async function openDealFor(contactId: string): Promise<{ id: string; stage: string } | null> {
  const rows = await sql`
    SELECT id, stage FROM deals
    WHERE contact_id = ${contactId} AND stage NOT IN ('won', 'lost')
    ORDER BY created_at DESC
    LIMIT 1
  `;
  return rows[0] ? { id: rows[0].id, stage: rows[0].stage } : null;
}

/** The client, contact and (when `withDeal`) an open pipeline deal for this person. */
export async function ensureProspect(person: SellbirdPerson, withDeal: boolean): Promise<ProspectLinks> {
  const organisationId = await ensureOrganisation(person);
  const contactId = await ensureContact(person, organisationId);
  let deal = await openDealFor(contactId);
  if (!deal && withDeal) {
    const company = person.company || domainOf(person) || displayName(person);
    const id = await createDeal(SELLBIRD, {
      title: `${company}: outreach`,
      organisation_id: organisationId,
      contact_id: contactId,
      stage: 'lead',
      value_cents: null,
      currency: 'GBP',
      expected_close: null,
      source: 'outreach',
      talent_ids: [],
      lost_reason: null,
      notes: 'Started by a Sellbird cold email.',
      owner_user_id: null,
    } as Parameters<typeof createDeal>[1]);
    deal = { id, stage: 'lead' };
  }
  return { organisationId, contactId, dealId: deal?.id ?? null };
}

async function logEmailOnce(
  links: ProspectLinks,
  subject: string,
  body: string,
  type: 'email' | 'note' = 'email'
): Promise<boolean> {
  const existing = await sql`
    SELECT 1 FROM activities
    WHERE type = ${type} AND contact_id = ${links.contactId}
      AND (${links.dealId}::uuid IS NULL OR deal_id = ${links.dealId})
      AND subject = ${subject} AND COALESCE(body, '') = ${body}
    LIMIT 1
  `;
  if (existing.length > 0) return false;
  await createActivity(SELLBIRD, {
    type,
    subject,
    body: body || null,
    deal_id: links.dealId,
    organisation_id: links.organisationId,
    contact_id: links.contactId,
    due_at: null,
    owner_user_id: null,
  } as Parameters<typeof createActivity>[1]);
  return true;
}

/** Move a Lead to Qualified. Deals already further along are left alone. */
async function qualify(dealId: string | null): Promise<boolean> {
  if (!dealId) return false;
  const rows = await sql`SELECT stage FROM deals WHERE id = ${dealId}`;
  if (rows[0]?.stage !== 'lead') return false;
  return updateDeal(ADMIN_SCOPE, SELLBIRD, dealId, { stage: 'qualified' });
}

/** You approved an email in Sellbird and it is going out. */
export async function recordApprovedEmail(person: SellbirdPerson, email: { subject: string; body: string; step: number }) {
  const links = await ensureProspect(person, true);
  const subject = `Sent: ${email.subject || '(no subject)'}${email.step > 1 ? ` (follow-up ${email.step - 1})` : ''}`;
  const logged = await logEmailOnce(links, subject, email.body);
  return { ...links, logged };
}

/** They wrote back. A yes moves the deal to Qualified; a no marks them do-not-contact. */
export async function recordReply(
  person: SellbirdPerson,
  reply: { intent: string; text: string; positive: boolean; stop: boolean }
) {
  const links = await ensureProspect(person, true);
  const logged = await logEmailOnce(links, `Reply from ${displayName(person)}${reply.intent ? ` (${reply.intent.replace(/_/g, ' ')})` : ''}`, reply.text);
  const qualified = reply.positive ? await qualify(links.dealId) : false;
  if (reply.stop) {
    await sql`UPDATE contacts SET do_not_contact = true, updated_at = NOW() WHERE id = ${links.contactId}`;
  }
  return { ...links, logged, qualified, doNotContact: reply.stop };
}

/** A call was booked: Qualified, plus a CRM meeting when Sellbird knows the time. */
export async function recordMeeting(
  person: SellbirdPerson,
  meeting: { starts_at?: string | null; ends_at?: string | null; location?: string | null }
) {
  const links = await ensureProspect(person, true);
  const qualified = await qualify(links.dealId);
  const startsAt = meeting.starts_at && !Number.isNaN(Date.parse(meeting.starts_at)) ? new Date(meeting.starts_at).toISOString() : null;
  const endsAt = meeting.ends_at && !Number.isNaN(Date.parse(meeting.ends_at)) ? new Date(meeting.ends_at).toISOString() : null;
  const company = person.company || domainOf(person);

  let meetingId: string | null = null;
  if (startsAt) {
    const existing = await sql`
      SELECT id FROM meetings
      WHERE starts_at = ${startsAt} AND (deal_id = ${links.dealId} OR organisation_id = ${links.organisationId})
      LIMIT 1
    `;
    meetingId =
      existing[0]?.id ??
      (await createMeeting(SELLBIRD, {
        title: `Call with ${displayName(person)}${company ? ` (${company})` : ''}`,
        starts_at: startsAt,
        ends_at: endsAt && endsAt > startsAt ? endsAt : null,
        location: meeting.location ?? null,
        deal_id: links.dealId,
        organisation_id: links.organisationId,
        talent_ids: [],
        attendees: `${displayName(person)} <${person.email}>`,
      }));
  } else {
    await logEmailOnce(links, 'Call booked through Sellbird', 'The time was not in their email: check Sellbird or your inbox and add it under Meetings.', 'note');
  }
  return { ...links, qualified, meetingId };
}
