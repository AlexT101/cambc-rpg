import { fbm, mixColor, rng } from '../noise';
import { despeckle, edgeOf, Raster } from '../pixelart';
import type { PondShape } from '../pondshape';
import { paintStones, SHADE } from './pond-stones';

/**
 * The koi pond's still art (`pond.ts` animates it): its water, banks and stones (`pond-stones.ts`) on the ground's
 * grid, round it and in and under its water, and its lily
 * pads, reeds and the koi's skins at the characters' 40 art pixels a tile, as creatures and props are.
 *
 * The water lies `BANK` art pixels below the ground. Seen from the south, as the islands are, the north shore shows
 * its bank's face, lit by the islands' sun (west, south and above), and its reflection under it; the south and west
 * shores cast a band of shadow on the water. The water darkens from a silty shelf at the shore to a deep middle in
 * whole steps of one ramp, a shadow two steps darker; noise wanders each step's edge, and every step's specks are
 * merged away.
 */

/** Art pixels a tile: the ground's grid (water, banks, stones) and the characters' (koi, pads, reeds). */
export const G = 25, KG = 40;
/** How far the water lies below the ground, in the ground's art pixels: the north bank's face is this tall. */
export const BANK = 3;
/**
 * How hard the drawn shore is pulled toward the water tiles' edges: the field plus this much of a smooth blend of
 * the tiles (0 at a water tile's middle, 1 at a dry one's). The shore keeps the field's wander, but every dry tile's
 * middle stays well clear of the water and every water tile's middle well in it.
 */
const PULL = 0.2;

/** The water, shelf to depths: silt, olive shallows, teal, then dark blue-green. A shadow is two steps on. */
export const WATER = [0x6d5634, 0x5a5437, 0x455642, 0x33554c, 0x284c4c, 0x1f4248, 0x183840, 0x132f38, 0x0f2730, 0x0b2029];
/** Distances from the shore (plan art pixels) where each step of `WATER` after the first begins. */
const STEPS = [2, 5, 10, 17, 26, 38];
/** The north bank's face, lip down to the wet earth at the waterline. */
const FACE = [0x9c5b2b, 0x784223, 0x4e2a17];
/** The wet earth rimming the water. */
const RIM = 0x55311a;
/** Pebbles on the shelf, showing through the shallows. */
const GRIT = 0xab9c80;

/** Lily pads, lit to dark. */
const PADS = [0x93b25a, 0x789a41, 0x5f7f35, 0x48632b, 0x32481f];
/** A water lily's petals, light to shade, and its heart. */
const LILY = [0xfbe2ec, 0xf0aac6, 0xc77f9f, 0xffd84a];
/** Reed leaves, lit to dark, and the cattails' heads. */
const REED = [0xdcb866, 0xb99543, 0x8f6e2e, 0x62491f];
const CATTAIL = [0x8a5630, 0x633a1f, 0x41230f];

export interface PondPaint {
  /** The ground's grid over the footprint. */
  gw: number; gh: number;
  /** Colours: opaque over the water, banks, rim and stones, clear elsewhere. */
  base: ImageData;
  /** r: the water's depth where its surface shows (1 at the shore to 255), else 0; g: 1 in shadow, 2 in the bank's reflection. */
  info: ImageData;
  /** Distance to the water's edge (ground art pixels) where the surface shows and nothing stands in it, else 0. */
  clear: Float32Array;
  /** The characters' grid over the footprint, and the lily pads floating on it. */
  kw: number; kh: number;
  over: ImageData;
  /** Reed clumps: each art, and its root (the characters' art pixels from the footprint's corner). */
  reeds: { raster: Raster; ax: number; x: number; y: number }[];
}

