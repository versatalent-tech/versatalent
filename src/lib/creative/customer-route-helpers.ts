import type { z } from 'zod';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { errorResponse } from '@/lib/utils/api-response';

/** Customer-facing Creative routes exist only while online booking is switched on */
export async function bookingOffResponse(): Promise<Response | null> {
  if (await isFeatureEnabled('creative_booking')) return null;
  return errorResponse('Online booking is not open yet', 404, undefined, 'FEATURE_OFF');
}

/** Parse a JSON body; the first problem becomes a 400 naming the field */
export async function parseJson<T extends z.ZodTypeAny>(
  request: Request,
  schema: T
): Promise<{ data: z.output<T> } | { response: Response }> {
  const json = await request.json().catch(() => undefined);
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { response: errorResponse(issue?.message ?? 'Please check the form', 400, { field: issue?.path?.join('.') }, 'INVALID') };
  }
  return { data: parsed.data };
}
