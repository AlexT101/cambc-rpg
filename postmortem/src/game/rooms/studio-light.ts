import { bayer } from '../fx/pixel';
import { Raster } from '../pixelart';
import { CH, CW, NORTH, SOUTH, SUN, WINDOW, pane, type StudioArt } from './studio';
import type { Piece } from './studio-props';

/**
 * The workshop's light, baked once: a cool ambient, warm lights (the fire, the lamp, the candles, the window's sky and
 * the sun's bounce off the floor) falling off in whole dithered steps as the other dark rooms' do, and the low sun
 * itself, traced through the window's panes. A point is in the sun when the line back toward the sun from it meets
 * the glass between the bars, so the floor gets the panes' shape laid long across it with the bars' shadows in it, and
 * whatever stands in it is lit on the faces turned to the window. Pieces of furniture light as solids where they
 * stand, not as whatever wall is behind them. The shafts in the air are drawn as an artist would rather than traced
 * (traced, in this projection every pane's light lies over every other's): one from each column of panes along the
 * sun's slant on screen to where that column's light lands, narrower than the pane, so the bars leave dark between.
 *
 * The roof's glazed north slope lets the same sun in, fainter, from overhead and out of sight: a band of its panes laid
 * across the front of the room between the rafters' shadows, a faint shaft down to each, and a soft fill from above
 * (the lights `dressStudio` gives the bake) that lifts the room's ambient.
 */

export interface Light { x: number; gy: number; z: number; power: number; half: number; reach: number; color: readonly number[] }

/** A piece where it stands: its raster's top-left on screen (art pixels), its front row on the ground, how high its foot is. */
export interface Placed { piece: Piece; x0: number; y0: number; gy: number; rise: number }

/** The sun's colour, and its pools' strength over the ambient. */
export const SUN_COLOR = [1, 0.79, 0.5];
const SUN_POWER = 1.05;
/**
 * The north light's sun on the floor, drawn rather than traced from the glass's real height (a sun this low through a
 * roof that high would land past the south wall): where the light through each bay between the rafters lands (ground
 * rows `y0` to `y1`, columns per bay, ends exclusive), the glazing bar's rows across it, its colour (paler than the
 * window's, the sky's light in it) and its strength over the ambient, and its shafts'.
 */
export const ROOF = {
  y0: 250, y1: 292, bays: [[262, 304], [312, 354], [362, 404], [412, 452]] as readonly (readonly [number, number])[],
  bar: [270, 272] as const, color: [1, 0.9, 0.74], power: 0.18, shaft: 0.13,
};
/** Steps the warm lights fall off in. */
const STEPS = 20;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const len3 = Math.hypot(SUN.sx, SUN.sy, 1);
/** Toward the sun. */
const TO_SUN = [-SUN.sx / len3, -SUN.sy / len3, 1 / len3];
/** The floor's share of the sun, which a surface facing the sun square on outdoes. */
const FLOOR_SUN = TO_SUN[2];

/** The glass between the bars, as a lookup: the sun's test runs millions of times. */
const WIN_W = WINDOW.x1 - WINDOW.x0, WIN_H = WINDOW.z1 - WINDOW.z0, GLASS = new Uint8Array(WIN_W * WIN_H);
for (let v = 0; v < WIN_H; v++) for (let u = 0; u < WIN_W; u++) GLASS[v * WIN_W + u] = pane(WINDOW.x0 + u, WINDOW.z0 + v) ? 1 : 0;

/** Whether the sun reaches a point, the window's glass the only way in; `jx`, `jz` nudge the line for a soft edge. */
export function sunlit(x: number, gy: number, z: number, jx = 0, jz = 0): boolean {
  const s = (gy + 0.5 - NORTH.face) / SUN.sy;
  if (s <= 0) return false;
  const u = Math.floor(x + 0.5 - (SUN.sx + jx) * s) - WINDOW.x0, v = Math.floor(z + 0.5 + s * (1 + jz)) - WINDOW.z0;
  return u >= 0 && v >= 0 && u < WIN_W && v < WIN_H && GLASS[v * WIN_W + u] === 1;
}

