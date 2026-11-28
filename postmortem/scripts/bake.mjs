// Pre-bakes each island's ground (the slow part of loading) into public/baked/ground-KEY.webp.
// Needs `npm run dev` running. Usage: node scripts/bake.mjs [query, e.g. "?seed=7"]
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const query = process.argv[2] ?? '';
const sep = query.includes('?') ? '&' : '?';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${process.env.PORT ?? 5173}/${query}${sep}rebake`);
await page.waitForFunction(() => window.game?.exportGround, null, { timeout: 120000 });
const grounds = await page.evaluate(() => window.game.exportGround());
fs.mkdirSync('public/baked', { recursive: true });
for (const { key, url } of grounds) {
  const file = `public/baked/ground-${key}.webp`;
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
  console.log(`${file} (${(fs.statSync(file).size / 1e6).toFixed(2)} MB)`);
}
await browser.close();
