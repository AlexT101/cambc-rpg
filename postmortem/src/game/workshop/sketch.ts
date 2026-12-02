import type { Texture } from 'pixi.js';
import { canvasTexture } from '../pixelart';
import { hash } from '../noise';
import { TEAM } from '../table/mini';
import { T, type Attempt, type Frame } from './commission';

/**
 * One attempt painted on the easel's canvas, stage by stage: after each stage the canvas shows the generator's grid
 * exactly as that stage left it. Only the order in which a stage's changed tiles appear is ours (strokes for walls,
 * holes opening from their middles, bushes stippled, a carve running out from the spawn, camps by group, the
 * mirror's half scraped back and repainted from the axis out), and how long each stage takes.
 */

/**
 * The easel's canvas: at most `w` by `h` art pixels with its edge, a tile a whole number of them (1 to 4), as many as
 * fit. A map the easel shows well comes out at least `long` pixels on its longer side and no more than `aspect` times
 * as long as it is wide; the books commission only those (`painter.worker.js` draws a fresh seed for any other).
 */
export const EASEL_BOX = { w: 160, h: 136, long: 84, aspect: 1.8 };
export const cellFor = (w: number, h: number) => Math.max(1, Math.min(4, Math.floor(Math.min((EASEL_BOX.w - 2) / w, (EASEL_BOX.h - 2) / h))));
export const easelFits = (w: number, h: number) => Math.max(w, h) * cellFor(w, h) >= EASEL_BOX.long && Math.max(w, h) / Math.min(w, h) <= EASEL_BOX.aspect;

/** A flat palette for the canvas: the visualiser's themes' grounds, our own paint for the rest. */
export interface Palette { ground: number; bush: number; bushLit: number; wall: number; wallLit: number; hole: number; holeLip: number }
export const PALETTES: Palette[] = [
  // Meadow, snow, autumn, barren, slate.
  { ground: 0x7d8c34, bush: 0x3f5a26, bushLit: 0x4f6e2c, wall: 0x4a4752, wallLit: 0x6d6876, hole: 0x15141b, holeLip: 0x8a6544 },
  { ground: 0xe6edf3, bush: 0x6f9a52, bushLit: 0x8db56e, wall: 0x52606e, wallLit: 0x7a8a9a, hole: 0x1a2030, holeLip: 0xb4c6d6 },
  { ground: 0xc97a3e, bush: 0x8b3516, bushLit: 0xa7491c, wall: 0x4f3a36, wallLit: 0x6e5249, hole: 0x1c1110, holeLip: 0xf49237 },
  { ground: 0xcdb660, bush: 0x8c7b3e, bushLit: 0xa8964f, wall: 0x5d5448, wallLit: 0x80745f, hole: 0x1f1a12, holeLip: 0xdbc773 },
  { ground: 0x97b5cf, bush: 0x5866a5, bushLit: 0x6f7fc0, wall: 0x3c4a5c, wallLit: 0x5d6f86, hole: 0x10141f, holeLip: 0xb2cce3 },
];
/** The canvas before paint: primed linen, and its edge. */
export const PRIMER = 0xf1e9d6, PRIMER_EDGE = 0xd6cab0;
const ALTAR = { body: 0x9a74e8, light: 0xe2d4ff, dark: 0x5d3fa8 };
/** Camps as small glyphs, by type: body, light, dark. */
const CAMP: Record<string, [number, number, number]> = {
  wolf: [0xb9b6c4, 0xe9e7f0, 0x6b6878],
  elk: [0xb07438, 0xe0a865, 0x6a4220],
  golem: [0x8f8a76, 0xc4bea6, 0x56523f],
  monolith: [0x4d3f7a, 0x9d8ce0, 0x271f42],
  gem_cluster: [0xf060c8, 0xffc0ef, 0x9a2c7c],
  gold_cluster: [0xf0c040, 0xfff0a0, 0x9c7414],
};
const TEAM_LIGHT = [0x8cc0ff, 0xf5a09d], TEAM_DARK = [0x1f5cc0, 0xa8302d];

/** How a stage's changes appear. */
type Reveal = 'wash' | 'tiles' | 'mirror' | 'carve' | 'camps' | 'spawn' | 'scan' | 'hold';

