// Pre-bakes each island's ground (the slow part of loading) into public/baked/ground-KEY.webp.
// Needs `npm run dev` running. Usage: node scripts/bake/bake.mjs [--force] [query, e.g. "?seed=7"]
// Only islands with no image yet are written: a GPU paints a bake's colours a little differently from another's, so
// rebaking elsewhere would rewrite unchanged islands under their old names. --force rewrites every island's.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { BAKED, bakeFiles, changedSinceBake, islands, writeRecord } from './bakecheck.mjs';

const force = process.argv.includes('--force');
const query = process.argv.slice(2).find(a => a !== '--force') ?? '';

// Drawing code (or land the key doesn't see) changed at the same BAKE_VERSION draws new images under the old names,
// which the live site keeps serving for a year: bump the version (every island then bakes under a new key) or record
// the change as drawing nothing new.
const world = await islands(), changed = changedSinceBake(world);
if (changed.length) {
  console.log(`changed since the bakes, at the same BAKE_VERSION: ${changed.join(', ')}.`);
  console.log('bump BAKE_VERSION in src/game/ground.ts, or, if nothing it draws changed, run node scripts/bake/bakecheck.mjs --record');
  process.exit(1);
}

/**
 * The WebP without its colour profile. Chrome writes one (sRGB, an ICCP chunk) that a colour-managed browser may
 * convert the image by; the bakes are the canvas's own values, meant to sit beside the sprites' unconverted. The chunk
 * goes, and its flag in the VP8X header with it.
 */
function stripProfile(webp) {
  if (webp.toString('latin1', 0, 4) !== 'RIFF' || webp.toString('latin1', 8, 12) !== 'WEBP') throw new Error('not a WebP');
  const chunks = [];
  for (let o = 12; o < webp.length;) {
    const id = webp.toString('latin1', o, o + 4), size = webp.readUInt32LE(o + 4), end = o + 8 + size + (size & 1);
    if (end > webp.length) throw new Error(`WebP chunk ${id} runs past the file`);
    if (id !== 'ICCP') chunks.push(Buffer.from(webp.subarray(o, end)));
    if (id === 'VP8X') chunks.at(-1)[8] &= ~0x20;
    o = end;
  }
  if (!chunks.some(c => ['VP8L', 'VP8 '].includes(c.toString('latin1', 0, 4)))) throw new Error('WebP without an image');
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.write('WEBP', 8, 'latin1');
  const out = Buffer.concat([head, ...chunks]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

const sep = query.includes('?') ? '&' : '?';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
// ground.ts draws an island it can't paint as plain grass, so the game plays; that is no bake. It says so in these words.
if (!fs.readFileSync(new URL('../../src/game/ground.ts', import.meta.url), 'utf8').includes('so it is plain ground')) throw new Error('ground.ts no longer warns "so it is plain ground": update bake.mjs to match');
const plain = [];
page.on('console', m => { if (m.text().includes('plain ground')) plain.push(m.text()); });
// Without --force, the islands already baked load as the game loads them, and only the rest are painted.
await page.goto(`http://localhost:${process.env.PORT ?? 5173}/${query}${force ? `${sep}rebake` : ''}`);
await page.waitForFunction(() => window.game?.exportGround, null, { timeout: 120000 });
if (plain.length) {
  for (const p of plain) console.log(p);
  await browser.close();
  process.exit(1);
}
const grounds = await page.evaluate(() => window.game.exportGround());
await browser.close();

fs.mkdirSync(BAKED, { recursive: true });
const had = new Set(bakeFiles());
for (const { key, url } of grounds) {
  const name = `ground-${key}.webp`, file = path.join(BAKED, name);
  if (had.has(name) && !force) continue;
  fs.writeFileSync(file, stripProfile(Buffer.from(url.split(',')[1], 'base64')));
  console.log(`public/baked/${name} (${(fs.statSync(file).size / 1e6).toFixed(2)} MB)`);
}
// Another world (`?seed=`, `?theme=`, `?res=`) has keys of its own, so only the default's tell what is stale.
const keys = new Set(grounds.map(g => `ground-${g.key}.webp`));
if (!query) for (const f of had) if (!keys.has(f)) console.log(`stale: public/baked/${f} (no island's here: delete it, and any name of it in src/)`);
// The record is the default world's, which another world's bake would overwrite with its own cuts.
if (!query) writeRecord(world);
