import { runningForRole } from '@/lib/creative/access';
import { CREW_ACCOUNT_ROLES } from '@/lib/creative/running';
import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { sql } from '@/lib/db/client';
import {
  listAssignments,
  listExpenses,
  listModelPay,
  listSubstitutions,
  replacementOptions,
  runningFinance,
} from '@/lib/db/repositories/creative-running';

// GET /api/admin/creative/days/:id/running - crew, expenses, model pay, finance, substitutions, and the lists to pick from
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Day');
  try {
    const [assignments, expenses, modelPay, finance, substitutions, suppliers, team] = await Promise.all([
      listAssignments(id),
      listExpenses(id),
      listModelPay(id),
      runningFinance(id),
      listSubstitutions(id),
      sql`SELECT id, name, category FROM creative_suppliers WHERE status = 'active' ORDER BY name`,
      sql`SELECT id, name, role FROM users WHERE is_active IS NOT FALSE AND role = ANY(${[...CREW_ACCOUNT_ROLES]}::text[]) ORDER BY name`,
    ]);
    const options = Object.fromEntries(
      await Promise.all(substitutions.filter((s) => s.status === 'open' && !s.replacement).map(async (s) => [s.id, await replacementOptions(s.id)]))
    );
    return successResponse(runningForRole({ assignments, expenses, modelPay, finance, substitutions, replacementOptions: options, suppliers, team }, ctx.session.role));
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
