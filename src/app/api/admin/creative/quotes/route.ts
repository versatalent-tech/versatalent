import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { quoteCreateSchema } from '@/lib/creative/quotes';
import { createQuote, listQuotes } from '@/lib/db/repositories/creative-quotes';

const STATUSES = ['draft', 'sent', 'accepted', 'declined', 'expired', 'withdrawn'];

// GET /api/admin/creative/quotes?status= - quotations, newest first
export async function GET(request: NextRequest) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const status = request.nextUrl.searchParams.get('status');
  if (status && !STATUSES.includes(status)) return ApiErrors.BadRequest('Unknown status');
  try {
    return successResponse(await listQuotes(status ?? undefined));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// POST - a new quotation (optionally from an enquiry)
export async function POST(request: NextRequest) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, quoteCreateSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse({ id: await createQuote({ ...body.data, customer_brand: body.data.customer_brand ?? null }, ctx.actor) }, 'Created', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
