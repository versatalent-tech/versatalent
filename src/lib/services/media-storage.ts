/**
 * Large media (proof galleries, final deliveries) in Cloudflare R2.
 *
 * Files never pass through the site: browsers upload and download directly
 * with short-lived presigned URLs, which the site only signs after checking
 * who's asking. The bucket is private, with no public access.
 *
 * Environment:
 *   R2_ACCOUNT_ID          Cloudflare account ID (the endpoint is <id>.r2.cloudflarestorage.com)
 *   R2_ACCESS_KEY_ID       R2 API token: access key ID
 *   R2_SECRET_ACCESS_KEY   R2 API token: secret
 *   R2_BUCKET              Bucket name
 *   MEDIA_S3_ENDPOINT      Tests and local preview only: the stand-in (e2e/mocks/s3.mjs).
 *                          Only an address on this machine is accepted.
 *
 * The bucket needs a CORS rule allowing PUT and GET from the site's origin.
 */
import { presignUrl, type S3Credentials } from './s3-presign';

/** Links last 15 minutes */
export const LINK_SECONDS = 15 * 60;

export class MediaStorageNotConfiguredError extends Error {
  constructor() {
    super("Media storage isn't set up yet");
    this.name = 'MediaStorageNotConfiguredError';
  }
}

interface MediaConfig {
  creds: S3Credentials;
  base: string;
}

function config(): MediaConfig | null {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, MEDIA_S3_ENDPOINT } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) return null;
  const local = MEDIA_S3_ENDPOINT && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(MEDIA_S3_ENDPOINT) ? MEDIA_S3_ENDPOINT : null;
  const endpoint = local ?? `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  return { creds: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, region: 'auto' }, base: `${endpoint}/${R2_BUCKET}` };
}

export function mediaStorageConfigured(): boolean {
  return config() !== null;
}

function required(): MediaConfig {
  const c = config();
  if (!c) throw new MediaStorageNotConfiguredError();
  return c;
}

const objectUrl = (c: MediaConfig, key: string) => `${c.base}/${key}`;

/** A link the browser PUTs the file to; it only accepts this exact type and size */
export function uploadUrl(key: string, contentType: string, size: number): { url: string; headers: Record<string, string> } {
  const c = required();
  return {
    url: presignUrl(c.creds, {
      method: 'PUT',
      url: objectUrl(c, key),
      expiresSeconds: LINK_SECONDS,
      headers: { 'content-type': contentType, 'content-length': String(size) },
    }),
    headers: { 'Content-Type': contentType },
  };
}

/** A link to show a file in the page */
export function viewUrl(key: string): string {
  const c = required();
  return presignUrl(c.creds, { method: 'GET', url: objectUrl(c, key), expiresSeconds: LINK_SECONDS });
}

/** A link that downloads the file under this name */
export function downloadUrl(key: string, filename: string): string {
  const c = required();
  const safe = filename.replace(/["\\\r\n]/g, '_');
  return presignUrl(c.creds, {
    method: 'GET',
    url: objectUrl(c, key),
    expiresSeconds: LINK_SECONDS,
    query: { 'response-content-disposition': `attachment; filename="${safe}"` },
  });
}

/** Size and type of a stored file, or null if it isn't there */
export async function headObject(key: string): Promise<{ size: number; contentType: string } | null> {
  const c = required();
  const res = await fetch(presignUrl(c.creds, { method: 'HEAD', url: objectUrl(c, key), expiresSeconds: 60 }), { method: 'HEAD', cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Media storage HEAD failed: ${res.status}`);
  return { size: Number(res.headers.get('content-length') ?? 0), contentType: res.headers.get('content-type') ?? '' };
}

/** The first `bytes` bytes of a stored file (all of it when it's smaller) */
export async function readObject(key: string, bytes?: number): Promise<Buffer> {
  const c = required();
  const res = await fetch(presignUrl(c.creds, { method: 'GET', url: objectUrl(c, key), expiresSeconds: 60 }), {
    cache: 'no-store',
    headers: bytes ? { range: `bytes=0-${bytes - 1}` } : undefined,
  });
  if (!res.ok) throw new Error(`Media storage GET failed: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Remove stored files; missing ones are ignored, failures logged */
export async function deleteObjects(keys: (string | null | undefined)[]): Promise<void> {
  const c = config();
  const list = keys.filter((k): k is string => !!k);
  if (!c || list.length === 0) return;
  await Promise.all(
    list.map(async (key) => {
      try {
        const res = await fetch(presignUrl(c.creds, { method: 'DELETE', url: objectUrl(c, key), expiresSeconds: 60 }), { method: 'DELETE' });
        if (!res.ok && res.status !== 404) throw new Error(String(res.status));
      } catch (error) {
        console.error(`[media] Couldn't delete ${key}:`, error);
      }
    })
  );
}
