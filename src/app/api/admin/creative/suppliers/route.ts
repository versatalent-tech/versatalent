import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { supplierSchema } from '@/lib/creative/schemas';
import { saveSupplier } from '@/lib/db/repositories/creative-catalogue';

// POST /api/admin/creative/suppliers
export async function POST(request: NextRequest) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, supplierSchema);
  if ('response' in body) return body.response;
  try {
    const id = await saveSupplier(null, body.data, ctx.actor);
    return successResponse({ id }, 'Saved', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
