// node scripts/shots/pixdiff.mjs DIR_A DIR_B [OUT_DIR]: compares same-named PNGs (8-bit RGB/RGBA screenshots); prints the
// differing pixel count, max channel delta and bounding box; with OUT_DIR, writes the difference x16 for each pair that differs.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function decode(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; if (data[8] !== 8 || data[12]) throw new Error('unsupported png'); }
    if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : (() => { throw new Error('colour type ' + ct); })();
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[i] = v & 255;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] = k < bpp ? line[x * bpp + k] : 255;
    prev = line;
  }
  return { w, h, data: out };
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function encode(w, h, rgb) {
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const [A, B, OUT] = process.argv.slice(2);
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const la = fs.readdirSync(A).filter(n => n.endsWith('.png')), lb = new Set(fs.readdirSync(B).filter(n => n.endsWith('.png')));
let bad = 0, total = 0;
for (const n of la.sort()) {
  if (!lb.has(n)) continue;
  total++;
  const a = decode(fs.readFileSync(path.join(A, n))), b = decode(fs.readFileSync(path.join(B, n)));
  if (a.w !== b.w || a.h !== b.h) { console.log(`${n}: size differs`); bad++; continue; }
  let count = 0, max = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  const diff = OUT ? Buffer.alloc(a.w * a.h * 3) : null;
  for (let i = 0, px = 0; px < a.w * a.h; px++, i += 4) {
    let m = 0;
    for (let k = 0; k < 3; k++) { const d = Math.abs(a.data[i + k] - b.data[i + k]); if (d > m) m = d; if (diff) diff[px * 3 + k] = Math.min(255, d * 16); }
    if (!m) continue;
    count++; if (m > max) max = m;
    const x = px % a.w, y = (px / a.w) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (!count) { console.log(`${n}: identical`); continue; }
  bad++;
  console.log(`${n}: ${count} px differ, max channel delta ${max}, bbox ${x0},${y0}-${x1},${y1}`);
  if (diff) fs.writeFileSync(path.join(OUT, n), encode(a.w, a.h, diff));
}
console.log(`${bad} of ${total} differ`);
