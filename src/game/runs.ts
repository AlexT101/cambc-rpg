import { Container, DefaultBatcher, Sprite, SpritePipe, type Renderer, type Texture } from 'pixi.js';
import { DEV } from '../dev';
import { patchPixi } from './pixi-internals';

/**
 * A lighter rebuild of a sorted layer's draw order. Pixi collects each sprite on its own: a blend mode pushed and
 * popped, its batchable looked up and handed to the batcher, its quad packed when the batch breaks. The outdoor layer
 * holds about 1,600 static pieces (blades and walls) among the units and effects, and in a fight its order is drawn
 * again on about a third of frames, mostly for effects passing one another. Here, as the layer is collected, each
 * span of consecutive static pieces drawing from one texture source goes to the batcher as one element, a `Run`, whose
 * packing packs each of its quads where Pixi would have. Everything else (units, effects, a piece changed since the
 * last rebuild) is collected as Pixi would. The pieces stay the layer's children, sorted as before, so the order, the
 * batches and every byte handed to the GPU are Pixi's own.
 *
 * Relies on Pixi 8.23's internals: `collectRenderables` calling `collectRenderablesSimple`, `ViewContainer`'s collect
 * (a blend push, `addRenderable`, a pop), the blend pipe emitting nothing between two normal sprites, `Batcher.break`
 * packing a non-quad element by `packAttributes` and `packIndex`, and `BatchableSprite`'s `_attributeStart`,
 * `_batcher`, `_textureId` and `_batch`, which its in-place update and texture check read.
 */

/** A BatchableSprite, as the batcher and the sprite pipe use it. */
interface Quad {
  texture: Texture;
  _attributeStart: number;
  _indexStart: number;
  _batcher: unknown;
  _textureId: number;
  _batch: unknown;
}

interface Piece {
  /** The sprites it draws, in order: the piece itself, or a wall's quarters (its children, live). */
  quads: Sprite[];
  /** A container holding the quads, or null for a sprite. */
  wall: Container | null;
  /**
   * As last packed, for the renderer `uid` (-1 for none): each quad's batchable and texture source, its 24 words (with
   * no texture id) in `words` from `at`, and what they were packed from, in `ticks` from `tick`: each quad's change
   * ticks, then the wall's, then the layer's.
   */
  uid: number;
  quad: Quad[];
  source: unknown[];
  /** The one texture source of all its quads, or null. */
  only: unknown;
  at: number;
  tick: number;
  /** Space for this many quads in `words` and `ticks`. */
  room: number;
  /**
   * Where the last rebuild put its quads: the run, and the place in it of quad 0 (null if it didn't, or `split`, its
   * quads in more than one run, each batchable then set as it was packed).
   */
  run: Run | null;
  place: number;
  split: boolean;
  /** Its quads settled since (bit k for quad k): once settled, a batchable is Pixi's to change (a texture check's id). */
  settled: number;
}

type Tagged = Container & { _piece?: Piece };
/** A static piece's quad: its piece, and which. */
type Member = Sprite & { _quadOf?: Piece; _quadAt?: number };

interface Internal {
  parentRenderLayer: unknown;
  globalDisplayStatus: number;
  includeInBuild: boolean;
  isSimple: boolean;
  sortableChildren: boolean;
  sortDirty: boolean;
  children: Container[];
  _didContainerChangeTick: number;
  _didViewChangeTick: number;
}
interface Internals extends Internal {
  didViewUpdate: boolean;
  groupBlendMode: string;
  renderPipeId: string;
  _gpuData: Record<number, Quad | undefined>;
}

/** Every piece's packed words and ticks, so the pieces of a rebuild sit together. */
let words = new Uint32Array(24 * 4096), wordsUsed = 0;
let ticks = new Float64Array(3 * 4096), ticksUsed = 0;
function room(p: Piece, n: number) {
  if (p.room >= n) return;
  if (wordsUsed + 24 * n > words.length) { const w = new Uint32Array(words.length * 2); w.set(words); words = w; }
  if (ticksUsed + 2 * n + 3 > ticks.length) { const t = new Float64Array(ticks.length * 2); t.set(ticks); ticks = t; }
  p.at = wordsUsed;
  p.tick = ticksUsed;
  wordsUsed += 24 * n;
  ticksUsed += 2 * n + 3;
  p.room = n;
}

