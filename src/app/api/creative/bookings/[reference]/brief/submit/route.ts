import { NextRequest } from 'next/server';
import { submitBrief } from '@/lib/db/repositories/creative-briefs';
import { briefSaveSchema } from '@/lib/creative/brief-schemas';
import { briefContent } from '@/lib/creative/brief';
import { parseJson } from '@/lib/creative/customer-route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { briefCustomer, briefError } from '../_shared';

export const dynamic = 'force-dynamic';

/** POST { content } - save and send the brief to the team */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  const who = await briefCustomer(params);
  if ('response' in who) return who.response;
  const body = await parseJson(request, briefSaveSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse(await submitBrief(who.customerId, who.reference, briefContent(body.data.content)), 'Sent to the team');
  } catch (error) {
    return briefError(error, 'submit');
  }
}
