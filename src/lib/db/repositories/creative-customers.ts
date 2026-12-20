/**
 * VersaTalent Creative customers (migration 053). Their own accounts, apart
 * from team, talent and VIP users, signed in with email and password.
 *
 * A forgotten password is reset with a one-time link an admin creates and
 * sends by hand (no automated email): 24 hours, works once, only its hash is
 * stored. Using it raises session_version, which signs out every other
 * session, and is recorded in the audit log.
 *
 * Each customer is linked to a CRM contact (migration 068): an existing
 * contact with the same email, or a new one under their brand.
 */
import { createHash, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';

export const RESET_LINK_HOURS = 24;

export interface CreativeCustomer {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  brand: string | null;
  website: string | null;
  status: 'active' | 'disabled';
  sessionVersion: number;
  marketingConsent: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

function mapCustomer(r: any): CreativeCustomer {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    brand: r.brand,
    website: r.website,
    status: r.status,
    sessionVersion: r.session_version,
    marketingConsent: r.marketing_consent,
    lastLoginAt: iso(r.last_login_at),
    createdAt: iso(r.created_at)!,
  };
}

export const normaliseEmail = (email: string) => email.trim().toLowerCase();
let dummyHash: string | undefined;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export class CustomerAccountError extends Error {
  constructor(readonly code: 'EMAIL_TAKEN' | 'NOT_FOUND', message: string) {
    super(message);
    this.name = 'CustomerAccountError';
  }
}

export async function createCustomer(data: {
  name: string;
  email: string;
  password: string;
  phone?: string | null;
  brand?: string | null;
  website?: string | null;
  marketingConsent?: boolean;
  acquisitionSource?: string | null;
}): Promise<CreativeCustomer> {
  const hash = await bcrypt.hash(data.password, 10);
  try {
    const rows = await sql`
      INSERT INTO creative_customers (name, email, phone, password_hash, brand, website, marketing_consent, acquisition_source, last_login_at)
      VALUES (${data.name}, ${normaliseEmail(data.email)}, ${data.phone ?? null}, ${hash}, ${data.brand ?? null},
              ${data.website ?? null}, ${!!data.marketingConsent}, ${data.acquisitionSource ?? null}, now())
      RETURNING *
    `;
    return mapCustomer(rows[0]);
  } catch (error) {
    if (error instanceof Error && /uq_creative_customers_email/.test(error.message)) {
      throw new CustomerAccountError('EMAIL_TAKEN', 'There is already an account with this email. Sign in instead.');
    }
    throw error;
  }
}

export async function getCustomer(id: string): Promise<CreativeCustomer | null> {
  const rows = await sql`SELECT * FROM creative_customers WHERE id = ${id}`;
  return rows[0] ? mapCustomer(rows[0]) : null;
}

/** The customer if the email and password match an active account */
export async function checkCustomerPassword(email: string, password: string): Promise<CreativeCustomer | null> {
  const rows = await sql`SELECT * FROM creative_customers WHERE email = ${normaliseEmail(email)} AND status = 'active'`;
  const row = rows[0];
  // Compare against a dummy hash when there's no account, so timing doesn't reveal which emails exist
  dummyHash ??= await bcrypt.hash('no-account', 10);
  const ok = await bcrypt.compare(password, row?.password_hash ?? dummyHash);
  if (!row || !ok) return null;
  await sql`UPDATE creative_customers SET last_login_at = now() WHERE id = ${row.id}`;
  return mapCustomer(row);
}

/** Change the password; signs out every other session (returns the new session version) */
export async function changeCustomerPassword(id: string, password: string): Promise<number> {
  const hash = await bcrypt.hash(password, 10);
  const rows = await sql`
    UPDATE creative_customers SET password_hash = ${hash}, session_version = session_version + 1, updated_at = now()
    WHERE id = ${id} RETURNING session_version
  `;
  return rows[0].session_version;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export interface CustomerListItem extends CreativeCustomer {
  bookings: number;
  liveBookings: number;
  /** The CRM contact (and their client) this customer is linked to */
  crm: { contactId: string; organisationId: string | null; organisationName: string | null } | null;
}

/**
 * Link a customer to the CRM (migration 068's creative_customer_crm_link):
 * an existing contact with their email, or a new one under their brand.
 * Returns the contact's id.
 */
export async function linkCustomerToCrm(customerId: string): Promise<string | null> {
  const rows = await sql`SELECT creative_customer_crm_link(${customerId}) AS contact_id`;
  return rows[0]?.contact_id ?? null;
}

export async function linkCustomerToCrmAsAdmin(customerId: string, actor: AuditActor): Promise<string> {
  const before = await getCustomer(customerId);
  if (!before) throw new CustomerAccountError('NOT_FOUND', 'Customer not found');
  const contactId = await linkCustomerToCrm(customerId);
  await logAudit(actor, 'creative_customer_crm_linked', 'creative_customer', customerId, { after: { crm_contact_id: contactId } });
  return contactId!;
}

export async function listCustomers(search?: string): Promise<CustomerListItem[]> {
  const q = search?.trim() ? `%${search.trim().toLowerCase()}%` : null;
  const rows = await sql`
    SELECT c.*,
      (SELECT count(*) FROM creative_bookings b WHERE b.customer_id = c.id AND b.reservation_status <> 'expired')::int AS bookings,
      (SELECT count(*) FROM creative_bookings b WHERE b.customer_id = c.id AND b.reservation_status IN ('reserved', 'needs_resolution'))::int AS live_bookings,
      ct.organisation_id AS crm_organisation_id, o.name AS crm_organisation_name
    FROM creative_customers c
    LEFT JOIN contacts ct ON ct.id = c.crm_contact_id
    LEFT JOIN organisations o ON o.id = ct.organisation_id
    WHERE ${q}::text IS NULL OR lower(c.name) LIKE ${q} OR c.email LIKE ${q} OR lower(coalesce(c.brand, '')) LIKE ${q}
    ORDER BY c.created_at DESC
    LIMIT 200
  `;
  return rows.map((r: any) => ({
    ...mapCustomer(r),
    bookings: r.bookings,
    liveBookings: r.live_bookings,
    crm: r.crm_contact_id ? { contactId: r.crm_contact_id, organisationId: r.crm_organisation_id ?? null, organisationName: r.crm_organisation_name ?? null } : null,
  }));
}

/** Creative customers linked to a CRM client's contacts, for the client's page */
export interface CrmCreativeCustomer {
  id: string;
  name: string;
  email: string;
  contactId: string;
  bookings: number;
  paidPence: number;
  lastBookingAt: string | null;
}

export async function listCustomersForOrganisation(organisationId: string): Promise<CrmCreativeCustomer[]> {
  const rows = await sql`
    SELECT c.id, c.name, c.email, c.crm_contact_id,
      (SELECT count(*) FROM creative_bookings b WHERE b.customer_id = c.id AND b.reservation_status <> 'expired')::int AS bookings,
      COALESCE((
        SELECT sum(p.amount_pence) FROM creative_payments p JOIN creative_bookings b ON b.id = p.booking_id
        WHERE b.customer_id = c.id AND p.outcome = 'paid'
      ), 0)::bigint - COALESCE((
        SELECT sum(r.amount_pence) FROM creative_refunds r JOIN creative_bookings b ON b.id = r.booking_id WHERE b.customer_id = c.id
      ), 0)::bigint AS paid_pence,
      (SELECT max(b.created_at) FROM creative_bookings b WHERE b.customer_id = c.id AND b.reservation_status <> 'expired') AS last_booking_at
    FROM creative_customers c
    JOIN contacts ct ON ct.id = c.crm_contact_id
    WHERE ct.organisation_id = ${organisationId}
    ORDER BY c.name
  `;
  return rows.map((r: any) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    contactId: r.crm_contact_id,
    bookings: r.bookings,
    paidPence: Number(r.paid_pence),
    lastBookingAt: iso(r.last_booking_at),
  }));
}

