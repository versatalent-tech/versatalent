import { NextRequest } from 'next/server';
import { availabilityContext, redactPrivate } from '@/lib/availability/route-helpers';
import { listConflicts } from '@/lib/db/repositories/schedule';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// GET /api/admin/availability/conflicts?status=open|closed
export async function GET(request: NextRequest) {
  const ctx = await availabilityContext('availability.view');
  if ('response' in ctx) return ctx.response;
  const status = request.nextUrl.searchParams.get('status') === 'closed' ? 'closed' : 'open';
  try {
    return successResponse(redactPrivate(ctx, await listConflicts(ctx.scope, status)));
  } catch (error) {
    console.error('Error loading conflicts:', error);
    return ApiErrors.ServerError('Failed to load conflicts');
  }
}
