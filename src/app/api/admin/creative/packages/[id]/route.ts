import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { packagePatchSchema, packageVersionSchema } from '@/lib/creative/schemas';
import { getPackage, savePackageVersion, updatePackageListing } from '@/lib/db/repositories/creative-catalogue';

type Params = { params: Promise<{ id: string }> };

// GET /api/admin/creative/packages/[id] - a package with every version
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Package');
  const pkg = await getPackage(id);
  return pkg ? successResponse(pkg) : ApiErrors.NotFound('Package');
}

// PUT /api/admin/creative/packages/[id] - save an edit as a new version (existing bookings keep theirs)
export async function PUT(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Package');
  const body = await parseBody(request, packageVersionSchema);
  if ('response' in body) return body.response;
  try {
    await savePackageVersion(id, body.data, ctx.actor);
    return successResponse(null, 'Saved as a new version');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// PATCH /api/admin/creative/packages/[id] - publish, unpublish, archive, feature or reorder
export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Package');
  const body = await parseBody(request, packagePatchSchema);
  if ('response' in body) return body.response;
  try {
    await updatePackageListing(id, body.data, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