export async function setCustomerStatus(id: string, status: 'active' | 'disabled', actor: AuditActor): Promise<void> {
  const before = await getCustomer(id);
  if (!before) throw new CustomerAccountError('NOT_FOUND', 'Customer not found');
  // Disabling also ends every session
  await sql`
    UPDATE creative_customers
    SET status = ${status}, session_version = session_version + CASE WHEN ${status} = 'disabled' THEN 1 ELSE 0 END, updated_at = now()
    WHERE id = ${id}
  `;
  await logAudit(actor, 'creative_customer_status', 'creative_customer', id, { before: { status: before.status }, after: { status } });
}

/** A new one-time reset link (earlier unused links stop working). Returns the token, shown once to the admin. */
export async function createCustomerResetLink(id: string, actor: AuditActor): Promise<{ token: string; expiresAt: string }> {
  const customer = await getCustomer(id);
  if (!customer) throw new CustomerAccountError('NOT_FOUND', 'Customer not found');
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + RESET_LINK_HOURS * 60 * 60 * 1000).toISOString();
  await sql.transaction([
    sql`UPDATE creative_customer_tokens SET expires_at = now() WHERE customer_id = ${id} AND used_at IS NULL AND expires_at > now()`,
    sql`
      INSERT INTO creative_customer_tokens (customer_id, purpose, token_hash, created_by, expires_at)
      VALUES (${id}, 'reset', ${hashToken(token)}, ${actor.userId ?? null}, ${expiresAt})
    `,
  ]);
  await logAudit(actor, 'creative_customer_reset_link', 'creative_customer', id, { after: { expires_at: expiresAt } });
  return { token, expiresAt };
}

/** Whose link is this, if it still works? */
export async function peekCustomerResetLink(token: string): Promise<{ name: string } | null> {
  const rows = await sql`
    SELECT c.name FROM creative_customer_tokens t JOIN creative_customers c ON c.id = t.customer_id
    WHERE t.token_hash = ${hashToken(token)} AND t.used_at IS NULL AND t.expires_at > now() AND c.status = 'active'
  `;
  return rows[0] ? { name: rows[0].name } : null;
}

/**
 * Use up a reset link and set the new password. The UPDATE ... RETURNING
 * claims the link atomically, so it works once. Every other session ends.
 */
export async function redeemCustomerResetLink(token: string, password: string): Promise<CreativeCustomer | null> {
  const hash = await bcrypt.hash(password, 10);
  const rows = await sql`
    WITH claimed AS (
      UPDATE creative_customer_tokens t SET used_at = now()
      FROM creative_customers c
      WHERE t.customer_id = c.id AND c.status = 'active'
        AND t.token_hash = ${hashToken(token)} AND t.used_at IS NULL AND t.expires_at > now()
      RETURNING t.customer_id
    )
    UPDATE creative_customers c
    SET password_hash = ${hash}, session_version = c.session_version + 1, last_login_at = now(), updated_at = now()
    FROM claimed WHERE c.id = claimed.customer_id
    RETURNING c.*
  `;
  if (!rows[0]) return null;
  const customer = mapCustomer(rows[0]);
  await logAudit({ userId: undefined, name: `Customer: ${customer.email}` }, 'creative_customer_password_reset', 'creative_customer', customer.id, {});
  return customer;
}