/** A stage on the timeline: its frame, the one before, how long it takes, and when each changed tile shows (0 to 1). */
interface Beat {
  frame: Frame;
  prev: Frame | null;
  reveal: Reveal;
  dur: number;
  tiles: Int32Array;
  at: Float32Array;
  /** Camps that come or go, and when (0 to 1). */
  camps: { key: number; type: string | null; at: number }[];
}

const STAGE_TIME: Record<string, [number, number]> = {
  // [least, most] seconds; in between by how many tiles change.
  spec: [1.0, 1.0], design: [1.6, 2.6], terrain: [1.2, 2.4], barriers: [0.8, 1.4], mask: [0.8, 1.3], holes: [0.9, 1.6], bushes: [0.9, 1.5],
  mirror: [2.2, 2.2], connect: [0.8, 1.4], spawn: [0.8, 0.8], camps: [1.2, 1.6], altars: [0.8, 1.0], sites: [1.0, 1.4], post_spawn: [1.0, 1.6],
  evaluate: [1.5, 1.5], reach: [0.6, 0.6],
};
/** Seconds the canvas holds after a stage before the next begins. */
const HOLD = 0.28;

export class Sketch {
  readonly w: number;
  readonly h: number;
  readonly k: number;
  /** The canvas in art pixels, its edge included. */
  readonly cw: number;
  readonly ch: number;
  readonly canvas: HTMLCanvasElement;
  readonly texture: Texture;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private shown: Int8Array;
  private camps = new Map<number, { type: string; since: number }>();
  private spawns: Frame['spawns'] = null;
  /** The last frame's spawns compared with those shown. */
  private spawnsSeen: Frame['spawns'] = null;
  /** How many of the spawns show: team A's first, then its mirror. */
  private spawnCount = 0;
  private beats: Beat[] = [];
  /** Seconds from the start of the attempt at which each beat starts. */
  private starts: number[] = [];
  readonly length: number;
  private beat = 0;
  private applied = 0;
  /** The mirror's half scraped back to primer, and the line it is repainted up to, while it runs. */
  private mirrorWipe: { half: Uint8Array; front: number } | null = null;
  private scan = -1;
  /** When each tile was last painted (seconds, the game's clock): fresh paint shows a step paler a moment. */
  private wet: Float32Array;
  /** How far the canvas has been wiped back toward primer, 0 to 1 (a rejected attempt). */
  private wiped = 0;
  /** How far the mirror's scrape has run, 0 to 1. */
  private scrape = 0;
  private dirty = true;
  /** Each tile's kind as `draw` last found it. */
  private kinds: Int8Array | null = null;
  /** The image's pixels as words. */
  private px: Uint32Array | null = null;

  /** `cell`: art pixels a tile, if not the easel's (`cellFor`). */
  constructor(readonly attempt: Attempt, private palette: Palette, speed = 1, cell?: number) {
    const s = attempt.spec;
    this.w = s.width; this.h = s.height; this.k = cell ?? cellFor(this.w, this.h);
    this.cw = this.w * this.k + 2; this.ch = this.h * this.k + 2;
    this.canvas = Object.assign(document.createElement('canvas'), { width: this.cw, height: this.ch });
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(this.cw, this.ch);
    this.texture = canvasTexture(this.canvas);
    this.shown = new Int8Array(this.w * this.h).fill(-1);
    this.wet = new Float32Array(this.w * this.h).fill(-1e9);
    let prev: Frame | null = null, t = 0;
    for (const f of attempt.frames) {
      const b = this.plan(f, prev);
      b.dur /= speed;
      this.beats.push(b);
      this.starts.push(t);
      t += b.dur + HOLD / speed;
      prev = f;
    }
    this.length = t;
    this.draw();
  }

  /** The stage painting at `t` seconds in (or the last), and how far through it is. */
  stageAt(t: number): { stage: string; frame: Frame; p: number } {
    let i = 0;
    while (i + 1 < this.beats.length && this.starts[i + 1] <= t) i++;
    const b = this.beats[i];
    return { stage: b.frame.stage, frame: b.frame, p: Math.min(1, Math.max(0, (t - this.starts[i]) / b.dur)) };
  }

