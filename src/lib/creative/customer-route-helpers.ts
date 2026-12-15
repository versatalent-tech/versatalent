import type { z } from 'zod';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { errorResponse } from '@/lib/utils/api-response';

/** Customer-facing Creative routes exist only while online booking is switched on */
export async function bookingOffResponse(): Promise<Response | null> {
  if (await isFeatureEnabled('creative_booking')) return null;
  return errorResponse('Online booking is not open yet', 404, undefined, 'FEATURE_OFF');
}

/** Parse a JSON body; the first problem becomes a 400 naming the field */
export async function parseJson<T extends z.ZodTypeAny>(
  request: Request,
  schema: T
): Promise<{ data: z.output<T> } | { response: Response }> {
  const json = await request.json().catch(() => undefined);
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { response: errorResponse(issue?.message ?? 'Please check the form', 400, { field: issue?.path?.join('.') }, 'INVALID') };
  }
  return { data: parsed.data };
}

/** Booking on, signed-in customer, valid booking reference */
export async function customerBookingRoute(
  params: Promise<{ reference: string }>
): Promise<{ customerId: string; reference: string } | { response: Response }> {
  const off = await bookingOffResponse();
  if (off) return { response: off };
  const { requireCustomer } = await import('@/lib/auth/creative-customer-auth');
  const auth = await requireCustomer();
  if ('response' in auth) return auth;
  const { reference } = await params;
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) return { response: errorResponse('Booking not found', 404, undefined, 'NOT_FOUND') };
  return { customerId: auth.customer.id, reference };
}

/** BookingError to its response; anything else is logged and becomes a 500 */
export async function customerErrorResponse(error: unknown, what: string): Promise<Response> {
  const { BookingError } = await import('@/lib/db/repositories/creative-bookings');
  if (error instanceof BookingError) return errorResponse(error.message, error.status, undefined, error.code);
  console.error(`Creative ${what} error:`, error);
  return errorResponse('Something went wrong. Please try again.', 500, undefined, 'SERVER_ERROR');
}
