import { NextRequest } from 'next/server';
import { z } from 'zod';
import { sql } from '@/lib/db/client';
import { getTeamSession } from '@/lib/middleware/auth';
import { canUseOwner } from '@/lib/documents/access';
import { detailsFromTalent } from '@/lib/creative/talent-profile';
import { MAX_BACK_PHOTOS, buildCompCard, photoFormat } from '@/lib/talents/comp-card';
import { SITE_URL } from '@/lib/site-url';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';
import { isValidUUID } from '@/lib/utils/validation';

export const dynamic = 'force-dynamic';

const CONTACT = { email: 'versatalent.management@gmail.com', website: SITE_URL.replace(/^https?:\/\//, ''), instagram: '@versatalent' };
/** Largest photo read for a card, and how long to wait for one */
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const PHOTO_TIMEOUT_MS = 15_000;

type RouteParams = { params: Promise<{ id: string }> };

interface CardSource {
  name: string;
  subtitle: string | null;
  measurements: Record<string, string>;
  /** The talent's photos, main picture first */
  photos: string[];
}

async function loadSource(talentId: string): Promise<CardSource | null> {
  const t = (await sql`SELECT name, profession, location, image_src, industry_details, portfolio FROM talents WHERE id = ${talentId}`)[0];
  if (!t) return null;
  const details = detailsFromTalent({ industry_details: t.industry_details, portfolio: t.portfolio, location: t.location });
  // The main picture, then every portfolio photo (not only Creative's first 12)
  const items = (Array.isArray(t.portfolio) ? t.portfolio : []) as { url?: unknown; type?: unknown }[];
  const photos = [t.image_src, ...items.filter((p) => (p?.type ?? 'image') === 'image').map((p) => p?.url)]
    .filter((u): u is string => typeof u === 'string')
    .map((u) => u.trim())
    .filter((u) => u.startsWith('/') || /^https:\/\//.test(u));
  return {
    name: t.name,
    subtitle: [t.profession, details.location].filter(Boolean).join(' · ') || null,
    measurements: details.measurements,
    photos: [...new Set(photos)],
  };
}

async function authorise(talentId: string, mode: 'read' | 'write') {
  const session = await getTeamSession();
  if (!session) return { response: ApiErrors.Unauthorized('Please sign in') };
  if (!isValidUUID(talentId) || !(await canUseOwner(session, { talentId }, mode))) return { response: ApiErrors.NotFound('Talent') };
  return { session };
}

/** GET /api/talents/[id]/comp-card - what a comp card can show: name, measurements and the photos to pick from */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  const { id } = await params;
  const auth = await authorise(id, 'read');
  if ('response' in auth) return auth.response;
  const source = await loadSource(id);
  if (!source) return ApiErrors.NotFound('Talent');
  return successResponse(source);
}

const bodySchema = z.object({
  cover: z.string().min(1).max(2000),
  photos: z.array(z.string().min(1).max(2000)).max(MAX_BACK_PHOTOS),
});

/** Read one of the talent's photos: the site's own files from its own address, others over https only */
async function readPhoto(url: string, origin: string): Promise<Uint8Array> {
  const target = url.startsWith('/') ? new URL(url, origin) : new URL(url);
  if (target.protocol !== 'https:' && target.origin !== origin) throw new Error('unsupported');
  const res = await fetch(target, {
    headers: { Accept: 'image/jpeg,image/png;q=0.9' },
    signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS),
    redirect: 'follow',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`status ${res.status}`);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_PHOTO_BYTES) throw new Error('too large');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_PHOTO_BYTES) throw new Error('too large');
  return bytes;
}

/**
 * POST /api/talents/[id]/comp-card { cover, photos } - the comp card PDF.
 * Only the talent's own photos can be used. Saving it to the talent's
 * documents goes through POST /api/documents, like any other upload.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  const { id } = await params;
  const auth = await authorise(id, 'write');
  if ('response' in auth) return auth.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return ApiErrors.BadRequest('Choose a cover photo and up to four more');
  const source = await loadSource(id);
  if (!source) return ApiErrors.NotFound('Talent');

  const chosen = [parsed.data.cover, ...parsed.data.photos];
  if (chosen.some((u) => !source.photos.includes(u))) return ApiErrors.BadRequest("Choose from the talent's own photos");

  const origin = request.nextUrl.origin;
  const read = await Promise.allSettled(chosen.map((u) => readPhoto(u, origin)));
  const unusable = chosen.filter((_, i) => {
    const r = read[i];
    return r.status === 'rejected' || !photoFormat(r.value);
  });
  if (unusable.length) {
    return ApiErrors.BadRequest(
      `${unusable.length === 1 ? 'One photo' : `${unusable.length} photos`} couldn't be used: comp cards need JPEG or PNG photos that can be opened. Choose others.`
    );
  }
  const bytes = read.map((r) => (r as PromiseFulfilledResult<Uint8Array>).value);

  try {
    const pdf = await buildCompCard({
      name: source.name,
      subtitle: source.subtitle,
      measurements: source.measurements,
      cover: bytes[0],
      photos: bytes.slice(1),
      contact: CONTACT,
    });
    const filename = `${source.name.replace(/[^\p{L}\p{N} .-]/gu, '').trim() || 'Talent'} comp card.pdf`;
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error making a comp card:', error);
    return ApiErrors.ServerError('Failed to make the comp card');
  }
}
