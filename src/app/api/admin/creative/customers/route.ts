import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { listCustomers } from '@/lib/db/repositories/creative-customers';
import { successResponse } from '@/lib/utils/api-response';

// GET /api/admin/creative/customers?q=
export async function GET(request: NextRequest) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  try {
    return successResponse(await listCustomers((request.nextUrl.searchParams.get('q') ?? '').slice(0, 100)));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
