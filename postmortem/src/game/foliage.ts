import { Container, Sprite, Texture, type Renderer } from 'pixi.js';
import type { Atlases } from './atlas';
import { hash, mixColor, rng } from './noise';
import { Sheet } from './sheet';
import { checkRuns, collectInRuns, staticPiece } from './runs';
import { FIRST_ID, MAX_BLADES, SwayTexture } from './sway';
import { boxOf, fixed, removeMany } from './zorder';
import { Tile, type Island, type World } from './world';

/** World pixels per tile; characters are drawn at 40 source pixels per tile, as in the visualiser. */
export const B = 50;
const CHAR_SCALE = B / 40;
/** A chunk's side in world pixels: with `cull`, the layer holds only the chunks the view reaches. */
const CHUNK = 4 * B;
/** How far from the player a blade is pressed aside, in world pixels (vertical distance counting 1.4 times). */
const REACH = B * 0.95;

interface Blade {
  sprite: Sprite;
  x: number;
  y: number;
  baseScaleX: number;
  amplitude: number;
  speed: number;
  timeOffset: number;
  /** 0..1, eased toward 1 while the player stands close. */
  push: number;
  pushDir: number;
  inBush: boolean;
  /** Where the gusts' wave reaches it: (x + 0.6 y) / 9 tiles. */
  waveAt: number;
  /** With the sway on the GPU, its id there (0 for none), and whether the CPU sways it for now instead. */
  id: number;
  onCpu: boolean;
  /** Something added to its skew since Foliage last swayed it (`claim`). */
  held: boolean;
}

/**
 * Pre-tinted blade frames, added to `sheet` (their indices returned, by frame then tint). The visualiser tints each
 * white blade and fades it toward the bush's base colour near the root: weight = (1 - height)^curve.
 */
function bakeBlades(image: HTMLImageElement | ImageBitmap, atlases: Atlases, sheet: Sheet, tints: number[], fade: number, curve: number): number[][] {
  const frames = atlases.shrubs();
  const src = document.createElement('canvas');
  src.width = image.width;
  src.height = image.height;
  // Read back frame by frame: kept on the CPU, where readbacks are cheap.
  const sctx = src.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(image, 0, 0);
  let top = 0;
  return frames.map(f => {
    const pixels = sctx.getImageData(0, top, f.width, f.height);
    top += f.height;
    return tints.map(tint => {
      const out = new ImageData(f.width, f.height);
      for (let y = 0; y < f.height; y++) {
        const h = 1 - (y + 0.5) / f.height;
        const weight = Math.pow(1 - h, curve);
        for (let x = 0; x < f.width; x++) {
          const i = (y * f.width + x) * 4;
          const a = pixels.data[i + 3];
          if (!a) continue;
          for (const [k, s] of [[0, 16], [1, 8], [2, 0]] as const) {
            const tinted = (pixels.data[i + k] * ((tint >> s) & 255)) / 255;
            out.data[i + k] = tinted + (((fade >> s) & 255) - tinted) * weight;
          }
          out.data[i + 3] = a;
        }
      }
      const c = document.createElement('canvas');
      c.width = f.width;
      c.height = f.height;
      c.getContext('2d')!.putImageData(out, 0, 0);
      return sheet.add(c);
    });
  });
}

export class Foliage {
  readonly blades: Blade[] = [];
  /** With `cull`, the blades by chunk (by root), and the range of chunks in the layer, inclusive. */
  private chunks: Map<number, Blade[]> | null = null;
  /** With `cull`, other fixed pieces of the layer (walls) by the chunk of their root, culled with the blades. */
  private held = new Map<number, Container[]>();
  private shown = { x0: 0, y0: 0, x1: -1, y1: -1 };
  /** With the sway on the GPU (`gpu`): its parameters there, and the blades the CPU sways meanwhile. */
  private swayTexture: SwayTexture | null = null;
  private onCpu = new Set<Blade>();
  private renderer: Renderer | null = null;
  private last = { time: 0, player: { x: -1e9, y: -1e9 }, view: { x0: 0, y0: 0, x1: -1, y1: -1 } };

