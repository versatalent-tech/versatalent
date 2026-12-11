import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { quoteCreateSchema } from '@/lib/creative/quotes';
import { quoteForRole } from '@/lib/creative/access';
import { getQuote, updateQuoteCustomer } from '@/lib/db/repositories/creative-quotes';

type Params = { params: Promise<{ id: string }> };

// GET - the quotation with every version, internal costs and margin (staff only)
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Quotation');
  try {
    const q = await getQuote(id);
    return q ? successResponse(quoteForRole(q as never, ctx.session.role)) : ApiErrors.NotFound('Quotation');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// PATCH - the customer, package or hold choice
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Quotation');
  const body = await parseBody(request, quoteCreateSchema.omit({ enquiry_id: true }));
  if ('response' in body) return body.response;
  try {
    await updateQuoteCustomer(id, { ...body.data, customer_brand: body.data.customer_brand ?? null }, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
