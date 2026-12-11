import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { modelProfileSchema } from '@/lib/creative/schemas';
import { saveModelProfile } from '@/lib/db/repositories/creative-catalogue';

// PUT /api/admin/creative/models/[talentId] - a talent's Creative profile (rates apply to new days only)
export async function PUT(request: NextRequest, { params }: { params: Promise<{ talentId: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { talentId } = await params;
  if (!isUuid(talentId)) return ApiErrors.NotFound('Talent');
  const body = await parseBody(request, modelProfileSchema);
  if ('response' in body) return body.response;
  try {
    await saveModelProfile(talentId, body.data, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
