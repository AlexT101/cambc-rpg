import { hash, valueNoise } from '../noise';
import { Raster } from '../pixelart';
import { BLUE, BRONZE, DARK, GOLD, MARBLE, TERRA } from './amphitheatre';
import { GEM, IRON } from './apparatus';
import { HONEY, OAK, SAGE, SKY, WOOD } from './studio';

/**
 * The workshop's furniture, plants and cat. Furniture is modelled as solids and drawn in the room's projection
 * (`render`: a top shows as many rows as it is deep, a south face as many as it is tall), so a table's top and an
 * armchair's arms foreshorten as the room's own sill and mantel do, and each pixel keeps where it is in the room for
 * the light. Plants, the cat and the curtains are painted: leaves as filled blades shaded on whole ramp steps, the
 * half toward the window lit and an edge only on the half away from it, so overlapping leaves part without outlines
 * all round.
 */

type Ramp = readonly number[];
const at = (ramp: Ramp, i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(i)))];

/** Foliage, palest first: yellow-green in the light to blue-green in the shade. */
export const FOLIAGE = [0xdbe6a0, 0xadc973, 0x80a758, 0x5a8647, 0x3e673c, 0x2b4c33, 0x1c3129];
/** Paler, bluer foliage: the snake plant, succulents, the spider plant's stripes. */
export const SUCCULENT = [0xe0ecd6, 0xb8d6c2, 0x8fb7a5, 0x6b9387, 0x4e7168, 0x37524d];
/** Glazed pots, teal. */
export const GLAZE = [0xc2e3d8, 0x91c6b8, 0x64a398, 0x467f78, 0x305b58, 0x213f3f];
/** The armchair's velvet, a muted teal against the room's warm wood. */
export const VELVET = [0x96b6ae, 0x70978f, 0x537872, 0x3d5c58, 0x2b4241, 0x1d2d2e];
/** The cat. */
export const GINGER = [0xfde0ab, 0xf3b871, 0xdc914b, 0xb76c34, 0x884d26, 0x58321c];
/** Linen, for the curtains and the cloths. */
export const LINEN = [0xfdf5e2, 0xf1e1c2, 0xdfc8a2, 0xc6a982, 0xa48863, 0x806849];

// ---------------------------------------------------------------- solids

/** Edge flags a visible point passes to its colour: the top's lit front lip, a face's foot, its east and west ends. */
export const LIP = 1, FOOT = 2, EAST = 4, WEST = 8, CREST = 16;

export interface Model {
  /** Width (east), depth (north to south, its last row the front) and height. */
  w: number; d: number; h: number;
  /** The material at a point, -1 for air. */
  at(x: number, y: number, z: number): number;
  /** A visible point's colour, for an upward face (`top`) or a southward one, and its edges. */
  colour(m: number, x: number, y: number, z: number, top: boolean, edge: number): number;
  /** Materials that give their own light. */
  glow?: (m: number) => boolean;
}

/** A painted piece and where each of its pixels sits: its row in from the front (≤ 0), height, and whether it faces up. */
export interface Piece {
  r: Raster;
  /** Each pixel's ground row relative to the piece's front row (0 at the front, negative behind), and height. */
  dy: Int16Array; z: Int16Array;
  /** 1 where the surface faces up, 0 where it faces south, 2 where it is round (a leaf, a cat: no one facing). */
  facing: Uint8Array;
  /** Pixels that light themselves. */
  glow: { x: number; y: number }[];
}

/** A solid drawn from the front in the room's projection. Its front foot is the raster's last row. */
export function render(m: Model): Piece {
  const { w, d, h } = m, rh = d + h - 1, r = new Raster(w, rh);
  const dy = new Int16Array(w * rh), zs = new Int16Array(w * rh), facing = new Uint8Array(w * rh), glow: Piece['glow'] = [];
  const solid = (x: number, y: number, z: number) => x >= 0 && y >= 0 && z >= 0 && x < w && y < d && z < h && m.at(x, y, z) >= 0;
  for (let sy = 0; sy < rh; sy++) for (let x = 0; x < w; x++) {
    for (let y = d - 1; y >= 0; y--) {
      const z = y + h - 1 - sy;
      if (z < 0 || z >= h) continue;
      const mat = m.at(x, y, z);
      if (mat < 0) continue;
      const top = !solid(x, y, z + 1);
      let edge = 0;
      if (top && !solid(x, y + 1, z)) edge |= LIP;
      if (!top && !solid(x, y, z - 1)) edge |= FOOT;
      if (!top && !solid(x, y, z + 1)) edge |= CREST;
      if (!solid(x + 1, y, z)) edge |= EAST;
      if (!solid(x - 1, y, z)) edge |= WEST;
      const i = sy * w + x;
      r.set(x, sy, m.colour(mat, x, y, z, top, edge));
      dy[i] = y - (d - 1); zs[i] = z; facing[i] = top ? 1 : 0;
      if (m.glow?.(mat)) glow.push({ x, y: sy });
      break;
    }
  }
  return { r, dy, z: zs, facing, glow };
}

/** The usual shading of a solid: tops a step lighter and their front lip lighter again, feet and east ends darker. */
export function shade(ramp: Ramp, base: number, top: boolean, edge: number): number {
  let i = top ? base - 1 : base;
  if (top && edge & LIP) i--;
  if (!top && edge & FOOT) i++;
  if (edge & EAST) i++;
  return at(ramp, i);
}

/** A painted raster as a piece: every pixel stands at the piece's front row, its height counted from its last row. */
export function flatPiece(r: Raster, round = true): Piece {
  const n = r.w * r.h, dy = new Int16Array(n), z = new Int16Array(n), facing = new Uint8Array(n).fill(round ? 2 : 0);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) z[y * r.w + x] = r.h - 1 - y;
  return { r, dy, z, facing, glow: [] };
}

/** Lays `src` over `dst` with its top-left at (x, y): a piece's raster gets what sits on it. */
export function stamp(dst: Raster, src: Raster, x: number, y: number) {
  for (let v = 0; v < src.h; v++) for (let u = 0; u < src.w; u++) {
    const i = v * src.w + u;
    if (src.alpha[i]) dst.set(x + u, y + v, src.rgb[i], src.alpha[i]);
  }
}

/** Stacks piece `top` onto `base`, its front foot at `base`'s point (x, y) and `rise` higher, keeping depth. */
export function onto(base: Piece, top: Piece, x: number, y: number, rise: number, back = 0) {
  const { r } = base;
  for (let v = 0; v < top.r.h; v++) for (let u = 0; u < top.r.w; u++) {
    const i = v * top.r.w + u;
    if (!top.r.alpha[i]) continue;
    const bx = x + u, by = y - (top.r.h - 1) + v;
    if (bx < 0 || by < 0 || bx >= r.w || by >= r.h) continue;
    const j = by * r.w + bx;
    r.set(bx, by, top.r.rgb[i], top.r.alpha[i]);
    base.dy[j] = top.dy[i] - back; base.z[j] = top.z[i] + rise; base.facing[j] = top.facing[i];
  }
  for (const g of top.glow) base.glow.push({ x: x + g.x, y: y - (top.r.h - 1) + g.y });
}

