import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { expenseSchema } from '@/lib/creative/running';
import { saveExpense, type ExpenseInput } from '@/lib/db/repositories/creative-running';

// POST /api/admin/creative/days/:id/expenses - add a cost line
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return ApiErrors.NotFound('Day');
  const body = await parseBody(request, expenseSchema);
  if ('response' in body) return body.response;
  try {
    return successResponse({ id: await saveExpense(id, null, body.data as ExpenseInput, ctx.actor) }, 'Added', 201);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
