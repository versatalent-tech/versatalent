import { NextRequest } from 'next/server';
import { creativeAdminContext, creativeErrorResponse } from '@/lib/creative/route-helpers';
import { successResponse } from '@/lib/utils/api-response';
import { listCreativeEnquiries, type EnquiryKind } from '@/lib/db/repositories/creative-public';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/admin/creative/enquiries?kind=&status=&from=&to=
export async function GET(request: NextRequest) {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const q = request.nextUrl.searchParams;
  const kind = q.get('kind');
  const status = q.get('status');
  const from = q.get('from');
  const to = q.get('to');
  try {
    const list = await listCreativeEnquiries({
      kind: kind === 'private_production' || kind === 'availability' ? (kind as EnquiryKind) : undefined,
      status: status && /^[a-z_]{2,20}$/.test(status) ? status : undefined,
      from: from && DATE.test(from) ? from : undefined,
      to: to && DATE.test(to) ? to : undefined,
    });
    return successResponse(list);
  } catch (error) {
    return creativeErrorResponse(error);
  }
}
