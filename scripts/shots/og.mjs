// The link preview: node scripts/shots/og.mjs [OUT] (default public/og.png; PORT=N for another dev port), with dev running.
// Shoots the coliseum's island at 1200x630 with the HUD hidden, then lays the title card's name, POSTMORTEM and rule
// over it, centred, under a veil of the void's color, in installed Chrome with the game's own Silkscreen.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const out = process.argv[2] ?? `${root}public/og.png`;
const W = 1200, H = 630;
/** The scene: the coliseum's door, fog off (a dev feature, so the dev server), zoomed out to its ring of chasm. */
const SCENE = '?at=118,68&fog=0', ZOOM = 0.55;
/** The void's color laid over the shot, with a softer extra darkening behind the title. */
const DIM = 0.6, PATCH = 0.35;
/** The title card's sizes (fx.css, laid out for a 900 px window) scaled up to read as a thumbnail: 88 px -> 128 px. */
const S = 16 / 11;
/** The gold lifted over the title card's (a brightness() ahead of the drop shadows, so the shadows keep their colors). */
const BRIGHT = 1.2;

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('[pageerror]', e.message));

await page.goto(`http://localhost:${process.env.PORT ?? 5173}/${SCENE}`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
await page.waitForTimeout(1200);
await page.evaluate(z => { window.game.zoom = z; }, ZOOM);
await page.waitForTimeout(1500);
// Everything over the canvas goes: the ability bar, the purse, the portrait, the markers.
await page.addStyleTag({ content: '#root > *:not(:has(canvas)):not(canvas), .abilities, .purse, .portrait { visibility: hidden !important; }' });
await page.waitForTimeout(2000);
const shot = (await page.screenshot()).toString('base64');

const font = readFileSync(`${root}node_modules/@fontsource/silkscreen/files/silkscreen-latin-400-normal.woff2`).toString('base64');
const px = n => `${Math.round(n * S)}px`;
const lit = `brightness(${BRIGHT})`;
await page.setContent(`<style>
@font-face { font-family: Silkscreen; src: url(data:font/woff2;base64,${font}) format('woff2'); }
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #0d0e12; }
.bg { position: absolute; inset: 0; background: url(data:image/png;base64,${shot}) center / cover; image-rendering: pixelated; }
.veil { position: absolute; inset: 0; background:
  radial-gradient(ellipse 60% 55% at 50% 50%, rgba(13,14,18,${PATCH}), rgba(13,14,18,0) 100%), rgba(13,14,18,${DIM}); }
.card { position: absolute; inset: 0; display: grid; place-items: center; }
.body { display: flex; flex-direction: column; align-items: center; gap: ${px(14)}; }
.name { margin: 0; font: 400 ${px(88)}/1 Silkscreen; letter-spacing: 0.04em; -webkit-font-smoothing: none; text-transform: uppercase;
  background: linear-gradient(180deg, #fff1c4 0 28%, #e8c77e 28% 52%, #c9a86a 52% 74%, #8d6d3a 74%);
  -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: ${lit} drop-shadow(0 ${px(6)} 0 #3a2c14) drop-shadow(0 ${px(4)} 0 #0b0c10); }
/* The padding offsets the last letter's trailing space so it centres. */
.tag { margin-top: -2px; padding-left: 0.42em; font: ${px(32)}/1 Silkscreen; letter-spacing: 0.42em; -webkit-font-smoothing: none; text-transform: uppercase;
  color: #c9a86a; filter: ${lit} drop-shadow(0 ${px(3)} 0 #3a2c14) drop-shadow(0 ${px(2)} 0 #0b0c10); }
.rule { display: flex; align-items: center; gap: ${px(8)}; margin: ${px(8)} 0; filter: ${lit}; }
.rule i { width: ${px(132)}; height: ${px(2)}; background: #7d6741; box-shadow: 0 2px 0 #0b0c10; }
.rule b { width: ${px(10)}; height: ${px(10)}; background: #c9a86a; transform: rotate(45deg); box-shadow: 0 0 0 ${px(2)} #1a1710, 0 0 0 ${px(4)} #7d6741; }
</style>
<div class="bg"></div><div class="veil"></div>
<div class="card"><div class="body"><h1 class="name">Pantheon</h1><div class="tag">Postmortem</div><div class="rule"><i></i><b></b><i></i></div></div></div>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: out });
await browser.close();
console.log('wrote', out);
