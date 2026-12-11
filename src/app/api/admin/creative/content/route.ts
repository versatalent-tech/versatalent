import { NextRequest } from 'next/server';
import { z } from 'zod';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { CONTENT_KEYS, contentSchemas, type ContentKey } from '@/lib/creative/public-schemas';
import { getSiteContent, listCollection, saveSiteContent } from '@/lib/db/repositories/creative-public';

// GET /api/admin/creative/content - page content, FAQs, testimonials and portfolio (published or not)
export async function GET() {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  try {
    const [content, faqs, testimonials, portfolio] = await Promise.all([
      getSiteContent(),
      listCollection('faqs', false),
      listCollection('testimonials', false),
      listCollection('portfolio', false),
    ]);
    return successResponse({ content, faqs, testimonials, portfolio });
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

const putSchema = z.object({ key: z.enum(CONTENT_KEYS), value: z.unknown() });

// PUT /api/admin/creative/content - save one block { key, value }
export async function PUT(request: NextRequest) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, putSchema);
  if ('response' in body) return body.response;
  const key = body.data.key as ContentKey;
  const value = contentSchemas[key].safeParse(body.data.value);
  if (!value.success) return ApiErrors.BadRequest(value.error.issues[0]?.message ?? 'Please check the content');
  try {
    await saveSiteContent(key, value.data as never, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