/** How much of a point the sun lights, 0 to 1, softened at the edges as a low sun's shadows are (a wider penumbra further out). */
function sunAt(x: number, gy: number, z: number): number {
  let n = 0;
  for (const [jx, jz] of [[-0.035, 0.03], [0.035, -0.03], [0.02, 0.045], [-0.02, -0.045]]) if (sunlit(x, gy, z, jx, jz)) n++;
  return n / 4;
}

/** Whether the north light's sun reaches a point: the line along the sun from it lands in a bay's patch on the floor. */
export function roofLit(x: number, gy: number, z: number, jx = 0, jy = 0): boolean {
  const u = x + 0.5 + SUN.sx * z + jx, v = gy + 0.5 + SUN.sy * z + jy;
  if (v < ROOF.y0 || v >= ROOF.y1 || (v >= ROOF.bar[0] && v < ROOF.bar[1])) return false;
  return ROOF.bays.some(([a, b]) => u >= a && u < b);
}

/**
 * Offsets the north light's edge is sampled at: a disc of 7 pixels, its source higher and further, so its patch blurs
 * into the boards as its shafts do into the air, far softer than the window's.
 */
const ROOF_JITTER = Array.from({ length: 24 }, (_, k) => {
  const r = 7 * Math.sqrt((k + 0.5) / 24), a = k * 2.39996;
  return [r * Math.cos(a), r * Math.sin(a)];
});

/** How much of a point the north light lights, 0 to 1. */
function roofAt(x: number, gy: number, z: number): number {
  let n = 0;
  for (const [jx, jy] of ROOF_JITTER) if (roofLit(x, gy, z, jx, jy)) n++;
  return n / ROOF_JITTER.length;
}

/** What each screen pixel shows: where its surface is, which way it faces, its share of the ambient, whether it glows. */
export interface Surfaces {
  gy: Int16Array; z: Int16Array; n: Float32Array; share: Float32Array; glass: Uint8Array;
  /** The sort row of the piece drawn there, -1 for the room itself. */
  front: Float32Array;
}

/** The facing of a round piece's pixel: square to us inside, turned out along its silhouette's edge. */
function roundNormal(p: Piece, x: number, y: number): number[] {
  const { r } = p, a = (u: number, v: number) => (u < 0 || v < 0 || u >= r.w || v >= r.h ? 0 : r.alpha[v * r.w + u] ? 1 : 0);
  let gx = 0, gz = 0;
  for (let k = -1; k <= 1; k++) { gx += a(x + 1, y + k) - a(x - 1, y + k); gz += a(x + k, y + 1) - a(x + k, y - 1); }
  const n = [-gx * 0.5, 0.9, gz * 0.5 + 0.35], l = Math.hypot(n[0], n[1], n[2]);
  return [n[0] / l, n[1] / l, n[2] / l];
}

export function surfaces(room: StudioArt, placed: Placed[]): Surfaces {
  const N = CW * CH, gy = Int16Array.from(room.groundY), z = Int16Array.from(room.z), n = Float32Array.from(room.normal);
  const share = Float32Array.from(room.share), glass = new Uint8Array(N), front = new Float32Array(N).fill(-1);
  for (const g of room.glow) glass[g.y * CW + g.x] = 1;
  // Pieces in sort order, so the one drawn on top is the one that counts.
  for (const p of [...placed].sort((a, b) => a.gy - b.gy)) {
    const { r } = p.piece;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const k = y * r.w + x, sx = p.x0 + x, sy = p.y0 + y;
      if (!r.alpha[k] || sx < 0 || sy < 0 || sx >= CW || sy >= CH) continue;
      const i = sy * CW + sx, f = p.piece.facing[k];
      gy[i] = p.gy + p.piece.dy[k]; z[i] = p.rise + p.piece.z[k];
      n.set(f === 1 ? [0, 0, 1] : f === 0 ? [0, 1, 0] : roundNormal(p.piece, x, y), i * 3);
      // Low down, a piece takes less of the ambient: it sits in the floor's shade.
      share[i] = 0.72 + 0.28 * Math.min(1, z[i] / 14);
      glass[i] = 0;
      front[i] = p.gy;
    }
  }
  return { gy, z, n, share, glass, front };
}

