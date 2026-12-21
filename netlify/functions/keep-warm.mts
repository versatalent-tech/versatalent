/**
 * Scheduled function: keeps the site's server function warm.
 *
 * After a quiet spell Netlify shuts the server function down, and the next
 * visitor waits 5 to 10 s for it to start. Calling /api/warm every 5 minutes
 * keeps it ready. That route doesn't touch the database, so this costs no
 * Neon compute time. Scheduled functions only run on the published deploy.
 */
export default async () => {
  const site = process.env.URL;
  if (!site) return;
  try {
    const res = await fetch(`${site}/api/warm`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    if (res.status !== 204) console.warn(`[keep-warm] /api/warm answered ${res.status}`);
  } catch (error) {
    console.warn('[keep-warm] could not reach the site:', error);
  }
};

export const config = { schedule: '*/5 * * * *' };