/** Two-pass chamfer distance (1, √2) to the nearest pixel outside `inside`, in pixels. */
function chamfer(inside: Uint8Array, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h), R2 = Math.SQRT2;
  for (let i = 0; i < w * h; i++) d[i] = inside[i] ? 1e9 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!d[i]) continue;
    let v = d[i];
    v = Math.min(v, x > 0 ? d[i - 1] + 1 : 1, y > 0 ? d[i - w] + 1 : 1);
    v = Math.min(v, x > 0 && y > 0 ? d[i - w - 1] + R2 : R2, x + 1 < w && y > 0 ? d[i - w + 1] + R2 : R2);
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (!d[i]) continue;
    let v = d[i];
    v = Math.min(v, x + 1 < w ? d[i + 1] + 1 : 1, y + 1 < h ? d[i + w] + 1 : 1);
    v = Math.min(v, x + 1 < w && y + 1 < h ? d[i + w + 1] + R2 : R2, x > 0 && y + 1 < h ? d[i + w - 1] + R2 : R2);
    d[i] = v;
  }
  return d;
}

/** A box blur of radius r, twice over (near enough a gaussian), each way in turn. */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let t = 0, n = 0;
      for (let k = -r; k <= r; k++) { const X = x + k; if (X >= 0 && X < w) { t += a[y * w + X]; n++; } }
      b[y * w + x] = t / n;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let t = 0, n = 0;
      for (let k = -r; k <= r; k++) { const Y = y + k; if (Y >= 0 && Y < h) { t += b[Y * w + x]; n++; } }
      a[y * w + x] = t / n;
    }
  }
  return a;
}

/** A 2x2 ordered dither's thresholds, 0..1: its sparsest pattern a dot every other pixel and row. */
const BAYER = [0, 2, 3, 1].map(v => (v + 0.5) / 4);

const put = (img: ImageData, i: number, c: number, a = 255) => {
  img.data[i * 4] = (c >> 16) & 255; img.data[i * 4 + 1] = (c >> 8) & 255; img.data[i * 4 + 2] = c & 255; img.data[i * 4 + 3] = a;
};

