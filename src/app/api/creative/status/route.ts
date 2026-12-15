import { NextResponse } from 'next/server';
import { getFeatureFlags } from '@/lib/db/repositories/platform-settings';

export const dynamic = 'force-dynamic';

/** GET /api/creative/status - public: whether the Creative pages (and booking) are switched on, for the site menu */
export async function GET() {
  try {
    const flags = await getFeatureFlags();
    return NextResponse.json(
      { public: flags.creative_public, booking: flags.creative_public && flags.creative_booking },
      { headers: { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' } }
    );
  } catch {
    return NextResponse.json({ public: false, booking: false });
  }
}
