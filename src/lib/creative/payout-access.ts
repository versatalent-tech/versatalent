import { can } from '@/lib/auth/permissions';
import { bookingContext, type BookingContext } from '@/lib/bookings/route-helpers';
import { ApiErrors } from '@/lib/utils/api-response';

/**
 * Creative model pay in Payouts: someone who manages payouts and may see
 * Creative finance (model pay is admins-only in Creative)
 */
export async function creativePayoutContext(): Promise<BookingContext | { response: Response }> {
  const ctx = await bookingContext('payouts.manage');
  if ('response' in ctx) return ctx;
  if (!can(ctx.session.role, 'creative.finance')) return { response: ApiErrors.Forbidden('Creative model pay is for admins') };
  return ctx;
}
