// Decodes the map table's presets (.map26a) into src/game/table/presets.json through the engine's own map builder
// (scripts/engine/wasm.mjs), with each map's theme read from the file.
//   node scripts/extract/extract-maps.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), REFS = path.join(ROOT, 'references');
const { createEngine } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'engine', 'wasm.mjs')).href);

/**
 * Grand-finals maps (maps/06*), chosen for the range of teams our bot drafts on them, small enough to read on the
 * table: 3 to 5 picks, Prism with Stellar, Marcella, Varg, Vesper Vale or Vendetta; and Pinball with its gem
 * clusters turned to gold, where it drafts no Prism at all.
 */
export const PRESETS = [
  { map: '06minefield', name: 'Minefield' },
  { map: '06marshland', name: 'Marshland' },
  { map: '06pinball', name: 'Pinball' },
  { map: '06pinball', name: 'Gold Pinball', gold: true },
  { map: '06dominoes', name: 'Dominoes' },
  { map: '06spiderweb', name: 'Spiderweb' },
  { map: '06crystal-cave', name: 'Crystal Cave' },
  { map: '06frying-pan', name: 'Frying Pan' },
  { map: '06sinkholes', name: 'Sinkholes' },
];

/** themes.ts's themes by their grass colour, which tells them apart. */
const THEMES = (() => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'game', 'themes.ts'), 'utf8'), out = new Map();
  for (const m of src.matchAll(/export const (\w+): Theme = \{\s*palette: \{\s*grass: (0x[0-9a-f]+)/g)) out.set(parseInt(m[2], 16), m[1].toLowerCase());
  return out;
})();

/** A decoded map as presets.json stores it (src/game/table/map.ts StoredMap). */
export function stored(m, name) {
  const t = new Uint8Array(m.width * m.height);
  for (const [k, key] of [[1, 'walls'], [2, 'holes'], [3, 'bushes'], [4, 'altars']]) for (const [x, y] of m[key]) t[y * m.width + x] = k;
  return {
    name, width: m.width, height: m.height, symmetry: m.symmetry, picks: m.picks,
    spawn: { x: m.spawn.minX, y: m.spawn.minY, w: m.spawn.maxX - m.spawn.minX, h: m.spawn.maxY - m.spawn.minY },
    tiles: Array.from(t, k => String.fromCharCode(48 + k)).join(''), camps: m.camps.map(c => [c.type, c.x, c.y]),
  };
}

/** The theme a map file paints itself in, by its grass. */
function themeOf(engine, bytes) {
  const x = engine.x, o = engine.out;
  engine.withBytes(bytes, (p, n) => engine.ck(x.MapBuilder_FromFileBytes(p, n, o), 'decode map'));
  const h = engine.dv.getBigUint64(o, true);
  try {
    engine.ck(x.MapBuilder_GetGroundGrassColor(h, o), 'grass');
    return THEMES.get(engine.dv.getUint32(o, true)) ?? 'meadow';
  } finally { x.MapBuilder_Destroy(h); }
}

export async function decodeMaps(files) {
  const engine = await createEngine();
  return files.map(f => stored(engine.decode(fs.readFileSync(f)), path.basename(f).replace(/\.map26a$/, '').replace(/^\d\d/, '')));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const engine = await createEngine();
  const maps = PRESETS.map(p => {
    const bytes = fs.readFileSync(path.join(REFS, 'maps', `${p.map}.map26a`)), m = stored(engine.decode(bytes), p.name);
    if (p.gold) m.camps = m.camps.map(([type, x, y]) => [type === 'gem_cluster' ? 'gold_cluster' : type, x, y]);
    return { ...m, theme: themeOf(engine, bytes), source: p.map.slice(2), ...(p.gold && { gold: true }) };
  });
  const out = path.join(ROOT, 'src', 'game', 'table', 'presets.json');
  fs.writeFileSync(out, JSON.stringify(maps) + '\n');
  console.log(`${path.relative(ROOT, out)}: ${maps.map(m => `${m.name} ${m.width}x${m.height} ${m.theme}`).join(', ')}`);
}
