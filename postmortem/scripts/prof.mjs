// Where the frame time goes: node scripts/prof.mjs OUTDIR SCENE... (PORT=N, THROTTLE=4 CPU slowdown, SECS=8 sampled)
// A scene is "name|query|steps", or "@FILE" (as scripts/detshot.mjs); steps (';'-separated) are KEYS:MS, wait:MS,
// press:KEY and eval:JS, looped until SECS; "pre:STEP" runs once before sampling. Prints rAF frame times, the share of
// idle, and the top functions by self time; writes OUTDIR/NAME.cpuprofile (open in DevTools' Performance panel).
// STRUCT=1 then counts, over one more loop of the steps, what rebuilt a render group's draw order (visible,
// renderable, blendMode and zIndex changes; children added or removed), by caller.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const [out, ...args] = process.argv.slice(2);
// Scene lists: an argument "@FILE" reads scenes from FILE, one per line ('#' comments).
const expand = list => list.flatMap(a => a.startsWith('@') ? fs.readFileSync(a.slice(1), 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')) : [a]);
const scenes = expand(args);
fs.mkdirSync(out, { recursive: true });
const port = process.env.PORT ?? 5173, throttle = +(process.env.THROTTLE ?? 4), secs = +(process.env.SECS ?? 8);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const summary = [];
for (const spec of scenes) {
  const [name, query, movesStr = 'd:1200;a:1200'] = spec.split('|');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => console.log(`[${name} pageerror]`, e.message));
  await page.goto(`http://localhost:${port}/${query}`);
  await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  const moves = movesStr.split(';').filter(Boolean);
  // pre-steps starting with "pre:" run before sampling
  for (const m of moves.filter(m => m.startsWith('pre:'))) await step(page, m.slice(4));
  await page.waitForTimeout(1500);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.evaluate(() => { window.__ft = []; let last = performance.now(); const f = t => { window.__ft.push(t - last); last = t; if (window.__ftOn) requestAnimationFrame(f); }; window.__ftOn = true; requestAnimationFrame(f); });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  const t0 = Date.now();
  const loop = moves.filter(m => !m.startsWith('pre:'));
  while (Date.now() - t0 < secs * 1000) { for (const m of loop) await step(page, m); if (!loop.length) await page.waitForTimeout(500); }
  const { profile } = await cdp.send('Profiler.stop');
  const ft = await page.evaluate(() => { window.__ftOn = false; return window.__ft.slice(3); });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  if (process.env.STRUCT) {
    await page.evaluate(() => {
      const P = Object.getPrototypeOf(Object.getPrototypeOf(window.game.app.stage)); // Container.prototype (stage is a Container)
      let C = Object.getPrototypeOf(window.game.app.stage); while (C && !Object.getOwnPropertyDescriptor(C, 'visible')) C = Object.getPrototypeOf(C);
      const hits = window.__hits = new Map();
      const where = () => { const l = new Error().stack.split(String.fromCharCode(10)).slice(3, 6).map(x => x.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\/(src\/)?/, '').replace(/\?[^:]*/, '')).join(' < '); hits.set(l, (hits.get(l) ?? 0) + 1); };
      for (const prop of ['visible', 'renderable', 'blendMode', 'zIndex']) {
        let o = C; while (o && !Object.getOwnPropertyDescriptor(o, prop)) o = Object.getPrototypeOf(o);
        if (!o) { let q = window.game.app.stage; while (q && !Object.getOwnPropertyDescriptor(q, prop)) q = Object.getPrototypeOf(q); o = q; }
        const d = Object.getOwnPropertyDescriptor(o, prop);
        Object.defineProperty(o, prop, { ...d, set(v) { const before = d.get.call(this); d.set.call(this, v); if (window.__countOn && this.parentRenderGroup && d.get.call(this) !== before) where(); } });
      }
      for (const fn of ['addChild', 'removeChild', 'addChildAt', 'removeChildAt', 'removeChildren']) {
        let o = C; while (o && !Object.prototype.hasOwnProperty.call(o, fn)) o = Object.getPrototypeOf(o);
        const f = o[fn]; o[fn] = function (...a) { if (window.__countOn && (this.renderGroup || this.parentRenderGroup)) where(); return f.apply(this, a); };
      }
      window.__frames0 = window.game.app.ticker.lastTime; window.__countOn = true; window.__n0 = performance.now();
    });
    for (const m of loop) await step(page, m);
    const hits = await page.evaluate(() => { window.__countOn = false; const s = (performance.now() - window.__n0) / 1000; return [s, [...window.__hits].sort((a, b) => b[1] - a[1]).slice(0, 15)]; });
    console.log(`  structure changes over ${hits[0].toFixed(1)} s:`); for (const [k, v] of hits[1]) console.log(`    ${String(v).padStart(6)}  ${k}`);
  }
  fs.writeFileSync(`${out}/${name}.cpuprofile`, JSON.stringify(profile));
  const s = [...ft].sort((a, b) => a - b), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))]?.toFixed(1);
  const line = `${name}: frames ${s.length} median ${q(0.5)} p90 ${q(0.9)} p99 ${q(0.99)} ms`;
  console.log(line); summary.push(line);
  console.log(top(profile).join('\n'));
  await page.close();
}
fs.writeFileSync(`${out}/summary.txt`, summary.join('\n') + '\n');
await browser.close();

async function step(page, m) {
  if (m.startsWith('eval:')) { await page.evaluate(m.slice(5)); return; }
  if (m.startsWith('wait:')) { await page.waitForTimeout(+m.slice(5)); return; }
  if (m.startsWith('press:')) { await page.keyboard.press(m.slice(6)); await page.waitForTimeout(400); return; }
  const [keys, ms] = m.split(':');
  for (const k of keys.split('+')) await page.keyboard.down(k);
  await page.waitForTimeout(+ms || 1000);
  for (const k of keys.split('+')) await page.keyboard.up(k);
}

function top(profile, n = 28) {
  const byId = new Map(profile.nodes.map(x => [x.id, x]));
  const dt = profile.timeDeltas, self = new Map();
  const counts = new Map();
  profile.samples.forEach((id, i) => counts.set(id, (counts.get(id) ?? 0) + (dt[i] ?? 0)));
  let total = 0;
  for (const [id, t] of counts) {
    const nd = byId.get(id), cf = nd.callFrame;
    const url = cf.url.replace(/^.*\/(src|node_modules\/\.vite\/deps)\//, '').replace(/\?.*$/, '');
    const key = `${cf.functionName || '(anon)'} ${url}:${cf.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + t); total += t;
  }
  const idle = [...self].filter(([k]) => /^\((idle|program|garbage collector)\)/.test(k)).map(([k, t]) => `${k.split(' ')[0]} ${(t / total * 100).toFixed(1)}%`);
  return [`  total ${(total / 1000).toFixed(0)} ms; ${idle.join(', ')}`, ...[...self].filter(([k]) => !/^\((idle|program)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, t]) => `  ${(t / total * 100).toFixed(1).padStart(5)}%  ${k}`)];
}
