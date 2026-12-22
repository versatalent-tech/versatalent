import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { MAX_BACK_PHOTOS, buildCompCard, photoBoxes, photoFormat, printable } from './comp-card.ts';

const area = { x: 0, y: 0, width: 200, height: 100 };

test('photos are recognised as JPEG or PNG by their first bytes, nothing else', () => {
  assert.equal(photoFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0])), 'jpg');
  assert.equal(photoFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'png');
  assert.equal(photoFormat(new TextEncoder().encode('RIFF....WEBPVP8 ')), null);
  assert.equal(photoFormat(new TextEncoder().encode('<svg xmlns=')), null);
  assert.equal(photoFormat(new Uint8Array()), null);
});

test('the back fits one photo whole, two or three side by side, four in a grid', () => {
  assert.deepEqual(photoBoxes(0, area), []);
  assert.deepEqual(photoBoxes(1, area), [{ x: 0, y: 0, width: 200, height: 100 }]);
  const two = photoBoxes(2, area, 10);
  assert.deepEqual(two.map((b) => [b.x, b.width, b.height]), [[0, 95, 100], [105, 95, 100]]);
  const four = photoBoxes(4, area, 10);
  assert.equal(four.length, 4);
  // Top row first (PDF y counts up from the bottom)
  assert.deepEqual(four.map((b) => [b.x, b.y]), [[0, 55], [105, 55], [0, 0], [105, 0]]);
  for (const b of four) assert.deepEqual([b.width, b.height], [95, 45]);
  assert.equal(photoBoxes(9, area).length, MAX_BACK_PHOTOS);
});

test('text is kept to characters the card can print', () => {
  assert.equal(printable('Ana’s “look” – São Tomé'), 'Ana\'s "look" - São Tomé');
  assert.equal(printable('Zoë 🎉'), 'Zoë ');
});

test('a card builds as a two-page A5 PDF', async () => {
  const photo = readFileSync(new URL('../../../public/apple-touch-icon.png', import.meta.url));
  const bytes = await buildCompCard({
    name: 'António Test',
    subtitle: 'Model · Leeds, UK',
    measurements: { Height: '180 cm', Waist: '70 cm' },
    cover: photo,
    photos: [photo, photo, photo],
    contact: { email: 'team@example.com', website: 'example.com', instagram: '@example' },
  });
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 2);
  const { width, height } = pdf.getPage(0).getSize();
  assert.equal(Math.round(width), 420);
  assert.equal(Math.round(height), 595);
  assert.equal(pdf.getTitle(), 'António Test - comp card');
});

test('a photo that is not JPEG or PNG is refused', async () => {
  await assert.rejects(
    buildCompCard({
      name: 'X', subtitle: null, measurements: {},
      cover: new TextEncoder().encode('<svg/>'), photos: [],
      contact: { email: '', website: '', instagram: '' },
    }),
    /JPEG or PNG/
  );
});
