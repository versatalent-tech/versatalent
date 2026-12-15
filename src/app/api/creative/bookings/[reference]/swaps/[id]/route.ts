import { NextRequest } from 'next/server';
import { z } from 'zod';
import { answerSwap } from '@/lib/db/repositories/creative-running';
import { customerBookingRoute, customerErrorResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';

/** POST { accept } - answer a replacement model for a model you chose */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string; id: string }> }) {
  const p = await params;
  const who = await customerBookingRoute(Promise.resolve(p));
  if ('response' in who) return who.response;
  if (!isValidUUID(p.id)) return ApiErrors.NotFound('Change');
  const body = await parseJson(request, z.object({ accept: z.boolean() }));
  if ('response' in body) return body.response;
  try {
    await answerSwap(who.customerId, who.reference, p.id, body.data.accept);
    return successResponse(null, body.data.accept ? 'Thanks: your booking is updated' : 'Thanks: we’ll be in touch to move or refund your booking');
  } catch (error) {
    return customerErrorResponse(error, 'swap answer');
  }
}
