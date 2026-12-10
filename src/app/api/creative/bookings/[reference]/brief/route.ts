import { NextRequest } from 'next/server';
import { getCustomerBrief, saveBriefDraft } from '@/lib/db/repositories/creative-briefs';
import { briefSaveSchema } from '@/lib/creative/brief-schemas';
import { briefContent } from '@/lib/creative/brief';
import { parseJson } from '@/lib/creative/customer-route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { briefCustomer, briefError } from './_shared';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ reference: string }> };

/** GET /api/creative/bookings/VTC-XXXXXX/brief */
export async function GET(_request: NextRequest, { params }: Params) {
  const who = await briefCustomer(params);
  if ('response' in who) return who.response;
  try {
    const brief = await getCustomerBrief(who.customerId, who.reference);
    return brief ? successResponse(brief) : ApiErrors.NotFound('Booking');
  } catch (error) {
    return briefError(error, 'load');
  }
}

/** PUT { content } - save the draft */
export async function PUT(request: NextRequest, { params }: Params) {
  const who = await briefCustomer(params);
  if ('response' in who) return who.response;
  const body = await parseJson(request, briefSaveSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await saveBriefDraft(who.customerId, who.reference, briefContent(body.data.content)), 'Saved');
  } catch (error) {
    return briefError(error, 'save');
  }
}