  private mirrorOf(i: number) {
    const x = i % this.w, y = (i - x) / this.w, s = this.attempt.spec.symmetry;
    const mx = s === 'vertical' ? x : this.w - 1 - x, my = s === 'horizontal' ? y : this.h - 1 - y;
    return my * this.w + mx;
  }

  /** A beat's timing: which tiles change, and when each shows. */
  private plan(f: Frame, prev: Frame | null): Beat {
    const W = this.w, n = W * this.h, changed: number[] = [];
    for (let i = 0; i < n; i++) if (!prev || prev.t[i] !== f.t[i]) changed.push(i);
    const key = (x: number, y: number) => y * W + x;
    const before = new Map((prev?.camps ?? []).map(c => [key(c[1], c[2]), c[0]]));
    const after = new Map(f.camps.map(c => [key(c[1], c[2]), c[0]]));
    const campChanges: Beat['camps'] = [];
    for (const [k, type] of after) if (before.get(k) !== type) campChanges.push({ key: k, type, at: 0 });
    for (const k of before.keys()) if (!after.has(k)) campChanges.push({ key: k, type: null, at: 0 });
    const stage = f.stage;
    const reveal: Reveal = stage === 'spec' ? 'wash' : stage === 'mirror' ? 'mirror' : stage === 'connect' ? 'carve' : stage === 'evaluate' ? 'scan'
      : stage === 'spawn' ? 'spawn' : campChanges.length && !changed.length ? 'camps' : changed.length ? 'tiles' : campChanges.length ? 'camps' : 'hold';
    const at = new Float32Array(changed.length);
    const jitter = (i: number) => hash(i % W, Math.floor(i / W), 431);
    if (reveal === 'wash') {
      // Primer to ground: a wash down the canvas, its front ragged.
      changed.forEach((i, j) => { at[j] = 0.85 * (Math.floor(i / W) / this.h) + 0.15 * jitter(i); });
    } else if (reveal === 'mirror') {
      // From the axis out: the replaced half's tiles by their distance from it.
      changed.forEach((i, j) => { at[j] = this.fromAxis(i); });
    } else if (reveal === 'carve') {
      const d = this.walk(f, prev);
      let most = 1;
      for (const i of changed) if (d[i] > most) most = d[i];
      changed.forEach((i, j) => { at[j] = d[i] >= 0 ? d[i] / most : jitter(i); });
    } else if (reveal === 'spawn' || reveal === 'tiles') {
      const kinds = new Map<number, number[]>();
      for (const i of changed) { const kk = f.t[i]; kinds.set(kk, [...(kinds.get(kk) ?? []), i]); }
      const when = new Map<number, number>();
      for (const [kind, tiles] of kinds) this.order(kind, tiles, when);
      // A tile and its mirror changed together show together (the generator's `set` paints both).
      changed.forEach((i, j) => {
        const m = this.mirrorOf(i), low = Math.min(i, m);
        at[j] = (low !== i && when.has(low) && f.t[low] === f.t[i] ? when.get(low) : when.get(i)) ?? 0;
      });
    }
    // Camps by group (touching ones together), groups one after another; spawns after their tiles.
    if (campChanges.length) {
      const groups = this.groups(campChanges.map(c => c.key)), total = groups.length;
      const start = reveal === 'camps' ? 0 : 0.5, span = 1 - start;
      groups.forEach((g, r) => { for (const k of g) campChanges.find(c => c.key === k)!.at = start + (span * 0.85 * r) / Math.max(1, total - 1) * (total > 1 ? 1 : 0); });
    }
    const [lo, hi] = STAGE_TIME[stage] ?? [0.5, 1.0];
    const dur = lo + (hi - lo) * Math.min(1, (changed.length + 8 * campChanges.length) / 900);
    const order = changed.map((_, j) => j).sort((a, b) => at[a] - at[b]);
    return {
      frame: f, prev, reveal, dur,
      tiles: Int32Array.from(order.map(j => changed[j])), at: Float32Array.from(order.map(j => at[j])),
      camps: campChanges.sort((a, b) => a.at - b.at),
    };
  }