/** The pond's art from its shape and tiles (`World`'s `pond`). Deterministic: its own seeded noise and draws only. */
export function paintPond(pond: { shape: PondShape; water: Uint8Array }): PondPaint {
  const { shape: s, water } = pond;
  const GW = s.w * G, GH = s.h * G, N = GW * GH, seed = s.seed;
  /** World tiles at an art pixel's middle, and noise there (sampled from the world's origin, as the ground's is). */
  const tx = (X: number) => s.x0 + (X + 0.5) / G, ty = (Y: number) => s.y0 + (Y + 0.5) / G;
  const noise = (X: number, Y: number, scale: number, k: number) => fbm((tx(X) - s.origin.x) * scale, (ty(Y) - s.origin.y) * scale, seed + k, 3);

  // The plan: the ground cut away to the water, the field pulled toward the water tiles' edges (a bilinear blend of
  // the tiles between their middles, so the pull has no steps).
  const dry = (i: number, j: number) => (i >= 0 && j >= 0 && i < s.w && j < s.h && water[j * s.w + i] === 1 ? 0 : 1);
  const blend = (X: number, Y: number) => {
    const fx = (X + 0.5) / G - 0.5, fy = (Y + 0.5) / G - 0.5, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    return (dry(i, j) * (1 - u) + dry(i + 1, j) * u) * (1 - v) + (dry(i, j + 1) * (1 - u) + dry(i + 1, j + 1) * u) * v;
  };
  const plan = new Int32Array(N), open = new Uint8Array(N);
  for (let Y = 0; Y < GH; Y++) for (let X = 0; X < GW; X++) {
    const b = blend(X, Y);
    if (b > 0.999) continue;
    if (s.field(tx(X), ty(Y)) + PULL * (b - 0.5) < 0) plan[Y * GW + X] = open[Y * GW + X] = 1;
  }
  despeckle(plan, GW, GH, 40);
  const F = (X: number, Y: number) => X >= 0 && Y >= 0 && X < GW && Y < GH && plan[Y * GW + X] === 1;
  const depth = chamfer(open, GW, GH);
  // The floor's depth for its colour: the distance from the shore, softened, so the steps run smooth and wide rather
  // than ringing every bend of the shore.
  const soft = blur(depth, GW, GH, 6);
  /** Each surface pixel's place on the steps: the step it falls in, and how far through it. */
  const level = new Float32Array(N);

  // Each pixel's part: -1 clear, else an index into `colours` below, so each step's specks can be merged.
  const colours: number[] = [];
  const colour = (c: number) => { let k = colours.indexOf(c); if (k < 0) { k = colours.length; colours.push(c); } return k; };
  const part = new Int32Array(N).fill(-1);
  /** Water pixels: which step, and whether shadowed or in the reflection, kept apart for the info texture. */
  const surface = new Uint8Array(N), shadow = new Uint8Array(N), mirror = new Uint8Array(N);
  for (let Y = 0; Y < GH; Y++) for (let X = 0; X < GW; X++) {
    const i = Y * GW + X;
    if (!F(X, Y)) {
      // The wet earth round the water, but along the north shore, where the bank's lit lip is the edge.
      if (F(X - 1, Y) || F(X + 1, Y) || F(X, Y - 1)) part[i] = colour(RIM);
      continue;
    }
    // Rows of the bank's face above: how far down this pixel is from where the ground breaks off.
    let j = 0;
    while (j < BANK && F(X, Y - j - 1)) j++;
    if (j < BANK) {
      part[i] = colour(FACE[Math.min(j, FACE.length - 1)]);
      continue;
    }
    surface[i] = 1;
    const Yp = Y - BANK;
    // The south and west rims' shadow: a ray toward the sun from the water meets the ground before rising past it.
    let shade = false;
    for (let t = 0.5; t <= BANK && !shade; t += 0.5) if (!F(Math.round(X - t), Math.round(Yp + 0.8 * t))) shade = true;
    shadow[i] = shade ? 1 : 0;
    const d = Math.min(depth[Yp * GW + X] * 1.6, soft[Yp * GW + X] * 1.3) + (noise(X, Y, 0.3, 7) - 0.5) * 9;
    let step = 0;
    while (step < STEPS.length && d >= STEPS[step]) step++;
    const lo = step ? STEPS[step - 1] : 0;
    level[i] = step < STEPS.length ? step + Math.max(0, d - lo) / (STEPS[step] - lo) : step;
    // The bank's reflection, just under its foot, a row of face to a row of water, mirrored.
    let k = 0;
    while (k < BANK && F(X, Y - BANK - k - 1)) k++;
    let c = WATER[Math.min(WATER.length - 1, step + (shade ? 2 : 0))];
    // Pebbles and silt on the shelf, showing through the shallows.
    if (step <= 2) {
      const grit = noise(X, Y, 3.2, 11);
      if (grit > 0.66) c = mixColor(c, GRIT, 0.2);
      else if (grit < 0.3) c = mixColor(c, WATER[WATER.length - 1], 0.18);
    }
    if (k < BANK && !shade) {
      c = mixColor(c, FACE[BANK - 1 - k], 0.28);
      mirror[i] = 1;
    }
    part[i] = colour(c);
  }
  // A step's lone few pixels are noise: merged into whichever step surrounds them. The rim and faces are lines,
  // drawn on purpose.
  const keep = new Set([RIM, ...FACE].map(colour));
  despeckle(part, GW, GH, 4, l => keep.has(l));
  // Into the last part of each step, an ordered dither of the next one deeper, thickening toward it: the floor falls
  // away in a gradient rather than a stack of outlines.
  for (let i = 0; i < N; i++) {
    if (!surface[i] || mirror[i]) continue;
    const n = WATER.indexOf(colours[part[i]]);
    if (n < 0 || n + 1 >= WATER.length) continue;
    // Not in the shallows' narrow steps, where a dither would only speckle.
    if (level[i] < 2) continue;
    const Y = (i / GW) | 0, X = i - Y * GW, fr = level[i] - (n - (shadow[i] ? 2 : 0));
    if (fr >= 0 && fr < 1 && fr > 1 - 0.7 * BAYER[(Y & 1) * 2 + (X & 1)]) part[i] = colour(WATER[n + 1]);
  }
  // Where the shore jogs, a lone pixel of a face's row or of the rim: given the colour most round it.
  for (let Y = 0; Y < GH; Y++) for (let X = 0; X < GW; X++) {
    const i = Y * GW + X, l = part[i];
    if (l < 0 || !keep.has(l)) continue;
    const near = new Map<number, number>();
    let alone = true;
    for (let dy = -1; dy <= 1 && alone; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = X + dx, y = Y + dy, n = (dx || dy) && x >= 0 && y >= 0 && x < GW && y < GH ? part[y * GW + x] : -1;
      if (n === l) { alone = false; break; }
      if (n >= 0) near.set(n, (near.get(n) ?? 0) + 1);
    }
    if (alone && near.size) part[i] = [...near].sort((a, b) => b[1] - a[1])[0][0];
  }

  // The stones (`pond-stones.ts`): in the water and at its shore, under it, and on the ground round it.
  const wd = new Float32Array(N);
  for (let i = 0; i < N; i++) if (surface[i]) wd[i] = depth[i - BANK * GW];
  const stones = paintStones({
    GW, GH, G, seed, F, surface, wd, water, tw: s.w, shadow, mirror, WATER,
    colourAt: i => (part[i] >= 0 ? colours[part[i]] : -1), setColour: (i, c) => { part[i] = colour(c); },
  });

  const base = new ImageData(GW, GH), info = new ImageData(GW, GH);
  const standing = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (stones.colour[i] >= 0) { put(base, i, stones.colour[i]); continue; }
    if (part[i] >= 0) put(base, i, colours[part[i]]);
    else if (stones.cast[i]) put(base, i, SHADE, stones.cast[i]);
    if (surface[i]) {
      const Y = (i / GW) | 0, X = i - Y * GW, d = depth[(Y - BANK) * GW + X];
      put(info, i, ((1 + Math.min(254, Math.round((d / 60) * 254))) << 16) | ((shadow[i] | (mirror[i] << 1)) << 8));
      standing[i] = 1;
    }
  }
  const clear = chamfer(standing, GW, GH);

  const KW = s.w * KG, KH = s.h * KG;
  const surfaceAt = (X: number, Y: number) => {
    const gx = Math.floor(((X + 0.5) * G) / KG), gy = Math.floor(((Y + 0.5) * G) / KG);
    return gx >= 0 && gy >= 0 && gx < GW && gy < GH ? (clear[gy * GW + gx] * KG) / G : 0;
  };
  const over = new ImageData(KW, KH);
  paintPads(over, KW, KH, surfaceAt, seed);
  const reeds = placeReeds(surfaceAt, KW, KH, seed);
  return { gw: GW, gh: GH, base, info, clear, kw: KW, kh: KH, over, reeds };
}