/** Quad indices, 4k + (0, 1, 2, 0, 2, 3), shared by every run and grown as needed. */
let indices = new Uint32Array(0);
function quadIndices(quads: number) {
  if (indices.length >= quads * 6) return indices;
  const n = Math.max(quads, indices.length / 6 * 2, 1024);
  indices = new Uint32Array(n * 6);
  for (let k = 0; k < n; k++) indices.set([4 * k, 4 * k + 1, 4 * k + 2, 4 * k, 4 * k + 2, 4 * k + 3], 6 * k);
  return indices;
}

/** Consecutive static quads drawing from one texture source, handed to the default batcher as one element. */
class Run {
  readonly batcherName = 'default';
  readonly topology = 'triangle-list';
  readonly packAsQuad = false;
  readonly blendMode = 'normal';
  texture!: Texture;
  /** In vertices and indices, as the batcher counts them. */
  attributeSize = 0;
  indexSize = 0;
  indices = indices;
  readonly indexOffset = 0;
  readonly attributeOffset = 0;
  // Set by the batcher.
  _attributeStart = 0;
  _indexStart = 0;
  _batcher: unknown = null;
  _textureId = 0;
  _batch: { textures: unknown } | null = null;
  /** Its quads: spans of pieces, the piece and its quads from..to (exclusive). */
  readonly pieces: Piece[] = [];
  readonly from: number[] = [];
  readonly to: number[] = [];
  quads = 0;
  /** For a quad's texture check between rebuilds (`checkAndUpdateTexture`), which reads its batch's textures. */
  get textures() { return this._batch!.textures; }
}

/** A quad's batchable as Pixi would have left it at the last rebuild, from its run. */
function settle(q: Member) {
  const p = q._quadOf!, r = p.run, bit = 1 << q._quadAt!;
  if (!r || p.split || p.settled & bit) return;
  p.settled |= bit;
  const k = p.place + q._quadAt!, b = p.quad[q._quadAt!];
  b._attributeStart = r._attributeStart + 24 * k;
  b._indexStart = r._indexStart + 6 * k;
  b._batcher = r._batcher;
  b._textureId = r._textureId;
  b._batch = r;
}

type Pack = (el: unknown, f32: Float32Array, u32: Uint32Array, index: number, textureId: number) => void;
const proto = DefaultBatcher.prototype as unknown as { packAttributes: Pack; packQuadAttributes: Pack };
const packAttributes = proto.packAttributes;
patchPixi('DefaultBatcher.prototype.packAttributes (runs.ts)', () => {
  proto.packAttributes = function (this: typeof proto, el, f32, u32, index, textureId) {
    if (!(el instanceof Run)) { packAttributes.call(this, el, f32, u32, index, textureId); return; }
    // Each quad's words where Pixi would have packed them, its texture id in the high half of each vertex's last word
    // (the low half is its round-pixels field, sway.ts's blade id), as packQuadAttributes writes them.
    const id = textureId << 16, { pieces, from, to } = el, w = words;
    let at = el._indexStart;
    for (let n = 0; n < pieces.length; n++) {
      const p = pieces[n];
      for (let k = from[n], o = p.at + 24 * k; k < to[n]; k++, index += 24, at += 6) {
        for (let j = 0; j < 24; j += 6, o += 6) {
          u32[index + j] = w[o];
          u32[index + j + 1] = w[o + 1];
          u32[index + j + 2] = w[o + 2];
          u32[index + j + 3] = w[o + 3];
          u32[index + j + 4] = w[o + 4];
          u32[index + j + 5] = id | w[o + 5];
        }
        if (!p.split) continue;
        const q = p.quad[k];
        q._attributeStart = index;
        q._indexStart = at;
        q._batcher = this;
        q._textureId = textureId;
        q._batch = el;
      }
    }
  };
});

