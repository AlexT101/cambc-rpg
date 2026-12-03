// Builds our bot's draft model for the map table (src/game/table/draft.wasm): scripts/draft/shim.cc around the
// bot's own map_features.cc and draft_model.h, with the bot's WASI SDK and flags (the competition repo's cmake/CMakeLists.txt, in commit f6f5e91).
//   node scripts/build-draft.mjs [--bot DIR]     (default references/finals, our final submission, whose draft code
//   is our main bot charybdis's, byte for byte; WASI_SDK overrides the SDK's path)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const bot = path.resolve(ROOT, args.includes('--bot') ? args[args.indexOf('--bot') + 1] : 'references/finals');
const src = path.join(bot, 'src', 'draft');
const sdk = process.env.WASI_SDK ?? (() => {
  const base = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), '.local', 'share'), 'cambc');
  const found = fs.existsSync(base) ? fs.readdirSync(base).filter(d => /^wasi-sdk-\d+$/.test(d)).sort() : [];
  if (!found.length) throw new Error(`no wasi-sdk under ${base}: build a bot with cambc once, or set WASI_SDK`);
  return path.join(base, found.at(-1));
})();
const sysroot = path.join(sdk, 'share', 'wasi-sysroot');
const out = path.join(ROOT, 'src', 'game', 'table', 'draft.wasm');
const clang = path.join(sdk, 'bin', process.platform === 'win32' ? 'clang++.exe' : 'clang++');
const flags = [
  '--target=wasm32-wasip1', `--sysroot=${sysroot}`, '-isystem', path.join(sysroot, 'include', 'wasm32-wasip1', 'eh', 'c++', 'v1'),
  '-O3', '-DNDEBUG', '-std=c++20', '-msimd128', '-mbulk-memory', '-mbulk-memory-opt', '-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false',
  '-I', src, path.join(HERE, 'draft', 'shim.cc'), '-o', out,
  '-mexec-model=reactor', '--no-wasm-opt', `-L${path.join(sysroot, 'lib', 'wasm32-wasip1', 'eh')}`, '-lunwind', '-Wl,--strip-all',
];
const r = spawnSync(clang, flags, { encoding: 'utf8' });
if (r.status !== 0) { console.error(r.stderr || r.error); process.exit(1); }
console.log(`${path.relative(ROOT, out)}: ${fs.statSync(out).size} bytes from ${path.relative(ROOT, src)}`);
