import { NextRequest } from 'next/server';
import { requireCustomer } from '@/lib/auth/creative-customer-auth';
import { BookingError } from '@/lib/db/repositories/creative-bookings';
import { answerOffer } from '@/lib/db/repositories/creative-production';
import { offerAnswerSchema } from '@/lib/creative/production-schemas';
import { bookingOffResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/creative/bookings/VTC-XXXXXX/offer { accept } - answer the offer of another session */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  const off = await bookingOffResponse();
  if (off) return off;
  const auth = await requireCustomer();
  if ('response' in auth) return auth.response;
  const { reference } = await params;
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) return ApiErrors.NotFound('Booking');
  const body = await parseJson(request, offerAnswerSchema);
  if ('response' in body) return body.response;
  try {
    await answerOffer(auth.customer.id, reference, body.data.accept);
    return successResponse(null, body.data.accept ? 'Your booking has moved to the new session' : 'Your booking is cancelled; we’ll refund you');
  } catch (error) {
    if (error instanceof BookingError) return errorResponse(error.message, error.status, undefined, error.code);
    console.error('Creative offer answer error:', error);
    return ApiErrors.ServerError('We could not save your answer. Please try again.');
  }
}
