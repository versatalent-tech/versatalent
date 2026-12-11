import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { supplierRateSchema } from '@/lib/creative/schemas';
import { saveSupplierRate } from '@/lib/db/repositories/creative-catalogue';

// POST /api/admin/creative/suppliers/[id]/rates - a new rate for the supplier
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Supplier');
  const body = await parseBody(request, supplierRateSchema);
  if ('response' in body) return body.response;
  try {
    const rateId = await saveSupplierRate(id, null, body.data, ctx.actor);
    return successResponse({ id: rateId }, 'Saved', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
