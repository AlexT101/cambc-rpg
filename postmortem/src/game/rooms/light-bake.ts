import { bayer } from '../fx/pixel';
import type { Piece } from './studio-props';

/**
 * A room's light, baked once, for the rooms painted as solids (the workshop, the garage, the arcade): a cool ambient,
 * deepest where the room paints it so, and warm or coloured lights falling off in whole dithered steps. Furniture
 * lights as solids where it stands: each of its pixels keeps its ground row, height and facing, so a desk's top takes
 * the lamp overhead and its front turns away. What only one room has (the workshop's sun and north light) is baked in
 * that room's own file (`studio-light.ts`).
 */

export interface Light { x: number; gy: number; z: number; power: number; half: number; reach: number; color: readonly number[] }
/**
 * A piece where it stands: its raster's top-left on screen (art pixels), its front row on the ground, how high its foot
 * is; `order` where it sorts among the others, if not its ground row (a thing on a desk's top sorts after the desk).
 */
export interface Placed { piece: Piece; x0: number; y0: number; gy: number; rise: number; order?: number }

/** A room's surfaces, a value per canvas pixel: ground row (-1 for none), height, facing, share of the ambient, self-lit. */
export interface Surfaces { w: number; h: number; gy: Int16Array; z: Int16Array; n: Float32Array; share: Float32Array; glass: Uint8Array }

/**
 * The surfaces with the pieces stood in it: `front` the sort row of what is drawn at each pixel, a piece or a part of the
 * room lifted out to sort with them (`Lifted`), -1 for the rest of the room.
 */
export interface Stood extends Surfaces { front: Float32Array }

/** How a room's pieces take its light. */
export interface Shading {
  /** The least of a light a surface turned from it takes; the rest by how squarely it faces the light. */
  turn: number;
  /** A piece's share of the ambient at height `z`: low down, a piece sits in the floor's shade. */
  share(z: number): number;
  /** Whether a piece's own glowing pixels light themselves, as the room's glass does. */
  pieceGlow: boolean;
}

/** The garage's and the arcade's: a piece's glowing pixels (a screen, a tube) light themselves. */
export const SOLIDS: Shading = { turn: 0.3, share: z => 0.7 + 0.3 * Math.min(1, z / 16), pieceGlow: true };

const STEPS = 20;
export const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A room's art as it records its surfaces (`groundY`, `z`, `normal`, `share`, its `glow` pixels), as `Surfaces`. */
export function roomSurfaces(
  w: number, h: number,
  art: { groundY: Int16Array; z: Int16Array; normal: Float32Array; share: Float32Array; glow: readonly { x: number; y: number }[] },
): Surfaces {
  const glass = new Uint8Array(w * h);
  for (const g of art.glow) glass[g.y * w + g.x] = 1;
  return { w, h, gy: art.groundY, z: art.z, n: art.normal, share: art.share, glass };
}

/** The facing of a round piece's pixel: square to us inside, turned out along its silhouette's edge. */
function roundNormal(p: Piece, x: number, y: number): number[] {
  const { r } = p, a = (u: number, v: number) => (u < 0 || v < 0 || u >= r.w || v >= r.h ? 0 : r.alpha[v * r.w + u] ? 1 : 0);
  let gx = 0, gz = 0;
  for (let k = -1; k <= 1; k++) { gx += a(x + 1, y + k) - a(x - 1, y + k); gz += a(x + k, y + 1) - a(x + k, y - 1); }
  const n = [-gx * 0.5, 0.9, gz * 0.5 + 0.35], l = Math.hypot(n[0], n[1], n[2]);
  return [n[0] / l, n[1] / l, n[2] / l];
}
/** The facing of a piece's pixel `k` at (x, y) in its raster: up, toward us, or round. */
export const normalOf = (p: Piece, x: number, y: number, k: number) => {
  const f = p.facing[k];
  return f === 1 ? [0, 0, 1] : f === 0 ? [0, 1, 0] : roundNormal(p, x, y);
};

/**
 * A part of the room lifted out of its painting to sort with the pieces (a low south wall): its pixels, opaque where it
 * draws, their top-left in the room, and its north edge, the ground row it sorts at as its sprite does (`north + 0.5`).
 */
export interface Lifted { canvas: HTMLCanvasElement; x0: number; y0: number; north: number }

/**
 * The room's own surfaces with the pieces stood in it, the farther back first, so the one drawn on top is the one that
 * counts. The room's `lifted` parts draw in front of the pieces behind them, so where one covers a piece the room's own
 * surface stays: a drum against the low south wall doesn't light the wall's top as its own foot.
 */
