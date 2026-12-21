import { NextRequest } from 'next/server';
import { z } from 'zod';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { addTalentPhotoToCreative } from '@/lib/db/repositories/portfolio';

const schema = z.object({ item_id: z.string().uuid() });

// POST /api/admin/creative/portfolio/from-talent - put a talent's photo on the
// Creative portfolio (shared, not copied; hidden until consent and publishing)
export async function POST(request: NextRequest) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, schema);
  if ('response' in body) return body.response;
  try {
    await addTalentPhotoToCreative(body.data.item_id, ctx.actor);
    return successResponse({ id: body.data.item_id }, 'Added to the Creative portfolio', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
