// Deterministic screenshots for pixel-diffing an optimisation: node scripts/shots/detshot.mjs OUTDIR SCENE... (PORT=N, VIEW=WxH,
// DPR=2 for a high-density screen, CHROME_ARGS="--disable-webgl2" for the WebGL1 fallback or other Chrome flags)
// A scene is "name|query|steps", or "@FILE" for a list of them, one a line. Steps (';'-separated): KEYS:MS holds keys
// (d:600, w+d:400) for MS of game time; run:MS waits; eval:JS runs JS (printing a result); click:X,Y, rclick:X,Y and
// hover:X,Y act at viewport pixels (no time passes); shot[:label] screenshots.
// A last shot ('end') is always taken. Math.random is seeded, timers and Date run on Playwright's fake clock, and
// Pixi's ticker is stepped by hand at exactly 1/60 s, so two runs of one build match pixel for pixel. Compare two
// builds' shots with scripts/shots/pixdiff.mjs; scripts/perf/perf-scenes.txt covers the islands, a fight and every room.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const [out, ...args] = process.argv.slice(2), port = process.env.PORT ?? 5173;
// Scene lists: an argument "@FILE" reads scenes from FILE, one per line ('#' comments).
const expand = list => list.flatMap(a => a.startsWith('@') ? fs.readFileSync(a.slice(1), 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')) : [a]);
const scenes = expand(args);
fs.mkdirSync(out, { recursive: true });
const view = process.env.VIEW ? process.env.VIEW.split('x').map(Number) : [1440, 900];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', ...(process.env.CHROME_ARGS?.split(' ').filter(Boolean) ?? [])] });
for (const spec of scenes) {
  const [name, query, stepsStr = ''] = spec.split('|');
  const ctx = await browser.newContext({ viewport: { width: view[0], height: view[1] }, deviceScaleFactor: +(process.env.DPR ?? 1) });
  await ctx.addInitScript(() => {
    let s = 0x9e3779b9;
    Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    // CSS transitions and animations run on real time: the DOM's jump straight to their ends.
    addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
      document.head.append(st);
    });
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(`[${name} pageerror]`, e.message));
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto(`http://localhost:${port}/${query}`);
  // Load with fake time stopped, so it ends at the same game time each run; advance a frame only when stalled.
  let advanced = 0;
  for (let i = 0, still = 0; ; i++) {
    if (await page.evaluate(() => !!window.game && !document.querySelector('.loading'))) break;
    if (i > 4000) throw new Error(`${name}: not loaded`);
    await page.waitForTimeout(25);
    if (++still > 200) { await page.clock.runFor(1000 / 60); advanced++; still = 0; }
  }
  if (advanced) console.log(`${name}: load needed ${advanced} fake frames (time may vary)`);
  // Frames by hand: Pixi's ticker stopped and stepped at exactly 1/60 s, the fake clock (timers, Date) kept in step.
  await page.evaluate(() => { const t = window.game.app.ticker; t.stop(); window.__T = Math.round(t.lastTime); t.lastTime = window.__T; });
  const frames = async ms => {
    for (let t = 0; t < ms; t += 1000 / 60) {
      await page.clock.runFor(1000 / 60);
      await page.evaluate(() => { window.__T += 1000 / 60; window.game.app.ticker.update(window.__T); });
    }
  };
  await frames(2000);
  let n = 0;
  const shot = async label => { await page.screenshot({ path: `${out}/${name}-${label ?? n}.png` }); n++; };
  for (const st of stepsStr.split(';').filter(Boolean)) {
    if (st.startsWith('eval:')) { const r = await page.evaluate(st.slice(5)); if (r !== undefined) console.log(`${name}:`, r); continue; }
    if (st.startsWith('run:')) { await frames(+st.slice(4)); continue; }
    if (st.startsWith('shot')) { await shot(st.split(':')[1]); continue; }
    const click = /^(r?click|hover):(\d+),(\d+)$/.exec(st);
    if (click) {
      const [x, y] = [+click[2], +click[3]];
      if (click[1] === 'hover') await page.mouse.move(x, y);
      else await page.mouse.click(x, y, { button: click[1] === 'rclick' ? 'right' : 'left' });
      continue;
    }
    const [keys, ms] = st.split(':');
    for (const k of keys.split('+')) await page.keyboard.down(k);
    await frames(+ms || 600);
    for (const k of keys.split('+')) await page.keyboard.up(k);
  }
  await shot('end');
  await ctx.close();
}
await browser.close();
