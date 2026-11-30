import { Container, Sprite, Texture, TilingSprite } from 'pixi.js';
import { B } from './foliage';
import { clamp, fbm, periodicFbm } from './noise';
import type { World } from './world';

const FOG_BASE = 0x171b22;
/** Mask pixels per tile. */
const S = 6;

function mistTexture(seed: number, threshold: number): Texture {
  const N = 256, period = 4;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = periodicFbm((x / N) * period, (y / N) * period, period, seed, 5);
    const a = clamp((v - threshold) / 0.3, 0, 1);
    const i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = a * a * 255;
  }
  ctx.putImageData(img, 0, 0);
  return Texture.from(c);
}

/** Fog grid margin past the world, in tiles, so the band over the void isn't clipped at its edge. */
const MARGIN = 8;
/** The band over the void fades out this many tiles past hidden land (plus or minus the wobble). */
const BAND = 4.5;
const WOBBLE = 1.6;
/** The mask's blur, in its own pixels. */
const BLUR = S * 1.1;
/**
 * How far, in cells, a cell's cover reaches into the blurred mask: the blur's reach (its box passes span under 3
 * sigma) and the upscale's cell, with room to spare. A redraw recomputes this far round the cells that changed, from
 * cells as far again, so the redrawn region comes out as a redraw of the whole mask would, but for the canvas blur's
 * rounding, which shifts with the drawn area's size: a level or two of alpha on a few hundred of its pixels.
 */
const REACH = 5;

/**
 * Fog of war: a dark base with two layers of drifting mist, cut to a soft mask whose edge is broken up with
 * noise. It covers hidden land and spills over the void around it in a band that fades out a few tiles away, so
 * its outline doesn't give the coast away; as the coast is explored the band recedes with it.
 */
export class FogOfWar {
  private gw: number;
  private gh: number;
  private cover: Float32Array;
  private target: Float32Array;
  private wobble: Float32Array;
  private small = document.createElement('canvas');
  private large = document.createElement('canvas');
  private grain: Float32Array;
  private maskTexture: Texture;
  private content = new Container();
  private base = new Sprite(Texture.WHITE);
  private mistA: TilingSprite;
  private mistB: TilingSprite;
  private dirty = true;
  /** The cells whose cover changed since the last redraw, inclusive; empty when x0 > x1. */
  private dx0 = 0;
  private dy0 = 0;
  private dx1 = -1;
  private dy1 = -1;
  private smallImage: ImageData;
  private maskSprite: Sprite;
  /** Per cell: land (fixed), hidden land, hidden land in the row two either side, and distance; for `retarget`. */
  private land: Uint8Array;
  private hidden: Uint8Array;
  private rows: Uint8Array;
  private dist: Float32Array;

  constructor(private world: World, parent: Container) {
    this.gw = world.width + 2 * MARGIN;
    this.gh = world.height + 2 * MARGIN;
    const n = this.gw * this.gh;
    this.cover = new Float32Array(n);
    this.target = new Float32Array(n);
    this.wobble = new Float32Array(n);
    this.land = new Uint8Array(n);
    this.hidden = new Uint8Array(n);
    this.rows = new Uint8Array(n);
    this.dist = new Float32Array(n);
    for (let gy = 0; gy < this.gh; gy++) for (let gx = 0; gx < this.gw; gx++)
      this.land[gy * this.gw + gx] = world.isLand(gx - MARGIN, gy - MARGIN) ? 1 : 0;
    for (let gy = 0; gy < this.gh; gy++) for (let gx = 0; gx < this.gw; gx++)
      this.wobble[gy * this.gw + gx] = (fbm((gx - world.origin.x) / 3.5, (gy - world.origin.y) / 3.5, 77, 3) - 0.5) * 2 * WOBBLE;
    this.small.width = this.gw;
    this.small.height = this.gh;
    this.smallImage = new ImageData(this.gw, this.gh);
    this.smallImage.data.fill(255);
    this.markAll();
    this.large.width = this.gw * S;
    this.large.height = this.gh * S;
    // Static noise that frays the mask's edge into wisps.
    this.grain = new Float32Array(this.large.width * this.large.height);
    for (let y = 0; y < this.large.height; y++) for (let x = 0; x < this.large.width; x++)
      this.grain[y * this.large.width + x] = fbm((x - world.origin.x * S) / (S * 1.3), (y - world.origin.y * S) / (S * 1.3), 41, 3) - 0.5;

    this.maskTexture = Texture.from(this.large);
    const mask = new Sprite(this.maskTexture);
    mask.scale.set(B / S);
    mask.position.set(-MARGIN * B, -MARGIN * B);
    this.maskSprite = mask;

    // Sized to the view each frame: the mask renders a texture as large as what it masks.
    const content = this.content;
    this.base.tint = FOG_BASE;
    content.addChild(this.base);
    const w = B, h = B;
    this.mistA = new TilingSprite({ texture: mistTexture(5, 0.45), width: w, height: h });
    this.mistA.tileScale.set((B * 14) / 256);
    this.mistA.tint = 0xaab4c6;
    this.mistA.alpha = 0.22;
    this.mistB = new TilingSprite({ texture: mistTexture(9, 0.5), width: w, height: h });
    this.mistB.tileScale.set((B * 7) / 256);
    this.mistB.tint = 0xc9d2e2;
    this.mistB.alpha = 0.14;
    content.addChild(this.mistA, this.mistB);
    content.mask = mask;
    parent.addChild(mask, content);
  }

