/**
 * A pretend R2 (S3-compatible storage) for the tests and the local preview:
 * objects in memory, path-style URLs (/bucket/key), and only presigned
 * requests. Signatures are checked here independently of the site's own
 * signing code (src/lib/services/s3-presign.ts), so a mistake there fails.
 *
 *   PUT    /:bucket/:key   store (content-type and content-length as signed)
 *   GET    /:bucket/:key   read (Range: bytes=0-N supported)
 *   HEAD   /:bucket/:key   size and type
 *   DELETE /:bucket/:key   remove
 *   GET    /__objects      every object's key, size and type, for tests
 *   GET    /__health
 */
import http from 'node:http';
import { createHash, createHmac } from 'node:crypto';

const PORT = Number(process.env.S3_MOCK_PORT || 4013);
const BUCKET = process.env.S3_MOCK_BUCKET || 'versatalent-media-test';
const CREDS = {
  accessKeyId: process.env.S3_MOCK_ACCESS_KEY || 'e2e-access-key',
  secretAccessKey: process.env.S3_MOCK_SECRET || 'e2e-secret-key',
  region: 'auto',
};
const objects = new Map();

const enc = (v, slash = false) => {
  const e = encodeURIComponent(v).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return slash ? e.replace(/%2F/g, '/') : e;
};
const hmac = (k, d) => createHmac('sha256', k).update(d).digest();

/** SigV4 query authentication, as R2 does it */
function verifyPresigned(method, url, headers, now = Date.now()) {
  const q = url.searchParams;
  const sig = q.get('X-Amz-Signature');
  const date = q.get('X-Amz-Date') || '';
  const signed = q.get('X-Amz-SignedHeaders');
  if (!sig || !signed || q.get('X-Amz-Algorithm') !== 'AWS4-HMAC-SHA256') return { ok: false, reason: 'missing' };
  const day = date.slice(0, 8);
  const scope = `${day}/${CREDS.region}/s3/aws4_request`;
  if (q.get('X-Amz-Credential') !== `${CREDS.accessKeyId}/${scope}`) return { ok: false, reason: 'credential' };
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(date);
  if (!m) return { ok: false, reason: 'missing' };
  const issued = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  if (now > issued + Number(q.get('X-Amz-Expires')) * 1000) return { ok: false, reason: 'expired' };
  const query = [...q.entries()]
    .filter(([k]) => k !== 'X-Amz-Signature')
    .map(([k, v]) => [enc(k), enc(v)])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const names = signed.split(';');
  const canonical = [method, enc(decodeURIComponent(url.pathname), true), query, names.map((n) => `${n}:${String(headers[n] ?? '').trim()}\n`).join(''), signed, 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', date, scope, createHash('sha256').update(canonical).digest('hex')].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${CREDS.secretAccessKey}`, day), CREDS.region), 's3'), 'aws4_request');
  return createHmac('sha256', key).update(toSign).digest('hex') === sig ? { ok: true } : { ok: false, reason: 'signature' };
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, HEAD',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Expose-Headers': 'ETag, Content-Length, Content-Type',
};

function send(res, status, body = '', headers = {}) {
  res.writeHead(status, { ...cors, ...headers });
  res.end(body);
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/__health') return send(res, 200, '{"ok":true}', { 'Content-Type': 'application/json' });
    if (url.pathname === '/__objects') {
      const list = [...objects.entries()].map(([key, o]) => ({ key, size: o.body.length, type: o.type }));
      return send(res, 200, JSON.stringify(list), { 'Content-Type': 'application/json' });
    }
    if (req.method === 'OPTIONS') return send(res, 204);

    const [, bucket, ...rest] = url.pathname.split('/');
    const key = decodeURIComponent(rest.join('/'));
    if (bucket !== BUCKET || !key) return send(res, 404, 'NoSuchBucket');
    const check = verifyPresigned(req.method, url, req.headers);
    if (!check.ok) return send(res, 403, `AccessDenied: ${check.reason}`);

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const o = objects.get(key);
      if (req.method === 'PUT') {
        const body = Buffer.concat(chunks);
        if (String(body.length) !== req.headers['content-length']) return send(res, 400, 'IncompleteBody');
        objects.set(key, { body, type: req.headers['content-type'] || 'application/octet-stream' });
        return send(res, 200, '', { ETag: `"${body.length}"` });
      }
      if (req.method === 'DELETE') {
        objects.delete(key);
        return send(res, 204);
      }
      if (!o) return send(res, 404, 'NoSuchKey');
      const disposition = url.searchParams.get('response-content-disposition');
      const headers = { 'Content-Type': o.type, ...(disposition ? { 'Content-Disposition': disposition } : {}) };
      if (req.method === 'HEAD') return send(res, 200, '', { ...headers, 'Content-Length': String(o.body.length) });
      const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
      if (range) {
        const part = o.body.subarray(Number(range[1]), Number(range[2]) + 1);
        return send(res, 206, part, { ...headers, 'Content-Range': `bytes ${range[1]}-${range[1] * 1 + part.length - 1}/${o.body.length}` });
      }
      return send(res, 200, o.body, headers);
    });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`S3 stand-in on http://127.0.0.1:${PORT}/${BUCKET}`));
