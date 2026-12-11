import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { packageCreateSchema } from '@/lib/creative/schemas';
import { createPackage } from '@/lib/db/repositories/creative-catalogue';

// POST /api/admin/creative/packages - a new package (starts as a draft)
export async function POST(request: NextRequest) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, packageCreateSchema);
  if ('response' in body) return body.response;
  try {
    const id = await createPackage(body.data.slug, body.data.version, ctx.actor);
    return successResponse({ id }, 'Package created', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