/**
 * Lily pads on the water, at the characters' grid: three loose drifts of flat discs, each a different size with its
 * notch cut to the middle, lit on the west rim and dark on the east, and a pale pink water lily on two of them.
 */
function paintPads(img: ImageData, W: number, H: number, clearAt: (x: number, y: number) => number, seed: number) {
  const rand = rng(seed * 13 + 5);
  const spots: [number, number][] = [];
  for (let Y = 0; Y < H; Y += 3) for (let X = 0; X < W; X += 3) { const c = clearAt(X, Y); if (c > 18 && c < 40) spots.push([X, Y]); }
  if (!spots.length) return;
  const pads: { x: number; y: number; r: number; notch: number; ramp: number[]; flower: boolean }[] = [];
  /** Each drift's pads' radii, largest first. */
  const drifts = [[9, 7, 5.5], [8, 6], [8.5, 6.5, 5]];
  const centres: [number, number][] = [];
  drifts.forEach((radii, n) => {
    // Drifts apart from one another, in the calmer water near the shore.
    let centre: [number, number] | undefined;
    for (let tries = 0; tries < 80 && !centre; tries++) {
      const c = spots[Math.floor(rand() * spots.length)];
      if (centres.every(o => Math.hypot(o[0] - c[0], o[1] - c[1]) > 70)) centre = c;
    }
    if (!centre) return;
    centres.push(centre);
    radii.forEach((r0, k) => {
      for (let tries = 0; tries < 60; tries++) {
        const r = r0 + rand() * 0.8, a = rand() * Math.PI * 2, d = k ? radii[0] + r0 + rand() * 3 : 0;
        const x = Math.round(centre![0] + Math.cos(a) * d), y = Math.round(centre![1] + Math.sin(a) * d * 0.85);
        if (clearAt(x, y) < r + 3) continue;
        // Loose: touching now and then, never one hidden under another.
        if (pads.some(p => Math.hypot(p.x - x, (p.y - y) / 0.85) < (p.r + r) * 0.95)) continue;
        pads.push({ x, y, r, notch: rand() * Math.PI * 2, ramp: PADS, flower: n !== 1 && k === 0 });
        return;
      }
    });
  });
  pads.sort((a, b) => a.y - b.y || a.x - b.x);
  for (const p of pads) {
    const R = Math.ceil(p.r) + 1, nx = Math.cos(p.notch), ny = Math.sin(p.notch);
    // A disc seen a little from the south, so wider than tall; the notch a wedge from its middle to its rim.
    const inPad = (x: number, y: number) => {
      const dx = x + 0.5 - p.x, dy = (y + 0.5 - p.y) / 0.85, d = Math.hypot(dx, dy);
      if (d >= p.r) return false;
      const along = dx * nx + dy * ny, across = Math.abs(dx * ny - dy * nx);
      return !(along > 0.5 && across < 0.45 + along * 0.13);
    };
    for (let y = p.y - R; y <= p.y + R; y++) for (let x = p.x - R; x <= p.x + R; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H || !inPad(x, y)) continue;
      const dx = x + 0.5 - p.x, dy = (y + 0.5 - p.y) / 0.85, d = Math.hypot(dx, dy) || 1e-6, toSun = (-dx + dy * 0.8) / (d * 1.28);
      // The rim round its edge lit or shaded; the notch's sides as the pad, so the slit stays a slit.
      const rim = edgeOf(inPad, x, y) && d > p.r - 1.6;
      const c = rim ? (toSun > 0.1 ? p.ramp[1] : toSun < -0.3 ? p.ramp[4] : p.ramp[3]) : p.ramp[2];
      put(img, y * W + x, c);
    }
    if (p.flower) {
      // A water lily seven by seven: pale pink petals, pointed, round a yellow heart; the east ones in shade.
      const rows = ['..l.l..', 'l.lpl.l', '.ppypp.', 'lpyyyps', '.ppyps.', 's.psp.s', '..s.s..'];
      const fx = Math.round(p.x - nx * p.r * 0.35), fy = Math.round(p.y - ny * p.r * 0.3);
      rows.forEach((row, y) => [...row].forEach((ch, x) => {
        const c = ({ l: LILY[0], p: LILY[1], s: LILY[2], y: LILY[3] } as Record<string, number>)[ch];
        if (c !== undefined) put(img, (fy - 3 + y) * W + fx - 3 + x, c);
      }));
    }
  }
}

