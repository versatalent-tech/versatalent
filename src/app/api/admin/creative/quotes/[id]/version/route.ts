import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { quoteVersionSchema } from '@/lib/creative/quotes';
import { saveQuoteVersion } from '@/lib/db/repositories/creative-quotes';

// PUT - save the working version (a sent version is never changed: this makes the next one)
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Quotation');
  const body = await parseBody(request, quoteVersionSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse({ version: await saveQuoteVersion(id, body.data, ctx.actor) }, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
