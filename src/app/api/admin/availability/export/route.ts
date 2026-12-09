import { NextRequest, NextResponse } from 'next/server';
import { CATEGORY_LABELS, STATUS_LABELS } from '@/lib/availability/model';
import { availabilityContext, readWindow } from '@/lib/availability/route-helpers';
import { exportEntries } from '@/lib/db/repositories/schedule';
import { formatLondon } from '@/lib/time/london';
import { ApiErrors } from '@/lib/utils/api-response';

/** A CSV cell that spreadsheets won't run as a formula */
function cell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

// GET /api/admin/availability/export?from=&to= - the schedule as CSV (London times)
export async function GET(request: NextRequest) {
  const ctx = await availabilityContext('availability.view');
  if ('response' in ctx) return ctx.response;
  const window = readWindow(request.nextUrl.searchParams);
  if (!window) return ApiErrors.BadRequest('Choose a date range of up to 13 months');

  const entries = await exportEntries(ctx.scope, window);
  const header = ['Talent', 'Starts', 'Ends', 'All day', 'Type', 'Status', 'Title', 'Location', 'Preparation (min)', 'Travel before (min)', 'Travel after (min)', 'From', 'Needs review'];
  const lines = [header.map(cell).join(',')];
  for (const e of entries) {
    lines.push(
      [
        e.talentName,
        formatLondon(new Date(e.startsAt)),
        formatLondon(new Date(e.endsAt)),
        e.allDay ? 'Yes' : 'No',
        CATEGORY_LABELS[e.category],
        STATUS_LABELS[e.status],
        e.title,
        e.location,
        e.prepMinutes,
        e.travelBeforeMinutes,
        e.travelAfterMinutes,
        e.sourceType,
        e.needsReview ? e.reviewReason ?? 'Yes' : '',
      ]
        .map(cell)
        .join(',')
    );
  }
  return new NextResponse(`﻿${lines.join('\r\n')}\r\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="talent-availability-${window.from.slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
