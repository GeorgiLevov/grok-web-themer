/**
 * Uncompressed RGB PNG. A flat color stays large on disk, so a data URL
 * can cross Firefox's ~2 MiB var() limit and still decode to one color.
 */

export function buildSolidPng(width, height, r, g, b) {
  function crc32(bytes) {
    let c = ~0;
    for (let i = 0; i < bytes.length; i += 1) {
      c ^= bytes[i];
      for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  }
  function adler32(bytes) {
    let a = 1;
    let b = 0;
    for (let i = 0; i < bytes.length; i += 1) {
      a = (a + bytes[i]) % 65521;
      b = (b + a) % 65521;
    }
    return ((b << 16) | a) >>> 0;
  }
  function chunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out[4] = type.charCodeAt(0);
    out[5] = type.charCodeAt(1);
    out[6] = type.charCodeAt(2);
    out[7] = type.charCodeAt(3);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  }
  function concat(parts) {
    const len = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(len);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }
  const rowLen = 1 + width * 3;
  const row = new Uint8Array(rowLen);
  for (let x = 0; x < width; x += 1) {
    row[1 + x * 3] = r;
    row[2 + x * 3] = g;
    row[3 + x * 3] = b;
  }
  const raw = new Uint8Array(height * rowLen);
  for (let y = 0; y < height; y += 1) raw.set(row, y * rowLen);

  const blocks = [];
  const stored = 65535;
  for (let off = 0; off < raw.length; off += stored) {
    const slice = raw.subarray(off, Math.min(raw.length, off + stored));
    const last = off + stored >= raw.length;
    const block = new Uint8Array(5 + slice.length);
    block[0] = last ? 1 : 0;
    block[1] = slice.length & 255;
    block[2] = (slice.length >> 8) & 255;
    const nlen = slice.length ^ 0xffff;
    block[3] = nlen & 255;
    block[4] = (nlen >> 8) & 255;
    block.set(slice, 5);
    blocks.push(block);
  }
  const deflate = concat(blocks);
  const checksum = adler32(raw);
  const zlib = new Uint8Array(2 + deflate.length + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  zlib.set(deflate, 2);
  new DataView(zlib.buffer).setUint32(2 + deflate.length, checksum);

  const ihdr = new Uint8Array(13);
  const ih = new DataView(ihdr.buffer);
  ih.setUint32(0, width);
  ih.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const sig = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return concat([sig, chunk("IHDR", ihdr), chunk("IDAT", zlib), chunk("IEND", new Uint8Array())]);
}

export function urlCharCount(byteLength) {
  const b64 = 4 * Math.ceil(byteLength / 3);
  return `url("data:image/png;base64,${"x".repeat(b64)})`.length;
}