  /** How far a tile of the mirror's replaced half lies from the axis, 0 to 1. */
  private fromAxis(i: number) {
    const x = i % this.w, y = (i - x) / this.w, s = this.attempt.spec.symmetry;
    if (s === 'horizontal') return (x + 0.5 - this.w / 2) / (this.w / 2);
    return (y + 0.5 - this.h / 2) / (this.h / 2);
  }

  /** The replaced half: the higher-index tile of every mirror pair, which `symmetrize` copies the lower one onto. */
  private replacedHalf(): Uint8Array {
    const half = new Uint8Array(this.w * this.h);
    for (let i = 0; i < half.length; i++) if (this.mirrorOf(i) < i) half[i] = 1;
    return half;
  }

  /** Steps on foot from team A's spawn over the frame's walkable tiles (-1 unreached). */
  private walk(f: Frame, prev: Frame | null): Int32Array {
    const W = this.w, H = this.h, d = new Int32Array(W * H).fill(-1), q: number[] = [];
    const s = f.spawns?.[0] ?? prev?.spawns?.[0];
    if (!s) return d;
    for (let y = s[1]; y < s[1] + s[3]; y++) for (let x = s[0]; x < s[0] + s[2]; x++) { d[y * W + x] = 0; q.push(y * W + x); }
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % W, y = (i - x) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, j = ny * W + nx;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < W && ny < H && d[j] < 0 && (f.t[j] === T.Ground || f.t[j] === T.Bush)) { d[j] = d[i] + 1; q.push(j); }
      }
    }
    return d;
  }

  /** Touching (8-connected) runs of tiles, from a list of indices. */
  private groups(list: number[]): number[][] {
    const W = this.w, set = new Set(list), seen = new Set<number>(), out: number[][] = [];
    for (const s of list) {
      if (seen.has(s)) continue;
      const g = [s];
      seen.add(s);
      for (let h = 0; h < g.length; h++) {
        const i = g[h], x = i % W, y = (i - x) / W;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const j = (y + dy) * W + x + dx;
          if ((dx || dy) && x + dx >= 0 && x + dx < W && set.has(j) && !seen.has(j)) { seen.add(j); g.push(j); }
        }
      }
      out.push(g);
    }
    return out;
  }

  /**
   * When each tile of one kind shows. Walls in strokes (each run grown from one end), holes opening from their
   * middles, bushes stippled, cleared ground dabbed, altars and spawns one by one; runs one after another.
   */
  private order(kind: number, tiles: number[], when: Map<number, number>) {
    const W = this.w;
    if (kind === T.Bush || kind === T.Ground) {
      for (const i of tiles) when.set(i, 0.75 * hash(i % W, Math.floor(i / W), kind === T.Bush ? 433 : 437) + 0.25 * ((i % W) / W));
      return;
    }
    const runs = this.groups(tiles);
    // A shuffled order of runs, so strokes go down all over the canvas.
    const rank = runs.map((r, k) => [hash(r[0] % W, Math.floor(r[0] / W), 439), k]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
    const total = runs.length, lead = total > 1 ? 0.6 : 0, span = 1 - lead;
    rank.forEach((k, r) => {
      const run = runs[k], start = (lead * r) / Math.max(1, total - 1);
      let seed = run[0];
      if (kind === T.Hole) {
        // From the tile nearest the run's middle.
        const cx = run.reduce((s, i) => s + (i % W), 0) / run.length, cy = run.reduce((s, i) => s + Math.floor(i / W), 0) / run.length;
        seed = run.reduce((b, i) => (Math.hypot((i % W) - cx, Math.floor(i / W) - cy) < Math.hypot((b % W) - cx, Math.floor(b / W) - cy) ? i : b), run[0]);
      }
      const depth = this.spread(run, seed), most = Math.max(1, ...depth.values());
      for (const i of run) when.set(i, start + (span * (depth.get(i) ?? 0)) / most);
    });
  }

  /** Steps from `seed` through a run, 8-connected. */
  private spread(run: number[], seed: number): Map<number, number> {
    const W = this.w, set = new Set(run), d = new Map<number, number>([[seed, 0]]), q = [seed];
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % W, y = (i - x) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (y + dy) * W + x + dx;
        if ((dx || dy) && x + dx >= 0 && x + dx < W && set.has(j) && !d.has(j)) { d.set(j, d.get(i)! + 1); q.push(j); }
      }
    }
    return d;
  }

  /** Paints up to `t` seconds into the attempt; time only runs forward. */
  update(t: number, time: number) {
    while (this.beat < this.beats.length) {
      // Each stage eases: it gathers pace, then settles into its last strokes.
      const b = this.beats[this.beat], lin = (t - this.starts[this.beat]) / b.dur, p = lin <= 0 || lin >= 1 ? lin : ease(lin);
      if (p < 0) break;
      if (b.reveal === 'mirror') {
        // The replaced half is scraped back to primer over the first third, then repainted from the axis out.
        this.mirrorWipe ??= { half: this.replacedHalf(), front: -1 };
        const front = p < 0.32 ? -1 : Math.min(1.0001, (p - 0.32) / 0.68), scrape = Math.min(1, p / 0.32);
        if (front !== this.mirrorWipe.front || scrape !== this.scrape) { this.mirrorWipe.front = front; this.scrape = scrape; this.dirty = true; }
      }
      if (b.reveal === 'scan') {
        const s = p >= 1 ? -1 : p;
        if (s !== this.scan) { this.scan = s; this.dirty = true; }
      }
      while (this.applied < b.tiles.length && b.at[this.applied] <= p) {
        const i = b.tiles[this.applied++];
        this.shown[i] = b.frame.t[i];
        this.wet[i] = time;
        this.dirty = true;
      }
      for (const c of b.camps) {
        if (c.at > p || (c.type !== null && this.camps.get(c.key)?.type === c.type) || (c.type === null && !this.camps.has(c.key))) continue;
        if (c.type === null) this.camps.delete(c.key);
        else this.camps.set(c.key, { type: c.type, since: time });
        this.dirty = true;
      }
      // Each frame's spawns compared once, not every frame the beat runs.
      if (b.frame.spawns && b.frame.spawns !== this.spawnsSeen) {
        this.spawnsSeen = b.frame.spawns;
        if (JSON.stringify(this.spawns) !== JSON.stringify(b.frame.spawns)) { this.spawns = b.frame.spawns; this.spawnCount = b.reveal === 'spawn' ? 0 : 2; this.dirty = true; }
      }
      // A new spawn shows team A's, then its mirror.
      const count = b.reveal !== 'spawn' ? 2 : p >= 0.55 ? 2 : p >= 0.15 ? 1 : 0;
      if (this.spawns && count > this.spawnCount) { this.spawnCount = count; this.dirty = true; }
      if (p < 1) break;
      // Done with this beat: whatever it changed now shows, exactly as the stage left it.
      for (let i = 0; i < this.shown.length; i++) if (this.shown[i] !== b.frame.t[i]) { this.shown[i] = b.frame.t[i]; this.wet[i] = time; this.dirty = true; }
      if (b.reveal === 'mirror') { this.mirrorWipe = null; this.scrape = 0; this.dirty = true; }
      if (b.reveal === 'scan') { this.scan = -1; this.dirty = true; }
      this.beat++;
      this.applied = 0;
    }
    // Camps just placed flash pale a moment; fresh paint dries.
    for (const c of this.camps.values()) if (time - c.since < 0.25) { this.dirty = true; break; }
    if (!this.dirty) for (let i = 0; i < this.wet.length; i++) if (time - this.wet[i] < WET) { this.dirty = true; break; }
    if (this.dirty) this.draw(time);
  }

  /** Jumps to the end: the last frame as it stands. */
  finish(time: number) { this.update(Infinity, time - 10); }

  /** Where the evaluation's sweep is, 0 to 1 across the canvas, or -1. */
  get sweep() { return this.scan; }

  /** A rejected attempt wiped back toward primer, `p` 0 to 1, in dithered steps from its edges in. */
  wipe(p: number, time: number) {
    if (p === this.wiped) return;
    this.wiped = p;
    this.draw(time);
  }

  private draw(time = 0) {
    this.dirty = false;
    const { w: W, h: H, k, cw, ch } = this, d = this.img.data, pal = this.palette;
    const put = (x: number, y: number, c: number) => {
      if (x < 0 || y < 0 || x >= cw || y >= ch) return;
      const j = (y * cw + x) * 4;
      d[j] = (c >> 16) & 255; d[j + 1] = (c >> 8) & 255; d[j + 2] = c & 255; d[j + 3] = 255;
    };
    // The canvas's edge, its south and east sides in shade.
    for (let x = 0; x < cw; x++) { put(x, 0, x === cw - 1 ? PRIMER_EDGE : PRIMER); put(x, ch - 1, PRIMER_EDGE); }
    for (let y = 1; y < ch - 1; y++) { put(0, y, PRIMER); put(cw - 1, y, PRIMER_EDGE); }
    const wipe = this.mirrorWipe;
    const kindAt = (tx: number, ty: number): number => {
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) return -2;
      const i = ty * W + tx;
      if (wipe && wipe.half[i]) {
        // Scraped back (the scrape runs in from the far edge), then repainted from the axis out.
        const dist = this.fromAxis(i);
        if (wipe.front < 0) return dist > 1 - this.scrape ? -1 : this.shown[i];
        return dist < wipe.front ? this.beats[this.beat].frame.t[i] : -1;
      }
      return this.shown[i];
    };
    const spawnTeam = (tx: number, ty: number) => {
      if (!this.spawns) return -1;
      for (let s = 0; s < this.spawnCount; s++) { const r = this.spawns[s]; if (tx >= r[0] && tx < r[0] + r[2] && ty >= r[1] && ty < r[1] + r[3]) return s; }
      return -1;
    };
    // Each tile's kind once, as each pixel of a lit lip reads the tile above's.
    const kinds = (this.kinds ??= new Int8Array(W * H));
    // Each pixel written whole, its four bytes in one.
    const px = (this.px ??= new Uint32Array(d.buffer, d.byteOffset, cw * ch));
    for (let ty = 0, i = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++, i++) kinds[i] = kindAt(tx, ty);
    for (let ty = 0, i = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++, i++) {
      const kind = kinds[i], team = kind >= 0 ? spawnTeam(tx, ty) : -1, above = ty > 0 ? kinds[i - W] : -2;
      const age = time - this.wet[i], wet = kind >= 0 && age < WET;
      for (let v = 0; v < k; v++) for (let u = 0; u < k; u++) {
        const x = 1 + tx * k + u, y = 1 + ty * k + v;
        let c: number;
        if (kind < 0) c = PRIMER;
        else if (team >= 0) {
          // Spawns in team colour, ringed a step darker where there is room.
          const edge = k >= 3 && (u === 0 || v === 0 || u === k - 1 || v === k - 1) && spawnTeam(tx + (u === 0 ? -1 : u === k - 1 ? 1 : 0), ty + (v === 0 ? -1 : v === k - 1 ? 1 : 0)) !== team;
          c = edge ? TEAM_DARK[team] : k >= 2 && u === 0 && v === 0 ? TEAM_LIGHT[team] : TEAM[team];
        } else if (kind === T.Wall) c = k >= 2 && v === 0 && above !== T.Wall ? pal.wallLit : pal.wall;
        else if (kind === T.Hole) c = k >= 2 && v === 0 && above !== T.Hole && above >= 0 ? pal.holeLip : pal.hole;
        else if (kind === T.Bush) c = k >= 2 && (u + v + tx + ty) % 2 === 0 ? pal.bushLit : pal.bush;
        else if (kind === T.Altar) c = altarPx(k, u, v);
        else c = pal.ground;
        // Fresh paint a step paler, drying back over WET seconds in dithered steps.
        if (wet && bayer4(x, y) < 1 - age / WET) c = pale(c);
        px[y * cw + x] = word(c);
      }
    }
    for (const [key, camp] of this.camps) {
      const tx = key % W, ty = (key - tx) / W;
      if (kindAt(tx, ty) < 0) continue;
      const pale = time - camp.since < 0.25;
      glyph(camp.type, k, (u, v, c) => put(1 + tx * k + u, 1 + ty * k + v, pale ? 0xfff8e8 : c));
    }
    // The evaluation's sweep: a projected line of light crossing the canvas, a bright leading edge and a glow
    // trailing behind it in dithered steps.
    if (this.scan >= 0) {
      const trail = Math.max(10, Math.round(cw * 0.3)), lead = Math.round(-2 + this.scan * (cw + trail + 2));
      for (let y = 1; y < ch - 1; y++) for (let x = Math.max(1, lead - trail); x <= Math.min(cw - 2, lead + 1); x++) {
        const behind = lead - x, a = behind < 0 ? 0.5 : behind < 2 ? 0.75 : 0.42 * (1 - behind / trail);
        if (behind >= 2 && bayer4(x, y) > a / 0.42) continue;
        const j = (y * cw + x) * 4, k = behind >= 2 ? 0.3 : a;
        for (let c = 0; c < 3; c++) d[j + c] = Math.round(d[j + c] + (SWEEP[c] - d[j + c]) * k);
      }
    }
    // A rejected canvas scraped back to primer from its edges in, in dithered steps.
    if (this.wiped > 0) {
      for (let y = 1; y < ch - 1; y++) for (let x = 1; x < cw - 1; x++) {
        const edge = Math.min(x, y, cw - 1 - x, ch - 1 - y) / (Math.min(cw, ch) / 2);
        if (this.wiped * 1.6 - edge * 0.6 <= bayer4(x, y)) continue;
        const j = (y * cw + x) * 4;
        d[j] = (PRIMER >> 16) & 255; d[j + 1] = (PRIMER >> 8) & 255; d[j + 2] = PRIMER & 255;
      }
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.texture.source.update();
  }
}