/**
 * Reeds standing in the shallows at the shore, in a few clusters round it: each a full clump with cattails and a
 * smaller one or two beside it, the last only leaves. Their art and roots, at the characters' grid.
 */
function placeReeds(clearAt: (x: number, y: number) => number, W: number, H: number, seed: number) {
  const rand = rng(seed * 31 + 9), shallows: [number, number][] = [];
  for (let Y = 0; Y < H; Y += 2) for (let X = 0; X < W; X += 2) {
    const c = clearAt(X, Y);
    if (c >= 3 && c <= 6) shallows.push([X, Y]);
  }
  const cx = shallows.reduce((t, p) => t + p[0], 0) / Math.max(1, shallows.length), cy = shallows.reduce((t, p) => t + p[1], 0) / Math.max(1, shallows.length);
  const out: { raster: Raster; ax: number; x: number; y: number }[] = [];
  // The shore toward each of these bearings from the middle (y grows south), the first four well apart: the north-east,
  // the west, the south-east, the north and the south.
  const sites: [number, number][] = [];
  for (const [bearing, size] of [[-0.9, 3], [3.0, 3], [0.75, 3], [-1.6, 2], [1.6, 2]] as const) {
    if (sites.length >= 4) break;
    let best: [number, number] | null = null, score = -Infinity;
    for (const p of shallows) {
      const a = Math.atan2(p[1] - cy, p[0] - cx), along = Math.cos(a - bearing);
      if (along > score && sites.every(o => Math.hypot(o[0] - p[0], o[1] - p[1]) > 60)) { score = along; best = p; }
    }
    if (!best || score < 0.7) continue;
    sites.push(best);
    const roots: [number, number][] = [best];
    // Along the shore from there, each a little apart.
    for (let k = 1; k < size; k++) {
      const near = shallows.filter(p => roots.every(r => Math.hypot(p[0] - r[0], p[1] - r[1]) > 9) && Math.hypot(p[0] - best![0], p[1] - best![1]) < 9 + k * 8);
      if (near.length) roots.push(near[Math.floor(rand() * near.length)]);
    }
    roots.forEach(([x, y], k) => out.push({ ...reedClump(k ? (k === 1 ? 8 : 6) : 12, rand, k ? (k === 1 ? 1 : 0) : 2 + Math.floor(rand() * 2), k ? 0.75 : 1), x, y }));
  }
  return out;
}