  /**
   * `cull` keeps only the blades in chunks the view reaches in the layer, so a large world's tens of thousands of
   * them don't weigh on every sort and rebuild of its draw order. Without it, the blades stay in the layer, where
   * their owner may move them.
   */
  constructor(world: World, atlases: Atlases, shrubImage: HTMLImageElement | ImageBitmap, private layer: Container, seed = 3, cull = false) {
    if (cull) {
      this.chunks = new Map();
      // Its rebuilds collect the blades and walls in runs (`runs.ts`).
      collectInRuns(layer);
    }
    // Every island's blades on one sheet, so the layer's blades batch together whatever their island, frame or tint.
    const sheet = new Sheet(), steps = 8;
    const baked = world.islands.map(island => {
      const { theme } = island, pal = theme.palette;
      const bushTints = Array.from({ length: steps }, (_, i) => mixColor(theme.bushTintMin, theme.bushTintMax, i / (steps - 1)));
      // Loose tufts on open grass, between the painted grass's shade and highlight.
      const tuftTints = Array.from({ length: 4 }, (_, i) => mixColor(pal.grass, pal.highlight, 0.35 + i * 0.2));
      return {
        bush: bakeBlades(shrubImage, atlases, sheet, bushTints, theme.bushBase, atlases.data.constants.BUSH_FADE_CURVE),
        tufts: bakeBlades(shrubImage, atlases, sheet, tuftTints, pal.shade, 3),
      };
    });
    const textures = sheet.build(), of = (rows: number[][]) => rows.map(r => r.map(i => textures[i]));
    world.islands.forEach((island, n) => this.plant(world, island, atlases, of(baked[n].bush), of(baked[n].tufts), layer, seed));
    // Each chunk's blades by their zIndex (their y), in planted order where equal, so those coming in are sorted runs
    // for the layer's sort: Pixi's sort is stable, so the order drawn is the one they would have had in planted order.
    if (this.chunks) for (const list of this.chunks.values()) list.sort((a, b) => a.y - b.y);
  }

