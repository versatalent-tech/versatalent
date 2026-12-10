import { cookies } from 'next/headers';
import { CREATIVE_SESSION_COOKIE, SESSION_COOKIE_OPTIONS, signSession, verifySession } from '@/lib/auth/session';
import { getCustomer, type CreativeCustomer } from '@/lib/db/repositories/creative-customers';
import { ApiErrors } from '@/lib/utils/api-response';

/**
 * VersaTalent Creative customer sessions (own cookie). The customer is read
 * from the database on every call; a session stops working when the account
 * is disabled or its session_version moves on (password reset or change).
 */

const CUSTOMER_SESSION_MS = 7 * 24 * 60 * 60 * 1000;

export async function startCustomerSession(customer: Pick<CreativeCustomer, 'id' | 'name' | 'email' | 'sessionVersion'>): Promise<void> {
  const token = await signSession(
    { userId: customer.id, role: 'customer', name: customer.name, email: customer.email, ver: customer.sessionVersion },
    CUSTOMER_SESSION_MS
  );
  const cookieStore = await cookies();
  cookieStore.set(CREATIVE_SESSION_COOKIE, token, { ...SESSION_COOKIE_OPTIONS, maxAge: CUSTOMER_SESSION_MS / 1000 });
}

export async function endCustomerSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(CREATIVE_SESSION_COOKIE);
}

/** The signed-in customer, or null */
export async function getCustomerSession(): Promise<CreativeCustomer | null> {
  const cookieStore = await cookies();
  const session = await verifySession(cookieStore.get(CREATIVE_SESSION_COOKIE)?.value);
  if (!session || session.role !== 'customer' || !session.userId) return null;
  const customer = await getCustomer(session.userId).catch(() => null);
  if (!customer || customer.status !== 'active' || customer.sessionVersion !== session.ver) return null;
  return customer;
}

/** Inline guard for customer routes: the customer, or a 401 response */
export async function requireCustomer(): Promise<{ customer: CreativeCustomer } | { response: Response }> {
  const customer = await getCustomerSession();
  return customer ? { customer } : { response: ApiErrors.Unauthorized('Please sign in') };
}
