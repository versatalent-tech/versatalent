import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryBlocked, finalMatches, finalUploadSchema, matchProofNumber, safeFilename, sniffFinal } from './delivery.ts';

const bytes = (...b: number[]) => Uint8Array.from([...b, ...new Array(16).fill(0)]);

test('files are recognised by their first bytes', () => {
  assert.equal(sniffFinal(bytes(0xff, 0xd8, 0xff, 0xe0)), 'image/jpeg');
  assert.equal(sniffFinal(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png');
  assert.equal(sniffFinal(bytes(0x49, 0x49, 0x2a, 0x00)), 'image/tiff');
  assert.equal(sniffFinal(bytes(0x4d, 0x4d, 0x00, 0x2a)), 'image/tiff');
  assert.equal(sniffFinal(Uint8Array.from(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))), 'image/webp');
  assert.equal(sniffFinal(Uint8Array.from(Buffer.from('\0\0\0\x18ftypmp42'))), 'video');
  assert.equal(sniffFinal(bytes(0x1a, 0x45, 0xdf, 0xa3)), 'video');
  assert.equal(sniffFinal(Uint8Array.from(Buffer.from('<html>hello'))), null);
  assert.equal(finalMatches('image/png', bytes(0xff, 0xd8, 0xff)), false);
  assert.equal(finalMatches('video/quicktime', Uint8Array.from(Buffer.from('\0\0\0\x14ftypqt  '))), true);
});

test('sizes: photos up to 200 MB, videos up to 5 GB', () => {
  const ok = (content_type: string, size: number) => finalUploadSchema.safeParse({ filename: 'x', content_type, size }).success;
  assert.equal(ok('image/tiff', 200 * 1024 * 1024), true);
  assert.equal(ok('image/tiff', 200 * 1024 * 1024 + 1), false);
  assert.equal(ok('video/mp4', 5_000_000_000), true);
  assert.equal(ok('video/mp4', 5_000_000_001), false);
  assert.equal(ok('application/zip', 10), false);
});

test('a proof reference in a file name links the final to it', () => {
  assert.equal(matchProofNumber('VTC-2QV4RQ-003.tif', 'VTC-2QV4RQ'), 3);
  assert.equal(matchProofNumber('final vtc-2qv4rq_012 edit.jpg', 'VTC-2QV4RQ'), 12);
  assert.equal(matchProofNumber('VTC-OTHER1-003.tif', 'VTC-2QV4RQ'), null);
  assert.equal(matchProofNumber('IMG_0003.jpg', 'VTC-2QV4RQ'), null);
  assert.equal(matchProofNumber('VTC-2QV4RQ-00345.jpg', 'VTC-2QV4RQ'), null);
});

test('a set is released only when paid', () => {
  const base = { readyUnapproved: 3, paymentStatus: 'paid', selectionState: 'sent', dayCompleted: true };
  assert.equal(deliveryBlocked(base), null);
  assert.equal(deliveryBlocked({ ...base, selectionState: null }), null);
  assert.equal(deliveryBlocked({ ...base, selectionState: 'paid' }), null);
  assert.match(deliveryBlocked({ ...base, readyUnapproved: 0 })!, /no new files/);
  assert.match(deliveryBlocked({ ...base, dayCompleted: false })!, /day/);
  assert.match(deliveryBlocked({ ...base, paymentStatus: 'deposit_paid' })!, /paid in full/);
  assert.equal(deliveryBlocked({ ...base, paymentStatus: 'partially_refunded' }), null);
  assert.match(deliveryBlocked({ ...base, selectionState: 'awaiting_payment' })!, /extra edits/);
  assert.match(deliveryBlocked({ ...base, selectionState: 'price_to_confirm' })!, /price/);
});

test('file names are made safe', () => {
  assert.equal(safeFilename('../../etc/passwd'), 'passwd');
  assert.equal(safeFilename('C:\\photos\\a"b.jpg'), 'a_b.jpg');
  assert.equal(safeFilename(''), 'file');
});
