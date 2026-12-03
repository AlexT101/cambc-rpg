// Checks the baked grounds against the code that draws them. A bake's file name is its key, and the key doesn't see
// the drawing code: change that code without bumping BAKE_VERSION (src/game/ground.ts) and the old images keep loading
// under their old names, cached for a year on the live site (vercel.json), their coasts out of line with the live
// cliffs. So `npm run bake` records a hash of the drawing code beside BAKE_VERSION (scripts/bake/bake-sources.json), and
// this fails when the code no longer matches the record at the same version. The key doesn't see all of an island's
// land either (the coast is smoothed over tiles past its rectangle, and `World.islandAt` weighs every island's area),
// so each bake's board and cut are recorded too, by key, and checked the same way. It also fails on an island with no
// bake, a bake no island has (stale, to delete) and an image named in src/ or scripts/cursors/ (the cursor gallery) that isn't a current bake.
// Usage: node scripts/bake/bakecheck.mjs            check (no browser or dev server needed; a few seconds)
//        node scripts/bake/bakecheck.mjs --record   record the drawing code as it is, for a change that draws nothing new
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const RECORD = path.join(ROOT, 'scripts/bake/bake-sources.json');
export const BAKED = path.join(ROOT, 'public/baked');

const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
/** TypeScript without its comments and with its spaces collapsed, so rewording a comment doesn't call for a rebake. */
const code = text => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1').replace(/\s+/g, ' ').trim();
/** A class member's text, from its name to its closing brace. */
function member(text, name) {
  const start = text.search(new RegExp(`\\n  ${name}\\(`));
  if (start < 0) throw new Error(`no ${name}( in the class: update scripts/bake/bakecheck.mjs`);
  let depth = 0;
  for (let i = text.indexOf('{', start); i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && !--depth) return text.slice(start, i + 1);
  }
  throw new Error(`${name} has no end`);
}

/**
 * The code a bake's pixels depend on and its key doesn't: the cut, the snapping and the rim (ground.ts), the coast
 * (landmask.ts, its blur and noise), the visualiser's baker, the World methods they call, and the encoding in Game.ts.
 * The key covers the tiles, palette, seams, origin and resolution; `islands` covers the land the cut reads.
 */
export function drawingSources() {
  const world = read('src/game/world.ts'), game = read('src/game/Game.ts');
  const encode = game.split('\n').find(l => l.includes('this.exportGround ='));
  if (!encode) throw new Error('no exportGround in Game.ts: update scripts/bake/bakecheck.mjs');
  const parts = {
    'src/game/ground.ts': code(read('src/game/ground.ts')),
    'src/game/landmask.ts': code(read('src/game/landmask.ts')),
    'src/game/blur.ts': code(read('src/game/blur.ts')),
    'src/game/noise.ts': code(read('src/game/noise.ts')),
    'src/visualiser/ground.worker.js': read('src/visualiser/ground.worker.js'),
    'src/game/world.ts (World: inBounds, at, isLand, islandAt)': code(['inBounds', 'at', 'isLand', 'islandAt'].map(n => member(world, n)).join('\n')),
    'src/game/Game.ts (exportGround)': encode.trim(),
  };
  return Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, crypto.createHash('sha256').update(v).digest('hex').slice(0, 16)]));
}

export function bakeVersion() {
  const m = read('src/game/ground.ts').match(/const BAKE_VERSION = (\d+);/);
  if (!m) throw new Error('no BAKE_VERSION in ground.ts');
  return Number(m[1]);
}

export const readRecord = () => (fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : null);

/** Records the drawing code at this BAKE_VERSION, and the board and cut of each of `islands` that has a bake. */
export function writeRecord(islands) {
  const files = new Set(bakeFiles());
  const cuts = Object.fromEntries(islands.filter(i => files.has(`ground-${i.key}.webp`)).map(i => [i.key, i.cut]));
  const record = { bakeVersion: bakeVersion(), sources: drawingSources(), cuts };
  fs.writeFileSync(RECORD, JSON.stringify(record, null, 2) + '\n');
  return record;
}

/**
 * What has changed since the record at the same BAKE_VERSION (nothing, if it was bumped since): the drawing code, and
 * the board or cut of any of `islands` (from `islands()`) whose bake was recorded.
 */
