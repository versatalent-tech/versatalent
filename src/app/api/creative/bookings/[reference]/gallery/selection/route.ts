import { NextRequest } from 'next/server';
import { customerReopenSelection, submitSelection } from '@/lib/db/repositories/creative-galleries';
import { selectionActionSchema } from '@/lib/creative/gallery';
import { customerBookingRoute, customerErrorResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string }> };

/** POST { action: send } - send your choice; { action: change } - take it back while any extra payment is unpaid */
export async function POST(request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  const body = await parseJson(request, selectionActionSchema);
  if ('response' in body) return body.response;
  try {
    return body.data.action === 'send'
      ? successResponse(await submitSelection(who.customerId, who.reference), 'Selection sent')
      : successResponse(await customerReopenSelection(who.customerId, who.reference), 'You can change your selection');
  } catch (error) {
    return customerErrorResponse(error, 'selection');
  }
}
