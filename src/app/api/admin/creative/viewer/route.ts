import { can } from '@/lib/auth/permissions';
import { creativeAdminContext } from '@/lib/creative/route-helpers';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/viewer - what the signed-in team member may do in Creative (screens only; the API checks each request)
export async function GET() {
  const ctx = await creativeAdminContext('creative.view');
  if ('response' in ctx) return ctx.response;
  const role = ctx.session.role;
  const money = can(role, 'creative.finance');
  return successResponse({ role, setup: can(role, 'creative.setup'), money, partnerships: money && (await isFeatureEnabled('creative_partnerships')) });
}
