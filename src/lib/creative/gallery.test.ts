import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cannotOpen, proofReference, proofUploadSchema, selectionDueAt, sniffVideo } from './gallery.ts';

test('proof references follow the booking', () => {
  assert.equal(proofReference('VTC-ABC123', 7), 'VTC-ABC123-007');
  assert.equal(proofReference('VTC-ABC123', 1234), 'VTC-ABC123-1234');
});

test('uploads: preview size, type and dimensions', () => {
  const image = { kind: 'image', filename: 'look-1.jpg', content_type: 'image/jpeg', size: 900_000, width: 2000, height: 1333, thumb_size: 80_000 };
  assert.ok(proofUploadSchema.safeParse(image).success);
  assert.equal(proofUploadSchema.safeParse({ ...image, width: 4000 }).success, false);
  assert.equal(proofUploadSchema.safeParse({ ...image, size: 5_000_000 }).success, false);
  assert.equal(proofUploadSchema.safeParse({ ...image, content_type: 'image/png' }).success, false);
  assert.equal(proofUploadSchema.safeParse({ ...image, thumb_size: undefined }).success, false);
  const parsed = proofUploadSchema.parse({ ...image, filename: '../../etc/passwd' });
  assert.equal(parsed.filename, '.._.._etc_passwd');
  assert.ok(proofUploadSchema.safeParse({ kind: 'video', filename: 'reel.mp4', content_type: 'video/mp4', size: 400_000_000 }).success);
  assert.equal(proofUploadSchema.safeParse({ kind: 'video', filename: 'reel.mp4', content_type: 'video/mp4', size: 600_000_000 }).success, false);
});

test('a gallery opens only for a completed, reserved booking with something to see', () => {
  assert.equal(cannotOpen({ dayCompleted: true, reservationStatus: 'reserved', visibleReady: 3 }), null);
  assert.match(cannotOpen({ dayCompleted: false, reservationStatus: 'reserved', visibleReady: 3 })!, /completed/);
  assert.match(cannotOpen({ dayCompleted: true, reservationStatus: 'reserved', visibleReady: 0 })!, /at least one/);
  assert.match(cannotOpen({ dayCompleted: true, reservationStatus: 'cancelled', visibleReady: 3 })!, /reserved/);
});

test('the selection deadline is 7 days unless staff choose a later one', () => {
  const now = new Date('2027-01-10T12:00:00Z');
  assert.equal(selectionDueAt(now).toISOString(), '2027-01-17T12:00:00.000Z');
  assert.equal(selectionDueAt(now, '2027-01-24T18:00:00Z').toISOString(), '2027-01-24T18:00:00.000Z');
  assert.throws(() => selectionDueAt(now, '2027-01-01T00:00:00Z'), /future/);
});

test('videos are recognised by their first bytes', () => {
  assert.equal(sniffVideo(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])), 'mp4');
  assert.equal(sniffVideo(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0])), 'webm');
  assert.equal(sniffVideo(new TextEncoder().encode('<html><script>')), null);
});
