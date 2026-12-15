import { NextRequest } from 'next/server';
import { requestBriefChange } from '@/lib/db/repositories/creative-briefs';
import { briefChangeRequestSchema } from '@/lib/creative/brief-schemas';
import { parseJson } from '@/lib/creative/customer-route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { briefCustomer, briefError } from '../_shared';

export const dynamic = 'force-dynamic';

/** POST { message } - after the deadline, ask the team for a change */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  const who = await briefCustomer(params);
  if ('response' in who) return who.response;
  const body = await parseJson(request, briefChangeRequestSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await requestBriefChange(who.customerId, who.reference, body.data.message), 'Sent to the team');
  } catch (error) {
    return briefError(error, 'change request');
  }
}