/** The warm lights' sum at a point facing `n`, by the lab's falloff. */
export function lightSum(lights: Light[], x: number, gy: number, z: number, nx: number, ny: number, nz: number): number[] {
  let r = 0, g = 0, b = 0;
  for (const l of lights) {
    const dx = l.x - x, dy = l.gy - gy, dz = l.z - z, dist = Math.hypot(dx, dy, dz);
    if (dist > l.reach) continue;
    const fall = (1 / (1 + (dist / l.half) ** 2)) * smooth((l.reach - dist) / (l.reach * 0.35));
    const turn = 0.4 + 0.6 * Math.max(0, (nx * dx + ny * dy + nz * dz) / (dist || 1));
    const v = l.power * fall * turn;
    r += v * l.color[0]; g += v * l.color[1]; b += v * l.color[2];
  }
  return [r, g, b];
}

/** Whole steps of the brightest channel, dithered at each seam, the hue kept. */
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

/** A room-sized layer mostly clear, cut to what it draws: its canvas, and its top-left in the room (art pixels). */
export interface Cut { canvas: HTMLCanvasElement; x: number; y: number }

function cut(fill: (d: Uint8ClampedArray) => void): Cut {
  const d = new Uint8ClampedArray(CW * CH * 4);
  fill(d);
  let x0 = CW, y0 = CH, x1 = -1, y1 = -1;
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    if (!d[(y * CW + x) * 4 + 3]) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    y1 = y;
  }
  // Nothing drawn: a clear pixel.
  if (x1 < 0) x0 = y0 = x1 = y1 = 0;
  const c = document.createElement('canvas');
  c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
  c.getContext('2d')!.putImageData(new ImageData(d, CW, CH), -x0, -y0, x0, y0, c.width, c.height);
  return { canvas: c, x: x0, y: y0 };
}

export interface Baked {
  /** The ambient's share in greys, for `Night`. */
  ambient: HTMLCanvasElement;
  /** The warm lights over everything, the glass in full. */
  wash: HTMLCanvasElement;
  /** The sun where it falls, its alpha how much. */
  sun: HTMLCanvasElement;
  /** The north light's sun where it falls, likewise. */
  roof: HTMLCanvasElement;
}

export function bake(s: Surfaces, lights: Light[]): Baked {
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
      // The low south wall, cut away at the front of the room, kept light: the oak reads as the house's outside.
      if (s.gy[i] >= SOUTH.y0 && (x < SOUTH.door[0] || x >= SOUTH.door[1])) for (const [j, w] of [0.3, 0.27, 0.22].entries()) c[j] = Math.min(1, c[j] + w);
      d[i * 4] = Math.round(255 * c[0]); d[i * 4 + 1] = Math.round(255 * c[1]); d[i * 4 + 2] = Math.round(255 * c[2]);
    }
  });
  const sun = canvas(d => {
    for (let i = 0; i < N; i++) {
      if (s.gy[i] < 0 || s.glass[i] || s.gy[i] <= NORTH.face) continue;
      const turn = (s.n[i * 3] * TO_SUN[0] + s.n[i * 3 + 1] * TO_SUN[1] + s.n[i * 3 + 2] * TO_SUN[2]) / FLOOR_SUN;
      if (turn <= 0) continue;
      const x = i % CW, y = (i / CW) | 0, k = sunAt(x, s.gy[i], s.z[i]) * Math.min(1.25, turn);
      // Dithered at the penumbra, so its edge is pixels rather than a blur.
      const q = Math.floor(k * 4 + bayer(x, y) - 0.5) / 4;
      if (q <= 0) continue;
      d[i * 4] = Math.round(255 * SUN_COLOR[0]); d[i * 4 + 1] = Math.round(255 * SUN_COLOR[1]); d[i * 4 + 2] = Math.round(255 * SUN_COLOR[2]);
      d[i * 4 + 3] = Math.round(255 * Math.min(1, q * SUN_POWER));
    }
  });
  const roof = canvas(d => {
    for (let i = 0; i < N; i++) {
      if (s.gy[i] < 0 || s.glass[i] || s.gy[i] <= NORTH.face || s.gy[i] >= SOUTH.y0) continue;
      const turn = (s.n[i * 3] * TO_SUN[0] + s.n[i * 3 + 1] * TO_SUN[1] + s.n[i * 3 + 2] * TO_SUN[2]) / FLOOR_SUN;
      if (turn <= 0) continue;
      const x = i % CW, y = (i / CW) | 0, k = roofAt(x, s.gy[i], s.z[i]) * Math.min(1.25, turn);
      const q = Math.floor(k * 6 + bayer(x, y) - 0.5) / 6;
      if (q <= 0) continue;
      d[i * 4] = Math.round(255 * ROOF.color[0]); d[i * 4 + 1] = Math.round(255 * ROOF.color[1]); d[i * 4 + 2] = Math.round(255 * ROOF.color[2]);
      d[i * 4 + 3] = Math.round(255 * Math.min(1, q * ROOF.power));
    }
  });
  return { ambient, wash, sun, roof };
}

