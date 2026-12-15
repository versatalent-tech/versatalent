/**
 * A small streaming ZIP writer for "Download all" (step 5c). Files are stored
 * without compression (photos and videos are compressed already), streamed
 * with data descriptors so nothing is held twice, and written as ZIP64 when
 * an entry or offset passes 4 GB. Runs in the browser and in Node.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

const MAX32 = 0xffffffff;

class Bytes {
  private parts: number[] = [];
  u16(v: number) {
    this.parts.push(v & 0xff, (v >>> 8) & 0xff);
    return this;
  }
  u32(v: number) {
    this.parts.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    return this;
  }
  u64(v: number) {
    return this.u32(v % 0x100000000).u32(Math.floor(v / 0x100000000));
  }
  raw(b: Uint8Array) {
    for (const x of b) this.parts.push(x);
    return this;
  }
  done() {
    return Uint8Array.from(this.parts);
  }
}

/** DOS date and time for a JavaScript date */
function dos(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export interface ZipEntry {
  name: string;
  /** The file's bytes, as chunks */
  data: AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
  modified?: Date;
}

interface Written {
  name: Uint8Array;
  crc: number;
  size: number;
  offset: number;
  when: { time: number; date: number };
}

/** Yields the archive's bytes, entry by entry */
export async function* zipStream(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): AsyncGenerator<Uint8Array> {
  const enc = new TextEncoder();
  const written: Written[] = [];
  let offset = 0;
  for await (const e of entries) {
    const name = enc.encode(e.name);
    const when = dos(e.modified ?? new Date());
    const zip64 = offset >= MAX32;
    // Sizes and CRC follow the data (flag 8); names are UTF-8 (flag 0x800)
    const local = new Bytes()
      .u32(0x04034b50)
      .u16(45)
      .u16(0x0808)
      .u16(0)
      .u16(when.time)
      .u16(when.date)
      .u32(0)
      .u32(zip64 ? MAX32 : 0)
      .u32(zip64 ? MAX32 : 0)
      .u16(name.length)
      .u16(zip64 ? 20 : 0)
      .raw(name);
    if (zip64) local.u16(0x0001).u16(16).u64(0).u64(0);
    const header = local.done();
    yield header;
    let crc = 0;
    let size = 0;
    for await (const chunk of e.data) {
      crc = crc32(chunk, crc);
      size += chunk.length;
      yield chunk;
    }
    const big = zip64 || size >= MAX32;
    const desc = new Bytes().u32(0x08074b50).u32(crc);
    if (big) desc.u64(size).u64(size);
    else desc.u32(size).u32(size);
    const d = desc.done();
    yield d;
    written.push({ name, crc, size, offset, when });
    offset += header.length + size + d.length;
  }

  const cdStart = offset;
  let cdSize = 0;
  for (const w of written) {
    const needSize = w.size >= MAX32;
    const needOffset = w.offset >= MAX32;
    const extra = new Bytes();
    if (needSize) extra.u64(w.size).u64(w.size);
    if (needOffset) extra.u64(w.offset);
    const extraBody = extra.done();
    const ext = extraBody.length ? new Bytes().u16(0x0001).u16(extraBody.length).raw(extraBody).done() : new Uint8Array(0);
    const cd = new Bytes()
      .u32(0x02014b50)
      .u16(45)
      .u16(45)
      .u16(0x0808)
      .u16(0)
      .u16(w.when.time)
      .u16(w.when.date)
      .u32(w.crc)
      .u32(needSize ? MAX32 : w.size)
      .u32(needSize ? MAX32 : w.size)
      .u16(w.name.length)
      .u16(ext.length)
      .u16(0)
      .u16(0)
      .u16(0)
      .u32(0)
      .u32(needOffset ? MAX32 : w.offset)
      .raw(w.name)
      .raw(ext)
      .done();
    cdSize += cd.length;
    yield cd;
  }

  const zip64End = written.length >= 0xffff || cdStart >= MAX32 || cdSize >= MAX32;
  if (zip64End) {
    const eocd64At = cdStart + cdSize;
    yield new Bytes()
      .u32(0x06064b50)
      .u64(44)
      .u16(45)
      .u16(45)
      .u32(0)
      .u32(0)
      .u64(written.length)
      .u64(written.length)
      .u64(cdSize)
      .u64(cdStart)
      .done();
    yield new Bytes().u32(0x07064b50).u32(0).u64(eocd64At).u32(1).done();
  }
  yield new Bytes()
    .u32(0x06054b50)
    .u16(0)
    .u16(0)
    .u16(zip64End ? 0xffff : written.length)
    .u16(zip64End ? 0xffff : written.length)
    .u32(zip64End ? MAX32 : cdSize)
    .u32(zip64End ? MAX32 : cdStart)
    .u16(0)
    .done();
}

/** Two files can't share a name in one archive: "a.jpg", "a (2).jpg" */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const key = n.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 1) return n;
    const dot = n.lastIndexOf('.');
    return dot > 0 ? `${n.slice(0, dot)} (${count})${n.slice(dot)}` : `${n} (${count})`;
  });
}
