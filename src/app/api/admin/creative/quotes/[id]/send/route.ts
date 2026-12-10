import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { sendQuote } from '@/lib/db/repositories/creative-quotes';

// POST - send the latest version (holds the models if chosen); returns what the mailto needs
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Quotation');
  try {
    const sent = await sendQuote(id, ctx.actor);
    return successResponse({ ...sent, url: `${request.nextUrl.origin}/creative/quotes/${sent.reference}` }, 'Sent');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
