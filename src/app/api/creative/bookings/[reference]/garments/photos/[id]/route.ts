import { NextRequest } from 'next/server';
import { removeGarmentPhoto } from '@/lib/db/repositories/creative-garments';
import { customerBookingRoute, customerErrorResponse } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';

/** DELETE - remove one of your product photos while the list can still change */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ reference: string; id: string }> }) {
  const p = await params;
  const who = await customerBookingRoute(Promise.resolve(p));
  if ('response' in who) return who.response;
  if (!isValidUUID(p.id)) return ApiErrors.NotFound('Photo');
  try {
    await removeGarmentPhoto(who, p.id);
    return successResponse(null, 'Removed');
  } catch (error) {
    return customerErrorResponse(error, 'garment photo remove');
  }
}