// ---------------------------------------------------------------- painted shapes

/** A pixel line, one pixel per step along its longer axis. */
function line(r: Raster, x0: number, y0: number, x1: number, y1: number, c: number | ((t: number) => number)) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    r.set(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), typeof c === 'number' ? c : c(t));
  }
}

/** The light falls from the window, up and to the west: a side facing it is lit. */
const LIGHT = [-0.62, -0.78];

/**
 * A leaf blade from (bx, by) along a gentle curve to its tip, `len` long toward angle `a` (screen radians), its
 * midrib bowed `bend` pixels to its left, widest (`wid`, a half-width) a third of the way out, pointed at the tip.
 * `base` the ramp index of its body; the half facing the light a step lighter, an edge a step darker on the other
 * half, a darker midrib on blades wide enough. `heart` widens it near its stem; `slits` cuts monstera splits.
 */
export function leaf(r: Raster, bx: number, by: number, a: number, len: number, wid: number, ramp: Ramp, base: number,
  o: { bend?: number; heart?: boolean; slits?: number; rib?: boolean; sword?: boolean; band?: Ramp } = {}) {
  const tx = bx + Math.cos(a) * len, ty = by + Math.sin(a) * len, px = -Math.sin(a), py = Math.cos(a);
  const cx = (bx + tx) / 2 + px * (o.bend ?? 0), cy = (by + ty) / 2 + py * (o.bend ?? 0);
  const pt = (t: number) => [(1 - t) ** 2 * bx + 2 * (1 - t) * t * cx + t * t * tx, (1 - t) ** 2 * by + 2 * (1 - t) * t * cy + t * t * ty];
  const half = (t: number) => {
    if (o.sword) return wid * Math.min(1, (1 - t) * 3.2) * (0.75 + 0.25 * Math.min(1, t * 6));
    const s = o.heart ? Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.95)) ** 0.55 : Math.sin(Math.PI * Math.min(1, t * 1.08)) ** 0.7;
    return wid * s * (1 - 0.15 * t);
  };
  const N = Math.max(8, Math.ceil(len * 2.5)), samples = Array.from({ length: N + 1 }, (_, k) => pt(k / N));
  const pad = wid + 2, x0 = Math.floor(Math.min(bx, tx, cx) - pad), x1 = Math.ceil(Math.max(bx, tx, cx) + pad);
  const y0 = Math.floor(Math.min(by, ty, cy) - pad), y1 = Math.ceil(Math.max(by, ty, cy) + pad);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const qx = x + 0.5, qy = y + 0.5;
    let best = Infinity, bt = 0;
    for (let k = 0; k <= N; k++) { const d = (qx - samples[k][0]) ** 2 + (qy - samples[k][1]) ** 2; if (d < best) { best = d; bt = k; } }
    const t = bt / N, k0 = Math.max(0, bt - 1), k1 = Math.min(N, bt + 1);
    const tgx = samples[k1][0] - samples[k0][0], tgy = samples[k1][1] - samples[k0][1], tl = Math.hypot(tgx, tgy) || 1;
    const side = ((qx - samples[bt][0]) * -tgy + (qy - samples[bt][1]) * tgx) / tl, dist = Math.sqrt(best), w = half(t);
    if (t <= 0.02 || t >= 0.995 || dist > w) continue;
    // Monstera splits: thin cuts from the edge toward the rib.
    if (o.slits) {
      const sk = t * (o.slits + 1), frac = sk - Math.round(sk);
      if (Math.round(sk) >= 1 && Math.round(sk) <= o.slits && Math.abs(frac * len / (o.slits + 1)) < 0.6 && dist > w * 0.4 && dist < w - 0.2) continue;
    }
    const nx = (-tgy / tl) * Math.sign(side), ny = (tgx / tl) * Math.sign(side), toward = nx * LIGHT[0] + ny * LIGHT[1] > 0;
    let i = base + (toward ? -1 : 0);
    if (!toward && dist > w - 1.05) i = base + 1;
    if ((o.rib ?? wid >= 2.6) && Math.abs(side) < 0.5 && t > 0.06 && t < 0.85) i = base + 1;
    if (o.band && Math.floor(t * len / 3) % 2 === 1 && dist < w - 1) { r.set(x, y, at(o.band, i)); continue; }
    r.set(x, y, at(ramp, i));
  }
}

/**
 * A pot standing with its foot's middle at (cx, foot): `w` across its rim, `h` tall, tapering `taper` pixels each
 * side to its foot, a rim `rim` rows deep. Lit from the west: a third of it a step lighter, its east end darker.
 * `weave` paints it as a basket.
 */
export function pot(r: Raster, cx: number, foot: number, w: number, h: number, ramp: Ramp, base = 2, o: { taper?: number; rim?: number; weave?: boolean; band?: number } = {}) {
  const taper = o.taper ?? Math.round(w / 6), rim = o.rim ?? 2, top = foot - h + 1;
  for (let y = top; y <= foot; y++) {
    const v = y - top, body = v >= rim, half = body ? w / 2 - 1 - (taper * (v - rim)) / Math.max(1, h - rim - 1) : w / 2;
    for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
      const u = x + 0.5 - cx;
      if (Math.abs(u) > half) continue;
      const s = (u + half) / (2 * half);
      let i = base + (s < 0.3 ? -1 : s > 0.8 ? 1 : 0) + (s > 0.93 ? 1 : 0);
      if (!body) i = v === 0 ? base - 2 + (s > 0.85 ? 1 : 0) : base - 1 + (s > 0.85 ? 1 : 0);
      else if (v === rim) i = base + 2;
      else if (y === foot) i = base + 1;
      if (body && o.weave && v > rim && (x + (Math.floor(v / 2) % 2) * 2) % 4 < 2) i++;
      if (body && o.band !== undefined && v === o.band) i = base - 1;
      r.set(x, y, at(ramp, i));
    }
  }
}

// ---------------------------------------------------------------- plants

/**
 * A monstera in a woven basket: broad split leaves on long stems leaning toward the window (west), the largest at
 * the back. Anchored at its basket's foot, (w / 2, h - 1).
 */
