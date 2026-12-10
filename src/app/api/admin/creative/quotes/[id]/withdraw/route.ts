import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { withdrawQuote } from '@/lib/db/repositories/creative-quotes';

// POST - withdraw a quotation that hasn't been accepted
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Quotation');
  try {
    await withdrawQuote(id, ctx.actor);
    return successResponse(null, 'Withdrawn');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
