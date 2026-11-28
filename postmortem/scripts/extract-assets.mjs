// Copies the official visualiser's sprites, atlas descriptors, ground palette and ground-bake worker
// out of the local `cambc` install into public/. Run after `cambc` updates: `npm run extract`.
import fs from 'node:fs';
import path from 'node:path';

const root = process.env.CAMBC_ASSETS
  ?? path.join(process.env.LOCALAPPDATA ?? path.join(process.env.HOME, '.local/share'), 'cambc', 'assets');
const builds = fs.readdirSync(root)
  .map(d => path.join(root, d, 'visualiser', 'assets'))
  .filter(d => fs.existsSync(d) && fs.readdirSync(d).some(f => /^index-.*\.js$/.test(f)))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
if (!builds.length) throw new Error(`No visualiser build under ${root}`);
const src = builds[0];
const files = fs.readdirSync(src);
const bundle = fs.readFileSync(path.join(src, files.find(f => /^index-.*\.js$/.test(f))), 'utf8');
console.log('visualiser:', src);

const out = path.resolve('public');
fs.mkdirSync(path.join(out, 'assets', 'splash'), { recursive: true });
fs.mkdirSync(path.join(out, 'vendor'), { recursive: true });

// The literal starting at `start` (an opening brace), skipping string contents.
function literalAt(start) {
  let depth = 0, quote = null;
  for (let i = start; i < bundle.length; i++) {
    const c = bundle[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return bundle.slice(start, i + 1);
  }
  throw new Error('unterminated literal');
}
const evalLiteral = text => new Function(`return (${text});`)();
// `name={...}` (minified) or `name = {...}`.
function defined(name) {
  const m = new RegExp(`[,;\\s]${name}\\s*=\\s*\\{`).exec(bundle);
  if (!m) throw new Error(`no definition for ${name}`);
  return evalLiteral(literalAt(m.index + m[0].length - 1));
}

// Descriptor files map to minified variable names in the Object.assign({...}) table.
const table = /Object\.assign\(\{("\.\/actions\/action-placeholder\.json"[^}]*)\}\)/.exec(bundle);
if (!table) throw new Error('descriptor table not found');
const descriptorVars = Object.fromEntries([...table[1].matchAll(/"\.\/([^"]+)\.json":\s*([\w$]+)/g)].map(m => [m[1], m[2]]));
const wanted = {
  'characters-atlas': 'characters/characters-atlas',
  'effects-atlas': 'effects/effects-atlas',
  'tiles-atlas': 'tiles/tiles-atlas',
  'ui-atlas': 'ui/ui-atlas',
  'camp-icons-atlas': 'icons/camps/camp-icons-atlas',
  'items-atlas': 'items/items-atlas',
  shrubs: 'foliage/shrubs',
};
const descriptors = {};
for (const [name, key] of Object.entries(wanted)) descriptors[name] = defined(descriptorVars[key]);

// Sprite names (characters, effects, tiles, ...) to atlas cells.
const mapStart = bundle.search(/\{characters:\{ren:/);
if (mapStart < 0) throw new Error('sprite map not found');
const sprites = evalLiteral(literalAt(mapStart));

const palette = evalLiteral(literalAt(bundle.indexOf('{', bundle.search(/groundPalette\s*=\s*\{/))));
const constants = {};
for (const k of ['BUSH_SHRUB_COUNT', 'BUSH_PADDING', 'BUSH_TINT_MIN', 'BUSH_TINT_MAX', 'BUSH_FADE_TARGET', 'BUSH_FADE_CURVE']) {
  const m = new RegExp(`${k}:\\(\\)=>([\\w$.]+)`).exec(bundle);
  if (!m) continue;
  constants[k] = /^[\d.]+$/.test(m[1]) ? Number(m[1])
    : Number(new RegExp(`[,;\\s]${m[1].replace('$', '\\$')}=([\\d.e+-]+)[,;]`).exec(bundle)?.[1]);
}
fs.writeFileSync(path.join(out, 'assets', 'atlas.json'), JSON.stringify({ descriptors, sprites, palette, constants }, null, 1));

// Atlas images: hashed files on disk, except shrubs, which is inlined as a data URL.
for (const name of Object.keys(wanted)) {
  if (name === 'shrubs') continue;
  const file = files.find(f => f.startsWith(name + '-') && f.endsWith('.png'));
  fs.copyFileSync(path.join(src, file), path.join(out, 'assets', `${name}.png`));
}
// Ability icons: a plain grid of 16 px cells, a row per champion and a column per slot, with no descriptor.
fs.copyFileSync(path.join(src, files.find(f => /^ability-atlas-.*\.png$/.test(f))), path.join(out, 'assets', 'ability-atlas.png'));
const shrubVar =/"\.\/foliage\/shrubs\.png":\s*([\w$]+)/.exec(bundle)[1];
const shrubUrl = new RegExp(`[,;\\s]${shrubVar.replace('$', '\\$')}=\`(data:image/png;base64,[^\`]+)\``).exec(bundle)[1];
fs.writeFileSync(path.join(out, 'assets', 'shrubs.png'), Buffer.from(shrubUrl.split(',')[1], 'base64'));

// Champion splash art (1920x1080).
for (const f of files) {
  const m = /^([a-z_]+(?:-2s)?)-[\w-]{8}\.png$/.exec(f);
  if (m && !/atlas|icon|placeholder/.test(f)) fs.copyFileSync(path.join(src, f), path.join(out, 'assets', 'splash', `${m[1].replace(/-2s$/, '')}.png`));
}

fs.copyFileSync(path.join(src, files.find(f => /^ground\.worker-.*\.js$/.test(f))), path.join(out, 'vendor', 'ground.worker.js'));
console.log('descriptors:', Object.keys(descriptors).join(', '));
console.log('sprite groups:', Object.keys(sprites).join(', '));
console.log('palette:', palette);
console.log('constants:', constants);
