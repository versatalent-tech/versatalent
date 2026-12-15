import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { createCustomerResetLink, CustomerAccountError } from '@/lib/db/repositories/creative-customers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

/**
 * POST /api/admin/creative/customers/:id/reset-link - a one-time link to set
 * a new password (24 hours). Shown once, to send by hand; earlier links stop working.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Customer');
  try {
    const { token, expiresAt } = await createCustomerResetLink(id, ctx.actor);
    return successResponse({ url: `${request.nextUrl.origin}/creative/account/reset?token=${token}`, expiresAt }, 'Link created', 201);
  } catch (error) {
    if (error instanceof CustomerAccountError) return ApiErrors.NotFound('Customer');
    return creativeErrorResponse(error);
  }
}
