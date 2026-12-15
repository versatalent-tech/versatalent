import { NextRequest } from 'next/server';
import { removeBriefFile } from '@/lib/db/repositories/creative-briefs';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';
import { briefCustomer, briefError } from '../../_shared';

export const dynamic = 'force-dynamic';

/** DELETE - remove one of your files while the brief is open */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ reference: string; id: string }> }) {
  const p = await params;
  const who = await briefCustomer(Promise.resolve(p));
  if ('response' in who) return who.response;
  if (!isValidUUID(p.id)) return ApiErrors.NotFound('File');
  try {
    await removeBriefFile(who, p.id);
    return successResponse(null, 'Removed');
  } catch (error) {
    return briefError(error, 'remove file');
  }
}