/**
 * The light a piece gets where it stands, as a raster of light colours on its silhouette: the ambient (its colour
 * given), the warm lights and the sun. For a piece that moves (a hanging plant), so its light moves with it.
 */
export function lightPiece(p: Placed, lights: Light[], ambient: readonly number[]): Raster {
  const { r } = p.piece, out = new Raster(r.w, r.h);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const k = y * r.w + x;
    if (!r.alpha[k]) continue;
    const gy = p.gy + p.piece.dy[k], z = p.rise + p.piece.z[k], f = p.piece.facing[k];
    const n = f === 1 ? [0, 0, 1] : f === 0 ? [0, 1, 0] : roundNormal(p.piece, x, y);
    const w = quantize(lightSum(lights, p.x0 + x, gy, z, n[0], n[1], n[2]), p.x0 + x, p.y0 + y);
    const turn = Math.max(0, (n[0] * TO_SUN[0] + n[1] * TO_SUN[1] + n[2] * TO_SUN[2]) / FLOOR_SUN);
    // Leaves let the sun through: one in the light glows on both faces.
    const sun = sunAt(p.x0 + x, gy, z) * Math.min(1, 0.55 + turn) * SUN_POWER;
    const c = [0, 1, 2].map(j => Math.min(1, ambient[j] * 0.85 + w[j] + sun * SUN_COLOR[j]));
    out.set(x, y, (Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255));
  }
  return out;
}

/**
 * A piece's shadow on the floor in the sun: each of its pixels cast along the sun's line down to the ground, where
 * that point is in the sun anyway (screen pixels, art grid). Returns the shadow's raster and its top-left.
 */
export function castShadow(p: Placed): { r: Raster; x0: number; y0: number } | null {
  const pts: [number, number][] = [], { r } = p.piece;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const k = y * r.w + x;
    if (!r.alpha[k]) continue;
    const gy = p.gy + p.piece.dy[k], z = p.rise + p.piece.z[k];
    // Only what the sun reaches casts: a pixel in the shade throws nothing new.
    if (!sunlit(p.x0 + x, gy, z)) continue;
    const fx = p.x0 + x + SUN.sx * z, fy = gy + SUN.sy * z;
    if (fy >= SOUTH.y0) continue;
    // Stretched as the sun lays it out: a pixel covers a little over a row.
    pts.push([Math.floor(fx), Math.floor(fy)], [Math.floor(fx), Math.floor(fy + 0.6)]);
  }
  if (!pts.length) return null;
  const x0 = Math.min(...pts.map(q => q[0])), y0 = Math.min(...pts.map(q => q[1]));
  const out = new Raster(Math.max(...pts.map(q => q[0])) - x0 + 1, Math.max(...pts.map(q => q[1])) - y0 + 1);
  for (const [x, y] of pts) out.set(x - x0, y - y0, 0xffffff);
  return { r: out, x0, y0 };
}