/**
 * A clump of reeds: `n` leaves rising from one root and arching out, two pixels across at the foot and one above,
 * the ones at the back darker and the front's lit down their west side; among them `heads` cattails on stems, their
 * heads three pixels across, lit on the west. Its root at (`ax`, the bottom row).
 */
export function reedClump(n: number, rand: () => number, heads = 2 + Math.floor(rand() * 2), scale = 1): { raster: Raster; ax: number } {
  const w = 23, h = 36, ax = 11, r = new Raster(w, h);
  const leaves = Array.from({ length: n }, (_, k) => {
    const side = k % 2 ? 1 : -1, spread = 0.25 + (k / n) * 0.75;
    return { lean: side * spread * 6 + (rand() - 0.5) * 2, curve: side * (1 + rand() * 3.5), tall: Math.floor((16 + rand() * 15) * scale), back: k < n * 0.4 };
  });
  // The back's first, so the front's lit leaves cross over them.
  leaves.sort((a, b) => +b.back - +a.back || a.tall - b.tall);
  for (const l of leaves) {
    for (let y = 0; y < l.tall; y++) {
      const t = y / l.tall, x = Math.round(ax + l.lean * t + l.curve * t * t);
      const lit = !l.back && l.lean <= 0.5;
      const c = l.back ? (t > 0.7 ? REED[2] : REED[3]) : y < 2 ? REED[3] : lit && t > 0.25 ? REED[0] : REED[1];
      r.set(x, h - 1 - y, c);
      // Two across at the foot: the east one in shade.
      if (t < 0.45 && !l.back) r.set(x + 1, h - 1 - y, REED[2]);
    }
  }
  for (let k = 0; k < heads; k++) {
    const x = ax + [-1, 3, -4][k], top = 1 + Math.floor(rand() * 4) + k * 4;
    for (let y = top + 8; y < h; y++) r.set(x, y, y > h - 5 ? REED[3] : REED[2]);
    r.set(x, top, CATTAIL[1]);
    for (let y = top + 1; y < top + 8; y++) {
      const end = y === top + 1 || y === top + 7;
      r.set(x - 1, y, end ? CATTAIL[1] : CATTAIL[0]);
      r.set(x, y, end ? CATTAIL[2] : CATTAIL[1]);
      r.set(x + 1, y, CATTAIL[2]);
    }
  }
  // Where leaves cross, a lone pixel of one's shade: given the colour most round it.
  const lone: [number, number, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = r.get(x, y), near = new Map<number, number>();
    if (c < 0) continue;
    let alone = true;
    for (let dy = -1; dy <= 1 && alone; dy++) for (let dx = -1; dx <= 1; dx++) {
      const n = dx || dy ? r.get(x + dx, y + dy) : -1;
      if (n === c) { alone = false; break; }
      if (n >= 0) near.set(n, (near.get(n) ?? 0) + 1);
    }
    if (alone && near.size) lone.push([x, y, [...near].sort((a, b) => b[1] - a[1])[0][0]]);
  }
  for (const [x, y, c] of lone) r.set(x, y, c);
  return { raster: r, ax };
}

