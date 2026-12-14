/**
 * Reading a calendar link a talent gave us (6d). The address comes from a
 * user, so the request is locked down against reaching our own network
 * (server-side request forgery):
 * - https only (webcal:// is read as https://), the standard port, and no
 *   user name or password in the link
 * - every address the host name resolves to must be public; the connection
 *   is made to the address we checked, so the name can't be switched to a
 *   private one in between (DNS rebinding)
 * - redirects are followed by hand, 3 at most, each checked the same way
 * - 10 seconds in all, 5 MB at most, and only text/calendar is accepted
 *
 * The tests' pretend calendar server is the one exception: the single origin
 * in EXTERNAL_CALENDAR_TEST_ORIGIN (http://127.0.0.1:<port>), which is never
 * set outside the test run. Relative imports only (the hourly job uses it).
 */
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import type { LookupFunction } from 'node:net';

export type FetchRefusalCode =
  | 'BAD_URL'
  | 'NOT_HTTPS'
  | 'PRIVATE_ADDRESS'
  | 'TOO_MANY_REDIRECTS'
  | 'TIMEOUT'
  | 'TOO_BIG'
  | 'WRONG_TYPE'
  | 'HTTP_ERROR'
  | 'NETWORK';

const MESSAGES: Record<FetchRefusalCode, string> = {
  BAD_URL: 'That doesn’t look like a calendar link. Copy the private iCal (.ics) address from your calendar’s settings.',
  NOT_HTTPS: 'Calendar links must start with https:// (or webcal://).',
  PRIVATE_ADDRESS: 'That link points to a private network address, so it can’t be read.',
  TOO_MANY_REDIRECTS: 'That link redirects too many times.',
  TIMEOUT: 'Your calendar took too long to answer. We’ll try again later.',
  TOO_BIG: 'That calendar is too big to read (more than 5 MB).',
  WRONG_TYPE: 'That link didn’t return a calendar. Copy the private iCal (.ics) address, not the calendar’s web page.',
  HTTP_ERROR: 'Your calendar service refused the request. Check the link is still valid.',
  NETWORK: 'We couldn’t reach your calendar. We’ll try again later.',
};

export class FetchRefused extends Error {
  readonly code: FetchRefusalCode;
  constructor(code: FetchRefusalCode, detail?: string) {
    super(detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code]);
    this.code = code;
    this.name = 'FetchRefused';
  }
}

// ---------------------------------------------------------------------------
// Which addresses are public
// ---------------------------------------------------------------------------

const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, bits, 'ipv4');
}
for (const [net, bits] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, bits, 'ipv6');
}

/** Is this a public internet address? */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) {
    const lower = address.toLowerCase();
    // IPv4 written inside IPv6 (::ffff:10.0.0.1, ::ffff:a00:1)
    const mapped = lower.match(/^::ffff:(?:0:)?(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]);
    const hex = lower.match(/^::ffff:(?:0:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const n = (parseInt(hex[1], 16) << 16) | parseInt(hex[2], 16);
      return isPublicAddress([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'));
    }
    if (blocked.check(lower, 'ipv6')) return false;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Checking a link
// ---------------------------------------------------------------------------

function testOrigin(): string | null {
  const o = process.env.EXTERNAL_CALENDAR_TEST_ORIGIN;
  return o && /^http:\/\/127\.0\.0\.1:\d+$/.test(o) ? o : null;
}

/** A link a talent pasted, as the https URL we'd read; throws FetchRefused */
export function normaliseCalendarUrl(raw: string): URL {
  const text = raw.trim().replace(/^webcals?:\/\//i, 'https://');
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new FetchRefused('BAD_URL');
  }
  if (testOrigin() && url.origin === testOrigin()) return url;
  if (url.protocol !== 'https:') throw new FetchRefused('NOT_HTTPS');
  if (url.username || url.password) throw new FetchRefused('BAD_URL');
  if (url.port && url.port !== '443') throw new FetchRefused('BAD_URL');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !isPublicAddress(host)) throw new FetchRefused('PRIVATE_ADDRESS');
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) throw new FetchRefused('PRIVATE_ADDRESS');
  return url;
}

/** A DNS lookup that refuses names with any private address */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { all: true, family: (options as any)?.family ?? 0 }, (error, addresses) => {
    if (error) return (callback as any)(error);
    const list = addresses as { address: string; family: number }[];
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
      return (callback as any)(new FetchRefused('PRIVATE_ADDRESS'));
    }
    if ((options as any)?.all) return (callback as any)(null, list);
    return (callback as any)(null, list[0].address, list[0].family);
  });
};

interface Limits {
  timeoutMs: number;
  maxBytes: number;
  maxRedirects: number;
}

const DEFAULTS: Limits = { timeoutMs: 10_000, maxBytes: 5 * 1024 * 1024, maxRedirects: 3 };

/** One request; resolves with a redirect target or the body */
function requestOnce(url: URL, limits: Limits, deadline: number): Promise<{ redirect: string } | { body: string }> {
  return new Promise((resolve, reject) => {
    const isTest = !!testOrigin() && url.origin === testOrigin();
    const lib = isTest ? http : https;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new FetchRefused('TIMEOUT'));
    const req = lib.request(
      url,
      {
        method: 'GET',
        headers: { Accept: 'text/calendar', 'User-Agent': 'VersaTalent-Calendar/1.0' },
        // The literal-IP case is checked in normaliseCalendarUrl; names are checked here
        ...(isTest ? {} : { lookup: safeLookup }),
        timeout: remaining,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return resolve({ redirect: new URL(res.headers.location, url).toString() });
        }
        if (status < 200 || status >= 300) {
          res.resume();
          return reject(new FetchRefused('HTTP_ERROR', `status ${status}`));
        }
        const type = String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        if (type !== 'text/calendar') {
          res.resume();
          return reject(new FetchRefused('WRONG_TYPE'));
        }
        const declared = Number(res.headers['content-length']);
        if (Number.isFinite(declared) && declared > limits.maxBytes) {
          res.destroy();
          return reject(new FetchRefused('TOO_BIG'));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > limits.maxBytes) {
            res.destroy();
            reject(new FetchRefused('TOO_BIG'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve({ body: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', () => reject(new FetchRefused('NETWORK')));
      }
    );
    const timer = setTimeout(() => req.destroy(new FetchRefused('TIMEOUT')), remaining);
    req.on('timeout', () => req.destroy(new FetchRefused('TIMEOUT')));
    req.on('error', (error) => reject(error instanceof FetchRefused ? error : new FetchRefused('NETWORK')));
    req.on('close', () => clearTimeout(timer));
    req.end();
  });
}

/** Read a calendar link safely; the text, or a FetchRefused with a message for the talent */
export async function fetchCalendarText(raw: string, limits: Partial<Limits> = {}): Promise<string> {
  const l = { ...DEFAULTS, ...limits };
  const deadline = Date.now() + l.timeoutMs;
  let url = normaliseCalendarUrl(raw);
  for (let hop = 0; ; hop++) {
    const result = await requestOnce(url, l, deadline);
    if ('body' in result) return result.body;
    if (hop >= l.maxRedirects) throw new FetchRefused('TOO_MANY_REDIRECTS');
    url = normaliseCalendarUrl(result.redirect);
  }
}

/** The part of a link we show back: its host only */
export function calendarHint(raw: string): string {
  try {
    return normaliseCalendarUrl(raw).hostname;
  } catch {
    return 'calendar';
  }
}
