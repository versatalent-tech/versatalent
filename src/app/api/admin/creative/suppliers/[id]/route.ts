import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { supplierSchema } from '@/lib/creative/schemas';
import { saveSupplier } from '@/lib/db/repositories/creative-catalogue';

// PUT /api/admin/creative/suppliers/[id]
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Supplier');
  const body = await parseBody(request, supplierSchema);
  if ('response' in body) return body.response;
  try {
    await saveSupplier(id, body.data, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