/** The koi, each a variety: its length (the characters' art pixels, 40 a tile), and its skin painted in `skin`. */
export type Variety = 'kohaku' | 'tancho' | 'sanke' | 'showa' | 'ogon' | 'orenji' | 'hariwake';
export interface KoiSpec { variety: Variety; length: number; seed: number }
export const KOI: KoiSpec[] = [
  { variety: 'kohaku', length: 40, seed: 2 },
  { variety: 'orenji', length: 38, seed: 10 },
  { variety: 'showa', length: 36, seed: 3 },
  { variety: 'sanke', length: 35, seed: 4 },
  { variety: 'ogon', length: 34, seed: 5 },
  { variety: 'hariwake', length: 32, seed: 11 },
  { variety: 'kohaku', length: 30, seed: 9 },
  { variety: 'tancho', length: 29, seed: 6 },
];

/** Koi colours: white, red, black; an ogon's gold and an orenji's orange, each light down the back and deep at the flanks. */
export const SKIN = {
  white: 0xf8f4ea, red: 0xe0321c, black: 0x1f1e24,
  gold: [0xffdc72, 0xf2b42e, 0xd08a1a], orange: [0xffa64a, 0xf27a1c, 0xcc5512],
};
/** Each variety's fins (they show the water through them), and whether its scales shine (an ogon's metallic sheen). */
export const FINS: Record<Variety, { fin: number; root?: number; sheen: boolean }> = {
  kohaku: { fin: SKIN.white, sheen: false },
  tancho: { fin: SKIN.white, sheen: false },
  sanke: { fin: SKIN.white, sheen: false },
  showa: { fin: SKIN.white, root: SKIN.black, sheen: false },
  ogon: { fin: 0xffe08a, sheen: true },
  orenji: { fin: 0xffb066, sheen: true },
  hariwake: { fin: SKIN.white, sheen: false },
};

/** A skin's texels: along the body from snout to tail's root, and across it from one flank to the other. */
export const SKIN_W = 32, SKIN_H = 13;
/** The share of a koi's length its trunk (snout to the tail's root) takes; the tail fin is the rest. */
export const TRUNK = 0.8;

/**
 * A koi's pattern over its trunk, as its variety wears it: patches of red and black in body space (so they bend as
 * it swims), their edges wandered by noise and their specks merged, so every patch is a few pixels across at least.
 */
