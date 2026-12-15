/**
 * S3 Signature Version 4 query signing ("presigned URLs"), for Cloudflare R2
 * and the tests' stand-in. Pure: Node's crypto only, no SDK, so the stand-in
 * (e2e/mocks/s3.mjs) checks signatures with this same code.
 *
 * https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

export interface PresignInput {
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE';
  /** The object's URL without a query, e.g. https://host/bucket/key */
  url: string;
  expiresSeconds: number;
  /** Extra headers the request must carry exactly (lower-case names), e.g. content-type */
  headers?: Record<string, string>;
  /** Extra query parameters to sign, e.g. response-content-disposition */
  query?: Record<string, string>;
  now?: Date;
}

const ALGORITHM = 'AWS4-HMAC-SHA256';

/** RFC 3986 encoding, as SigV4 requires */
export function uriEncode(value: string, keepSlash = false): string {
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(keepSlash ? /%2F/g : /$^/, '/');
}

const sha256 = (data: string) => createHash('sha256').update(data, 'utf8').digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data, 'utf8').digest();

export function amzDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function signature(
  creds: S3Credentials,
  method: string,
  url: URL,
  params: [string, string][],
  headers: Record<string, string>,
  date: string
): string {
  const canonicalQuery = params
    .map(([k, v]) => [uriEncode(k), uriEncode(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n].trim()}\n`).join('');
  const canonicalRequest = [
    method,
    uriEncode(decodeURIComponent(url.pathname), true),
    canonicalQuery,
    canonicalHeaders,
    names.join(';'),
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const day = date.slice(0, 8);
  const scope = `${day}/${creds.region}/s3/aws4_request`;
  const toSign = [ALGORITHM, date, scope, sha256(canonicalRequest)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${creds.secretAccessKey}`, day), creds.region), 's3'), 'aws4_request');
  return createHmac('sha256', key).update(toSign, 'utf8').digest('hex');
}

/** A URL anyone holding it can use for `expiresSeconds`, for this method only */
export function presignUrl(creds: S3Credentials, input: PresignInput): string {
  const url = new URL(input.url);
  const date = amzDate(input.now ?? new Date());
  const headers: Record<string, string> = { host: url.host };
  for (const [k, v] of Object.entries(input.headers ?? {})) headers[k.toLowerCase()] = v;
  const params: [string, string][] = [
    ...Object.entries(input.query ?? {}),
    ['X-Amz-Algorithm', ALGORITHM],
    ['X-Amz-Credential', `${creds.accessKeyId}/${date.slice(0, 8)}/${creds.region}/s3/aws4_request`],
    ['X-Amz-Date', date],
    ['X-Amz-Expires', String(input.expiresSeconds)],
    ['X-Amz-SignedHeaders', Object.keys(headers).sort().join(';')],
  ];
  const sig = signature(creds, input.method, url, params, headers, date);
  const query = [...params, ['X-Amz-Signature', sig]].map(([k, v]) => `${uriEncode(k)}=${uriEncode(v)}`).join('&');
  return `${url.origin}${uriEncode(decodeURIComponent(url.pathname), true)}?${query}`;
}

export type PresignCheck = { ok: true } | { ok: false; reason: 'missing' | 'credential' | 'expired' | 'signature' };

/**
 * Check a presigned request as a storage server would (used by the stand-in).
 * `headers` are the request's headers, lower-case names.
 */
export function verifyPresigned(
  creds: S3Credentials,
  method: string,
  fullUrl: string,
  headers: Record<string, string | undefined>,
  now = new Date()
): PresignCheck {
  const url = new URL(fullUrl);
  const q = url.searchParams;
  const sig = q.get('X-Amz-Signature');
  const date = q.get('X-Amz-Date');
  const expires = Number(q.get('X-Amz-Expires'));
  const signed = q.get('X-Amz-SignedHeaders');
  if (!sig || !date || !signed || !Number.isFinite(expires) || q.get('X-Amz-Algorithm') !== ALGORITHM) return { ok: false, reason: 'missing' };
  if (q.get('X-Amz-Credential') !== `${creds.accessKeyId}/${date.slice(0, 8)}/${creds.region}/s3/aws4_request`) return { ok: false, reason: 'credential' };
  const issued = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), +date.slice(9, 11), +date.slice(11, 13), +date.slice(13, 15));
  if (now.getTime() > issued + expires * 1000) return { ok: false, reason: 'expired' };
  const signedHeaders: Record<string, string> = {};
  for (const name of signed.split(';')) signedHeaders[name] = String(headers[name] ?? '');
  const params = [...q.entries()].filter(([k]) => k !== 'X-Amz-Signature');
  const expected = signature(creds, method, url, params, signedHeaders, date);
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: 'signature' };
}
