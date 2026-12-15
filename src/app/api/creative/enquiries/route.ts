import { NextRequest } from 'next/server';
import { z } from 'zod';
import { getClientIp } from '@/lib/auth/login-throttle';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { countRecentCreativeEnquiries, createCreativeEnquiry } from '@/lib/db/repositories/creative-public';
import { availabilitySchema, enquiryDateRange, privateProductionSchema } from '@/lib/creative/public-schemas';
import { notifyCreativeEnquiry } from '@/lib/notifications/notify';
import { ApiErrors, errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

const MAX_PER_IP_PER_HOUR = 5;

const kindSchema = z.object({ kind: z.enum(['private_production', 'availability']) });

/**
 * POST /api/creative/enquiries - public. A private production enquiry or an
 * availability request (waiting list). Neither reserves a studio or a model:
 * the team reviews it and replies by hand.
 */
export async function POST(request: NextRequest) {
  if (!(await isFeatureEnabled('creative_public'))) return errorResponse('Not found', 404, undefined, 'FEATURE_OFF');

  const json = await request.json().catch(() => undefined);
  const kind = kindSchema.safeParse(json);
  if (!kind.success) return ApiErrors.BadRequest('Invalid form');

  const schema = kind.data.kind === 'private_production' ? privateProductionSchema : availabilitySchema;
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return errorResponse(issue?.message ?? 'Please check the form', 400, { field: issue?.path?.join('.') }, 'INVALID');
  }

  // Pretend success to bots so they don't retry
  if (parsed.data.company_url) return successResponse({ reference: null }, 'Thank you', 201);

  try {
    const ip = getClientIp(request);
    if ((await countRecentCreativeEnquiries(ip)) >= MAX_PER_IP_PER_HOUR) {
      return errorResponse('Too many requests from this connection. Please email us instead.', 429, undefined, 'RATE_LIMITED');
    }
    const range = enquiryDateRange(kind.data.kind, parsed.data);
    const { id } = await createCreativeEnquiry(kind.data.kind, parsed.data, range, ip);
    await notifyCreativeEnquiry({ id, kind: kind.data.kind, name: parsed.data.name, brand: parsed.data.brand });
    return successResponse({ reference: id.slice(0, 8).toUpperCase() }, 'Thank you', 201);
  } catch (error) {
    console.error('Error saving Creative enquiry:', error);
    return ApiErrors.ServerError('We could not save your request. Please try again or email us.');
  }
}