  /** For an effect that cuts the fog itself: what the mask covers, the mask, and its rect in world pixels. */
  get parts() {
    return { content: this.content, mask: this.maskSprite, texture: this.maskTexture, rect: { x: -MARGIN * B, y: -MARGIN * B, w: this.gw * B, h: this.gh * B } };
  }

  /** Recomputes each cell's target cover from what has been explored; `snap` skips the easing. */
  retarget(explored: Uint8Array, enabled: boolean, snap = false) {
    const w = this.world, { gw, gh, land, hidden, rows, dist } = this;
    const t = this.target;
    t.fill(0);
    if (enabled) {
      const seen = (x: number, y: number) => w.inBounds(x, y) && explored[y * w.width + x] === 1;
      // Hidden land, and each cell's row neighbours two either side holding any, for the void's test below.
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        hidden[i] = land[i] && !seen(gx - MARGIN, gy - MARGIN) ? 1 : 0;
      }
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        let any = 0;
        for (let dx = Math.max(-2, -gx); dx <= 2 && gx + dx < gw; dx++) any |= hidden[gy * gw + gx + dx];
        rows[gy * gw + gx] = any;
      }
      const hiddenAt = (gx: number, gy: number) => gx >= 0 && gy >= 0 && gx < gw && gy < gh && hidden[gy * gw + gx] === 1;
      // Distance from hidden land and the void right round it, where the outline bulges past the tiles and
      // cliffs hang below them.
      dist.fill(1e9);
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        if (land[i]) {
          if (hidden[i]) { t[i] = 1; dist[i] = 0; continue; }
          // Pad into explored land so the soft edge lies outside hidden tiles, more to the north, where
          // walls, grass and sprites on a hidden tile stick up.
          let pad = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
            if ((dx || dy) && hiddenAt(gx + dx, gy + dy)) pad = Math.max(pad, dy === 1 ? 0.8 : 0.55);
          t[i] = pad;
          continue;
        }
        // Hidden land within two tiles across, three up or two down.
        let near = 0;
        for (let dy = Math.max(-3, -gy); dy <= 2 && gy + dy < gh && !near; dy++) near = rows[i + dy * gw];
        if (near) { t[i] = 1; dist[i] = 0; }
      }
      chamfer(dist, gw, gh);
      // The band: unexplored void, fading with distance.
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        if (t[i] > 0 || land[i] || seen(gx - MARGIN, gy - MARGIN)) continue;
        const v = clamp(1 - (dist[i] + this.wobble[i]) / BAND, 0, 1);
        t[i] = v * v * (3 - 2 * v);
      }
    }
    if (snap) { this.cover.set(t); this.markAll(); }
  }

  private markAll() {
    this.dx0 = this.dy0 = 0;
    this.dx1 = this.gw - 1;
    this.dy1 = this.gh - 1;
    this.dirty = true;
  }

  private mark(gx: number, gy: number) {
    if (gx < this.dx0 || this.dx0 > this.dx1) this.dx0 = gx;
    if (gx > this.dx1) this.dx1 = gx;
    if (gy < this.dy0 || this.dy0 > this.dy1) this.dy0 = gy;
    if (gy > this.dy1) this.dy1 = gy;
    this.dirty = true;
  }

  /**
   * Opens the fog round a tile at once, fully at it and less with distance out to `r` tiles, so what lies round it
   * then eases open outward from it.
   */
  open(x: number, y: number, r: number) {
    for (let dy = -Math.ceil(r); dy <= r; dy++) for (let dx = -Math.ceil(r); dx <= r; dx++) {
      const gx = x + dx + MARGIN, gy = y + dy + MARGIN, d = Math.hypot(dx, dy) / r;
      if (gx < 0 || gy < 0 || gx >= this.gw || gy >= this.gh || d >= 1) continue;
      const i = gy * this.gw + gx, k = d * d * (3 - 2 * d);
      this.cover[i] = this.target[i] + (this.cover[i] - this.target[i]) * k;
      this.mark(gx, gy);
    }
  }

  /** Eases each cell's cover toward its target; redraws the mask when it moves. */
  update(dt: number, time: number, view: { x0: number; y0: number; x1: number; y1: number }) {
    const x0 = Math.max(view.x0, -MARGIN * B), y0 = Math.max(view.y0, -MARGIN * B);
    const w = Math.max(0, Math.min(view.x1, (this.gw - MARGIN) * B) - x0), h = Math.max(0, Math.min(view.y1, (this.gh - MARGIN) * B) - y0);
    this.content.position.set(x0, y0);
    this.base.setSize(w, h);
    for (const m of [this.mistA, this.mistB]) { m.width = w; m.height = h; }
    // Offset the tiling by the view's position so the mist stays fixed to the world as the view moves.
    this.mistA.tilePosition.set(time * 7 - x0, time * 2.5 - y0);
    this.mistB.tilePosition.set(-time * 11 - x0, time * 4 - y0);
    const k = 1 - Math.exp(-dt * 3.5), gw = this.gw;
    for (let i = 0; i < this.cover.length; i++) {
      const target = this.target[i], c = this.cover[i];
      if (c === target) continue;
      const a = c + (target - c) * k;
      this.cover[i] = Math.abs(a - target) < 1e-3 ? target : a;
      this.mark(i % gw, (i / gw) | 0);
    }
    if (this.dirty) this.redraw();
  }

  /**
   * Redraws the mask round the cells that changed: the cover blurred up to the mask's size, its edge frayed with the
   * grain. Only that region is recomputed, as walking opens the fog a few tiles at a time.
   */
  private redraw() {
    this.dirty = false;
    const { gw, gh, cover } = this;
    if (this.dx0 > this.dx1) return;
    // The region to recompute, and the cells it is computed from.
    const rx0 = Math.max(0, this.dx0 - REACH), ry0 = Math.max(0, this.dy0 - REACH);
    const rx1 = Math.min(gw - 1, this.dx1 + REACH), ry1 = Math.min(gh - 1, this.dy1 + REACH);
    const sx0 = Math.max(0, rx0 - REACH), sy0 = Math.max(0, ry0 - REACH);
    const sx1 = Math.min(gw - 1, rx1 + REACH), sy1 = Math.min(gh - 1, ry1 + REACH);
    this.dx0 = this.dy0 = 0;
    this.dx1 = this.dy1 = -1;

    const img = this.smallImage, data = img.data;
    for (let gy = sy0; gy <= sy1; gy++) for (let gx = sx0; gx <= sx1; gx++) {
      const i = gy * gw + gx;
      data[i * 4 + 3] = cover[i] * 255;
    }
    const sctx = this.small.getContext('2d')!;
    sctx.putImageData(img, 0, 0, sx0, sy0, sx1 - sx0 + 1, sy1 - sy0 + 1);

    const X = rx0 * S, Y = ry0 * S, W = (rx1 - rx0 + 1) * S, H = (ry1 - ry0 + 1) * S;
    const lctx = this.large.getContext('2d', { willReadFrequently: true })!;
    lctx.save();
    lctx.beginPath();
    lctx.rect(X, Y, W, H);
    lctx.clip();
    lctx.clearRect(X, Y, W, H);
    lctx.filter = `blur(${BLUR}px)`;
    lctx.imageSmoothingEnabled = true;
    const sw = sx1 - sx0 + 1, sh = sy1 - sy0 + 1;
    lctx.drawImage(this.small, sx0, sy0, sw, sh, sx0 * S, sy0 * S, sw * S, sh * S);
    lctx.restore();
    // Fray the edge: push coverage around with the grain, then sharpen into wisps.
    const big = lctx.getImageData(X, Y, W, H);
    const d = big.data, LW = this.large.width, grain = this.grain;
    for (let y = 0, i = 0; y < H; y++) {
      const row = (Y + y) * LW + X;
      for (let x = 0; x < W; x++, i += 4) {
        const a = d[i + 3] / 255;
        if (a <= 0 || a >= 1) continue;
        const v = clamp((a + grain[row + x] * 0.4 - 0.5) / 0.75 + 0.5, 0, 1);
        d[i] = d[i + 1] = d[i + 2] = 255;
        d[i + 3] = v * v * (3 - 2 * v) * 255;
      }
    }
    lctx.putImageData(big, X, Y);
    this.maskTexture.source.update();
  }
}

/** Two-pass chamfer distance (1 and sqrt 2 steps) in place: zeros are the sources. */
function chamfer(d: Float32Array, w: number, h: number) {
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) {
      v = Math.min(v, d[i - w] + 1);
      if (x > 0) v = Math.min(v, d[i - w - 1] + D);
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + D);
    }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < h - 1) {
      v = Math.min(v, d[i + w] + 1);
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + D);
      if (x > 0) v = Math.min(v, d[i + w - 1] + D);
    }
    d[i] = v;
  }
}
