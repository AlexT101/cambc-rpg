import type { Container, Renderer } from 'pixi.js';
import { runcheck, settle, type Internals, type Quad, type Tagged } from '../../src/game/runs';

/**
 * A dev check of `src/game/runs.ts`, loaded by main.tsx on the dev server with `?runcheck` in the URL (README,
 * "Checking performance"): each frame the outdoor layer's draw order was rebuilt, and every third that it was updated
 * in place, the group's batches and buffers and each static quad's in-place offsets are compared with a stock
 * rebuild's of the same frame, into `window.__runcheck`. `?runcheck=stock` checks Pixi against itself.
 */

interface Batcher { attributeSize: number; indexSize: number; attributeBuffer: { uint32View: Uint32Array }; indexBuffer: Uint16Array | Uint32Array; uid: number }
interface Instr { renderPipeId: string; action?: string; start?: number; size?: number; blendMode?: string; topology?: string; textures?: { count: number; textures: { uid: number }[] }; batcher?: Batcher }
interface Group { instructionSet: { uid: number; instructionSize: number; instructions: Instr[] }; root: Container; structureDidChange: boolean }

/** An instruction made afresh each build, by its fields: objects by identity, the rest by value. */
const ids = new WeakMap<object, number>();
let nextId = 0;
function shallow(x: object) {
  return Object.entries(x).map(([k, v]) => `${k}=${v && typeof v === 'object' ? `#${ids.get(v) ?? (ids.set(v, ++nextId), nextId)}` : String(v)}`).join(' ');
}

function snapshot(renderer: Renderer, group: Group, layer: Container) {
  const batchers = (renderer.renderPipes as unknown as { batch: { _batchersByInstructionSet: Record<number, Record<string, Batcher>> } }).batch._batchersByInstructionSet[group.instructionSet.uid];
  const buffers: Record<string, [Uint32Array, Uint32Array]> = {};
  for (const k in batchers) {
    const b = batchers[k];
    buffers[k] = [b.attributeBuffer.uint32View.slice(0, b.attributeSize), Uint32Array.from(b.indexBuffer.subarray(0, b.indexSize))];
  }
  const is = group.instructionSet, instr: unknown[] = [];
  for (let i = 0; i < is.instructionSize; i++) {
    const x = is.instructions[i];
    instr.push(x.renderPipeId === 'batch'
      ? `batch ${x.action} ${x.start} ${x.size} ${x.blendMode} ${x.topology} ${x.batcher!.uid} [${Array.from({ length: x.textures!.count }, (_, j) => x.textures!.textures[j].uid)}]`
      : shallow(x));
  }
  // Where each static quad would be updated in place.
  const quads: string[] = [];
  for (const c of layer.children as Tagged[]) for (const s of c._piece?.quads ?? []) {
    settle(s);
    const q = (s as unknown as Internals)._gpuData[renderer.uid] as (Quad & { _batch: { textures: { ids: Record<number, number> } } }) | undefined;
    quads.push(q ? `${q._attributeStart} ${q._textureId} ${(q._batcher as Batcher)?.uid} ${q._batch?.textures.ids[q.texture._source.uid]}` : '-');
  }
  return { buffers, instr, quads };
}

function differ(a: ReturnType<typeof snapshot>, b: ReturnType<typeof snapshot>): string | null {
  for (const k of new Set([...Object.keys(a.buffers), ...Object.keys(b.buffers)])) {
    const x = a.buffers[k], y = b.buffers[k];
    if (!x || !y) return `batcher ${k} missing`;
    for (let n = 0; n < 2; n++) {
      if (x[n].length !== y[n].length) return `${k} ${n ? 'index' : 'attribute'} size ${x[n].length} vs ${y[n].length}`;
      for (let i = 0; i < x[n].length; i++) if (x[n][i] !== y[n][i]) return `${k} ${n ? 'index' : 'attribute'} word ${i}: ${x[n][i]} vs ${y[n][i]}`;
    }
  }
  if (a.instr.length !== b.instr.length) return `instructions ${a.instr.length} vs ${b.instr.length}`;
  for (let i = 0; i < a.instr.length; i++) if (a.instr[i] !== b.instr[i]) return `instruction ${i}: ${String(a.instr[i])} vs ${String(b.instr[i])}`;
  for (let i = 0; i < a.quads.length; i++) if (a.quads[i] !== b.quads[i]) return `quad ${i}: ${a.quads[i]} vs ${b.quads[i]}`;
  return null;
}

/** Each rebuild of the layer's group, and every third update of it in place. */
function checkRuns(renderer: Renderer, layer: Container) {
  const mode = new URLSearchParams(location.search).get('runcheck');
  if (mode === null) return;
  const stats = { builds: 0, updates: 0, checked: 0, mismatches: 0, first: [] as string[] };
  (window as unknown as { __runcheck: typeof stats }).__runcheck = stats;
  const own = layer as unknown as { collectRenderablesSimple?: unknown };
  if (mode === 'stock') delete own.collectRenderablesSimple;
  const ours = own.collectRenderablesSimple;
  const system = renderer.renderGroup as unknown as { _buildInstructions(g: Group, r: Renderer): void; _updateRenderables(g: Group): void };
  const build = system._buildInstructions, update = system._updateRenderables;
  let busy = false;
  const check = (group: Group, what: string) => {
    busy = true;
    stats.checked++;
    const a = snapshot(renderer, group, layer);
    delete own.collectRenderablesSimple;
    // Pixi sets each batchable itself.
    for (const c of layer.children as Tagged[]) if (c._piece) c._piece.run = null;
    build.call(system, group, renderer);
    const b = snapshot(renderer, group, layer);
    if (ours) own.collectRenderablesSimple = ours;
    // Ours again, so the frames to come update its packing in place.
    build.call(system, group, renderer);
    const c = snapshot(renderer, group, layer);
    const d = differ(a, b) ?? differ(c, b);
    if (d) { stats.mismatches++; if (stats.first.length < 5) stats.first.push(`${what} ${stats.builds}/${stats.updates}: ${d}`); }
    busy = false;
  };
  system._buildInstructions = function (g, r) {
    build.call(this, g, r);
    if (busy || g !== (layer as unknown as { parentRenderGroup: Group | null }).parentRenderGroup) return;
    stats.builds++;
    check(g, 'build');
  };
  system._updateRenderables = function (g) {
    update.call(this, g);
    if (busy || g !== (layer as unknown as { parentRenderGroup: Group | null }).parentRenderGroup) return;
    if (++stats.updates % 3) return;
    check(g, 'update');
  };
}

runcheck.layer = checkRuns;
