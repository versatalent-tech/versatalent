import { NextRequest } from 'next/server';
import { markGarmentsSent } from '@/lib/db/repositories/creative-garments';
import { garmentSentSchema } from '@/lib/creative/garments';
import { customerBookingRoute, customerErrorResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

/** POST { courier, tracking, accept_terms: true } - the parcel is on its way */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  const body = await parseJson(request, garmentSentSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await markGarmentsSent(who.customerId, who.reference, { courier: body.data.courier, tracking: body.data.tracking }), 'Thanks: we’ll let you know when they arrive');
  } catch (error) {
    return customerErrorResponse(error, 'garments sent');
  }
}
