import { NextRequest } from 'next/server';
import { requestUsage } from '@/lib/db/repositories/creative-licences';
import { usageRequestSchema } from '@/lib/creative/licence';
import { customerBookingRoute, customerErrorResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string }> };

/** POST { kinds, details } - ask to use your content more widely */
export async function POST(request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  const body = await parseJson(request, usageRequestSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await requestUsage(who.customerId, who.reference, body.data), 'Request sent', 201);
  } catch (error) {
    return customerErrorResponse(error, 'usage request');
  }
}
