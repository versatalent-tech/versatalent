import { NextRequest } from 'next/server';
import { availabilityContext, redactPrivate } from '@/lib/availability/route-helpers';
import { listForReview } from '@/lib/db/repositories/schedule';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// GET /api/admin/availability/review[?all=1] - events to check, and requests awaiting approval
export async function GET(request: NextRequest) {
  const ctx = await availabilityContext('availability.view');
  if ('response' in ctx) return ctx.response;
  try {
    return successResponse(redactPrivate(ctx, await listForReview(ctx.scope, request.nextUrl.searchParams.get('all') !== '1')));
  } catch (error) {
    console.error('Error loading review list:', error);
    return ApiErrors.ServerError('Failed to load');
  }
}
