import { NextRequest } from 'next/server';
import { getCustomerGarments, removeGarment, updateGarment } from '@/lib/db/repositories/creative-garments';
import { garmentItemSchema } from '@/lib/creative/garments';
import { customerBookingRoute, customerErrorResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string; id: string }> };

/** PUT { item } - change an item until we've received it */
export async function PUT(request: NextRequest, { params }: Params) {
  const p = await params;
  const who = await customerBookingRoute(Promise.resolve(p));
  if ('response' in who) return who.response;
  if (!isValidUUID(p.id)) return ApiErrors.NotFound('Item');
  const body = await parseJson(request, garmentItemSchema);
  if ('response' in body) return body.response;
  try {
    await updateGarment(who, p.id, body.data as Parameters<typeof updateGarment>[2]);
    return successResponse(await getCustomerGarments(who.customerId, who.reference), 'Saved');
  } catch (error) {
    return customerErrorResponse(error, 'garment change');
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const p = await params;
  const who = await customerBookingRoute(Promise.resolve(p));
  if ('response' in who) return who.response;
  if (!isValidUUID(p.id)) return ApiErrors.NotFound('Item');
  try {
    await removeGarment(who, p.id);
    return successResponse(null, 'Removed');
  } catch (error) {
    return customerErrorResponse(error, 'garment remove');
  }
}