// The other quads' batchables are set only when Pixi next reads them: to update one in place, or check its texture.
type SpritePipeProto = { updateRenderable(s: Member): void; validateRenderable(s: Member): boolean };
const spritePipe = SpritePipe.prototype as unknown as SpritePipeProto;
const { updateRenderable, validateRenderable } = spritePipe;
patchPixi('SpritePipe.prototype.updateRenderable, validateRenderable (runs.ts)', () => {
  spritePipe.updateRenderable = function (this: SpritePipeProto, s) { if (s._quadOf) settle(s); updateRenderable.call(this, s); };
  spritePipe.validateRenderable = function (this: SpritePipeProto, s) { if (s._quadOf) settle(s); return validateRenderable.call(this, s); };
});

/** Marks a child of a layer collected by `collectRuns` as a static piece: a sprite, or a container of sprites. */
export function staticPiece(c: Container) {
  const p: Piece = {
    quads: c instanceof Sprite ? [c] : c.children as Sprite[], wall: c instanceof Sprite ? null : c,
    uid: -1, quad: [], source: [], only: null, at: 0, tick: 0, room: 0, run: null, place: 0, split: false, settled: 0,
  };
  (c as Tagged)._piece = p;
  p.quads.forEach((s, k) => { (s as Member)._quadOf = p; (s as Member)._quadAt = k; });
}

/** What Pixi's collect would do anyway for every child it collects, unseen by the change ticks. */
const plain = (c: Internal) => !c.parentRenderLayer && c.includeInBuild && c.isSimple;

/** Whether the piece is as it was last packed, for this renderer and with the layer as it was. */
function fresh(p: Piece, uid: number, layerTick: number) {
  if (p.uid !== uid) return false;
  const t = ticks, quads = p.quads as unknown as Internal[];
  let j = p.tick;
  for (let k = 0; k < quads.length; k++, j += 2) {
    const s = quads[k];
    if (s._didContainerChangeTick !== t[j] || s._didViewChangeTick !== t[j + 1] || !plain(s)) return false;
  }
  const w = p.wall as unknown as Internal | null;
  // A quarter's zIndex set marks the wall's children for sorting, unseen by the ticks.
  if (w && (w._didContainerChangeTick !== t[j] || w._didViewChangeTick !== t[j + 1] || !plain(w) || (w.sortableChildren && w.sortDirty))) return false;
  return t[j + 2] === layerTick;
}

/**
 * Whether Pixi's collect of the piece would do nothing but collect each quad as a plain, unchanged, normal sprite it
 * has packed before; if so, packs it afresh, from what Pixi would pack it from.
 */
function pack(p: Piece, uid: number, layerTick: number) {
  const ok = (c: Internal) => plain(c) && c.globalDisplayStatus >= 7 && !(c.sortableChildren && c.sortDirty);
  const quads = p.quads as unknown as Internals[], w = p.wall as unknown as Internal | null;
  p.uid = -1;
  if (w && !ok(w)) return false;
  for (const s of quads) {
    if (!ok(s) || s.didViewUpdate || s.children.length || s.groupBlendMode !== 'normal' || s.renderPipeId !== 'sprite' || !s._gpuData[uid]) return false;
  }
  room(p, quads.length);
  const f32 = new Float32Array(words.buffer);
  p.quad.length = p.source.length = 0;
  let j = p.tick;
  quads.forEach((s, k) => {
    const q = s._gpuData[uid]!;
    proto.packQuadAttributes(q, f32, words, p.at + k * 24, 0);
    p.quad.push(q);
    p.source.push(q.texture._source);
    ticks[j++] = s._didContainerChangeTick;
    ticks[j++] = s._didViewChangeTick;
  });
  if (w) { ticks[j++] = w._didContainerChangeTick; ticks[j++] = w._didViewChangeTick; }
  else j += 2;
  ticks[j] = layerTick;
  p.only = p.source.every(x => x === p.source[0]) ? p.source[0] : null;
  p.uid = uid;
  return true;
}

