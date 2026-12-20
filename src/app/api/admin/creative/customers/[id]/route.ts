import { z } from 'zod';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { CustomerAccountError, linkCustomerToCrmAsAdmin, setCustomerStatus } from '@/lib/db/repositories/creative-customers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

const bodySchema = z.union([z.object({ status: z.enum(['active', 'disabled']) }), z.object({ crm: z.literal('link') })]);

// PATCH /api/admin/creative/customers/:id { status } - disabling signs the customer out everywhere
// PATCH ... { crm: 'link' } - link them to a CRM contact (an existing one with their email, or a new one)
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.setup');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Customer');
  const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return ApiErrors.BadRequest('Choose active or disabled');
  try {
    if ('crm' in parsed.data) {
      return successResponse({ crm_contact_id: await linkCustomerToCrmAsAdmin(id, ctx.actor) }, 'Added to the CRM');
    }
    await setCustomerStatus(id, parsed.data.status, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    if (error instanceof CustomerAccountError) return ApiErrors.NotFound('Customer');
    return creativeErrorResponse(error);
  }
}