/** Seconds fresh paint shows paler. */
const WET = 0.22;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)) * 0.75 + t * 0.25;
/** The sweep's light. */
const SWEEP = [255, 250, 228];
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer4 = (x: number, y: number) => (BAYER4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
/** An opaque colour as the word holding its four bytes in an image's order (red first in memory). */
const LITTLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const word = (c: number) => (LITTLE ? (0xff000000 | ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255)) >>> 0 : ((c << 8) | 255) >>> 0);
/** A colour in fresh paint, a step paler: made once a colour. */
const PALE = new Map<number, number>();
function pale(c: number) {
  let p = PALE.get(c);
  if (p === undefined) PALE.set(c, (p = mix(c, 0xfff6e0, 0.32)));
  return p;
}
function mix(a: number, b: number, t: number) {
  const ch = (c: number, s: number) => (c >> s) & 255;
  return [16, 8, 0].reduce((o, s) => o | (Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t) << s), 0);
}

/** An altar's pixel at (u, v) of a k-pixel tile: violet, a pale heart, dark at its foot. */
function altarPx(k: number, u: number, v: number): number {
  if (k <= 1) return ALTAR.body;
  if (k === 2) return u === 0 && v === 0 ? ALTAR.light : ALTAR.body;
  const mid = (k - 1) / 2;
  if (Math.abs(u - mid) + Math.abs(v - mid) <= 0.6 * (k / 3)) return ALTAR.light;
  return v === k - 1 ? ALTAR.dark : ALTAR.body;
}

/**
 * A camp's glyph on its tile: a dot at one pixel a tile; a lit block at two; at three and four a diamond for gem and
 * gold clusters, a rounded body for monsters, each lit at its upper west.
 */
function glyph(type: string, k: number, put: (u: number, v: number, c: number) => void) {
  const [body, light, dark] = CAMP[type] ?? CAMP.wolf;
  const cluster = type === 'gem_cluster' || type === 'gold_cluster';
  if (k === 1) { put(0, 0, body); return; }
  if (k === 2) { put(0, 0, light); put(1, 0, body); put(0, 1, body); put(1, 1, dark); return; }
  if (k === 3) {
    const cells = cluster ? [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] : [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]];
    for (const [u, v] of cells) put(u, v, u + v <= (cluster ? 1 : 0) ? light : u + v >= 3 ? dark : body);
    return;
  }
  // Four: a diamond 4 across (two middle columns full), or a body with its corners off.
  for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) {
    const inside = cluster ? Math.abs(u - 1.5) + Math.abs(v - 1.5) <= 2 : !((u === 0 || u === 3) && (v === 0 || v === 3));
    if (!inside) continue;
    put(u, v, u + v <= (cluster ? 2 : 1) ? light : u + v >= 5 ? dark : body);
  }
}