interface Pipes {
  blendMode: { _isAdvanced: boolean; pushBlendMode(r: unknown, mode: string, is: unknown): void; popBlendMode(is: unknown): void };
  batch: { addToBatch(el: unknown, is: unknown): void };
}

/** A layer's runs, reused from one rebuild to the next. */
const pools = new WeakMap<Container, Run[]>();

function collectRuns(this: Container, is: unknown, renderer: Renderer, currentLayer: unknown) {
  // The canvas renderer draws only quads (its batch adaptor skips other elements): as Pixi would there.
  if (renderer.name === 'canvas') { for (const c of this.children) c.collectRenderables(is as never, renderer, currentLayer as never); return; }
  const pool = pools.get(this)!, children = this.children as Tagged[], uid = renderer.uid;
  const layerTick = (this as unknown as Internal)._didContainerChangeTick;
  const { blendMode: blend, batch } = renderer.renderPipes as unknown as Pipes;
  let run: Run | null = null, source: unknown = null, used = 0;
  // As Pixi's collect of each quad would: its blend pushed, the quad added, its blend popped. Between two normal
  // sprites, the pop and the next push change nothing, so a run pushes once and pops once.
  const flush = () => {
    const r = run!;
    r.attributeSize = r.quads * 4;
    r.indexSize = r.quads * 6;
    r.indices = quadIndices(r.quads);
    batch.addToBatch(r, is);
    blend.popBlendMode(is);
    run = null;
  };
  const start = (p: Piece, k: number) => {
    const r = run = pool[used] ??= new Run();
    used++;
    r.pieces.length = r.from.length = r.to.length = r.quads = 0;
    r.texture = p.quad[k].texture;
    source = p.source[k];
    blend.pushBlendMode(p.quads[k], 'normal', is);
    return r;
  };
  for (let i = 0; i < children.length; i++) {
    const c = children[i], p = c._piece;
    if (!p) {
      if (run) flush();
      c.collectRenderables(is as never, renderer, currentLayer as never);
      continue;
    }
    if ((run || !blend._isAdvanced) && (fresh(p, uid, layerTick) || pack(p, uid, layerTick))) {
      const n = p.quads.length;
      if (p.only !== null) {
        // All its quads in one run.
        if (run && p.only !== source) flush();
        const r: Run = run ?? start(p, 0);
        p.run = r;
        p.place = r.quads;
        p.split = false;
        p.settled = 0;
        r.pieces.push(p);
        r.from.push(0);
        r.to.push(n);
        r.quads += n;
        continue;
      }
      p.run = null;
      p.split = true;
      for (let k = 0; k < n; k++) {
        if (run && p.source[k] !== source) flush();
        const r: Run = run ?? start(p, k), last = r.pieces.length - 1;
        if (last >= 0 && r.pieces[last] === p) r.to[last] = k + 1;
        else { r.pieces.push(p); r.from.push(k); r.to.push(k + 1); }
        r.quads++;
      }
      continue;
    }
    // Pixi sets its batchables itself.
    p.run = null;
    if (run) flush();
    c.collectRenderables(is as never, renderer, currentLayer as never);
  }
  if (run) flush();
  // Spare runs let go of what they held.
  for (let i = used; i < pool.length && pool[i].pieces.length; i++) pool[i].pieces.length = 0;
}

/** Has the layer's rebuilds collect its static pieces in runs. */
export function collectInRuns(layer: Container) {
  pools.set(layer, []);
  (layer as unknown as { collectRenderablesSimple: typeof collectRuns }).collectRenderablesSimple = collectRuns;
}

// --- A dev check (?runcheck): each frame the layer's draw order was rebuilt, and every third, the outdoor group's
// --- batches and buffers are compared with a stock rebuild's. ?runcheck=stock checks Pixi against itself.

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

/** With ?runcheck in the URL: each rebuild of the layer's group, and every third update of it in place. */
export function checkRuns(renderer: Renderer, layer: Container) {
  const mode = new URLSearchParams(location.search).get('runcheck');
  if (!DEV || mode === null) return;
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