export function skin(k: KoiSpec): number[] {
  const out = new Array<number>(SKIN_W * SKIN_H).fill(SKIN.white);
  const L = k.length;
  // In pixels of the koi itself, so a patch's size doesn't depend on the texture's.
  const at = (i: number, j: number) => ({ u: ((i + 0.5) / SKIN_W) * TRUNK, s: ((j + 0.5) / SKIN_H) * 2 - 1 });
  const wob = (u: number, s: number, n: number) => (fbm(u * 9 + k.seed * 3.1, s * 1.6 + n, k.seed + n, 2) - 0.5) * 2;
  const patches = (colour: number, list: [number, number, number][], spread = 0.8) => {
    for (let j = 0; j < SKIN_H; j++) for (let i = 0; i < SKIN_W; i++) {
      const { u, s } = at(i, j);
      for (const [u0, u1, lean] of list) {
        const span = (u1 - u0) / 2, mid = (u0 + u1) / 2, e = Math.abs(u - mid) / span + wob(u, s, colour & 7) * 0.22;
        const across = Math.abs(s - lean) / spread + wob(u, s, 3) * 0.25;
        if (e * e + across * across * 0.6 < 1) out[j * SKIN_W + i] = colour;
      }
    }
  };
  const solid = (c: number) => out.fill(c);
  /** A metal's three tones: light down the back, the body, deep at the flanks. */
  const metal = (tones: number[]) => {
    for (let j = 0; j < SKIN_H; j++) for (let i = 0; i < SKIN_W; i++) {
      const { u, s } = at(i, j), a = Math.abs(s) + wob(u, s, 6) * 0.08;
      out[j * SKIN_W + i] = a < 0.28 ? tones[0] : a < 0.74 ? tones[1] : tones[2];
    }
  };
  switch (k.variety) {
    case 'kohaku':
      // Bold red over white: a crown on the head, the snout left white, and big patches down the back.
      patches(SKIN.red, k.length > 34 ? [[0.05, 0.2, 0], [0.24, 0.5, 0.35], [0.46, 0.7, -0.35]] : [[0.05, 0.21, 0.05], [0.28, 0.66, -0.25]], 0.85);
      break;
    case 'tancho': {
      // One round red crown on the head, the variety's whole point.
      for (let j = 0; j < SKIN_H; j++) for (let i = 0; i < SKIN_W; i++) {
        const { u, s } = at(i, j);
        if (Math.hypot((u - 0.13) * L, s * 0.16 * L) < 3.4) out[j * SKIN_W + i] = SKIN.red;
      }
      break;
    }
    case 'sanke':
      patches(SKIN.red, [[0.05, 0.24, 0.05], [0.29, 0.56, -0.3], [0.6, 0.76, 0.3]], 0.9);
      patches(SKIN.black, [[0.34, 0.42, 0.45], [0.5, 0.58, -0.4], [0.64, 0.71, 0.35]], 0.38);
      break;
    case 'showa':
      solid(SKIN.black);
      patches(SKIN.red, [[0.03, 0.22, 0.1], [0.3, 0.48, -0.15], [0.54, 0.68, 0.2]], 0.95);
      patches(SKIN.white, [[0.22, 0.3, -0.55], [0.47, 0.56, 0.5], [0.68, 0.78, -0.2]], 0.5);
      break;
    case 'ogon': metal(SKIN.gold); break;
    case 'orenji': metal(SKIN.orange); break;
    case 'hariwake':
      // Orange over white, as bold as a kohaku's red.
      patches(SKIN.orange[1], [[0.04, 0.3, -0.3], [0.24, 0.56, 0.4], [0.5, 0.74, -0.3]], 0.8);
      break;
  }
  // Specks smaller than three texels go to whatever surrounds them.
  const labels = Int32Array.from(out), all = [...new Set(out)];
  const idx = Int32Array.from(labels, c => all.indexOf(c));
  despeckle(idx, SKIN_W, SKIN_H, 3);
  return Array.from(idx, i => all[i]);
}

/** Leaves floating on the water, the crescent's own colours. */
export const LEAVES = [0xd2652a, 0xe8862c, 0xf0bd3c, 0xa8542a];

/** For the art audit: the pond's still art as images. */
export function pondPieces(p: PondPaint): { base: ImageData; over: ImageData; reeds: Raster[] } {
  return { base: p.base, over: p.over, reeds: p.reeds.map(r => r.raster) };
}
