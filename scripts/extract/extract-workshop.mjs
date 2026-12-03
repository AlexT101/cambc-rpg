// Decodes the workshop's hung maps (.map26a) into src/game/workshop/exhibits.json through the engine's own map
// builder (scripts/engine/wasm.mjs): a ladder map and a generated look-alike from the ladder-v4 suite of the same size
// and symmetry.
//   node scripts/extract/extract-workshop.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stored } from './extract-maps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), REFS = path.join(ROOT, 'references');
const { createEngine } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'engine', 'wasm.mjs')).href);

// Each file is under references/.

export const HUNG = [
  { id: 'ladder', file: 'maps/00reverse-spiral.map26a' },
  { id: 'lookalike', file: 'maps/generated/ladder-v4/gen-ladder-202600027.map26a' },
];

const engine = await createEngine();
const maps = HUNG.map(h => {
  const m = stored(engine.decode(fs.readFileSync(path.join(REFS, h.file))), path.basename(h.file, '.map26a'));
  return { id: h.id, source: h.file, ...m };
});
const out = path.join(ROOT, 'src', 'game', 'workshop', 'exhibits.json');
fs.writeFileSync(out, JSON.stringify(maps) + '\n');
console.log(`${path.relative(ROOT, out)}: ${maps.map(m => `${m.id} ${m.name} ${m.width}x${m.height} ${m.symmetry}`).join(', ')}`);
