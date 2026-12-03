// GPU work a frame: node scripts/perf/glcount.mjs SCENE... (PORT=N): WebGL calls per frame (draws, texture binds and
// uploads, framebuffer switches) over 5 s of each scene's steps, as scripts/perf/prof.mjs takes them, unthrottled.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
// Scene lists: an argument '@FILE' reads scenes from FILE, one per line ('#' comments).
const expand = list => list.flatMap(a => a.startsWith('@') ? fs.readFileSync(a.slice(1), 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')) : [a]);
const port = process.env.PORT ?? 5173;
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const spec of expand(process.argv.slice(2))) {
  const [name, query, movesStr = 'd:1200;a:1200'] = spec.split('|');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => console.log(`[${name} pageerror]`, e.message));
  await page.goto(`http://localhost:${port}/${query}`);
  await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  const moves = movesStr.split(';').filter(Boolean);
  for (const m of moves.filter(m => m.startsWith('pre:'))) await step(page, m.slice(4));
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    const gl = window.game.app.renderer.gl, c = window.__gl = { frames: 0, calls: {}, upBytes: 0, fbDraw: 0 };
    for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'texImage2D', 'texSubImage2D', 'bindFramebuffer', 'bufferSubData', 'bufferData', 'useProgram', 'bindTexture', 'uniform4fv', 'blitFramebuffer', 'clear', 'readPixels']) {
      const o = gl[f]; if (!o) continue;
      gl[f] = function (...a) {
        c.calls[f] = (c.calls[f] ?? 0) + 1;
        if (f === 'texImage2D' || f === 'texSubImage2D') { const src = a.find(x => x && typeof x === 'object' && 'width' in x); const w = src ? src.width : (f === 'texImage2D' ? a[3] : a[4]), h = src ? src.height : (f === 'texImage2D' ? a[4] : a[5]); const fmt = src ? a[f === 'texImage2D' ? 3 : 4] : a[6], type = src ? a[f === 'texImage2D' ? 4 : 5] : a[7]; c.upBytes += (w * h * ({ 6403: 1, 33319: 2, 6407: 3 }[fmt] ?? 4) * ({ 5126: 4, 5131: 2 }[type] ?? 1)) || 0; (c.ups ??= {})[`${w}x${h}`] = ((c.ups ??= {})[`${w}x${h}`] ?? 0) + 1; }
        return o.apply(this, a);
      };
    }
    const tick = () => { c.frames++; if (window.__glOn) requestAnimationFrame(tick); }; window.__glOn = true; requestAnimationFrame(tick);
  });
  const t0 = Date.now(), loop = moves.filter(m => !m.startsWith('pre:'));
  while (Date.now() - t0 < 5000) { for (const m of loop) await step(page, m); if (!loop.length) await page.waitForTimeout(500); }
  const c = await page.evaluate(() => { window.__glOn = false; return window.__gl; });
  const per = Object.entries(c.calls).map(([k, v]) => `${k} ${(v / c.frames).toFixed(1)}`).join(', ');
  const ups = Object.entries(c.ups ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}x${(v / c.frames).toFixed(2)}`).join(' ');
  console.log(`${name}: ${c.frames} frames; per frame: ${per}; upload ${(c.upBytes / c.frames / 1e6).toFixed(2)} MB/frame [${ups}]`);
  await page.close();
}
await browser.close();
async function step(page, m) {
  // detshot's steps: a shot is skipped, run:MS waits.
  if (m === 'shot' || m.startsWith('shot:')) return;
  if (m.startsWith('run:')) { await page.waitForTimeout(+m.slice(4)); return; }
  if (m.startsWith('eval:')) { await page.evaluate(m.slice(5)); return; }
  if (m.startsWith('wait:')) { await page.waitForTimeout(+m.slice(5)); return; }
  const click = /^(r?click|hover):(\d+),(\d+)$/.exec(m);
  if (click) { if (click[1] === 'hover') await page.mouse.move(+click[2], +click[3]); else await page.mouse.click(+click[2], +click[3], { button: click[1] === 'rclick' ? 'right' : 'left' }); return; }
  const [keys, ms] = m.split(':');
  for (const k of keys.split('+')) await page.keyboard.down(k);
  await page.waitForTimeout(+ms || 1000);
  for (const k of keys.split('+')) await page.keyboard.up(k);
}
