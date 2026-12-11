import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { supplierRateSchema } from '@/lib/creative/schemas';
import { saveSupplierRate } from '@/lib/db/repositories/creative-catalogue';

// PUT /api/admin/creative/suppliers/[id]/rates/[rateId]
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string; rateId: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id, rateId } = await params;
  if (!isUuid(id) || !isUuid(rateId)) return ApiErrors.NotFound('Rate');
  const body = await parseBody(request, supplierRateSchema);
  if ('response' in body) return body.response;
  try {
    await saveSupplierRate(id, rateId, body.data, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
