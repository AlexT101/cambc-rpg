// Sharp close-ups: the Core at a whole number of screen pixels per art pixel, and the Controls page at 16:10.
// node scripts/shots/readme/sharp-shots.mjs -> .shots/readme/f-*.png
import { chromium } from 'playwright-core';
const OUT = '.shots/readme';
const HIDE_HUD = `document.head.insertAdjacentHTML('beforeend', '<style>.abilities,.purse{display:none!important}</style>')`;
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ready = p => p.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });

// The Core: viewport 2600x1600 at 1x; zoom so an art pixel (a 25th of a tile, a tile being height/11 at zoom 1) is k pixels
for (const [k, at] of [[6, '118,19'], [7, '118,19'], [8, '118,19'], [7, '121,17']]) {
  const H = 1600, page = await browser.newPage({ viewport: { width: 2600, height: H }, deviceScaleFactor: 1 });
  await page.goto(`http://localhost:5173/?at=${at}&fog=0`); await ready(page);
  await page.evaluate(HIDE_HUD);
  await page.evaluate(`game.zoom = ${(275 * k) / H}`);
  await page.waitForTimeout(3500);
  const m = await page.evaluate(`(() => { const e = game.level.world.entities.find(e => e.sprite === 'core'); const c = game.camera, s = c.scale.x * 50; return { x: c.position.x + (e.x + 1.5) * s, y: c.position.y + (e.y + 1.5) * s, art: s / 25 }; })()`);
  console.log('core', k, at, 'art px =', m.art.toFixed(3));
  for (const [i, dy] of [[0, 0], [1, 0.6 * 25 * k]]) {
    await page.screenshot({ path: `${OUT}/f-core-k${k}-${at.replace(',', '_')}-${i}.png`, clip: { x: Math.round(m.x - 720), y: Math.round(m.y - 450 + dy), width: 1440, height: 900 } });
  }
  await page.close();
}

// The Controls page, the UI scaled up, the whole 16:10 window
for (const ui of [1.75, 2]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await page.goto(`http://localhost:5173/?at=90,112&fog=0&ui=${ui}`); await ready(page);
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Controls' }).click(); await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/f-controls-ui${ui}.png` });
  console.log('controls', ui);
  await page.close();
}
await browser.close();
