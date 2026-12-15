import { NextRequest, NextResponse } from 'next/server';
import { requireTeamPermission } from '@/lib/middleware/auth';
import { cardRequestLetterRecipients } from '@/lib/db/repositories/membership';
import { buildWelcomeLetters, letterFirstName } from '@/lib/membership/welcome-letter';
import { SITE_URL } from '@/lib/site-url';
import { ApiErrors } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';

/** Letters for at most this many card requests at once */
const MAX_LETTERS = 200;

/**
 * GET /api/admin/card-requests/letters?ids=a,b - the VIP welcome letter for
 * each card request, one A5 page each in the order given, with the member's
 * first name and a QR code to their member pass. Admins only.
 */
export async function GET(request: NextRequest) {
  const auth = await requireTeamPermission('venue.manage');
  if ('response' in auth) return auth.response;
  const ids = (request.nextUrl.searchParams.get('ids') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => isValidUUID(id))
    .slice(0, MAX_LETTERS);

  try {
    const recipients = await cardRequestLetterRecipients([...new Set(ids)]);
    if (recipients.length === 0) return ApiErrors.NotFound('Card request');
    const letters = recipients.map((r) => ({
      firstName: letterFirstName(r.member_name, r.recipient_name),
      passUrl: `${SITE_URL}/vip/${r.user_id}`,
    }));
    const bytes = await buildWelcomeLetters(letters);
    const name = letters.length === 1 ? `VersaTalent-VIP-welcome-${letters[0].firstName.replace(/[^\p{L}\p{N}-]+/gu, '')}.pdf` : 'VersaTalent-VIP-welcome-letters.pdf';
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    console.error('Error making VIP welcome letters:', error);
    return ApiErrors.ServerError('Failed to make the letters');
  }
}
