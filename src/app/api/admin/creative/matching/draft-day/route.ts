import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { draftDaySchema } from '@/lib/creative/schemas';
import { createDraftDay } from '@/lib/db/repositories/creative-matching';

export const dynamic = 'force-dynamic';

// POST /api/admin/creative/matching/draft-day - an unpublished draft day from a suggestion; reserves no customer
export async function POST(request: NextRequest) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const body = await parseBody(request, draftDaySchema);
  if ('response' in body) return body.response;
  const b = body.data;
  try {
    const result = await createDraftDay(
      { date: b.date, start: b.start, end: b.end, format: b.format, methods: b.methods, packageId: b.package_id, talentIds: b.talent_ids, enquiryIds: b.enquiry_ids },
      ctx.actor
    );
    return successResponse(result, 'Draft day created', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
