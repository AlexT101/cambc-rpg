import { bayer } from '../fx/pixel';
import { CH, CW, type GarageArt } from './garage';
import type { Piece } from './studio-props';

/**
 * The garage's light, baked once, as the workshop's is but for a room at night with no sun: a cool ambient, deepest in
 * the corners and under the beam, and warm and cool lights (the pendants, the screens, the radio's dial, the rack's
 * lamps) falling off in whole dithered steps. Furniture lights as solids where it stands: each of its pixels keeps its
 * ground row, height and facing, so a desk's top takes the lamp overhead and its front turns away.
 */

export interface Light { x: number; gy: number; z: number; power: number; half: number; reach: number; color: readonly number[] }
/**
 * A piece where it stands: its raster's top-left on screen (art pixels), its front row on the ground, how high its foot
 * is; `order` where it sorts among the others, if not its ground row (a thing on a desk's top sorts after the desk).
 */
export interface Placed { piece: Piece; x0: number; y0: number; gy: number; rise: number; order?: number }

const STEPS = 20;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export interface Surfaces { gy: Int16Array; z: Int16Array; n: Float32Array; share: Float32Array; glass: Uint8Array }

/** The facing of a round piece's pixel: square to us inside, turned out along its silhouette's edge. */
function roundNormal(p: Piece, x: number, y: number): number[] {
  const { r } = p, a = (u: number, v: number) => (u < 0 || v < 0 || u >= r.w || v >= r.h ? 0 : r.alpha[v * r.w + u] ? 1 : 0);
  let gx = 0, gz = 0;
  for (let k = -1; k <= 1; k++) { gx += a(x + 1, y + k) - a(x - 1, y + k); gz += a(x + k, y + 1) - a(x + k, y - 1); }
  const n = [-gx * 0.5, 0.9, gz * 0.5 + 0.35], l = Math.hypot(n[0], n[1], n[2]);
  return [n[0] / l, n[1] / l, n[2] / l];
}
const normalOf = (p: Piece, x: number, y: number, k: number) => {
  const f = p.facing[k];
  return f === 1 ? [0, 0, 1] : f === 0 ? [0, 1, 0] : roundNormal(p, x, y);
};

export function surfaces(room: GarageArt, placed: Placed[]): Surfaces {
  const N = CW * CH, gy = Int16Array.from(room.groundY), z = Int16Array.from(room.z), n = Float32Array.from(room.normal);
  const share = Float32Array.from(room.share), glass = new Uint8Array(N);
  for (const g of room.glow) glass[g.y * CW + g.x] = 1;
  for (const p of [...placed].sort((a, b) => (a.order ?? a.gy) - (b.order ?? b.gy))) {
    const { r } = p.piece;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const k = y * r.w + x, sx = p.x0 + x, sy = p.y0 + y;
      if (!r.alpha[k] || sx < 0 || sy < 0 || sx >= CW || sy >= CH) continue;
      const i = sy * CW + sx;
      gy[i] = p.gy + p.piece.dy[k]; z[i] = p.rise + p.piece.z[k];
      n.set(normalOf(p.piece, x, y, k), i * 3);
      share[i] = 0.7 + 0.3 * Math.min(1, z[i] / 16);
      glass[i] = 0;
    }
    for (const g of p.piece.glow) {
      const sx = p.x0 + g.x, sy = p.y0 + g.y;
      if (sx >= 0 && sy >= 0 && sx < CW && sy < CH) glass[sy * CW + sx] = 1;
    }
  }
  return { gy, z, n, share, glass };
}

export function lightSum(lights: Light[], x: number, gy: number, z: number, nx: number, ny: number, nz: number): number[] {
  let r = 0, g = 0, b = 0;
  for (const l of lights) {
    const dx = l.x - x, dy = l.gy - gy, dz = l.z - z, dist = Math.hypot(dx, dy, dz);
    if (dist > l.reach) continue;
    const fall = (1 / (1 + (dist / l.half) ** 2)) * smooth((l.reach - dist) / (l.reach * 0.35));
    const turn = 0.3 + 0.7 * Math.max(0, (nx * dx + ny * dy + nz * dz) / (dist || 1));
    const v = l.power * fall * turn;
    r += v * l.color[0]; g += v * l.color[1]; b += v * l.color[2];
  }
  return [r, g, b];
}

function quantize(c: number[], x: number, y: number, steps = STEPS): number[] {
  const m = Math.max(c[0], c[1], c[2]);
  if (m <= 0) return [0, 0, 0];
  const q = Math.max(0, Math.floor(Math.min(1, m) * steps + bayer(x, y) - 0.5)) / steps, k = q / m;
  return [c[0] * k, c[1] * k, c[2] * k];
}

function canvas(fill: (d: Uint8ClampedArray) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CW; c.height = CH;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(CW, CH);
  fill(img.data);
  ctx.putImageData(img, 0, 0);
  return c;
}

export function bake(s: Surfaces, lights: Light[]): { ambient: HTMLCanvasElement; wash: HTMLCanvasElement } {
  const N = CW * CH;
  const ambient = canvas(d => {
    for (let i = 0; i < N; i++) { const q = s.gy[i] < 0 ? 0 : Math.round(s.share[i] * 255); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = q; d[i * 4 + 3] = 255; }
  });
  const wash = canvas(d => {
    for (let i = 0; i < N; i++) {
      d[i * 4 + 3] = 255;
      if (s.gy[i] < 0) continue;
      if (s.glass[i]) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; continue; }
      const x = i % CW, y = (i / CW) | 0, c = quantize(lightSum(lights, x, s.gy[i], s.z[i], s.n[i * 3], s.n[i * 3 + 1], s.n[i * 3 + 2]), x, y);
      d[i * 4] = Math.round(255 * c[0]); d[i * 4 + 1] = Math.round(255 * c[1]); d[i * 4 + 2] = Math.round(255 * c[2]);
    }
  });
  return { ambient, wash };
}