export function monstera(seed: number, lean = 0.3): Raster {
  const w = 64, h = 82, cx = 32, foot = h - 1, r = new Raster(w, h), stem = foot - 15;
  const leaves = Array.from({ length: 8 }, (_, k) => {
    const a = -Math.PI / 2 + (k / 7 - 0.5) * 2.1 + lean + (hash(k, seed, 1) - 0.5) * 0.3;
    const reach = 22 + hash(k, seed, 2) * 22;
    return { k, a, reach, size: 11 + hash(k, seed, 3) * 5 };
  }).sort((p, q) => q.reach - p.reach);
  for (const l of leaves) {
    const ex = cx + Math.cos(l.a) * l.reach, ey = stem + Math.sin(l.a) * l.reach * 0.95;
    line(r, cx + Math.round((l.k - 3.5) / 3), stem, Math.round(ex), Math.round(ey), FOLIAGE[5]);
  }
  for (const l of leaves) {
    const ex = cx + Math.cos(l.a) * l.reach, ey = stem + Math.sin(l.a) * l.reach * 0.95;
    // Each blade hangs from the stem's end, drooping outward.
    const da = l.a + (Math.cos(l.a) > 0 ? 0.9 : -0.9);
    leaf(r, ex, ey, da, l.size * 1.5, l.size * 0.62, FOLIAGE, l.reach > 34 ? 4 : 3, { heart: true, slits: l.size > 12 ? 3 : 2, bend: Math.cos(l.a) > 0 ? 2 : -2 });
  }
  pot(r, cx, foot, 22, 16, HONEY, 3, { weave: true, taper: 2, rim: 3 });
  return r;
}

/** A snake plant: upright swords, banded, edged in gold, in a cream pot. Anchored at its foot. */
export function snakePlant(seed: number): Raster {
  const w = 26, h = 52, cx = 13, foot = h - 1, r = new Raster(w, h);
  for (let k = 0; k < 7; k++) {
    const lean = (k - 3) * 0.12 + (hash(k, seed, 4) - 0.5) * 0.1, len = 22 + hash(k, seed, 5) * 18 - Math.abs(k - 3) * 3;
    leaf(r, cx + (k - 3) * 1.4, foot - 11, -Math.PI / 2 + lean, len, 2.6, SUCCULENT, 3, { sword: true, band: FOLIAGE, rib: false });
  }
  pot(r, cx, foot, 16, 12, MARBLE, 2, { taper: 2, band: 6 });
  return r;
}

/**
 * A Boston fern: arching fronds of paired leaflets spilling over its pot. Anchored at its foot. `w` how wide it spreads;
 * `potRamp` null for none (a hanger's pot), its crown then at row 34.
 */
export function fern(seed: number, potRamp: Ramp | null = TERRA, w = 70): Raster {
  const h = 46, cx = Math.floor(w / 2), foot = h - 1, r = new Raster(w, h), crown = foot - 11;
  const fronds = 13;
  const order = Array.from({ length: fronds }, (_, k) => k).sort((p, q) => Math.abs(q - 6) - Math.abs(p - 6));
  for (const k of order) {
    const spread = (k - (fronds - 1) / 2) / ((fronds - 1) / 2);
    const len = (w / 2 - 4) * (0.65 + 0.35 * hash(k, seed, 6)) * (0.75 + 0.25 * Math.abs(spread));
    const lift = 16 * (1 - Math.abs(spread)) + 6;
    const P0 = [cx + spread * 2, crown], P1 = [cx + spread * len * 0.6, crown - lift - 8], P2 = [cx + spread * len, crown - lift * 0.3 + Math.abs(spread) * 14];
    const at2 = (t: number) => [(1 - t) ** 2 * P0[0] + 2 * (1 - t) * t * P1[0] + t * t * P2[0], (1 - t) ** 2 * P0[1] + 2 * (1 - t) * t * P1[1] + t * t * P2[1]];
    const n = Math.ceil(len * 1.3), front = Math.abs(spread) < 0.5;
    for (let s = 1; s <= n; s++) {
      const t = s / n, [x, y] = at2(t), [qx, qy] = at2(Math.max(0, t - 0.02));
      r.set(Math.round(x), Math.round(y), FOLIAGE[front ? 4 : 5]);
      if (s % 2) continue;
      // Leaflets: short strokes either side, swept toward the tip, longest mid-frond.
      const l = Math.round(1 + 4 * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.8), tx = x - qx, ty = y - qy, tl = Math.hypot(tx, ty) || 1;
      for (const sd of [-1, 1]) {
        const ex = x + (-ty / tl) * sd * l + (tx / tl) * l * 0.5, ey = y + (tx / tl) * sd * l + (ty / tl) * l * 0.5;
        const up = (-ty / tl) * sd * LIGHT[0] + (tx / tl) * sd * LIGHT[1] > 0;
        line(r, Math.round(x), Math.round(y), Math.round(ex), Math.round(ey), FOLIAGE[(front ? 2 : 3) + (up ? 0 : 1)]);
      }
    }
  }
  if (potRamp) pot(r, cx, foot, 16, 11, potRamp, 2, { taper: 2 });
  return r;
}

/** Trailing pothos: vines from a pot, falling `len` rows, heart leaves along them, some splashed pale. */
export function pothosVines(seed: number, strands: number, len: number, spread = 10): Raster {
  const w = spread * 2 + 14, h = len + 6, r = new Raster(w, h), cx = Math.floor(w / 2);
  for (let k = 0; k < strands; k++) {
    const l = Math.round(len * (0.45 + 0.55 * hash(k, seed, 7)));
    // The strand's path first: it wanders a little as it falls.
    const xs: number[] = [];
    let x = cx + (k - (strands - 1) / 2) * (spread / Math.max(1, strands - 1)) * 2;
    for (let y = 0; y < l; y++) { x += (valueNoise(y / 9, k * 3 + seed, 8) - 0.5) * 0.7; xs.push(x); r.set(Math.round(x), y + 2, FOLIAGE[5]); }
    // Heart leaves along it, alternating sides, a few splashed pale.
    for (let y = 3, n = 0; y < l; y += 4 + Math.floor(hash(y, k + seed, 9) * 3), n++) {
      const sd = (n + k) % 2 ? 1 : -1, pale = hash(y, k, 10) < 0.25;
      leaf(r, xs[y], y + 2, Math.PI / 2 + sd * 1.05, 4.6, 2.1, pale ? SUCCULENT : FOLIAGE, pale ? 1 : 3, { heart: true, rib: false });
    }
  }
  return r;
}

/** A spider plant: arching striped blades from a crown, spilling past its rim, a plantlet or two on runners. */
export function spiderPlant(seed: number, w = 46, h = 38, crown = 14): Raster {
  const r = new Raster(w, h), cx = Math.floor(w / 2);
  for (let k = 0; k < 15; k++) {
    const spread = (k / 14 - 0.5) * 2, len = 10 + hash(k, seed, 11) * 13;
    const a = -Math.PI / 2 + spread * 2.1;
    leaf(r, cx + spread * 3, crown, a, len, 1.3, SUCCULENT, 2, { bend: -spread * 5, rib: false });
  }
  // Runners arching down with a little plantlet at each end.
  for (const [dx, dy, s] of [[-17, 18, 1], [15, 22, 2]]) {
    line(r, cx + Math.sign(dx) * 4, crown + 2, cx + dx, crown + dy, FOLIAGE[4]);
    for (let k = 0; k < 4; k++) leaf(r, cx + dx, crown + dy, -Math.PI / 2 + (k - 1.5) * 0.9, 4 + hash(k, s, 12) * 2, 1.1, SUCCULENT, 2, { rib: false });
  }
  return r;
}

