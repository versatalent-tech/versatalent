import { NextRequest } from 'next/server';
import { customerUpdateProof } from '@/lib/db/repositories/creative-galleries';
import { proofCustomerPatchSchema } from '@/lib/creative/gallery';
import { customerBookingRoute, customerErrorResponse, parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string; proofId: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PATCH { favourite?, comment? } */
export async function PATCH(request: NextRequest, { params }: Params) {
  const who = await customerBookingRoute(params);
  if ('response' in who) return who.response;
  const { proofId } = await params;
  if (!UUID.test(proofId)) return ApiErrors.NotFound('Proof');
  const body = await parseJson(request, proofCustomerPatchSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await customerUpdateProof(who.customerId, who.reference, proofId, body.data));
  } catch (error) {
    return customerErrorResponse(error, 'proof update');
  }
}
