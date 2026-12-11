import { NextRequest, NextResponse } from 'next/server';
import { getCustomerSession } from '@/lib/auth/creative-customer-auth';
import { getTeamSession } from '@/lib/middleware/auth';
import { can } from '@/lib/auth/permissions';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { readGarmentPhoto } from '@/lib/db/repositories/creative-garments';
import { isCrewForBooking } from '@/lib/db/repositories/creative-running';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';

/**
 * GET /api/creative/garment-photos/[id] - a garment photo, for the
 * booking's customer or Creative staff only. Always a download, never shown
 * inline or cached; the same 404 whether it doesn't exist or isn't theirs.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const notFound = () => new NextResponse('Not found', { status: 404 });
  if (!isValidUUID(id)) return notFound();
  try {
    const [customer, team] = await Promise.all([getCustomerSession(), getTeamSession()]);
    const creativeOn = !!team && (await isFeatureEnabled('creative_admin'));
    const staff = creativeOn && can(team!.role, 'creative.manage');
    // Road managers: photos of bookings on the days they're crew on
    const crew = creativeOn && !staff && can(team!.role, 'creative.production');
    if (!customer && !staff && !crew) return notFound();
    const file = await readGarmentPhoto(id);
    const allowed = !!file && (staff || file.customerId === customer?.id || (crew && (await isCrewForBooking(team!.userId, file.bookingId))));
    if (!file || !allowed) return notFound();
    const asciiName = file.filename.replace(/[^\x20-\x7e]/g, '_');
    return new NextResponse(file.data, {
      headers: {
        'Content-Type': file.contentType,
        'Content-Length': String(file.data.byteLength),
        'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch (error) {
    console.error('Creative garment photo download error:', error);
    return new NextResponse('Download failed', { status: 500 });
  }
}
