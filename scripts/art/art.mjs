// Renders the art we paint in code and audits it against the pixel-art rules (scripts/art/audit.ts), with the
// dev server running: node scripts/art/art.mjs [OUT] [NAME:PIECE,X,Y,W,H,ZOOM ...] (PIECE as written, e.g. room or
// room-orphans)
// Writes OUT/PIECE.png at one texel a pixel (small pieces zoomed 8x too), PIECE-orphans.png marking its orphans,
// and any crops asked for, and prints each piece's checks. PORT=N for another dev port.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const [out = 'art', ...crops] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${process.env.PORT ?? 5173}/?fx=none`);
await page.waitForFunction(() => window.game?.atlases, null, { timeout: 90000 });
const pieces = await page.evaluate(async crops => {
  const { auditArt } = await import('/scripts/art/audit.ts');
  const found = auditArt(window.game.atlases), files = {}, images = {};
  const png = (img, x = 0, y = 0, w = img.width, h = img.height, z = 1) => {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(img, 0, 0);
    const o = document.createElement('canvas');
    o.width = w * z; o.height = h * z;
    const g = o.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(c, x, y, w, h, 0, 0, w * z, h * z);
    return o.toDataURL();
  };
  for (const p of found) {
    const name = p.name.replace(/ /g, '-');
    images[name] = p.image;
    files[`${name}.png`] = png(p.image);
    if (p.image.width < 200) files[`${name}@8.png`] = png(p.image, 0, 0, p.image.width, p.image.height, 8);
    if (p.spots?.length) {
      // The orphans in magenta over the piece dimmed, to find them.
      const marked = new ImageData(new Uint8ClampedArray(p.image.data.map((v, i) => (i % 4 === 3 ? v : v * 0.45))), p.image.width, p.image.height);
      for (const [x, y] of p.spots) marked.data.set([255, 0, 255, 255], (y * p.image.width + x) * 4);
      files[`${name}-orphans.png`] = png(marked);
      images[`${name}-orphans`] = marked;
    }
  }
  for (const spec of crops) {
    const [name, rest] = spec.split(':'), [piece, ...n] = rest.split(',');
    if (images[piece]) files[`crop-${name}.png`] = png(images[piece], ...n.map(Number));
  }
  return { checks: found.map(p => ({ name: p.name, ...p.checks })), files };
}, crops);
for (const [name, url] of Object.entries(pieces.files)) fs.writeFileSync(path.join(out, name), Buffer.from(url.split(',')[1], 'base64'));
console.table(pieces.checks);
await browser.close();
