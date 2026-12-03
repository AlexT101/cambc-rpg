// Close-ups for the README: the koi pond from above, the Core, the Controls page and the champion menu.
// node scripts/shots/readme/close-shots.mjs [filter...]  -> .shots/readme/e-*.png
import { chromium } from 'playwright-core';

const OUT = '.shots/readme';
const filter = process.argv.slice(2);
const HIDE_HUD = `document.head.insertAdjacentHTML('beforeend', '<style>.abilities,.purse{display:none!important}</style>')`;
// where an entity's middle is on screen, in CSS pixels
const MID = s => `(() => { const e = game.level.world.entities.find(e => e.sprite === '${s}'); const c = game.camera, k = c.scale.x; return { x: c.position.x + (e.x + e.w / 2) * 50 * k, y: c.position.y + (e.y + e.h / 2) * 50 * k }; })()`;

const scenes = [
  // the pond below the player, who stands on its north shore; HUD on and off, several zooms
  ...[0, 1, 2, 3].flatMap(z => [true, false].map(hud => ({
    name: `e-pond-z${z}${hud ? '' : '-nohud'}`, query: '?at=30,56&fog=0', dpr: 1,
    run: async (page, shot) => {
      if (!hud) await page.evaluate(HIDE_HUD);
      for (let i = 0; i < z; i++) await page.keyboard.press('+');
      await page.waitForTimeout(4500);
      for (let i = 0; i < 4; i++) { await shot(); await page.waitForTimeout(1200); }
    },
  }))),
  // the Core, as close as the game zooms, at twice the density, cropped around it
  ...[['e-core', '?at=118,18&fog=0'], ['e-core-side', '?at=116,18&fog=0']].map(([name, query]) => ({
    name, query, dpr: 2,
    run: async (page, shot) => {
      await page.evaluate(HIDE_HUD);
      for (let i = 0; i < 4; i++) await page.keyboard.press('+');
      await page.waitForTimeout(2500);
      const m = await page.evaluate(MID('core'));
      for (const [w, h] of [[720, 450], [576, 360], [960, 600]]) {
        const x = Math.max(0, Math.min(1440 - w, m.x - w / 2)), y = Math.max(0, Math.min(900 - h, m.y - h / 2 + h * 0.08));
        await shot({ clip: { x, y, width: w, height: h } });
      }
      await shot();
    },
  })),
  // The pond from above: the player on its north shore, the camera zoomed out at twice the density, cropped to the pond
  ...[[14, 0], [13, 0], [15, 0]].map(([tiles, hud], i) => ({
    name: `e-pondtop-${i}`, query: '?at=28,56&fog=0', dpr: 2,
    run: async (page, shot) => {
      if (!hud) await page.evaluate(HIDE_HUD);
      for (let k = 0; k < 3; k++) await page.keyboard.press('-');
      await page.waitForTimeout(7000);
      for (let k = 0; k < 4; k++) {
        const r = await page.evaluate(`(() => { const c = game.camera, s = c.scale.x * 50; return { x: c.position.x + 29.5 * s, y: c.position.y + 58.2 * s, t: s }; })()`);
        const w = tiles * r.t, h = w * 0.625;
        await shot({ clip: { x: Math.max(0, r.x - w / 2), y: Math.max(0, r.y - h / 2), width: Math.min(1440, w), height: Math.min(900, h) } });
        await page.waitForTimeout(1300);
      }
    },
  })),
  // The Core alone, as large as it goes: the player off to the east, cropped round the building
  ...[[640, -0.07], [620, -0.09], [680, -0.06]].map(([w, dy], i) => ({
    name: `e-coreonly-${i}`, query: '?at=122,16&fog=0', dpr: 2,
    run: async (page, shot) => {
      await page.evaluate(HIDE_HUD);
      for (let k = 0; k < 4; k++) await page.keyboard.press('+');
      await page.waitForTimeout(2500);
      const m = await page.evaluate(MID('core')), h = w * 0.625;
      await shot({ clip: { x: m.x - w / 2, y: m.y - h / 2 + dy * h, width: w, height: h } });
    },
  })),
  // The Core with room round it: alone, and with Prism at its door for scale
  ...[['e-corewide-alone', '?at=123,16&fog=0', [880, 980]], ['e-corewide-door', '?at=118,19&fog=0', [880, 980, 1100]]].map(([name, query, widths]) => ({
    name, query, dpr: 2,
    run: async (page, shot) => {
      await page.evaluate(HIDE_HUD);
      for (let k = 0; k < 4; k++) await page.keyboard.press('+');
      await page.waitForTimeout(2500);
      const m = await page.evaluate(MID('core'));
      for (const w of widths) { const h = w * 0.625; await shot({ clip: { x: Math.max(0, Math.min(1440 - w, m.x - w / 2)), y: Math.max(0, Math.min(900 - h, m.y - h / 2 + 0.05 * h)), width: w, height: h } }); }
    },
  })),
  // Escape's Controls page, with the UI scaled up
  ...[1, 1.5, 2].map(ui => ({
    name: `e-controls-ui${ui}`, query: `?at=90,112&fog=0&ui=${ui}`, dpr: 1,
    run: async (page, shot) => {
      await page.keyboard.press('Escape'); await page.waitForTimeout(700);
      await page.getByRole('button', { name: 'Controls' }).click(); await page.waitForTimeout(900);
      await shot();
      const box = await page.locator('.pause-panel').boundingBox();
      if (box) { const pad = 40 * ui; await shot({ clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: Math.min(1440, box.width + 2 * pad), height: Math.min(900, box.height + 2 * pad) } }); }
    },
  })),
  // the champion menu, UI scaled up
  ...[1.25, 1.5].map(ui => ({
    name: `e-champions-ui${ui}`, query: `?at=90,112&fog=0&ui=${ui}`, dpr: 1,
    run: async (page, shot) => { await page.keyboard.press('c'); await page.waitForTimeout(900); await shot(); },
  })),
];

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const sc of scenes) {
  if (filter.length && !filter.some(f => sc.name.startsWith(f))) continue;
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: sc.dpr });
  page.on('pageerror', e => console.log(`[${sc.name}] pageerror`, e.message));
  let n = 0;
  const shot = (opts = {}) => page.screenshot({ path: `${OUT}/${sc.name}-${String(n++).padStart(2, '0')}.png`, ...opts });
  try {
    await page.goto(`http://localhost:5173/${sc.query}`);
    await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
    await page.waitForTimeout(1800);
    await sc.run(page, shot);
    console.log(sc.name, n);
  } catch (e) { console.log(`[${sc.name}] failed:`, e.message.split('\n')[0]); }
  await page.close();
}
await browser.close();