export function changedSinceBake(islands) {
  const record = readRecord(), now = drawingSources();
  if (!record || record.bakeVersion !== bakeVersion()) return [];
  const code = [...new Set([...Object.keys(now), ...Object.keys(record.sources)])].filter(k => now[k] !== record.sources[k]);
  const cut = islands.filter(i => record.cuts?.[i.key] && record.cuts[i.key] !== i.cut).map(i => `island ${i.name}'s board or cut (ground-${i.key}.webp)`);
  return [...code, ...cut];
}

export const bakeFiles = () => (fs.existsSync(BAKED) ? fs.readdirSync(BAKED).filter(f => /^ground-[0-9a-f]{8}\.webp$/.test(f)) : []);

/**
 * Each island of the default world: its key at the default resolution, and a hash of what the baker is given and of the
 * pixels the image is cut to and rimmed by, computed by the game's own code through Vite.
 */
export async function islands() {
  const { createServer } = await import('vite');
  const server = await createServer({
    configFile: false, root: ROOT, logLevel: 'error', appType: 'custom', cacheDir: path.join(ROOT, '.tmp/vite-bakecheck'),
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { generateWorld } = await server.ssrLoadModule('/src/game/world.ts');
    const { LandMask } = await server.ssrLoadModule('/src/game/landmask.ts');
    const { groundKey, bakerTerrain, groundCut } = await server.ssrLoadModule('/src/game/ground.ts');
    const world = generateWorld(), land = new LandMask(world);
    return world.islands.map(i => {
      const t = bakerTerrain(world, land, i), { AW, AH, solid, owned } = groundCut(world, land, i);
      // The rim reads the land a pixel past the island's rectangle.
      const ring = new Uint8Array((AW + 2) * (AH + 2));
      for (let y = -1; y <= AH; y++) for (let x = -1; x <= AW; x++) ring[(y + 1) * (AW + 2) + x + 1] = +solid(x, y);
      const h = crypto.createHash('sha256').update(JSON.stringify([t.originX, t.originY, t.tilesX, t.tilesY]));
      for (const a of [t.kind, t.cells, owned, ring]) h.update(a);
      return { name: i.name, key: groundKey(world, i, 100), cut: h.digest('hex').slice(0, 16) };
    });
  } finally {
    await server.close();
  }
}

async function check() {
  const problems = [], record = readRecord(), version = bakeVersion();
  const keys = await islands(), files = new Set(bakeFiles()), current = new Set(keys.map(k => `ground-${k.key}.webp`));
  if (!record) problems.push('no scripts/bake/bake-sources.json: run npm run bake, or node scripts/bake/bakecheck.mjs --record');
  else if (record.bakeVersion !== version) problems.push(`BAKE_VERSION is ${version} but the bakes were made at ${record.bakeVersion}: run npm run bake`);
  else {
    for (const k of changedSinceBake(keys))
      problems.push(`${k} changed since the bakes at BAKE_VERSION ${version}: if it changes what a bake draws, bump BAKE_VERSION and rerun npm run bake; if not, node scripts/bake/bakecheck.mjs --record`);
    for (const { name, key } of keys) if (files.has(`ground-${key}.webp`) && !record.cuts?.[key]) problems.push(`island ${name}'s bake (ground-${key}.webp) has no recorded cut: rerun npm run bake, or node scripts/bake/bakecheck.mjs --record`);
  }
  for (const { name, key } of keys) if (!files.has(`ground-${key}.webp`)) problems.push(`island ${name} has no bake (ground-${key}.webp): run npm run bake`);
  for (const f of files) if (!current.has(f)) problems.push(`public/baked/${f} is no island's: delete it`);
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'scripts', 'cursors')), path.join(ROOT, 'index.html')].filter(f => /\.(ts|tsx|css|html)$/.test(f))) {
    for (const [name] of fs.readFileSync(file, 'utf8').matchAll(/ground-[0-9a-f]{8}\.webp/g))
      if (!current.has(name)) problems.push(`${path.relative(ROOT, file).replace(/\\/g, '/')} names ${name}, which is ${files.has(name) ? 'stale' : 'missing'}: name a current bake`);
  }

  for (const p of problems) console.log(`FAIL ${p}`);
  if (!problems.length) console.log(`ok: ${keys.length} bakes, current at BAKE_VERSION ${version}`);
  return !problems.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--record')) {
    const { bakeVersion: v } = writeRecord(await islands());
    console.log(`recorded the drawing code at BAKE_VERSION ${v} (scripts/bake/bake-sources.json): commit it with the change`);
  } else if (!(await check())) process.exit(1);
}