  /** With `cull`, puts the chunks the view reaches in the layer and takes out those it has left. */
  private cull(view: { x0: number; y0: number; x1: number; y1: number }) {
    const x0 = Math.floor(view.x0 / CHUNK), y0 = Math.floor(view.y0 / CHUNK), x1 = Math.floor(view.x1 / CHUNK), y1 = Math.floor(view.y1 / CHUNK);
    const was = this.shown;
    if (x0 === was.x0 && y0 === was.y0 && x1 === was.x1 && y1 === was.y1) return;
    const within = (r: typeof was, cx: number, cy: number) => cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1;
    const now = { x0, y0, x1, y1 };
    // Taken out together, in one pass over the layer.
    const gone = new Set<Container>();
    for (let cy = was.y0; cy <= was.y1; cy++) for (let cx = was.x0; cx <= was.x1; cx++) {
      if (within(now, cx, cy)) continue;
      for (const b of this.chunks!.get(chunkKey(cx, cy)) ?? []) if (!b.sprite.destroyed) gone.add(b.sprite);
      for (const c of this.held.get(chunkKey(cx, cy)) ?? []) gone.add(c);
    }
    if (gone.size) removeMany(this.layer, gone);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      if (within(was, cx, cy)) continue;
      for (const b of this.chunks!.get(chunkKey(cx, cy)) ?? []) if (!b.sprite.destroyed) this.layer.addChild(b.sprite);
      for (const c of this.held.get(chunkKey(cx, cy)) ?? []) this.layer.addChild(c);
    }
    this.shown = now;
  }

  /**
   * A piece of the layer that never moves, rooted (its zIndex's point) at x, y and drawing nothing below its root or
   * left of x, and no more than a tile right of x or 1.5 tiles above its root: with `cull` it is in the layer only
   * while the view reaches its root's chunk, as the blades are. The view reaches a tile past the screen each way and
   * two below, so such a piece is never seen with its chunk out. Without `cull`, it goes in the layer for good.
   */
  hold(c: Container, x: number, y: number) {
    if (!this.chunks) { this.layer.addChild(c); return; }
    staticPiece(c);
    // Fixed, so a mover may lag past it as past a blade, and static, so rebuilds collect it in runs (`runs.ts`).
    fixed(c, boxOf(c));
    const k = chunkKey(Math.floor(x / CHUNK), Math.floor(y / CHUNK));
    (this.held.get(k) ?? this.held.set(k, []).get(k)!).push(c);
    const r = this.shown, cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK);
    if (cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1) this.layer.addChild(c);
  }

  /** One island's bushes and tufts, tinted by its theme as the visualiser's bush factory tints them. */
  private plant(world: World, island: Island, atlases: Atlases, bush: Texture[][], tufts: Texture[][], layer: Container, seed: number) {
    const C = atlases.data.constants;
    const frames = atlases.shrubs();
    const steps = bush[0].length;
    const X0 = island.x0, Y0 = island.y0, X1 = X0 + island.width, Y1 = Y0 + island.height;
    const mine = (tx: number, ty: number) => world.islandAt(tx + 0.5, ty + 0.5) === island;
    // Seeded per tile, so a tile's blades don't change when an island's rectangle grows.
    let rand = rng(seed);
    const reseed = (tx: number, ty: number, pass: number) => { rand = rng(hash(tx - world.origin.x, ty - world.origin.y, seed + pass) * 4294967296); };

    const add = (tex: Texture, frameIndex: number, x: number, y: number, inBush: boolean, scale: number) => {
      const f = frames[frameIndex];
      const s = new Sprite(tex);
      s.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
      const flip = rand() < 0.5 ? -1 : 1;
      s.scale.set(CHAR_SCALE * scale * flip, CHAR_SCALE * scale);
      s.position.set(x, y);
      s.zIndex = y;
      // Whatever its sway: skew leans the blade about its root by up to its height either way.
      if (this.chunks) {
        const w = Math.abs(s.scale.x) * f.width * Math.max(s.anchor.x, 1 - s.anchor.x), h = s.scale.y * f.height * Math.max(s.anchor.y, 1 - s.anchor.y);
        fixed(s, { x0: x - w - h - 1, y0: y - h - 1, x1: x + w + h + 1, y1: y + h + 1 });
        staticPiece(s);
      }
      const blade: Blade = {
        sprite: s, x, y, baseScaleX: s.scale.x,
        // The visualiser's ranges, in tile units at the blade tip, as an angle.
        amplitude: (0.025 + rand() * 0.025) * 1.6,
        speed: 0.3 + rand() * 0.4,
        timeOffset: rand() * 20,
        push: 0, pushDir: 0, inBush, waveAt: (x + y * 0.6) / (B * 9), id: 0, onCpu: false, held: false,
      };
      this.blades.push(blade);
      const chunks = this.chunks;
      if (!chunks) { layer.addChild(s); return; }
      // Into the layer once the view reaches its chunk.
      const k = chunkKey(Math.floor(x / CHUNK), Math.floor(y / CHUNK));
      (chunks.get(k) ?? chunks.set(k, []).get(k)!).push(blade);
    };

    // Bushes: blades round the tile's edge, as the visualiser's bush factory lays them out.
    const count = C.BUSH_SHRUB_COUNT, padding = C.BUSH_PADDING;
    for (let ty = Y0; ty < Y1; ty++) for (let tx = X0; tx < X1; tx++) {
      if (world.at(tx, ty) !== Tile.Bush || !mine(tx, ty)) continue;
      reseed(tx, ty, 1);
      const u = rand();
      // Fisher–Yates: a random comparator in sort() gives different orders from the same rand once V8 optimises it.
      const order = Array.from({ length: count }, (_, i) => i % frames.length);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      for (let i = 0; i < count + 2; i++) {
        const a = (u + (i + rand()) / (count + 2)) * Math.PI * 2;
        const cos = Math.cos(a), sin = Math.sin(a);
        const m = (0.8 + rand() * 0.2) / Math.max(Math.abs(cos), Math.abs(sin));
        const half = 0.5 - padding;
        const fi = order[i % order.length];
        add(bush[fi][Math.floor(rand() * steps)], fi, (tx + 0.5 + cos * m * half) * B, (ty + 0.62 + sin * m * half * 0.8) * B, true, 0.62);
      }
      // A few in the middle so a bush reads as a clump.
      for (let i = 0; i < 3; i++) {
        const fi = Math.floor(rand() * 3);
        add(bush[fi][Math.floor(rand() * steps)], fi, (tx + 0.25 + rand() * 0.5) * B, (ty + 0.3 + rand() * 0.5) * B, true, 0.62);
      }
    }
    // Sparse tufts on open grass, thinner near walls.
    for (let ty = Y0; ty < Y1; ty++) for (let tx = X0; tx < X1; tx++) {
      if (world.at(tx, ty) !== Tile.Ground || world.entityAt(tx, ty) >= 0 || !mine(tx, ty)) continue;
      reseed(tx, ty, 2);
      if (rand() > 0.22) continue;
      const n = 1 + Math.floor(rand() * 3);
      const cx = tx + 0.2 + rand() * 0.6, cy = ty + 0.25 + rand() * 0.6;
      for (let i = 0; i < n; i++) {
        const fi = rand() < 0.5 ? 1 : rand() < 0.5 ? 3 : 2;
        add(tufts[fi][Math.floor(rand() * 4)], fi, (cx + (rand() - 0.5) * 0.3) * B, (cy + (rand() - 0.5) * 0.2) * B, false, 0.45 + rand() * 0.15);
      }
    }
  }

  /**
   * With `cull`, hands the blades' sway to the GPU where the renderer can (`sway.ts`): each blade then stays upright
   * on the CPU, packed once, unless it is pressed or shaken. Before the first frame.
   */
  gpu(renderer: Renderer) {
    if (this.chunks) checkRuns(renderer, this.layer);
    if (!this.chunks || this.blades.length > MAX_BLADES || !SwayTexture.supported(renderer)) return;
    this.renderer = renderer;
    // A batch's vertices are in its render group's space: the layer's parent's (the level's view), so a root's y there
    // is its own plus the layer's. Were the layer, or a part of it, a render group of its own, this would be wrong.
    this.swayTexture = new SwayTexture(renderer, this.blades.map(b => ({ ...b, y: b.y + this.layer.y })));
    this.blades.forEach((b, i) => { b.id = FIRST_ID + i; this.toGpu(b); });
  }

  /** With the game: the sway's texture freed, and Pixi's own shader for every batch again. */
  release() {
    this.swayTexture?.destroy();
    this.swayTexture = null;
  }

  /** The blade's id in its packed quad, which the shader reads; repacked at the next frame. */
  private setId(b: Blade, id: number) {
    const s = b.sprite as unknown as { _roundPixels: number; _gpuData: Record<number, { roundPixels: number } | undefined>; onViewUpdate(): void };
    s._roundPixels = id;
    const packed = s._gpuData[this.renderer!.uid];
    if (packed) packed.roundPixels = id;
    s.onViewUpdate();
  }

  /** Its push stays as the CPU left it: settled, it leans the blade by nothing to see, and decays on if it comes back. */
  private toGpu(b: Blade) {
    b.onCpu = false;
    b.sprite.skew.x = 0;
    this.setId(b, b.id);
  }

  private toCpu(b: Blade) {
    b.onCpu = true;
    this.onCpu.add(b);
    this.setId(b, 0);
  }

  /**
   * Before something adds to a blade's skew this frame, after Foliage.update (a rustle, a shiver): with the sway on
   * the GPU, the CPU takes the blade over, swayed as of this frame, until it has settled.
   */
  claim(b: Blade) {
    if (!this.swayTexture || b.sprite.destroyed) return;
    b.held = true;
    if (b.onCpu) return;
    this.toCpu(b);
    this.sway(b, this.last.time, 0, this.last.player, this.last.view);
  }

  /** Sway, wind gusts rolling across the island, and blades parting round the player. */
  update(time: number, dt: number, player: { x: number; y: number }, view: { x0: number; y0: number; x1: number; y1: number }) {
    const k = 1 - Math.exp(-dt * 10);
    if (this.swayTexture) {
      this.cull(view);
      this.swayTexture.update(time);
      // Kept for `claim`, as copies: the caller fills the same point and rect again each frame.
      const last = this.last;
      last.time = time; last.player.x = player.x; last.player.y = player.y;
      last.view.x0 = view.x0; last.view.y0 = view.y0; last.view.x1 = view.x1; last.view.y1 = view.y1;
      // The blades within reach of the player go to the CPU, to be pressed aside.
      const x0 = Math.floor((player.x - REACH) / CHUNK), x1 = Math.floor((player.x + REACH) / CHUNK);
      const y0 = Math.floor((player.y - REACH) / CHUNK), y1 = Math.floor((player.y + REACH) / CHUNK);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
        for (const b of this.chunks!.get(chunkKey(cx, cy)) ?? []) {
          if (b.onCpu || b.sprite.destroyed) continue;
          const dx = b.x - player.x, dy = (b.y - player.y) * 1.4;
          if (dx < REACH && dx > -REACH && dy < REACH && dy > -REACH && Math.hypot(dx, dy) < REACH) this.toCpu(b);
        }
      }
      for (const b of this.onCpu) {
        if (b.sprite.destroyed) { this.onCpu.delete(b); continue; }
        this.sway(b, time, k, player, view);
        // Back to the GPU once settled: nothing pressing it, its push all but gone (a bush blade's alpha back to 1, as
        // the CPU sway brings it in a few seconds: below 1 by any amount it packs as 254 of 255), nothing shaking it.
        const far = (b.x - player.x) ** 2 + ((b.y - player.y) * 1.4) ** 2 >= REACH * REACH;
        // Out of view the sway leaves it be, so its push never settles: unseen and unpressed, it goes back as it is at rest.
        if (far && !b.held && (b.x < view.x0 || b.x > view.x1 || b.y < view.y0 || b.y > view.y1)) { b.push = 0; if (b.inBush) b.sprite.alpha = 1; }
        const settled = (b.inBush ? 1 - 0.6 * b.push === 1 : Math.abs(b.push) < 1e-4) && !b.held && far;
        b.held = false;
        if (settled) { this.onCpu.delete(b); this.toGpu(b); }
      }
      return;
    }
    if (this.chunks) {
      this.cull(view);
      const r = this.shown;
      for (let cy = r.y0; cy <= r.y1; cy++) for (let cx = r.x0; cx <= r.x1; cx++)
        for (const b of this.chunks.get(chunkKey(cx, cy)) ?? []) if (!b.sprite.destroyed) this.sway(b, time, k, player, view);
      return;
    }
    for (const b of this.blades) this.sway(b, time, k, player, view);
  }

  /**
   * One blade's frame: outside the view it rests, still drawn, as toggling `visible` would rebuild the draw order
   * (the view reaches a tile past the screen, two below, farther than a blade, so a resting one is never seen).
   */
  private sway(b: Blade, time: number, k: number, player: { x: number; y: number }, view: { x0: number; y0: number; x1: number; y1: number }) {
    if (b.x < view.x0 || b.x > view.x1 || b.y < view.y0 || b.y > view.y1) return;
    const wave = Math.sin(time * 0.55 - b.waveAt);
    const gust = wave > 0 ? 1 + 2.2 * Math.pow(wave, 4) : 1;
    const phase = (time + b.timeOffset) * b.speed * Math.PI * 2;
    let skew = b.amplitude * gust * Math.sin(phase) + 0.03 * (gust - 1);

    // Out of reach on either axis, the distance needn't be measured: nothing presses.
    const dx = b.x - player.x, dy = (b.y - player.y) * 1.4;
    const near = dx < REACH && dx > -REACH && dy < REACH && dy > -REACH ? Math.max(0, 1 - Math.hypot(dx, dy) / REACH) : 0;
    if (near > 0 || b.push !== 0) {
      b.push += (near - b.push) * k;
      if (near > 0) b.pushDir = dx >= 0 ? 1 : -1;
      // Away from the player: a blade to its right leans right.
      skew -= b.push * 0.55 * b.pushDir;
    }
    // Positive skew.x moves the tip left (anchor at the root): Pixi's skew puts sin(skew.x) times the height above
    // the anchor on x, and above the anchor is negative y.
    b.sprite.skew.x = skew;
    // Bushes thin out round a champion inside them, like the visualiser's bush windows; a tuft stays at 1.
    if (b.inBush) b.sprite.alpha = 1 - 0.6 * b.push;
  }
}

function chunkKey(cx: number, cy: number) { return (cy + 1024) * 4096 + cx + 1024; }
