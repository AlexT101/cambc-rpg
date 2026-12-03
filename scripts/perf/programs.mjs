// Records the shader programs Pixi links while the game loads, for `src/game/prewarm.ts` to link ahead of it:
// node scripts/perf/programs.mjs (PORT=N for the dev server, 5173 by default). Loads the plain game (every default effect
// on) in installed Chrome under WebGL2, keeps each distinct vertex and fragment source pair linked until a few seconds
// after it is ready, and the batch programs linked on then entering the lab (a dark room), with the attributes Pixi
// bound before linking it again, and writes them with Pixi's version to src/game/programs.json. Rerun it after
// changing a shader or upgrading Pixi: a stale capture only loses the saving.
// A batch program (one sampling Pixi's batch of textures, `uTextures[N]`) is recorded by name and attributes only: its
// sources depend on the device's texture count, so prewarm.ts reads them from Pixi's own program at run time.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), port = process.env.PORT ?? 5173;
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.addInitScript(() => {
  const P = WebGL2RenderingContext.prototype, source = new Map(), kind = new Map(), attached = new Map(), bound = new Map();
  const programs = window.__programs = [], entry = new Map();
  const { shaderSource, createShader, attachShader, bindAttribLocation, linkProgram, getExtension } = P;
  // The game's own prewarm links only with this extension (Pixi doesn't use it): without it, only Pixi's links are
  // recorded, so a source pair no longer used drops out of the capture.
  P.getExtension = function (name) { return name === 'KHR_parallel_shader_compile' ? null : getExtension.call(this, name); };
  P.createShader = function (type) { const s = createShader.call(this, type); if (s) kind.set(s, type); return s; };
  P.shaderSource = function (s, text) { source.set(s, text); return shaderSource.call(this, s, text); };
  P.attachShader = function (p, s) { (attached.get(p) ?? attached.set(p, []).get(p)).push(s); return attachShader.call(this, p, s); };
  P.bindAttribLocation = function (p, i, name) { (bound.get(p) ?? bound.set(p, []).get(p))[i] = name; return bindAttribLocation.call(this, p, i, name); };
  P.linkProgram = function (p) {
    // Pixi links a program whose source isn't GLSL ES 3.0 twice: again once it has bound its attributes in order.
    if (entry.has(p) && bound.has(p)) entry.get(p).attributes = [...bound.get(p)];
    else if (!entry.has(p)) {
      const shaders = attached.get(p) ?? [], of = type => source.get(shaders.find(s => kind.get(s) === type));
      const e = { vs: of(this.VERTEX_SHADER), fs: of(this.FRAGMENT_SHADER) };
      entry.set(p, e);
      programs.push(e);
    }
    return linkProgram.call(this, p);
  };
});
await page.goto(`http://localhost:${port}/`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 120000 });
await page.waitForTimeout(3000);
// A lifted fighter's batch program (`lift.ts`) is first linked in a dark room: the lab is entered, and of what links
// there only batch programs are kept (the room's own are linked as it is built, not at load).
const atLoad = await page.evaluate(() => window.__programs.length);
await page.evaluate(() => { const g = window.game; g.switchLevel(g.roomEntry('lab')()); });
await page.waitForTimeout(3000);
const linked = await page.evaluate(() => window.__programs);
const pixi = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/pixi.js/package.json'), 'utf8')).version;
await browser.close();
// One entry a source pair, with the attributes Pixi bound to it, if any; a batch program, one entry a name.
const name = s => /SHADER_NAME ([^\n]+)/.exec(s)?.[1] ?? '?';
const seen = new Map(), programs = [], batch = [];
for (const [i, p] of linked.entries()) {
  if (!p.vs || !p.fs) continue;
  const isBatch = /uniform\s+sampler2D\s+uTextures\[/.test(p.fs);
  if (i >= atLoad && !isBatch) continue;
  // A batch program by the name Pixi was given: the shader's, less the `-vertex` and any `-N` Pixi adds to it.
  const key = isBatch ? name(p.vs).replace(/-vertex(-\d+)?$/, '') : p.vs + '\0' + p.fs;
  const attributes = p.attributes?.every(a => typeof a === 'string') ? p.attributes : undefined;
  const e = seen.get(key);
  if (e) { e.attributes ??= attributes; continue; }
  const n = isBatch ? { name: key, attributes } : { vs: p.vs, fs: p.fs, attributes };
  seen.set(key, n);
  (isBatch ? batch : programs).push(n);
}
const out = path.join(ROOT, 'src/game/programs.json');
fs.writeFileSync(out, JSON.stringify({ pixi, batch, programs }) + '\n');
console.log(`${batch.length} batch and ${programs.length} other programs (of ${linked.length} links), Pixi ${pixi}, into ${path.relative(ROOT, out)}:`);
for (const p of batch) console.log(`  ${p.name}, sources read at run time${p.attributes ? `, relinked with ${p.attributes.join(', ')}` : ''}`);
for (const p of programs) console.log(`  ${name(p.vs)} + ${name(p.fs)}${p.attributes ? `, relinked with ${p.attributes.join(', ')}` : ''}`);