/** Succulents for a sill: an echeveria rosette, a jade, a small barrel cactus with a flower, each in its pot. */
export function succulent(kind: 0 | 1 | 2): Raster {
  const r = new Raster(13, 16), cx = 6.5, foot = 15;
  if (kind === 0) {
    for (let ring = 3; ring >= 0; ring--) {
      const n = 6 + ring * 2;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + ring * 0.3;
        leaf(r, cx, 7.5, a * 0.5 - Math.PI / 2 - (Math.PI / 2) * Math.cos(a) * 0.9, 1.5 + ring * 1.2, 1.2, SUCCULENT, 1 + Math.floor(ring / 2), { rib: false });
      }
    }
    pot(r, cx, foot, 11, 6, TERRA, 2, { taper: 1 });
  } else if (kind === 1) {
    line(r, 6, 9, 6, 4, OAK[3]); line(r, 6, 6, 3, 3, OAK[3]); line(r, 7, 6, 10, 4, OAK[3]);
    for (const [x, y] of [[3, 2], [10, 3], [6, 2], [4, 5], [9, 6], [7, 4]]) {
      r.set(x, y, FOLIAGE[2]); r.set(x + 1, y, FOLIAGE[3]); r.set(x, y + 1, FOLIAGE[3]); r.set(x + 1, y + 1, FOLIAGE[4]);
    }
    pot(r, cx, foot, 11, 6, GLAZE, 2, { taper: 1 });
  } else {
    for (let y = 3; y <= 9; y++) {
      const half = Math.round(3.2 * Math.sqrt(1 - ((y - 6.5) / 4) ** 2));
      for (let x = 6 - half; x <= 6 + half; x++) r.set(x, y, at(SUCCULENT, (x - 6 + half) % 2 ? 3 : x < 6 ? 1 : 2));
    }
    r.set(6, 2, GEM[4]); r.set(5, 2, GEM[3]); r.set(7, 2, GEM[3]); r.set(6, 1, GEM[5]);
    pot(r, cx, foot, 11, 6, MARBLE, 2, { taper: 1 });
  }
  return r;
}

/**
 * A plant hung from the ceiling in a macramé hanger: cords from a ring down to the pot's knot, the pot in the
 * cords' net, the plant over it. `drop` rows from the ring to the pot's rim. The ring at (w / 2, 0).
 */
export function hungPlant(kind: 'spider' | 'pothos' | 'fern', seed: number, drop: number): { r: Raster; ring: number } {
  const plant = kind === 'spider' ? spiderPlant(seed) : kind === 'fern' ? fern(seed, null, 50) : pothosVines(seed, 5, 44, 9);
  const w = Math.max(plant.w, 30), h = drop + (kind === 'pothos' ? plant.h + 4 : kind === 'fern' ? 16 : plant.h - 2), r = new Raster(w, h), cx = Math.floor(w / 2);
  // The plant first, then the pot over its stems, then the cords over the pot.
  if (kind === 'pothos') stamp(r, plant, cx - Math.floor(plant.w / 2), drop + 4);
  else stamp(r, plant, cx - Math.floor(plant.w / 2), kind === 'spider' ? drop - 10 : drop - 31);
  pot(r, cx, drop + 10, 14, 10, kind === 'fern' ? GLAZE : TERRA, 2, { taper: 3 });
  for (const s of [-1, 1]) line(r, cx, 2, cx + s * 6, drop + 2, (t: number) => (Math.floor(t * drop) % 3 === 1 ? LINEN[3] : LINEN[2]));
  line(r, cx, 2, cx, drop, (t: number) => (Math.floor(t * drop) % 3 === 1 ? LINEN[3] : LINEN[2]));
  r.set(cx - 1, 0, IRON[2]); r.set(cx + 1, 0, IRON[2]); r.set(cx, 0, IRON[1]); r.set(cx - 1, 1, IRON[3]); r.set(cx + 1, 1, IRON[3]); r.set(cx, 2, LINEN[2]);
  return { r, ring: cx };
}

// ---------------------------------------------------------------- furniture

/**
 * The paint table under the window: a scrubbed pine top of three boards on square legs with a shelf low between
 * them, stained with paint. `w` by `d`, its top at `h` - 1.
 */
export const WORKTABLE = { w: 94, d: 14, h: 24 };
export function worktable(): Piece {
  const { w, d, h } = WORKTABLE;
  const leg = (x: number, y: number) => (x < 3 || x >= w - 3) && (y < 3 || y >= d - 3);
  const piece = render({
    w, d, h,
    at: (x, y, z) => (z >= h - 3 ? 0 : z >= h - 6 && y >= d - 2 ? 1 : leg(x, y) ? 1 : z >= 4 && z <= 5 && x >= 2 && x < w - 2 ? 2 : -1),
    colour: (m, x, y, z, top, e) => {
      if (m === 0 && top) {
        if (e & LIP) return HONEY[0];
        if (y % 5 === 4) return HONEY[3];
        const stain = valueNoise(x / 5, y / 3, 13) > 0.8 ? [TERRA[2], BLUE[3], GOLD[2], SAGE[3]][Math.floor(hash(Math.floor(x / 5), Math.floor(y / 3), 14) * 4)] : -1;
        return stain >= 0 ? stain : y % 5 === 0 ? HONEY[1] : HONEY[2];
      }
      if (m === 0) return z === h - 1 ? HONEY[2] : HONEY[3];
      if (m === 2) return top ? (e & LIP ? HONEY[2] : HONEY[3]) : HONEY[4];
      return shade(HONEY, 3, top, e);
    },
  });
  return piece;
}

/** What stands on the paint table, painted onto its top: jars of brushes, a pot of herbs, tubes, a mug, sketchbooks. */
export function dressWorktable(t: Piece) {
  const top = t.r.h - 1 - WORKTABLE.h;
  const on = (r: Raster, x: number, y: number, back = 3) => onto(t, flatPiece(r), x, top + y - back, WORKTABLE.h, back);
  on(brushJar(1), 6, 8); on(brushJar(4), 15, 7);
  on(sketchbooks(), 25, 9);
  on(mug(), 44, 8);
  // Tubes lying about, a rag.
  for (const [x, y, c] of [[52, 9, TERRA], [58, 10, BLUE], [54, 12, GOLD]] as const) for (let k = 0; k < 6; k++) t.r.set(x + k, top + y, k === 5 ? IRON[1] : k === 0 ? MARBLE[2] : at(c, k === 1 ? 1 : 2));
  on(waterJar(), 66, 8);
  on(succulent(1), 75, 9);
  on(succulent(0), 84, 10);
}

