import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { COLLECTIONS, collectionSchemas, type Collection } from '@/lib/creative/public-schemas';
import { saveCollectionItem } from '@/lib/db/repositories/creative-public';

// POST /api/admin/creative/content/[faqs|testimonials|portfolio]
export async function POST(request: NextRequest, { params }: { params: Promise<{ collection: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { collection } = await params;
  if (!COLLECTIONS.includes(collection as Collection)) return ApiErrors.NotFound('List');
  const body = await parseBody(request, collectionSchemas[collection as Collection]);
  if ('response' in body) return body.response;
  try {
    const id = await saveCollectionItem(collection as Collection, null, body.data, ctx.actor);
    return successResponse({ id }, 'Saved', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
