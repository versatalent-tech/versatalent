import { requireCustomer } from '@/lib/auth/creative-customer-auth';
import { bookingOffResponse } from '@/lib/creative/customer-route-helpers';
import { BookingError } from '@/lib/db/repositories/creative-bookings';
import { ApiErrors, errorResponse } from '@/lib/utils/api-response';

/** Booking on, signed-in customer, valid reference */
export async function briefCustomer(params: Promise<{ reference: string }>): Promise<{ customerId: string; reference: string } | { response: Response }> {
  const off = await bookingOffResponse();
  if (off) return { response: off };
  const auth = await requireCustomer();
  if ('response' in auth) return auth;
  const { reference } = await params;
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) return { response: ApiErrors.NotFound('Booking') };
  return { customerId: auth.customer.id, reference };
}

export function briefError(error: unknown, what: string): Response {
  if (error instanceof BookingError) return errorResponse(error.message, error.status, undefined, error.code);
  console.error(`Creative brief ${what} error:`, error);
  return ApiErrors.ServerError('Something went wrong. Please try again.');
}