export function brushJar(seed: number): Raster {
  const w = 9, h = 19, r = new Raster(w, h);
  const tips = [TERRA[1], BLUE[2], GOLD[1], SAGE[2], GEM[3]];
  for (let k = 0; k < 4; k++) {
    const x = 2 + k + (k > 1 ? 1 : 0), top = Math.floor(hash(k, seed, 15) * 5);
    for (let y = top; y < 13; y++) r.set(x, y, y < top + 2 ? tips[(k + seed) % tips.length] : y < top + 3 ? IRON[1] : WOOD[k % 2 ? 2 : 1]);
  }
  for (let y = 11; y < h; y++) for (let x = 1; x < 8; x++) r.set(x, y, x === 1 ? SKY[4] : y === 11 ? SKY[4] : y > 13 ? (x < 5 ? 0x9fa59a : 0x878b82) : x === 7 ? SKY[1] : SKY[2]);
  return r;
}
function waterJar(): Raster {
  const r = new Raster(8, 10);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 8; x++) {
    if (y === 0 && (x === 0 || x === 7)) continue;
    r.set(x, y, y === 0 ? SKY[4] : x === 0 ? SKY[3] : y > 3 ? (x < 4 ? 0xb9a7b4 : 0x9a8a99) : x === 7 ? SKY[1] : SKY[2]);
  }
  return r;
}
function mug(): Raster {
  const r = new Raster(9, 8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 7; x++) r.set(x, y, y === 0 ? (x === 0 || x === 6 ? GLAZE[1] : OAK[4]) : x < 2 ? GLAZE[1] : x > 4 ? GLAZE[3] : GLAZE[2]);
  for (const [x, y] of [[7, 2], [8, 3], [8, 4], [7, 5]]) r.set(x, y, GLAZE[3]);
  return r;
}
function sketchbooks(): Raster {
  const r = new Raster(16, 8), covers = [TERRA, SAGE, BLUE];
  covers.forEach((c, k) => {
    const y0 = 5 - k * 2, x0 = k === 1 ? 1 : 0, w = 15 - k;
    for (let x = x0; x < x0 + w; x++) { r.set(x, y0, at(c, 1)); r.set(x, y0 + 1, x === x0 + w - 1 ? at(c, 3) : (x + k) % 9 === 0 ? LINEN[1] : at(c, 2)); }
    for (let x = x0 + 1; x < x0 + w; x++) r.set(x, y0 + 2, LINEN[k === 0 ? 2 : 1]);
  });
  return r;
}

/**
 * The armchair by the fire, facing into the room: a wing-backed chair in teal velvet, its wings forward at the top,
 * rolled arms, a plump seat cushion, a gold cushion tucked in askew, a terracotta plaid thrown over its east arm. 44
 * wide, 22 deep.
 */
export const CHAIR = { w: 44, d: 22, h: 40 };
export function armchair(): Piece {
  const { w, d, h } = CHAIR;
  // Materials: 0 velvet, 1 legs, 2 cushion, 3 throw, 4 the seat's cushion.
  /** The back's top: domed in the middle, rising again into the wings. */
  const crest = (x: number) => {
    const t = Math.abs(x + 0.5 - w / 2) / (w / 2 - 2);
    return Math.round(h - 2 - 4 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 2 + (t > 0.82 ? 2 : 0));
  };
  const throwAt = (x: number, y: number, z: number) => x >= w - 9 && x < w && y >= 7 && z >= 6 && z <= 27 - (x === w - 1 || x === w - 9 ? 1 : 0);
  return render({
    w, d, h,
    at: (x, y, z) => {
      if (z < 4) return (x >= 3 && x < 6 || x >= w - 6 && x < w - 3) && (y >= d - 3 && y < d || y >= 1 && y < 4) ? 1 : -1;
      if (throwAt(x, y, z)) return 3;
      // The back across the north, its wings reaching forward over the arms at the top.
      if (y < 6 && x >= 2 && x < w - 2 && z <= crest(x)) return 0;
      if (y < 11 && (x < 8 || x >= w - 8) && x >= 2 && x < w - 2 && z >= 22 && z <= crest(x) - (y > 8 ? 2 : 0)) return 0;
      // The arms, rolled on top, scrolled at their fronts.
      const arm = x < 8 || x >= w - 8, roll = x === 0 || x === 7 || x === w - 8 || x === w - 1 ? 1 : 0;
      if (arm && z <= 25 - roll && y < d - (z > 21 ? 1 : 0)) return 0;
      // The seat, and its cushion plumped over it.
      if (z <= 13) return 0;
      if (y >= 6 && y < d - 1 && z <= 17 - (y === d - 2 ? 1 : 0)) return 4;
      // A gold cushion against the back, west of the middle, leaning.
      if (x >= 12 && x < 22 && y >= 6 && y < 9) {
        const top = 28 - Math.floor((x - 12) / 4), corner = x === 12 || x === 21 ? 1 : 0;
        if (z <= top - corner) return 2;
      }
      return -1;
    },
    colour: (m, x, y, z, top, e) => {
      if (m === 1) return z === 3 ? OAK[4] : x === 3 || x === w - 6 ? OAK[2] : OAK[3];
      if (m === 2) return shade(GOLD, 2, top, e);
      if (m === 3) {
        // A plaid: cream lines across terracotta, a fringe at its foot.
        if (!top && z <= 8) return z % 2 ? LINEN[2] : TERRA[3];
        const line = (x - w + 9) % 4 === 2 || (top ? y % 4 === 2 : z % 4 === 2);
        return line ? LINEN[top ? 1 : 2] : shade(TERRA, 2, top, e);
      }
      // Velvet: the roll's crest catches the light; the back's face is buttoned.
      if (!top && e & CREST) return VELVET[1];
      if (m === 0 && !top && y === 5 && z > 19 && z < crest(x) - 3 && (x + z) % 6 === 0 && (x - z + 60) % 6 === 0) return VELVET[4];
      if (m === 4) return shade(VELVET, 2, top, e) === VELVET[0] ? VELVET[0] : top ? (e & LIP ? VELVET[0] : VELVET[1]) : VELVET[2];
      if (!top && z === 13) return VELVET[4];
      return shade(VELVET, 2, top, e);
    },
  });
}

