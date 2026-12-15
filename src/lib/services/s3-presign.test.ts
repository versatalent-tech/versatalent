import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presignUrl, uriEncode, verifyPresigned } from './s3-presign.ts';

// AWS's published example: https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
const AWS = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1' };
const now = new Date('2013-05-24T00:00:00Z');

test('matches the AWS presigned URL example', () => {
  const url = presignUrl(AWS, { method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt', expiresSeconds: 86400, now });
  assert.equal(new URL(url).searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
  assert.ok(url.includes('X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request'));
});

test('encodes as SigV4 requires', () => {
  assert.equal(uriEncode("a b/c!'()*~"), 'a%20b%2Fc%21%27%28%29%2A~');
  assert.equal(uriEncode('creative/proofs/a b.jpg', true), 'creative/proofs/a%20b.jpg');
});

test('an upload link only works for its method, type, size and time', () => {
  const creds = { accessKeyId: 'test', secretAccessKey: 'secret', region: 'auto' };
  const url = presignUrl(creds, {
    method: 'PUT',
    url: 'http://127.0.0.1:4013/bucket/creative/proofs/x.jpg',
    expiresSeconds: 900,
    headers: { 'content-type': 'image/jpeg', 'content-length': '1234' },
    now,
  });
  const headers = { host: '127.0.0.1:4013', 'content-type': 'image/jpeg', 'content-length': '1234' };
  assert.deepEqual(verifyPresigned(creds, 'PUT', url, headers, now), { ok: true });
  assert.deepEqual(verifyPresigned(creds, 'PUT', url, { ...headers, 'content-length': '99999' }, now), { ok: false, reason: 'signature' });
  assert.deepEqual(verifyPresigned(creds, 'PUT', url, { ...headers, 'content-type': 'text/html' }, now), { ok: false, reason: 'signature' });
  assert.deepEqual(verifyPresigned(creds, 'GET', url, headers, now), { ok: false, reason: 'signature' });
  assert.deepEqual(verifyPresigned(creds, 'PUT', url.replace('x.jpg', 'y.jpg'), headers, now), { ok: false, reason: 'signature' });
  assert.deepEqual(verifyPresigned(creds, 'PUT', url, headers, new Date(now.getTime() + 901_000)), { ok: false, reason: 'expired' });
  assert.deepEqual(verifyPresigned({ ...creds, secretAccessKey: 'other' }, 'PUT', url, headers, now), { ok: false, reason: 'signature' });
});

test('signed query parameters such as a download filename are covered', () => {
  const creds = { accessKeyId: 'test', secretAccessKey: 'secret', region: 'auto' };
  const url = presignUrl(creds, {
    method: 'GET',
    url: 'http://127.0.0.1:4013/bucket/k',
    expiresSeconds: 60,
    query: { 'response-content-disposition': 'attachment; filename="VTC-ABC123-001.jpg"' },
    now,
  });
  assert.deepEqual(verifyPresigned(creds, 'GET', url, { host: '127.0.0.1:4013' }, now), { ok: true });
  assert.deepEqual(verifyPresigned(creds, 'GET', url.replace('attachment', 'inline'), { host: '127.0.0.1:4013' }, now), { ok: false, reason: 'signature' });
});
