import { NextRequest } from 'next/server';
import { addBriefFile } from '@/lib/db/repositories/creative-briefs';
import { MAX_BRIEF_FILE_BYTES } from '@/lib/creative/brief';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { briefCustomer, briefError } from '../_shared';

export const dynamic = 'force-dynamic';

/** POST (multipart: file, caption) - add a reference file */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  const who = await briefCustomer(params);
  if ('response' in who) return who.response;
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || file.size === 0) return ApiErrors.BadRequest('Choose a file');
  if (file.size > MAX_BRIEF_FILE_BYTES) return ApiErrors.BadRequest('Files can be up to 5 MB');
  const caption = String(form?.get('caption') ?? '').trim().slice(0, 300) || null;
  try {
    return successResponse(await addBriefFile(who, { filename: file.name, bytes: await file.arrayBuffer(), caption }), 'Added', 201);
  } catch (error) {
    return briefError(error, 'upload');
  }
}