/** A round side table on a pedestal: books stacked on it, a teacup. 26 across. */
export const SIDE_TABLE = { w: 26, d: 18, h: 28 };
export function sideTable(): Piece {
  const { w, d, h } = SIDE_TABLE, cx = (w - 1) / 2, cy = (d - 1) / 2;
  const t = render({
    w, d, h,
    at: (x, y, z) => {
      const rr = Math.hypot((x - cx) / (w / 2), (y - cy) / (d / 2));
      if (z >= h - 3) return rr <= 1 ? 0 : -1;
      if (z < 2) return Math.abs(Math.abs(x - cx) - 6) < 1.5 && Math.abs(y - cy) < 2 || Math.abs(x - cx) < 1 && Math.abs(y - cy) < 6 ? 1 : -1;
      return Math.hypot(x - cx, y - cy) < 2 ? 1 : -1;
    },
    colour: (m, x, y, z, top, e) => (m === 0 ? (top ? (e & LIP ? OAK[0] : (x + y) % 11 === 0 ? OAK[2] : OAK[1]) : z === h - 3 ? OAK[3] : OAK[2]) : shade(OAK, 3, top, e)),
  });
  const topRow = t.r.h - 1 - h;
  // Two books, the upper one askew, and a cup on its saucer.
  const books = new Raster(13, 7);
  for (let x = 0; x < 13; x++) { books.set(x, 4, x === 12 ? BLUE[4] : BLUE[3]); books.set(x, 5, LINEN[1]); books.set(x, 6, BLUE[4]); }
  for (let x = 2; x < 12; x++) { books.set(x, 1, x === 11 ? TERRA[3] : TERRA[1]); books.set(x, 2, LINEN[1]); books.set(x, 3, TERRA[3]); }
  onto(t, flatPiece(books), 2, topRow + 10, h, 5);
  const cup = new Raster(9, 5);
  for (let x = 0; x < 9; x++) cup.set(x, 4, x === 0 || x === 8 ? MARBLE[3] : MARBLE[1]);
  for (let y = 0; y < 4; y++) for (let x = 2; x < 7; x++) cup.set(x, y, y === 0 ? (x === 2 || x === 6 ? MARBLE[0] : BRONZE[4]) : x === 2 ? MARBLE[0] : x === 6 ? MARBLE[3] : MARBLE[1]);
  cup.set(7, 1, MARBLE[2]); cup.set(7, 2, MARBLE[2]);
  onto(t, flatPiece(cup), 15, topRow + 9, h, 5);
  return t;
}

/** A reading lamp: a brass stem on a round foot under a pleated linen shade lit from within. `glow` its shade. */
export function readingLamp(): { r: Raster; glow: { x: number; y: number }[] } {
  const w = 17, h = 30, c = 8, r = new Raster(w, h), glow: { x: number; y: number }[] = [];
  for (let y = 0; y < 12; y++) {
    const half = 4 + (y / 11) * 4;
    for (let x = 0; x < w; x++) {
      const d = x - c;
      if (Math.abs(d) > half) continue;
      r.set(x, y, y === 11 ? 0xfff0c4 : y === 0 ? 0xf6cf8a : Math.round(d + 20) % 3 === 0 ? 0xf2c27a : 0xffdc9a);
      glow.push({ x, y });
    }
  }
  for (let y = 12; y < h - 2; y++) { r.set(c, y, y === 12 ? BRONZE[3] : BRONZE[1]); r.set(c + 1, y, BRONZE[3]); }
  for (let x = c - 4; x <= c + 5; x++) { r.set(x, h - 2, x < c ? BRONZE[1] : BRONZE[2]); r.set(x, h - 1, BRONZE[3]); }
  return { r, glow };
}

/** A basket of logs, their sawn ends to us with their rings. 22 wide. */
export function logBasket(): Piece {
  const w = 22, d = 14, h = 14;
  const logs = [[5, 9, 3.2], [11, 10, 3.4], [17, 9, 3], [8, 14, 3], [14, 14.5, 3.1]];
  return render({
    w, d, h,
    at: (x, y, z) => {
      if (z < 9 && (x < 2 || x >= w - 2 || y < 2 || y >= d - 2)) return 0;
      if (z < 2) return 0;
      for (const [lx, lz, rr] of logs) if (Math.hypot(x + 0.5 - lx, z + 0.5 - lz) < rr && y >= 2 && y < d - 1) return 1;
      return -1;
    },
    colour: (m, x, y, z, top, e) => {
      if (m === 0) return top ? (e & LIP ? WOOD[1] : WOOD[3]) : (x + (z % 2) * 2) % 4 < 2 ? WOOD[3] : WOOD[4];
      if (top) return (x + y) % 3 ? OAK[3] : OAK[2];
      // End grain: rings round a darker heart.
      const log = logs.find(([lx, lz, rr]) => Math.hypot(x + 0.5 - lx, z + 0.5 - lz) < rr)!, rr = Math.hypot(x + 0.5 - log[0], z + 0.5 - log[1]);
      return rr > log[2] - 1 ? OAK[3] : rr < 1.2 ? HONEY[3] : Math.floor(rr * 1.6) % 2 ? HONEY[1] : HONEY[2];
    },
  });
}

/** A three-legged stand of oak for a plant, `h` tall, its top round. */
export function plantStand(h: number): Piece {
  const w = 20, d = 14, cx = (w - 1) / 2, cy = (d - 1) / 2;
  return render({
    w, d, h,
    at: (x, y, z) => {
      if (z >= h - 2) return Math.hypot((x - cx) / 9, (y - cy) / 6.5) <= 1 ? 0 : -1;
      const spread = 1 + (1 - z / h) * 5;
      for (const a of [Math.PI / 2, Math.PI / 2 + 2.1, Math.PI / 2 - 2.1]) if (Math.hypot(x - cx - Math.cos(a) * spread * 1.2, y - cy - Math.sin(a) * spread * 0.8) < 1.1) return 1;
      if (z === Math.floor(h * 0.35) && Math.hypot((x - cx) / 6, (y - cy) / 4) <= 1) return 0;
      return -1;
    },
    colour: (m, _x, _y, _z, top, e) => shade(OAK, m === 0 ? 2 : 3, top, e),
  });
}

