import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse, isUuid } from '@/lib/creative/route-helpers';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { expenseSchema } from '@/lib/creative/running';
import { removeExpense, saveExpense, type ExpenseInput } from '@/lib/db/repositories/creative-running';

type Params = { params: Promise<{ id: string; expenseId: string }> };

export async function PUT(request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id, expenseId } = await params;
  if (!isUuid(id) || !isUuid(expenseId)) return ApiErrors.NotFound('Expense');
  const body = await parseBody(request, expenseSchema);
  if ('response' in body) return body.response;
  try {
    await saveExpense(id, expenseId, body.data as ExpenseInput, ctx.actor);
    return successResponse(null, 'Saved');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const ctx = await creativeAdminContext('creative.finance');
  if ('response' in ctx) return ctx.response;
  const { id, expenseId } = await params;
  if (!isUuid(id) || !isUuid(expenseId)) return ApiErrors.NotFound('Expense');
  try {
    await removeExpense(id, expenseId, ctx.actor);
    return successResponse(null, 'Removed');
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
