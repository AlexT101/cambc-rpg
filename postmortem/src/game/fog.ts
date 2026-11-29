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
  private maskSprite: Sprite;

  constructor(private world: World, parent: Container) {
    this.gw = world.width + 2 * MARGIN;
    this.gh = world.height + 2 * MARGIN;
    const n = this.gw * this.gh;
    this.cover = new Float32Array(n);
    this.target = new Float32Array(n);
    this.wobble = new Float32Array(n);
    for (let gy = 0; gy < this.gh; gy++) for (let gx = 0; gx < this.gw; gx++)
      this.wobble[gy * this.gw + gx] = (fbm((gx - world.origin.x) / 3.5, (gy - world.origin.y) / 3.5, 77, 3) - 0.5) * 2 * WOBBLE;
    this.small.width = this.gw;
    this.small.height = this.gh;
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
    const w = this.world, { gw, gh } = this, n = gw * gh;
    const t = this.target;
    t.fill(0);
    if (enabled) {
      const seen = (x: number, y: number) => w.inBounds(x, y) && explored[y * w.width + x] === 1;
      const hidden = (x: number, y: number) => w.isLand(x, y) && !seen(x, y);
      // Distance from hidden land and the void right round it, where the outline bulges past the tiles and
      // cliffs hang below them.
      const dist = new Float32Array(n).fill(1e9);
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        const x = gx - MARGIN, y = gy - MARGIN, i = gy * gw + gx;
        if (w.isLand(x, y)) {
          if (hidden(x, y)) { t[i] = 1; dist[i] = 0; continue; }
          // Pad into explored land so the soft edge lies outside hidden tiles, more to the north, where
          // walls, grass and sprites on a hidden tile stick up.
          let pad = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
            if ((dx || dy) && hidden(x + dx, y + dy)) pad = Math.max(pad, dy === 1 ? 0.8 : 0.55);
          t[i] = pad;
          continue;
        }
        let near = false;
        for (let dy = -3; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2; dx++)
          if (hidden(x + dx, y + dy)) { near = true; break; }
        if (near) { t[i] = 1; dist[i] = 0; }
      }
      chamfer(dist, gw, gh);
      // The band: unexplored void, fading with distance.
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        const x = gx - MARGIN, y = gy - MARGIN, i = gy * gw + gx;
        if (t[i] > 0 || w.isLand(x, y) || seen(x, y)) continue;
        const v = clamp(1 - (dist[i] + this.wobble[i]) / BAND, 0, 1);
        t[i] = v * v * (3 - 2 * v);
      }
    }
    if (snap) { this.cover.set(t); this.dirty = true; }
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
    }
    this.dirty = true;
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
    const k = 1 - Math.exp(-dt * 3.5);
    for (let i = 0; i < this.cover.length; i++) {
      const target = this.target[i], c = this.cover[i];
      if (c === target) continue;
      const a = c + (target - c) * k;
      this.cover[i] = Math.abs(a - target) < 1e-3 ? target : a;
      this.dirty = true;
    }
    if (this.dirty) this.redraw();
  }

  private redraw() {
    this.dirty = false;
    const sctx = this.small.getContext('2d')!;
    const img = sctx.createImageData(this.gw, this.gh);
    for (let i = 0; i < this.cover.length; i++) {
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
      img.data[i * 4 + 3] = this.cover[i] * 255;
    }
    sctx.putImageData(img, 0, 0);
    const lctx = this.large.getContext('2d', { willReadFrequently: true })!;
    lctx.clearRect(0, 0, this.large.width, this.large.height);
    lctx.filter = `blur(${S * 1.1}px)`;
    lctx.imageSmoothingEnabled = true;
    lctx.drawImage(this.small, 0, 0, this.large.width, this.large.height);
    lctx.filter = 'none';
    // Fray the edge: push coverage around with the grain, then sharpen into wisps.
    const big = lctx.getImageData(0, 0, this.large.width, this.large.height);
    const d = big.data;
    for (let p = 0, i = 0; p < this.grain.length; p++, i += 4) {
      const a = d[i + 3] / 255;
      if (a <= 0 || a >= 1) continue;
      const v = clamp((a + this.grain[p] * 0.4 - 0.5) / 0.75 + 0.5, 0, 1);
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = v * v * (3 - 2 * v) * 255;
    }
    lctx.putImageData(big, 0, 0);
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