/** A taboret: a low stool with the palette on it, paint in dabs round its rim, brushes laid across. */
export function taboret(): Piece {
  const w = 22, d = 14, h = 20, cx = (w - 1) / 2, cy = (d - 1) / 2;
  const t = render({
    w, d, h,
    at: (x, y, z) => {
      if (z >= h - 2) return Math.hypot((x - cx) / 10.5, (y - cy) / 6.5) <= 1 ? 0 : -1;
      for (const [lx, ly] of [[3, 2], [w - 4, 2], [3, d - 3], [w - 4, d - 3]]) if (Math.abs(x - lx - (lx < cx ? -1 : 1) * (1 - z / h) * 1.5) < 1 && Math.abs(y - ly) < 1) return 1;
      return -1;
    },
    colour: (m, _x, _y, _z, top, e) => shade(WOOD, m === 0 ? 2 : 3, top, e),
  });
  const pal = new Raster(19, 9);
  for (let y = 0; y < 9; y++) for (let x = 0; x < 19; x++) {
    const dd = Math.hypot((x - 9) / 9.2, (y - 4) / 4.4);
    if (dd >= 1 || Math.hypot(x - 14, y - 5) < 1.2) continue;
    pal.set(x, y, dd > 0.82 ? (y > 4 ? WOOD[2] : WOOD[1]) : WOOD[0]);
  }
  for (const [x, y, c] of [[3, 3, TERRA[1]], [6, 2, GOLD[1]], [10, 1, BLUE[2]], [13, 2, SAGE[2]], [4, 5, MARBLE[0]], [8, 6, GEM[3]]] as const) { pal.set(x, y, c); pal.set(x + 1, y, c); }
  onto(t, flatPiece(pal), 1, t.r.h - 1 - h + 9, h, 3);
  return t;
}

/** A stretched canvas leaning with its back to us: raw linen over stretcher bars and a cross bar. */
export function canvasBack(w: number, h: number): Raster {
  const r = new Raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const bar = x < 3 || x >= w - 3 || y < 3 || y >= h - 3 || Math.abs(x + 0.5 - w / 2) < 1.5;
    r.set(x, y, bar ? (y === 0 || x === 0 ? WOOD[1] : x >= w - 1 || y >= h - 1 ? WOOD[3] : WOOD[2]) : y % 4 === 1 ? LINEN[3] : LINEN[2]);
  }
  return r;
}

/** A finished canvas leaning face out: a small map in the visualiser's colours, walls and water on grass. */
export function canvasFront(w: number, h: number, seed: number): Raster {
  const r = new Raster(w, h), cell = 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { r.set(x, y, x === w - 1 || y === h - 1 ? WOOD[4] : WOOD[2]); continue; }
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), n = valueNoise(cx / 3.2, cy / 3.2, seed), m = valueNoise(cx / 2, cy / 2, seed + 9);
    r.set(x, y, n < 0.28 ? BLUE[3] : m > 0.74 ? 0x5d6470 : n > 0.72 ? 0x4f7a35 : (cx + cy) % 2 ? 0x8fb55f : 0x86ac58);
  }
  return r;
}

/** Leaning canvases, overlapping: `parts` back to front, each a raster and its foot's x and how far forward it stands. */
export function canvasStack(parts: { r: Raster; x: number; fwd: number }[]): Raster {
  const w = Math.max(...parts.map(p => p.x + p.r.w)), h = Math.max(...parts.map(p => p.r.h + p.fwd)), r = new Raster(w, h);
  for (const p of parts) stamp(r, p.r, p.x, h - p.fwd - p.r.h);
  return r;
}

/** A candle on a brass dish, `tall` its wax; `glow` its flame's pixels, `flame` their frames. */
export function candle(tall: number): { r: Raster; glow: { x: number; y: number }[] } {
  const h = tall + 6, r = new Raster(7, h), glow = [{ x: 3, y: 0 }, { x: 3, y: 1 }, { x: 3, y: 2 }];
  r.set(3, 0, 0xffe7a3); r.set(3, 1, 0xfff6d8); r.set(3, 2, 0xffc25a); r.set(3, 3, DARK[1]);
  for (let y = 4; y < 4 + tall; y++) { r.set(2, y, LINEN[0]); r.set(3, y, y === 4 ? LINEN[0] : LINEN[1]); r.set(4, y, LINEN[3]); }
  r.set(4, 5, LINEN[1]);
  for (let x = 0; x < 7; x++) { r.set(x, h - 2, x < 3 ? BRONZE[1] : BRONZE[2]); if (x > 0 && x < 6) r.set(x, h - 1, BRONZE[3]); }
  return { r, glow };
}

/** A candle's flame: three frames, leaning and stretching. 3 by 4, its root at (1, 3). */
export function candleFlames(): Raster[] {
  return [[0, 0], [1, 0], [-1, 1]].map(([lean, tall]) => {
    const r = new Raster(3, 4);
    r.set(1 + lean, 0, 0xffd27a);
    if (tall) r.set(1, 0, 0xffe7a3);
    r.set(1, 1, 0xfff6d8); r.set(1, 2, 0xffe08a); r.set(1, 3, 0xffb54a);
    if (!tall) r.set(1 + (lean || 1), 1, 0xffc76a);
    return r;
  });
}

// ---------------------------------------------------------------- the cat

/**
 * A ginger tabby asleep, curled nose to tail, seen from above and in front, placed pixel by pixel: its head on the
 * west with both ears up and its eyes shut, a white muzzle and paw, its back striped, its tail wrapped round its front
 * with the tip under its chin. `breath` 0 or 1: its flank risen a pixel. `tail` 0 to 2: the tip lifting off the paw.
 * `awake`: its eyes open, green.
 */
const CAT = [
  '...oo....oo....................',
  '..ohpo..ohpo...ooooooooo.......',
  '..ompooooompoooolllllllllooo...',
  '..ommmmmmmmmoollmmdmmmdmmmmmoo.',
  '.ollmmmmmmmmmolmmmdmmmdmmmmmmo.',
  '.ollmmmmmmmmmmlmmmdmmmdmmmdmmmo',
  'ollmmmmmmmmmmmmmmmmmmmmmmmdmmmo',
  'olmmmeeemmeemmmmmmmmmmmmmmmmmso',
  'olmmmmmmmmmmmmsmmmmmmmmmmmmmsso',
  'olwwmmmmmmmmmsmmmdmmmmdmmmmssso',
  '.owwwmmmmmmmssmmmdmmmmdmmmsssso',
  '..owwwwwmmmssssmmmmmmmmmmsssso.',
  '...owwwwssssmmmmmmmmmmmmsssoo..',
  '....ooosmmmdmmmdmmmdmmmssoo....',
  '.......ooossssssssssssoo.......',
  '.........oooooooooooooo........',
];
/**
 * A cat's coat: its fur from lit to outline (`ramp`, six steps, as GINGER), its stripes, its muzzle, chest and paws,
 * and its nose and inner ears.
 */