/**
 * The shafts: one canvas per column of panes, its alpha the shaft's strength. Each runs from the window's middle
 * height along the sun's slant on screen to where the middle of that column's light lands on the floor, a little
 * narrower than its panes, fading in over the glass and out onto the floor, in three dithered steps. Each cut to
 * what it draws.
 */
export function shafts(): Cut[] {
  const { x0, x1, z0, z1, bars } = WINDOW;
  const cols = [x0, ...bars.map(b => x0 + b + 2)].map((a, k) => [a, k < bars.length ? x0 + bars[k] : x1]);
  const mid = (z0 + z1) / 2, ySrc = NORTH.face - mid, yEnd = NORTH.face + SUN.sy * mid, slant = SUN.sx / (1 + SUN.sy);
  const yTop = ySrc - (z1 - z0) / 2 + 6, span = yEnd - yTop;
  return cols.map(([a, b], k) => cut(d => {
    for (let y = Math.floor(yTop); y < yEnd + 10 && y < CH; y++) for (let x = 0; x < CW; x++) {
      const u = x + 0.5 - slant * (y - ySrc);
      const edge = Math.min(u - a, b - u) - 3;
      if (edge <= 0) continue;
      // Flat across, a pixel or two softened at its edges, faded in and out along: dither only where it changes.
      const along = (y - yTop) / span;
      const I = Math.min(1, edge / 2) * smooth(along / 0.22) * (1 - smooth((along - 0.6) / 0.42)) * (k === 1 ? 1 : 0.85);
      const q = Math.floor(I * 4 + bayer(x, y) - 0.5) / 4;
      if (q <= 0) continue;
      const i = (y * CW + x) * 4;
      d[i] = 255; d[i + 1] = Math.round(255 * 0.86); d[i + 2] = Math.round(255 * 0.62); d[i + 3] = Math.round(255 * q);
    }
  }));
}

/**
 * The north light's shafts, one a bay, each split where it passes the row `split`: the part further back (`back`) is
 * what something standing there (the easel's sign and canvas) hides, the rest (`front`) passes in front of it. Each is
 * drawn as a sheet through its bay's middle row: at a screen row it stands at one depth, and wherever the room or a
 * piece of furniture is nearer there, it is hidden. From the wall's top, faded in out of the dark above, along the
 * sun's slant to its patch, as wide as the bay and a little over, brightest down its middle and fading softly out to
 * either side (a high glass, haze in the air), fading out onto the floor, in dithered steps. Each cut to what it draws.
 */
export function roofShafts(s: Surfaces, split: number): { back: Cut; front: Cut }[] {
  const land = (ROOF.y0 + ROOF.y1) / 2, top = NORTH.face - NORTH.h;
  return ROOF.bays.map(([a, b]) => {
    const parts = [new Float32Array(CW * CH), new Float32Array(CW * CH)];
    for (let y = top; y < land; y++) for (let x = 0; x < CW; x++) {
      const i = y * CW + x;
      // Its height and depth at this row: the sheet runs down from the glass a row south for each it falls.
      const z = (land - y) / 2, gy = (land + y) / 2;
      if (s.gy[i] < 0 || s.gy[i] > gy) continue;
      const u = x + 0.5 + SUN.sx * z, edge = Math.min(u - a, b - u) + 4;
      if (edge <= 0) continue;
      const along = (y - top) / (land - top);
      parts[gy < split ? 0 : 1][i] = smooth(edge / 18) * smooth(along / 0.3) * (1 - smooth((along - 0.6) / 0.42));
    }
    const [back, front] = parts.map(p => cut(d => {
      for (let i = 0; i < CW * CH; i++) {
        if (!p[i]) continue;
        const q = Math.floor(p[i] * 6 + bayer(i % CW, (i / CW) | 0) - 0.5) / 6;
        if (q <= 0) continue;
        d[i * 4] = 255; d[i * 4 + 1] = Math.round(255 * 0.9); d[i * 4 + 2] = Math.round(255 * 0.76); d[i * 4 + 3] = Math.round(255 * q);
      }
    }));
    return { back, front };
  });
}
