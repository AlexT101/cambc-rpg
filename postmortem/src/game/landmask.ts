import { clamp, fbm } from './noise';
import type { World } from './world';

/**
 * Art pixels a tile for the coast and cliffs: two of the ground's 50 texels, so the coast steps in whole texels
 * and reads as pixel art beside the sprites.
 */
export const ART_RES = 25;

/** Tile rows below an island that its cliff may hang into. */
export const CLIFF_ROWS = 5;

/**
 * A smooth island outline: the tile grid blurred and pushed around by noise, so coasts curve instead of
 * stepping. Tile centres on land stay on land; only corners and edges move.
 */
export class LandMask {
  /** Samples per tile. */
  readonly res = 8;
  readonly w: number;
  readonly h: number;
  private value: Float32Array;
  private rasters = new Map<string, Uint8Array>();

  constructor(world: World, seed = 5) {
    const r = this.res;
    this.w = world.width * r;
    this.h = world.height * r;
    const src = document.createElement('canvas');
    src.width = this.w;
    src.height = this.h;
    const sctx = src.getContext('2d')!;
    sctx.fillStyle = '#fff';
    for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) if (world.isLand(x, y)) sctx.fillRect(x * r, y * r, r, r);
    const blurred = document.createElement('canvas');
    blurred.width = this.w;
    blurred.height = this.h;
    const bctx = blurred.getContext('2d', { willReadFrequently: true })!;
    bctx.filter = `blur(${r * 0.45}px)`;
    bctx.drawImage(src, 0, 0);
    const data = bctx.getImageData(0, 0, this.w, this.h).data;
    this.value = new Float32Array(this.w * this.h);
    const ox = world.origin.x * r, oy = world.origin.y * r;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const s = data[(y * this.w + x) * 4 + 3] / 255;
      const n = fbm((x - ox) / (r * 1.6), (y - oy) / (r * 1.6), seed, 3) - 0.5;
      this.value[y * this.w + x] = s + n * 0.3;
    }
  }

  /** Signed land value at a point in tile units; > 0.5 is land. */
  sample(tx: number, ty: number): number {
    const x = tx * this.res - 0.5, y = ty * this.res - 0.5;
    const x0 = clamp(Math.floor(x), 0, this.w - 1), y0 = clamp(Math.floor(y), 0, this.h - 1);
    const x1 = Math.min(x0 + 1, this.w - 1), y1 = Math.min(y0 + 1, this.h - 1);
    const fx = clamp(x - x0, 0, 1), fy = clamp(y - y0, 0, 1);
    const v = this.value;
    const a = v[y0 * this.w + x0], b = v[y0 * this.w + x1], c = v[y1 * this.w + x0], d = v[y1 * this.w + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }

  /** The outline on the art-pixel grid: 1 for land, `cols` x `rows` tiles from tile (x0, y0). */
  raster(x0: number, y0: number, cols: number, rows: number, res = ART_RES): Uint8Array {
    const key = `${x0},${y0},${cols},${rows},${res}`;
    const cached = this.rasters.get(key);
    if (cached) return cached;
    const W = cols * res, H = rows * res, out = new Uint8Array(W * H);
    this.rasters.set(key, out);
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++)
      out[py * W + px] = +(this.sample(x0 + (px + 0.5) / res, y0 + (py + 0.5) / res) > 0.5);
    return out;
  }

  /** Antialiased coverage, `soft` tiles wide. */
  alpha(tx: number, ty: number, soft = 0.04): number {
    return clamp((this.sample(tx, ty) - 0.5) / (soft * 2) + 0.5, 0, 1);
  }
}
