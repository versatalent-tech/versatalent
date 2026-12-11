import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { duplicateSchema } from '@/lib/creative/schemas';
import { duplicatePackage } from '@/lib/db/repositories/creative-catalogue';

// POST /api/admin/creative/packages/[id]/duplicate - a draft copy under a new address
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Package');
  const body = await parseBody(request, duplicateSchema);
  if ('response' in body) return body.response;
  try {
    const newId = await duplicatePackage(id, body.data.slug, ctx.actor);
    return successResponse({ id: newId }, 'Copied', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
