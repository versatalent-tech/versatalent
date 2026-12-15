import { test } from 'node:test';
import assert from 'node:assert/strict';
import { briefChanges, briefContent, briefFromBooking, briefOpen, briefReady, emptyBrief, sniffBriefFile } from './brief.ts';

test('a brief is open before its deadline, or while unlocked', () => {
  const dueAt = '2031-10-25T08:00:00.000Z'; // 09:00 BST
  assert.equal(briefOpen({ dueAt, unlockedUntil: null, now: new Date('2031-10-25T07:59:59Z') }), true);
  assert.equal(briefOpen({ dueAt, unlockedUntil: null, now: new Date('2031-10-25T08:00:00Z') }), false);
  assert.equal(briefOpen({ dueAt, unlockedUntil: '2031-10-27T12:00:00Z', now: new Date('2031-10-26T12:00:00Z') }), true);
  assert.equal(briefOpen({ dueAt, unlockedUntil: '2031-10-26T12:00:00Z', now: new Date('2031-10-27T12:00:00Z') }), false);
});

test('a brief starts from the answers given at booking', () => {
  const b = briefFromBooking({ objectives: 'Spring launch', aesthetic: 'Bright', usage: 'Website', formats: '4:5', references: 'https://x', brand: 'Acme' });
  assert.equal(b.objectives, 'Spring launch');
  assert.equal(b.style, 'Bright');
  assert.equal(b.usage, 'Website\nFormats: 4:5');
  assert.equal(b.links, 'https://x');
  assert.equal(b.shot_list, '');
});

test('ready needs objectives and a shot list; changes are listed by field', () => {
  const a = { ...emptyBrief(), objectives: 'x', shot_list: 'y' };
  assert.equal(briefReady(a), true);
  assert.equal(briefReady({ ...a, shot_list: '  ' }), false);
  assert.deepEqual(briefChanges(a, { ...a, style: 'new', objectives: 'x ' }), ['style']);
  assert.deepEqual(briefChanges(null, a), []);
  assert.deepEqual(briefContent({ objectives: 'o', bogus: 1, style: 5 }), { ...emptyBrief(), objectives: 'o' });
});

test('uploads are judged by their content, not their name', () => {
  assert.equal(sniffBriefFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffBriefFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
  assert.equal(sniffBriefFile(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), 'image/webp');
  assert.equal(sniffBriefFile(new TextEncoder().encode('%PDF-1.7')), 'application/pdf');
  assert.equal(sniffBriefFile(new TextEncoder().encode('<svg onload=alert(1)>')), null);
  assert.equal(sniffBriefFile(new TextEncoder().encode('<html>')), null);
});
