import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, uniqueNames, zipStream, type ZipEntry } from './zip-writer.ts';

async function build(entries: ZipEntry[]): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  for await (const p of zipStream(entries)) parts.push(p);
  return Buffer.concat(parts);
}

/** Reads the archive back through its central directory, as unzip tools do */
function read(zip: Buffer): { name: string; data: Buffer; crc: number }[] {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0, 'end record');
  let count = zip.readUInt16LE(end + 10);
  let cd = zip.readUInt32LE(end + 16);
  if (count === 0xffff) {
    const loc = end - 20;
    assert.equal(zip.readUInt32LE(loc), 0x07064b50, 'ZIP64 locator');
    const e64 = Number(zip.readBigUInt64LE(loc + 8));
    assert.equal(zip.readUInt32LE(e64), 0x06064b50, 'ZIP64 end record');
    count = Number(zip.readBigUInt64LE(e64 + 32));
    cd = Number(zip.readBigUInt64LE(e64 + 48));
  }
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(zip.readUInt32LE(cd), 0x02014b50, 'central header');
    const crc = zip.readUInt32LE(cd + 16);
    const size = zip.readUInt32LE(cd + 24);
    const nameLen = zip.readUInt16LE(cd + 28);
    const extraLen = zip.readUInt16LE(cd + 30);
    const commentLen = zip.readUInt16LE(cd + 32);
    const at = zip.readUInt32LE(cd + 42);
    const name = zip.subarray(cd + 46, cd + 46 + nameLen).toString('utf8');
    assert.equal(zip.readUInt32LE(at), 0x04034b50, 'local header');
    const start = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
    const data = zip.subarray(start, start + size);
    assert.equal(zip.readUInt32LE(start + size), 0x08074b50, 'data descriptor');
    assert.equal(zip.readUInt32LE(start + size + 4), crc, 'descriptor CRC');
    out.push({ name, data, crc });
    cd += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  // In pieces, the same
  const a = crc32(new TextEncoder().encode('12345'));
  assert.equal(crc32(new TextEncoder().encode('6789'), a), 0xcbf43926);
});

test('files go in and come out unchanged, streamed in chunks', async () => {
  const photo = Buffer.alloc(100_000, 7);
  photo.write('JPEG-ish', 0);
  async function* chunks() {
    for (let i = 0; i < photo.length; i += 16_384) yield photo.subarray(i, i + 16_384);
  }
  const zip = await build([
    { name: 'VTC-ABC123-001.jpg', data: chunks() },
    { name: 'Café reel.mp4', data: [Buffer.from('hello'), Buffer.from(' world')] },
    { name: 'empty.txt', data: [] },
  ]);
  const files = read(zip);
  assert.deepEqual(files.map((f) => f.name), ['VTC-ABC123-001.jpg', 'Café reel.mp4', 'empty.txt']);
  assert.ok(files[0].data.equals(photo));
  assert.equal(files[0].crc, crc32(photo));
  assert.equal(files[1].data.toString(), 'hello world');
  assert.equal(files[2].data.length, 0);
});

test('more than 65,534 entries use the ZIP64 end records', async () => {
  const entries = Array.from({ length: 65_600 }, (_, i) => ({ name: `f${i}.txt`, data: [Buffer.from(String(i))] }));
  const files = read(await build(entries));
  assert.equal(files.length, 65_600);
  assert.equal(files[65_599].data.toString(), '65599');
});

test('names are made unique', () => {
  assert.deepEqual(uniqueNames(['a.jpg', 'A.jpg', 'a.jpg', 'b']), ['a.jpg', 'A (2).jpg', 'a (3).jpg', 'b']);
});
