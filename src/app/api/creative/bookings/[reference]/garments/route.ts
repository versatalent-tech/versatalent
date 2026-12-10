import { NextRequest } from 'next/server';
import { addGarment, getCustomerGarments } from '@/lib/db/repositories/creative-garments';
import { garmentItemSchema } from '@/lib/creative/garments';
import { customerBookingRoute, customerErrorResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string }> };

/** GET /api/creative/bookings/VTC-XXXXXX/garments */
export async function GET(_request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  try {
    const v = await getCustomerGarments(who.customerId, who.reference);
    return v ? successResponse(v) : ApiErrors.NotFound('Booking');
  } catch (error) {
    return customerErrorResponse(error, 'garments');
  }
}

/** POST { item } - register an item you're sending */
export async function POST(request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  const body = await parseJson(request, garmentItemSchema);
  if ('response' in body) return body.response;
  try {
    await addGarment(who, body.data as Parameters<typeof addGarment>[1]);
    return successResponse(await getCustomerGarments(who.customerId, who.reference), 'Item added', 201);
  } catch (error) {
    return customerErrorResponse(error, 'garment add');
  }
}
