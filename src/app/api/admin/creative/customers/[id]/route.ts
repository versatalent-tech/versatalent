import { z } from 'zod';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { CustomerAccountError, setCustomerStatus } from '@/lib/db/repositories/creative-customers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

const bodySchema = z.object({ status: z.enum(['active', 'disabled']) });

// PATCH /api/admin/creative/customers/:id { status } - disabling signs the customer out everywhere
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Customer');
  const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return ApiErrors.BadRequest('Choose active or disabled');
  try {
    await setCustomerStatus(id, parsed.data.status, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    if (error instanceof CustomerAccountError) return ApiErrors.NotFound('Customer');
    return creativeErrorResponse(error);
  }
}