export function surfaces(room: Surfaces, placed: Placed[], shading: Shading, lifted: readonly Lifted[] = []): Stood {
  const { w, h } = room, gy = Int16Array.from(room.gy), z = Int16Array.from(room.z), n = Float32Array.from(room.n);
  const share = Float32Array.from(room.share), glass = Uint8Array.from(room.glass), front = new Float32Array(w * h).fill(-1);
  for (const l of lifted) {
    const lw = l.canvas.width, lh = l.canvas.height, d = l.canvas.getContext('2d')!.getImageData(0, 0, lw, lh).data;
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
      const sx = l.x0 + x, sy = l.y0 + y;
      if (d[(y * lw + x) * 4 + 3] && sx >= 0 && sy >= 0 && sx < w && sy < h) front[sy * w + sx] = l.north + 0.5;
    }
  }
  for (const p of [...placed].sort((a, b) => (a.order ?? a.gy) - (b.order ?? b.gy))) {
    const { r } = p.piece, order = p.order ?? p.gy;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const k = y * r.w + x, sx = p.x0 + x, sy = p.y0 + y;
      if (!r.alpha[k] || sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const i = sy * w + sx;
      // Behind a part of the room drawn in front of it.
      if (front[i] > order) continue;
      gy[i] = p.gy + p.piece.dy[k]; z[i] = p.rise + p.piece.z[k];
      n.set(normalOf(p.piece, x, y, k), i * 3);
      share[i] = shading.share(z[i]);
      glass[i] = 0;
      front[i] = order;
    }
    if (shading.pieceGlow) for (const g of p.piece.glow) {
      const sx = p.x0 + g.x, sy = p.y0 + g.y;
      if (sx >= 0 && sy >= 0 && sx < w && sy < h && !(front[sy * w + sx] > order)) glass[sy * w + sx] = 1;
    }
  }
  return { w, h, gy, z, n, share, glass, front };
}

/** The lights' sum at a point facing `n`; `turn` as `Shading.turn`. */
export function lightSum(lights: Light[], x: number, gy: number, z: number, nx: number, ny: number, nz: number, turn: number): number[] {
  let r = 0, g = 0, b = 0;
  for (const l of lights) {
    const dx = l.x - x, dy = l.gy - gy, dz = l.z - z, dist = Math.hypot(dx, dy, dz);
    if (dist > l.reach) continue;
    const fall = (1 / (1 + (dist / l.half) ** 2)) * smooth((l.reach - dist) / (l.reach * 0.35));
    const t = turn + (1 - turn) * Math.max(0, (nx * dx + ny * dy + nz * dz) / (dist || 1));
    const v = l.power * fall * t;
    r += v * l.color[0]; g += v * l.color[1]; b += v * l.color[2];
  }
  return [r, g, b];
}

/** Whole steps of the brightest channel, dithered at each seam, the hue kept. */
export function quantize(c: number[], x: number, y: number, steps = STEPS): number[] {
  const m = Math.max(c[0], c[1], c[2]);
  if (m <= 0) return [0, 0, 0];
  const q = Math.max(0, Math.floor(Math.min(1, m) * steps + bayer(x, y) - 0.5)) / steps, k = q / m;
  return [c[0] * k, c[1] * k, c[2] * k];
}

/** A canvas `w` by `h` filled pixel by pixel. */
export function canvas(w: number, h: number, fill: (d: Uint8ClampedArray) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(w, h);
  fill(img.data);
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * The ambient's share in greys, and the lights' wash added over it (the glass in full), each a texel an art pixel.
 * `lift`, where given, changes a wash pixel's colour (0 to 1 a channel) after it is stepped.
 */
export function bake(
  s: Surfaces, lights: Light[], shading: Shading, lift?: (c: number[], x: number, gy: number) => void,
): { ambient: HTMLCanvasElement; wash: HTMLCanvasElement } {
  const { w, h } = s, N = w * h;
  const ambient = canvas(w, h, d => {
    for (let i = 0; i < N; i++) { const q = s.gy[i] < 0 ? 0 : Math.round(s.share[i] * 255); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = q; d[i * 4 + 3] = 255; }
  });
  const wash = canvas(w, h, d => {
    for (let i = 0; i < N; i++) {
      d[i * 4 + 3] = 255;
      if (s.gy[i] < 0) continue;
      if (s.glass[i]) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; continue; }
      const x = i % w, y = (i / w) | 0, c = quantize(lightSum(lights, x, s.gy[i], s.z[i], s.n[i * 3], s.n[i * 3 + 1], s.n[i * 3 + 2], shading.turn), x, y);
      lift?.(c, x, s.gy[i]);
      d[i * 4] = Math.round(255 * c[0]); d[i * 4 + 1] = Math.round(255 * c[1]); d[i * 4 + 2] = Math.round(255 * c[2]);
    }
  });
  return { ambient, wash };
}
