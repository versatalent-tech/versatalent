import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { MAX_BRIEF_FILE_BYTES } from '@/lib/creative/brief';
import { attachReceipt, readReceipt } from '@/lib/db/repositories/creative-running';

type Params = { params: Promise<{ id: string; expenseId: string }> };

// POST (multipart: file) - attach or replace the receipt
export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id, expenseId } = await params;
  if (!isUuid(id) || !isUuid(expenseId)) return ApiErrors.NotFound('Expense');
  const file = (await request.formData().catch(() => null))?.get('file');
  if (!(file instanceof File) || file.size === 0) return ApiErrors.BadRequest('Choose a file');
  if (file.size > MAX_BRIEF_FILE_BYTES) return ApiErrors.BadRequest('Files can be up to 5 MB');
  try {
    await attachReceipt(id, expenseId, { filename: file.name, bytes: await file.arrayBuffer() }, ctx.actor);
    return successResponse(null, 'Receipt added', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// GET - download the receipt (never shown inline)
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id, expenseId } = await params;
  if (!isUuid(id) || !isUuid(expenseId)) return ApiErrors.NotFound('Receipt');
  const file = await readReceipt(id, expenseId);
  if (!file) return ApiErrors.NotFound('Receipt');
  return new Response(file.data, {
    headers: {
      'Content-Type': file.contentType,
      'Content-Disposition': `attachment; filename="${file.filename.replace(/[^\w.\- ]/g, '_')}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    },
  });
}
