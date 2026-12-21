/**
 * GET /api/warm - answers at once, touching nothing (no database, no session).
 *
 * netlify/functions/keep-warm.mts calls it every few minutes so the site's
 * server function stays ready, and a visitor after a quiet spell doesn't wait
 * 5 to 10 s for it to start. It deliberately leaves the database alone, so Neon
 * can still sleep when nobody is using the site.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
