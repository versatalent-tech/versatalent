import { NextRequest } from 'next/server';
import { requestRevision } from '@/lib/db/repositories/creative-finals';
import { revisionRequestSchema } from '@/lib/creative/delivery';
import { customerBookingRoute, customerErrorResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string }> };

/** POST { comment, final_id? } - ask for a change to your delivered content */
export async function POST(request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  const body = await parseJson(request, revisionRequestSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await requestRevision(who.customerId, who.reference, body.data), 'Request sent', 201);
  } catch (error) {
    return customerErrorResponse(error, 'revision');
  }
}