export interface Coat { ramp: readonly number[]; stripe: number; white: number; pink: number }
/** The workshop's ginger tabby. */
export const GINGER_COAT: Coat = { ramp: GINGER, stripe: GINGER[4], white: LINEN[0], pink: 0xe9a3a0 };
/** The coat's ink for each letter the cats are drawn in. */
export const catInk = (c: Coat): Record<string, number> => ({
  o: c.ramp[5], e: c.ramp[5], d: c.stripe, s: c.ramp[3], m: c.ramp[2], l: c.ramp[1], h: c.ramp[0], p: c.pink, w: c.white,
});
export function cat(breath: number, tail: number, awake = false, coat = GINGER_COAT): Raster {
  const w = CAT[0].length, h = CAT.length + 1, r = new Raster(w, h), ink = catInk(coat), fur = coat.ramp;
  for (let y = 0; y < CAT.length; y++) for (let x = 0; x < w; x++) {
    const c = CAT[y][x];
    if (c !== '.') r.set(x, y + 1, ink[c]);
  }
  // Breathing in: the flank behind the head a row taller.
  if (breath) for (let x = 14; x < w; x++) {
    let top = -1;
    for (let y = 0; y < h; y++) if (r.alpha[y * w + x]) { top = y; break; }
    if (top < 1 || top > 4) continue;
    for (let y = top - 1; y < 7; y++) r.set(x, y, r.rgb[(y + 1) * w + x]);
  }
  // The tail's tip, under the chin, lifting.
  if (tail) {
    for (const [x, y] of [[7, 14], [8, 14]]) r.set(x, y, fur[3]);
    const tip = tail === 1 ? [[6, 13], [7, 13]] : [[5, 12], [6, 12], [6, 13]];
    for (const [x, y] of tip) r.set(x, y, fur[4]);
  }
  // Eyes open: green almonds about a dark slit, the near one the wider.
  if (awake) {
    const GREEN_EYE = 0xb4d45c, LIT_EYE = 0xdcef9a, SLIT = 0x2a1810;
    for (const x of [5, 6, 7]) r.set(x, 7, GREEN_EYE);
    r.set(5, 7, LIT_EYE);
    r.set(5, 8, GREEN_EYE); r.set(6, 8, SLIT); r.set(7, 8, GREEN_EYE);
    r.set(10, 7, LIT_EYE); r.set(11, 7, GREEN_EYE);
    r.set(10, 8, SLIT); r.set(11, 8, GREEN_EYE);
  }
  return r;
}

/** A small heart rising off a petted cat, rose, outlined dark so it reads over sun and boards alike, a lit corner. */
export function heart(): Raster {
  const HEART = ['.oo.oo.', 'ohpppPo', 'oppppPo', '.oppPo.', '..oPo..', '...o...'];
  const ink: Record<string, number> = { o: 0x6e1f3a, h: 0xffd3dc, p: 0xf06a8a, P: 0xc2405f };
  const r = new Raster(7, 6);
  HEART.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') r.set(x, y, ink[c]); }));
  return r;
}

// ---------------------------------------------------------------- the curtains

/**
 * The window's curtains on their rod: the west one gathered back in a tie, the east one hanging loose and half
 * drawn, linen in folds. `stir` 0 to 2: the loose one's hem swinging a pixel.
 */
export const CURTAINS = { w: 118, h: 92 };
export function curtains(stir: number): Raster {
  const { w, h } = CURTAINS, r = new Raster(w, h);
  const fold = (u: number, y: number, k: number) => {
    const f = Math.sin((u + k) / 2.6);
    return at(LINEN, (f > 0.55 ? 1 : f < -0.55 ? 3 : 2) + (y > h - 4 ? 1 : 0));
  };
  // The rod and its finials, over both.
  // The west panel: full at the rod, pinched by its tie two-thirds down, flaring below.
  const tieY = 60;
  for (let y = 4; y < h - 2; y++) {
    const pinch = y < tieY ? 20 - ((y - 4) / (tieY - 4)) ** 1.4 * 12 : 8 + ((y - tieY) / (h - tieY)) ** 0.7 * 10;
    const x0 = 3, x1 = Math.round(x0 + pinch);
    for (let x = x0; x <= x1; x++) r.set(x, y, x === x1 ? LINEN[4] : fold((x - x0) * (20 / pinch), y, 0));
  }
  for (let x = 3; x <= 13; x++) { r.set(x, tieY, GOLD[2]); r.set(x, tieY + 1, GOLD[3]); }
  r.set(12, tieY + 2, GOLD[2]); r.set(12, tieY + 3, GOLD[3]); r.set(13, tieY + 4, GOLD[3]);
  // The east panel: straight, its inner edge a little in, its hem stirring.
  for (let y = 4; y < h; y++) {
    const sway = y > h - 22 ? Math.round(((y - (h - 22)) / 22) ** 2 * (stir - 1)) : 0;
    const x0 = w - 24 + sway, x1 = w - 3 + Math.min(0, sway);
    for (let x = x0; x <= x1; x++) r.set(x, y, x === x0 ? LINEN[1] : x === x0 + 1 ? LINEN[2] : y >= h - 2 ? LINEN[4] : fold(x - x0, y, 5));
  }
  for (let x = 0; x < w; x++) { r.set(x, 1, OAK[1]); r.set(x, 2, OAK[2]); r.set(x, 3, OAK[4]); }
  for (const fx of [0, w - 4]) for (let y = 0; y < 5; y++) for (let x = 0; x < 4; x++) if (!((x === 0 || x === 3) && (y === 0 || y === 4))) r.set(fx + x, y, x < 2 ? BRONZE[1] : BRONZE[3]);
  return r;
}

/** A plain shelf for a wall: a board on two iron brackets, `w` long. Its top's front edge at row 2. */
export function shelf(w: number): Raster {
  const r = new Raster(w, 12);
  for (let x = 0; x < w; x++) { r.set(x, 0, OAK[1]); r.set(x, 1, OAK[1]); r.set(x, 2, OAK[0]); r.set(x, 3, OAK[2]); r.set(x, 4, OAK[3]); }
  for (const bx of [6, w - 8]) for (let k = 0; k < 7; k++) { r.set(bx, 5 + k, IRON[2]); if (k < 6) r.set(bx + 1 + Math.floor(k / 2), 5 + (5 - k), IRON[3]); }
  return r;
}

/** Books on a shelf, some leaning: their spines `h` rows at most, from `x0` along `w`. */
export function books(r: Raster, x0: number, foot: number, w: number, seed: number) {
  const covers = [TERRA, BLUE, SAGE, GOLD, OAK, GLAZE];
  let x = x0;
  for (let k = 0; x < x0 + w; k++) {
    const bw = 3 + Math.floor(hash(k, seed, 16) * 3), bh = 9 + Math.floor(hash(k, seed, 17) * 6), c = covers[Math.floor(hash(k, seed, 18) * covers.length)];
    const lean = hash(k, seed, 19) < 0.18 && x + bw + 4 < x0 + w;
    for (let v = 0; v < bh; v++) for (let u = 0; u < bw; u++) {
      const px = x + u + (lean ? Math.floor(v / 3) : 0);
      r.set(px, foot - v, v === bh - 3 && bh > 10 ? GOLD[2] : u === 0 ? at(c, 1) : u === bw - 1 ? at(c, 3) : at(c, 2));
    }
    x += bw + (lean ? Math.floor(bh / 3) + 1 : 0);
  }
}
