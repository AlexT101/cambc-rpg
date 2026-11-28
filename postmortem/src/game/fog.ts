import { Container, Graphics, Sprite, Texture, TilingSprite } from 'pixi.js';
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

/**
 * Fog of war over the unexplored island: a dark base with two layers of drifting mist, cut to the unexplored
 * tiles by a soft mask whose edge is broken up with noise. Explored ground stays clear.
 */
export class FogOfWar {
  private cover: Float32Array;
  private small = document.createElement('canvas');
  private large = document.createElement('canvas');
  private grain: Float32Array;
  private maskTexture: Texture;
  private mistA: TilingSprite;
  private mistB: TilingSprite;
  private dirty = true;

  constructor(private world: World, parent: Container, enabled: boolean) {
    const { width, height } = world;
    this.cover = new Float32Array(width * height).fill(enabled ? 1 : 0);
    this.small.width = width;
    this.small.height = height;
    this.large.width = width * S;
    this.large.height = height * S;
    // Static noise that frays the mask's edge into wisps.
    this.grain = new Float32Array(this.large.width * this.large.height);
    for (let y = 0; y < this.large.height; y++) for (let x = 0; x < this.large.width; x++)
      this.grain[y * this.large.width + x] = fbm(x / (S * 1.3), y / (S * 1.3), 41, 3) - 0.5;

    this.maskTexture = Texture.from(this.large);
    const mask = new Sprite(this.maskTexture);
    mask.scale.set(B / S);

    const content = new Container();
    const w = width * B, h = height * B;
    content.addChild(new Graphics().rect(0, 0, w, h).fill(FOG_BASE));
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

  /** Eases each tile's cover toward 1 if unexplored, 0 if explored; redraws the mask when it moves. */
  update(dt: number, time: number, explored: Uint8Array, enabled: boolean) {
    this.mistA.tilePosition.set(time * 7, time * 2.5);
    this.mistB.tilePosition.set(-time * 11, time * 4);

    const w = this.world, n = w.width * w.height;
    const k = 1 - Math.exp(-dt * 3.5);
    const hidden = (x: number, y: number) => w.isLand(x, y) && !explored[y * w.width + x];
    for (let i = 0; i < n; i++) {
      const x = i % w.width, y = (i / w.width) | 0;
      let target = 0;
      if (enabled) {
        if (hidden(x, y)) target = 1;
        else if (w.isLand(x, y)) {
          // Pad into explored land so the soft edge lies outside hidden tiles, more to the north, where
          // walls, grass and sprites on a hidden tile stick up.
          let pad = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
            if ((dx || dy) && hidden(x + dx, y + dy)) pad = Math.max(pad, dy === 1 ? 0.8 : 0.55);
          target = pad;
        } else {
          // Off the coast: the smoothed outline bulges past the tiles, and cliffs hang below them.
          for (let dy = -3; dy <= 2 && target < 1; dy++) for (let dx = -2; dx <= 2; dx++)
            if (hidden(x + dx, y + dy)) { target = 1; break; }
        }
      }
      const a = this.cover[i] + (target - this.cover[i]) * k;
      if (Math.abs(a - this.cover[i]) > 1e-3) this.dirty = true;
      this.cover[i] = Math.abs(a - target) < 1e-3 ? target : a;
    }
    if (this.dirty) this.redraw();
  }

  private redraw() {
    this.dirty = false;
    const w = this.world;
    const sctx = this.small.getContext('2d')!;
    const img = sctx.createImageData(w.width, w.height);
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
