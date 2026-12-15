import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { COLLECTIONS, collectionSchemas, type Collection } from '@/lib/creative/public-schemas';
import { deleteCollectionItem, saveCollectionItem } from '@/lib/db/repositories/creative-public';

type Params = { params: Promise<{ collection: string; id: string }> };

async function target(params: Params['params']) {
  const { collection, id } = await params;
  if (!COLLECTIONS.includes(collection as Collection) || !isUuid(id)) return null;
  return { collection: collection as Collection, id };
}

// PUT /api/admin/creative/content/[collection]/[id]
export async function PUT(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const t = await target(params);
  if (!t) return ApiErrors.NotFound('Item');
  const body = await parseBody(request, collectionSchemas[t.collection]);
  if ('response' in body) return body.response;
  try {
    await saveCollectionItem(t.collection, t.id, body.data, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

// DELETE /api/admin/creative/content/[collection]/[id]
export async function DELETE(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const t = await target(params);
  if (!t) return ApiErrors.NotFound('Item');
  try {
    await deleteCollectionItem(t.collection, t.id, ctx.actor);
    return successResponse(null, 'Deleted');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
