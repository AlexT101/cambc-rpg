// Checks the map table's draft (src/game/table/draft.wasm) against our bot's real draft in the engine: on the
// grand-finals maps, mapgen maps and maps edited as the table edits them (random strokes of every piece on every
// size, symmetry and pick count the table offers), the bot plays itself through the draft only
// (cambc run-batch --rounds 0 --release, both sides drafting) and each side's picks are read from the replay.
//   node scripts/verify-draft.mjs [--edited N] [--generated N] [--split N] [--seed S] [--jobs J]
// Output in .shots/verify-draft/ (maps, manifest, replays); exit 0 when every draft matches.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), REPO = path.resolve(ROOT, '..');
const opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const EDITED = +opt('edited', 80), GENERATED = +opt('generated', 24), SPLIT = +opt('split', 30), SEED = +opt('seed', 1), JOBS = +opt('jobs', Math.max(1, os.cpus().length - 2));
const OUT = path.join(ROOT, '.shots', 'verify-draft');
const BOT = 'variants/pm-draft';

const { createEngine } = await import(pathToFileURL(path.join(REPO, 'tools', 'mapgen', 'wasm.mjs')).href);
const { stored } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'extract-maps.mjs')).href);
const server = await createServer({ root: ROOT, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { Drafter, CHAMPIONS } = await server.ssrLoadModule('/src/game/table/draft.ts');
const M = await server.ssrLoadModule('/src/game/table/map.ts');
const { SIZES, MAX_SIDE } = await server.ssrLoadModule('/src/game/table/sizes.ts');
const drafter = await Drafter.load(fs.readFileSync(path.join(ROOT, 'src', 'game', 'table', 'draft.wasm')));
const engine = await createEngine();

let s = SEED >>> 0;
const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pickOf = a => a[Math.floor(rand() * a.length)];

/** The engine's builder input for a table map: each mirror pair of tiles once, team A's camps. */
function builderMap(m) {
  const out = { width: m.width, height: m.height, symmetry: m.symmetry, picks: m.picks, walls: [], holes: [], bushes: [], altars: [], camps: [],
    spawn: { minX: m.spawn.x, minY: m.spawn.y, maxX: m.spawn.x + m.spawn.w, maxY: m.spawn.y + m.spawn.h } };
  const keys = [null, 'walls', 'holes', 'bushes', 'altars'];
  for (let i = 0; i < m.tiles.length; i++) {
    const x = i % m.width, y = Math.floor(i / m.width), [mx, my] = M.mirror(m, x, y);
    if (m.tiles[i] && i <= my * m.width + mx) out[keys[m.tiles[i]]].push([x, y]);
  }
  out.camps = M.campsA(m).map(([type, x, y]) => ({ type, x, y }));
  return out;
}

/** Strokes as the table paints them: lines and blobs of one piece, mirrored by paint(). */
function edited(base) {
  const m = base;
  const pieces = ['wall', 'wall', 'wall', 'hole', 'hole', 'bush', 'bush', 'altar', 'wolf', 'elk', 'gem_cluster', 'gem_cluster', 'gold_cluster', 'gold_cluster', 'monolith', 'golem', 'erase', 'spawn'];
  const strokes = 4 + Math.floor(rand() * 30);
  for (let k = 0; k < strokes; k++) {
    const piece = pickOf(pieces);
    let x = Math.floor(rand() * m.width), y = Math.floor(rand() * m.height);
    const len = piece === 'spawn' || piece === 'monolith' || piece === 'altar' ? 1 : 1 + Math.floor(rand() * (piece === 'wall' || piece === 'hole' ? 14 : 4));
    const dx = pickOf([-1, 0, 1]), dy = pickOf([-1, 0, 1]);
    for (let n = 0; n < len; n++) { M.paint(m, x, y, piece); x += rand() < 0.8 ? dx : pickOf([-1, 0, 1]); y += rand() < 0.8 ? dy : pickOf([-1, 0, 1]); }
  }
  return m;
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'maps'), { recursive: true });
const cases = [];
const add = (name, bytes) => { const file = path.join(OUT, 'maps', `${String(cases.length).padStart(4, '0')}-${name}.map26a`); fs.writeFileSync(file, bytes); cases.push({ name, file }); };

for (const f of fs.readdirSync(path.join(REPO, 'maps')).filter(f => /^06.*\.map26a$/.test(f))) add(`finals-${f.slice(2, -7)}`, fs.readFileSync(path.join(REPO, 'maps', f)));
const presetsMade = [];
for (const name of ['classic', 'small-brawl', 'tiny', 'maze', 'lakes', 'monolith', 'gem-flood', 'clusters-only', 'monsters-only', 'gold-flood', 'gem-drought', 'close-spawns']) presetsMade.push(name);
for (let k = 0; k < GENERATED; k++) {
  const preset = presetsMade[k % presetsMade.length], file = path.join(OUT, `gen.map26a`);
  const r = spawnSync('node', [path.join(REPO, 'tools', 'mapgen', 'mapgen.mjs'), 'gen', preset, '--seed', String(SEED * 1000 + k), '--out', file], { encoding: 'utf8' });
  if (r.status === 0 && fs.existsSync(file)) add(`gen-${preset}-${k}`, fs.readFileSync(file));
}
const finals = cases.filter(c => c.name.startsWith('finals-')).map(c => stored(engine.decode(fs.readFileSync(c.file)), c.name));
let rejected = 0;
for (let k = 0, made = 0; made < EDITED && k < EDITED * 5; k++) {
  // Half from a blank table of a size it offers, half from a finals map that fits it.
  let m;
  if (rand() < 0.5) { const [w, h] = pickOf(SIZES); m = M.blankMap(w, h, pickOf(M.SYMMETRIES), 3 + Math.floor(rand() * 3)); }
  else {
    const fits = finals.filter(f => Math.max(f.width, f.height) <= MAX_SIDE);
    m = M.loadMap(pickOf(fits));
    if (rand() < 0.3) m.picks = 3 + Math.floor(rand() * 3);
  }
  edited(m);
  try { add(`edited-${k}`, engine.encode(builderMap(m))); made++; } catch (e) { rejected++; if (rejected <= 5) console.log(`engine rejected edited-${k}: ${e.message}`); }
}
// Split maps: a wall five thick between the spawns, too thick for a crystal, so the model can't measure the map
// and the bot drafts from its tables; gold clusters in pairs and threes, far or near, for the 3-pick Tavi rule.
for (let k = 0; k < SPLIT; k++) {
  const [w, h] = pickOf(SIZES), sym = pickOf(M.SYMMETRIES), m = M.blankMap(w, h, sym, 3 + (k % 3 === 0 ? 0 : Math.floor(rand() * 3)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const across = sym === 'vertical' ? Math.abs(y + 0.5 - h / 2) : Math.abs(x + 0.5 - w / 2);
    if (across < 2.5) M.paint(m, x, y, 'wall');
  }
  const groups = Math.floor(rand() * 5);
  for (let g = 0; g < groups; g++) {
    const x = Math.floor(rand() * w), y = Math.floor(rand() * h), n = 1 + Math.floor(rand() * 3);
    for (let j = 0; j < n; j++) M.paint(m, x + j, y, rand() < 0.85 ? 'gold_cluster' : 'gem_cluster');
  }
  try { add(`split-${k}`, engine.encode(builderMap(m))); } catch (e) { rejected++; console.log(`engine rejected split-${k}: ${e.message}`); }
}
console.log(`${cases.length} maps (${finals.length} finals, ${cases.filter(c => c.name.startsWith('gen-')).length} mapgen, ${cases.filter(c => c.name.startsWith('edited-')).length} edited, ${cases.filter(c => c.name.startsWith('split-')).length} split; ${rejected} the engine's builder rejected)`);

// The real draft: our bot against itself, draft rounds only.
const copy = spawnSync('py', [path.join(REPO, 'tools', 'copybot'), '-f', 'charybdis', BOT], { cwd: REPO, encoding: 'utf8' });
if (copy.status !== 0) throw new Error(`copybot: ${copy.stderr}`);
const bot = path.join(REPO, 'bots', BOT).replace(/\\/g, '/');
fs.writeFileSync(path.join(OUT, 'manifest.txt'), cases.map((c, i) => `${bot} ${bot} ${c.file.replace(/\\/g, '/')} r${String(i).padStart(4, '0')}.repl26a\n`).join(''));
console.log(`playing ${cases.length} drafts (${JOBS} jobs)...`);
const run = spawnSync('cambc', ['run-batch', 'manifest.txt', '--jobs', String(JOBS), '--rounds', '0', '--release', '--color', 'never', '--timeout', '300'], { cwd: OUT, encoding: 'utf8', maxBuffer: 1 << 28 });
fs.writeFileSync(path.join(OUT, 'run.log'), (run.stdout ?? '') + (run.stderr ?? ''));
const list = path.join(OUT, 'replays.txt');
fs.writeFileSync(list, cases.map((_, i) => path.join(OUT, `r${String(i).padStart(4, '0')}.repl26a`)).filter(f => fs.existsSync(f)).join('\n') + '\n');
const drafts = spawnSync('node', [path.join(REPO, 'tools', 'replay', 'drafts.mjs'), list], { encoding: 'utf8', maxBuffer: 1 << 28 });
// drafts.mjs names champions as the game does ("Cassi & Issac"), the model by id (cassi_and_issac).
const id = team => team.split(',').map(n => n.trim().toLowerCase().replace(/ & /g, '_and_').replace(/ /g, '_')).join(',');
const real = new Map(drafts.stdout.split('\n').filter(Boolean).map(l => { const [f, a, b] = l.split('\t'); return [path.basename(f), [id(a), id(b)]]; }));

// The browser's draft, on the map as the engine stored it.
let maps = 0, agree = 0, sides = 0, sidesAgree = 0, picks = 0, picksAgree = 0, roundTrip = 0, fallbacks = 0, tavi = 0;
const bad = [], perKind = {};
cases.forEach((c, i) => {
  const r = real.get(`r${String(i).padStart(4, '0')}.repl26a`);
  if (!r) { bad.push(`${c.name}: no replay`); return; }
  const st = stored(engine.decode(fs.readFileSync(c.file)), c.name), m = M.loadMap(st);
  // The table's own encoding of the map (how an edit reaches the engine) gives the engine back the same map.
  if (M.sameMap(M.loadMap(stored(engine.decode(engine.encode(builderMap(m))), c.name)), m)) roundTrip++;
  const res = drafter.run(m), ours = res ? res.team.map(k => CHAMPIONS[k]).join(',') : '(failed)';
  if (res?.fallback) { fallbacks++; if (ours.includes('tavi')) tavi++; }
  const kind = c.name.split('-')[0];
  perKind[kind] ??= [0, 0];
  maps++; perKind[kind][0]++;
  let all = true;
  for (const side of r) {
    sides++;
    const want = side.split(','), got = ours.split(',');
    picks += want.length;
    picksAgree += want.filter((p, k) => got[k] === p).length;
    if (side === ours) sidesAgree++; else all = false;
  }
  if (all) { agree++; perKind[kind][1]++; } else bad.push(`${c.name} (${st.width}x${st.height} ${st.symmetry} p${st.picks}): engine A ${r[0]} / B ${r[1]}; table ${ours}`);
});
console.log(`maps: ${agree}/${maps} agree on both sides (${Object.entries(perKind).map(([k, [n, a]]) => `${k} ${a}/${n}`).join(', ')})`);
console.log(`sides: ${sidesAgree}/${sides}; picks: ${picksAgree}/${picks}; fallback tables: ${fallbacks} maps (${tavi} with Tavi); map round trips through the engine's builder: ${roundTrip}/${cases.length}`);
for (const b of bad.slice(0, 20)) console.log(`  ${b}`);
await server.close();
process.exitCode = bad.length ? 1 : 0;
