import { bayer } from '../fx/pixel';
import { fbm, fbmGrid, hash, rng, valueNoise } from '../noise';
import { despeckle, Raster } from '../pixelart';
import { GROUND_SHADOW } from './amphitheatre';

/**
 * The cave, painted: an organic plan of packed earth walled in rock, drawn as a heightfield in the game's projection
 * (a height of z draws z higher on screen), column by column from the back. The back walls rise as cliffs whose
 * faces show; the near ones are cut low, as a game's cutaway, so they never hide the floor; past the walls' tops the
 * rock goes dark, as a cave's roof does. Unmined gems and gold are set in the faces. Painted as if in a soft, even
 * light: the room's light map (`night.ts`) does the lighting, so the art keeps a narrow range of values and leaves
 * the brightest to what glows.
 */

/** Art pixels a tile; the plan in tiles; the art in art pixels. */
export const P = 25, W = 40, H = 32, AW = W * P, AH = H * P;

/**
 * Ramps, darkest first, each hue-shifted: shadows lean violet, lights warm. The rock is the gem clusters' own cool
 * stone in its shadows, warming to an ochre grey in its lights, so the clusters sit in it; the earth is warmer and
 * a little darker than the rock's lit faces, so floor and walls read apart.
 */
export const ROCK = [0x0c0a0f, 0x17131a, 0x231d24, 0x30282d, 0x3f3537, 0x504442, 0x625450, 0x76665e, 0x8b7a6e, 0xa19082];
/** Iron staining under the seeps: the rock's values, warmed toward ochre. */
export const RUST = [0x0c0a0f, 0x17131a, 0x271d21, 0x352828, 0x453431, 0x57433a, 0x6a5346, 0x7e6453, 0x937762, 0xa88d74];
export const EARTH = [0x1c1517, 0x291f1e, 0x372a26, 0x46372f, 0x574538, 0x695443, 0x7c654f, 0x8f765d];
/** Bedrock showing through the floor: the pebbles' stone, half in the earth's hue. */
export const SHALE = [0x2b2421, 0x362c28, 0x463a33, 0x56483e, 0x69594b];
export const PEBBLE = [0x26211f, 0x352e2a, 0x453c36, 0x564c44, 0x695e53, 0x7e7164];
export const WATER = [0x0e141b, 0x141d26, 0x1c2a35, 0x2a3c49, 0x435a69, 0x7393a2];
export const ROOT = [0x1f1510, 0x2e2018, 0x412d21, 0x553b2a];
/** Moss, a step darker than the rock it covers and a deep green, leaning cool so warm torchlight doesn't yellow it. */
export const LICHEN = [0x212a20, 0x2b3827, 0x37482e];
/** The visualiser's gem and gold clusters' own colours, with a deeper step for crystals sunk in rock. */
export const GEM = [0x4a2152, 0x6e3373, 0x9d4b9f, 0xc063c3, 0xfc86ff, 0xffffff];
export const GOLD = [0x4f2d0e, 0x7a4512, 0x9f5b14, 0xce7313, 0xffb700, 0xfff1c4];

/** The back walls' faces: how high their rock rises (art pixels), and over what ground depth it gets there. */
const RISE = 13, CLIFF = 50;
/** The near walls, cut low: their slope (never steep enough to hide the floor behind) and greatest height. */
const NEAR_SLOPE = 0.7, NEAR_MAX = 18;
/** Light for the painted forms (west, south and up, as the visualiser's sun), and the share every surface gets regardless. */
const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
const AMBIENT = 0.3;
/** The floor's label for bedrock showing through the earth. */
const OUTCROP = 100;
/** The rock's plates: across, in art pixels, and how much flatter than wide. */
const PLATE = 21, SQUASH = 1.4;
/** The rock's beds, art pixels thick. */
const BED = 6;

export interface Pt { x: number; y: number }
export interface Plan {
  /** Tiles of open floor (the pillars' included), W by H. */
  floor: Uint8Array;
  /** Floor tiles a stalagmite stands on, which block walking and sight. */
  pillars: Pt[];
  /** Gem and gold clusters at the walls' feet, which can be mined. */
  gems: Pt[];
  gold: Pt[];
  altar: Pt;
  /** Torches on posts either side of the altar. */
  posts: Pt[];
  /** Where the shaft of daylight through the roof lands: a tile, kept clear. */
  shaft: Pt;
  entry: Pt;
  /** The tunnel's last row, the way out. */
  exit: { x0: number; y: number; width: number };
  /** Shallow pools on the floor, art pixels: centre and radii. */
  pools: { x: number; y: number; rx: number; ry: number }[];
}

/** The plan's parts, in tiles: the main chamber, an apse for the altar, bays and alcoves off it, and the tunnel in. */
const BLOBS = [
  { x: 20, y: 14.8, rx: 13.1, ry: 7.6 },
  { x: 20, y: 7.6, rx: 4.6, ry: 3.4 },
  { x: 6.9, y: 12.4, rx: 4.4, ry: 3.1 },
  { x: 33.4, y: 18.4, rx: 4, ry: 2.8 },
  { x: 29, y: 8.8, rx: 3.6, ry: 2.3 },
  { x: 11.5, y: 21.2, rx: 3.2, ry: 2 },
];
const TUNNEL = [[20.6, 21], [18.9, 24.6], [20.1, 28.2], [19.7, 33]], TUNNEL_HALF = 1.5;
const SEED = 23;

const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
/**
 * `Math.min(d, segDist(...))`, skipping the segment where its bounding box alone lies farther than `d` (by more than
 * any rounding, so the result is the same to the bit).
 */
const nearer = (d: number, px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  // A segment of no length measures NaN, as it always did.
  if (ax === bx && ay === by) return Math.min(d, segDist(px, py, ax, ay, bx, by));
  const ox = Math.max(Math.min(ax, bx) - px, px - Math.max(ax, bx), 0), oy = Math.max(Math.min(ay, by) - py, py - Math.max(ay, by), 0);
  return ox * ox + oy * oy > (d + 1e-6) * (d + 1e-6) ? d : Math.min(d, segDist(px, py, ax, ay, bx, by));
};

/**
 * `fbm(px / sx, py / sy, seed, octaves)` at every art pixel, `[py * AW + px]`, to the bit (`fbmGrid`), into a spare
 * grid if one is given back (each is 6.4 MB, so a grid done with goes back to `spare` for the next).
 */
const fbmArt = (spare: Float64Array[], sx: number, sy: number, seed: number, octaves: number) =>
  fbmGrid(Float64Array.from({ length: AW }, (_, px) => px / sx), Float64Array.from({ length: AH }, (_, py) => py / sy), seed, octaves, spare.pop() ?? new Float64Array(AW * AH));

/** How far inside the plan's shapes a point (tiles) is: under 1 inside. */
function shapeAt(x: number, y: number) {
  let d = Infinity;
  for (const b of BLOBS) d = Math.min(d, Math.hypot((x - b.x) / b.rx, (y - b.y) / b.ry));
  for (let i = 0; i + 1 < TUNNEL.length; i++) d = Math.min(d, segDist(x, y, TUNNEL[i][0], TUNNEL[i][1], TUNNEL[i + 1][0], TUNNEL[i + 1][1]) / TUNNEL_HALF);
  return d;
}

export function cavePlan(): Plan {
  const floor = new Uint8Array(W * H);
  for (let y = 1; y < H; y++) for (let x = 2; x < W - 2; x++) {
    const n = (fbm(x * 0.31, y * 0.31, SEED, 3) - 0.5) * 0.34;
    if (shapeAt(x + 0.5, y + 0.5) + n < 1) floor[y * W + x] = 1;
  }
  // The largest piece only, and no lone tiles of rock left standing in the open.
  const seen = new Int32Array(W * H).fill(-1), sizes: number[] = [];
  for (let s = 0; s < W * H; s++) {
    if (!floor[s] || seen[s] >= 0) continue;
    const id = sizes.length, stack = [s];
    seen[s] = id;
    let n = 0;
    while (stack.length) {
      const i = stack.pop()!, x = i % W, y = (i / W) | 0;
      n++;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = (y + dy) * W + x + dx;
        if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H && floor[j] && seen[j] < 0) { seen[j] = id; stack.push(j); }
      }
    }
    sizes.push(n);
  }
  const main = sizes.indexOf(Math.max(...sizes));
  for (let i = 0; i < W * H; i++) if (floor[i] && seen[i] !== main) floor[i] = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!floor[i] && floor[i - 1] + floor[i + 1] + floor[i - W] + floor[i + W] >= 3) floor[i] = 1;
  }
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && !!floor[y * W + x];

  // The altar at the apse's back, on its middle line.
  let ay = 0;
  while (!open(20, ay)) ay++;
  const altar = { x: 20, y: ay + 1 };
  const posts = [{ x: altar.x - 2, y: altar.y }, { x: altar.x + 2, y: altar.y }].filter(p => open(p.x, p.y));
  // Stalagmites ringing the middle: cover from what is cast across the cave.
  const pillars = [{ x: 13, y: 15 }, { x: 27, y: 13 }, { x: 16, y: 19 }, { x: 25, y: 19 }, { x: 15, y: 10 }].filter(p => open(p.x, p.y));
  const taken = new Set([...pillars, altar, ...posts].map(p => p.y * W + p.x));
  /** The open tile nearest a point with rock behind it (north), for a cluster at a wall's foot. */
  const atWall = (tx: number, ty: number): Pt => {
    let best = { x: tx, y: ty }, far = Infinity;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!open(x, y) || open(x, y - 1) || taken.has(y * W + x) || y > 23) continue;
      if (!open(x, y + 1) || !(open(x - 1, y) || open(x + 1, y))) continue;
      const d = Math.hypot(x - tx, y - ty);
      if (d < far) { far = d; best = { x, y }; }
    }
    taken.add(best.y * W + best.x);
    return best;
  };
  const gems = [[4, 10], [10, 9], [17, 5], [26, 7], [31, 7], [36, 16], [8, 19], [30, 15]].map(([x, y]) => atWall(x, y));
  const gold = [[3, 13], [23, 5], [33, 16]].map(([x, y]) => atWall(x, y));
  let exitY = H - 1;
  while (!open(19, exitY) && !open(20, exitY)) exitY--;
  let x0 = 0;
  while (!open(x0, exitY)) x0++;
  let width = 0;
  while (open(x0 + width, exitY)) width++;
  const pools = [{ x: 7 * P, y: 14 * P + 4, rx: 30, ry: 12 }, { x: 24 * P, y: 22 * P - 2, rx: 22, ry: 8 }, { x: 34 * P + 8, y: 19 * P + 16, rx: 18, ry: 7 }];
  return { floor, pillars, gems, gold, altar, posts, shaft: { x: 20, y: 14 }, entry: { x: 19, y: exitY - 2 }, exit: { x0, y: exitY, width }, pools };
}

// ---------------------------------------------------------------- the paint

/** One painted crystal set in a face, for its glints and light. */
export interface Vein { x: number; y: number; kind: 'gem' | 'gold'; points: Pt[] }

export interface CaveArt {
  base: HTMLCanvasElement;
  /** The light map's ambient: each pixel's share of the cave's cool ambient, in greys; black where the roof is. */
  ambient: HTMLCanvasElement;
  /** Where each pixel's surface is: its ground point's row (art pixels) and height. */
  groundY: Int16Array;
  z: Int16Array;
  /** The surface's facing, for light from a point: a unit normal per pixel. */
  normal: Float32Array;
  veins: Vein[];
  /** The ground height field, for props standing at a wall's foot. */
  height: Float32Array;
}

/** Squared Euclidean distance transform, one row or column (Felzenszwalb and Huttenlocher). */
function edt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
}
function distance(inside: Uint8Array, w: number, h: number): Float32Array {
  const BIG = 1e12, g = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = inside[i] ? 0 : BIG;
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x];
    edt1(f, h, d, v, z);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = g[y * w + x];
    edt1(f, w, d, v, z);
    for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(d[x]);
  }
  return out;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smoothstep = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** The art floor: open tiles, their edges eased into curves and roughened, never eating far into a tile you can walk. */
function floorMask(plan: Plan, spare: Float64Array[]): Uint8Array {
  const m = new Uint8Array(AW * AH);
  const t = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : plan.floor[y * W + x]);
  const coarse = fbmArt(spare, 15, 15, SEED + 1, 3), fine = fbmArt(spare, 5, 5, SEED + 2, 2);
  for (let py = 0; py < AH; py++) for (let px = 0; px < AW; px++) {
    const u = (px + 0.5) / P - 0.5, v = (py + 0.5) / P - 0.5, x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
    // Smoothstep weights round the plan's corners into curves.
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const f = t(x0, y0) * (1 - sx) * (1 - sy) + t(x0 + 1, y0) * sx * (1 - sy) + t(x0, y0 + 1) * (1 - sx) * sy + t(x0 + 1, y0 + 1) * sx * sy;
    const n = (coarse[py * AW + px] - 0.5) * 0.42 + (fine[py * AW + px] - 0.5) * 0.1;
    // The tunnel runs out at the art's foot, open to the day.
    if (f + n > 0.5 || (py >= AH - 2 && f > 0.4)) m[py * AW + px] = 1;
  }
  spare.push(coarse, fine);
  // Clean edges: no rock or floor islands of a few pixels.
  const labels = new Int32Array(AW * AH);
  for (let i = 0; i < AW * AH; i++) labels[i] = m[i];
  despeckle(labels, AW, AH, 24);
  for (let i = 0; i < AW * AH; i++) m[i] = labels[i];
  return m;
}

export function paintCave(plan: Plan): CaveArt {
  const spare: Float64Array[] = [], floor = floorMask(plan, spare), dist = distance(floor, AW, AH);
  const Hf = new Float32Array(AW * AH), crag = fbmArt(spare, 11, 7, SEED + 3, 3);
  // Heights: cliffs where the floor lies south (the faces turned to the view), low cut slopes where it lies north.
  for (let py = 0; py < AH; py++) for (let px = 0; px < AW; px++) {
    const i = py * AW + px, d = dist[i];
    if (!d) continue;
    const up = (dist[Math.max(0, py - 1) * AW + px] - dist[Math.min(AH - 1, py + 1) * AW + px]) / 2;
    const back = smoothstep(-0.4, 0.4, up);
    const cliff = CLIFF * (1 - (1 - Math.min(1, d / RISE)) ** 2) + (d > 3 ? (crag[i] - 0.5) * 14 * Math.min(1, (d - 3) / 6) : 0);
    const near = Math.min(NEAR_SLOPE * d, NEAR_MAX);
    Hf[i] = Math.max(0, near + (cliff - near) * back);
  }
  spare.push(crag);
  // Project: each ground pixel draws from its top down to its foot, front rows over back ones.
  const owner = new Int16Array(AW * AH).fill(-1), zb = new Int16Array(AW * AH);
  for (let px = 0; px < AW; px++) for (let gy = 0; gy < AH; gy++) {
    const h = Math.round(Hf[gy * AW + px]);
    for (let sy = Math.max(0, gy - h); sy <= gy; sy++) { owner[sy * AW + px] = gy; zb[sy * AW + px] = gy - sy; }
  }
  // The surface's normal from the height field, smoothed a little so a face reads as one plane.
  const hAt = (x: number, y: number) => Hf[Math.max(0, Math.min(AH - 1, y)) * AW + Math.max(0, Math.min(AW - 1, x))];
  const normal = new Float32Array(AW * AH * 3), shade = new Float32Array(AW * AH);
  for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    const i = sy * AW + px, gy = owner[i];
    if (gy < 0) continue;
    const hx = (hAt(px + 2, gy) - hAt(px - 2, gy)) / 4, hy = (hAt(px, gy + 2) - hAt(px, gy - 2)) / 4;
    const len = Math.hypot(hx, hy, 1), nx = -hx / len, ny = -hy / len, nz = 1 / len;
    normal[i * 3] = nx; normal[i * 3 + 1] = ny; normal[i * 3 + 2] = nz;
    shade[i] = AMBIENT + (1 - AMBIENT) * Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
  }
  const flat = AMBIENT + (1 - AMBIENT) * LIGHT[2];

  const out = new Raster(AW, AH), ambient = new Uint8ClampedArray(AW * AH * 4), groundY = new Int16Array(AW * AH);
  const isFloor = (px: number, sy: number) => { const g = owner[sy * AW + px]; return g >= 0 && !Hf[g * AW + px]; };

  // ------------------------------------------------ rock
  // The rock breaks into plates, wider than tall as it lies in beds. Each tilts its own way a little, so takes the
  // light a step lighter or darker than its neighbours, and broad reaches of the wall differ by a step too; under a plate's lower edge and down its east side runs a
  // crevice in shadow, and its upper edge catches the light. Past the walls' tops the roof falls away into the dark.
  const cells = new Int32Array(AW * AH).fill(-1), warpU = fbmArt(spare, 19, 19, SEED + 34, 2), warpV = fbmArt(spare, 19, 19, SEED + 35, 2);
  const cellOf = (px: number, sy: number) => {
    // Warped, so the plates' edges wander as broken rock's do rather than running straight.
    const u = px / PLATE + (warpU[sy * AW + px] - 0.5) * 0.9, v = (sy * SQUASH) / PLATE + (warpV[sy * AW + px] - 0.5) * 0.7;
    const cx = Math.floor(u), cy = Math.floor(v);
    let best = Infinity, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = cx + i, gy = cy + j, sx = gx + 0.1 + 0.8 * hash(gx, gy, SEED + 30), sy2 = gy + 0.1 + 0.8 * hash(gx, gy, SEED + 31);
      const d = (u - sx) ** 2 + (v - sy2) ** 2;
      if (d < best) { best = d; id = ((gy + 512) << 12) | (gx + 512); }
    }
    return id;
  };
  const rockLabels = new Int32Array(AW * AH).fill(-1);
  const isRock = (i: number) => owner[i] >= 0 && Hf[owner[i] * AW + (i % AW)] > 0;
  for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    const i = sy * AW + px;
    if (isRock(i)) cells[i] = cellOf(px, sy);
  }
  spare.push(warpU, warpV);
  // Bedding: the rock lies in beds BED pixels thick at a constant height, so they wrap round the bays as the faces do.
  // Each plate tilts its beds its own way and shifts them, so a bed breaks and steps where it crosses a seam.
  const plateHash = (c: number, s: number) => hash(c & 4095, c >> 12, s);
  const bedAt = new Float32Array(AW * AH), bedLine = new Uint8Array(AW * AH);
  for (let i = 0; i < AW * AH; i++) { const c = cells[i]; if (c >= 0) bedAt[i] = (zb[i] + (0.04 + (plateHash(c, SEED + 36) - 0.5) * 0.3) * (i % AW)) / BED + plateHash(c, SEED + 37) * 3; }
  // On a bedding plane: one pixel a column (or row) along it, broken into lengths, only where the face is steep.
  for (let i = 0; i < AW * AH - AW; i++) {
    const c = cells[i], px = i % AW;
    if (c < 0 || px + 1 >= AW || cells[i + 1] !== c || cells[i + AW] !== c) continue;
    const f = bedAt[i], g = Math.max(Math.abs(bedAt[i + 1] - f), Math.abs(bedAt[i + AW] - f));
    // Where the surface folds over (a top seen from above, the projection's jumps), the beds make no line.
    if (g < 0.09 || g > 0.5) continue;
    const n = Math.round(f), d = (f - n) / g;
    if (d >= -0.5 && d < 0.5 && fbm(px / 8, n * 5.3 + (c & 4095) * 0.37, SEED + 38, 2) > 0.3) bedLine[i] = 1;
  }
  // Over the ground's rows: indexed by a pixel's ground point.
  const roofNoise = fbmArt(spare, 9, 9, SEED + 4, 2), reachNoise = fbmArt(spare, 64, 48, SEED + 41, 2);
  for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    const i = sy * AW + px, gy = owner[i];
    if (cells[i] < 0) continue;
    const d = dist[gy * AW + px], z = zb[i], c = cells[i];
    const roof = smoothstep(RISE + 1, RISE + 20, d + (roofNoise[gy * AW + px] - 0.5) * 12);
    const tilt = [-1, -1, 0, 0, 0, 1][Math.floor(plateHash(c, SEED + 32) * 6)];
    // Some beds a step darker or paler than the plate (harder and softer layers), and broad reaches of the wall a
    // step apart, so neither plates nor faces repeat one tone.
    const bed = hash(c & 4095, Math.floor(bedAt[i]), SEED + 39), layer = bed < 0.2 ? -1 : bed > 0.86 ? 1 : 0;
    const reach = (reachNoise[gy * AW + px] - 0.5) * 2.4;
    let v = 0.1 + 0.55 * (shade[i] / flat) + (tilt + (roof < 0.5 ? layer : 0) + reach) / (ROCK.length - 1) - 0.72 * roof;
    // Ambient occlusion where the face meets the floor.
    if (z < 3 && d < 4) v -= 0.11;
    let k = Math.floor(v * (ROCK.length - 1) + 0.5);
    const below = sy + 1 < AH ? cells[i + AW] : -1, right = px + 1 < AW ? cells[i + 1] : -1, above = sy > 0 ? cells[i - AW] : -1;
    const seam = (o: number) => hash(Math.min(c, o) & 4095, Math.max(c, o) & 4095, SEED + 33) < 0.62;
    if (roof < 0.7) {
      if (below >= 0 && below !== c && seam(below)) k -= 2;
      else if (right >= 0 && right !== c && seam(right)) k -= 1;
      else if (above >= 0 && above !== c && seam(above)) k += 1;
      // A bedding plane: a step dark where the bed above overhangs, the top of the bed under it a step lit.
      else if (roof < 0.4 && bedLine[i]) k -= 1;
      else if (roof < 0.4 && sy > 0 && bedLine[i - AW]) k += 1;
    }
    rockLabels[i] = Math.max(0, Math.min(ROCK.length - 1, k));
  }
  spare.push(roofNoise, reachNoise);
  despeckle(rockLabels, AW, AH, 3);
  const chipped = new Uint8Array(AW * AH);
  for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    const i = sy * AW + px;
    if (rockLabels[i] < 0) continue;
    let k = rockLabels[i];
    // The lip: a face's top edge catches the light, a step up, where the face is steep enough to have one; chipped
    // away in places, the break a notch in shadow two pixels deep.
    const above = sy > 0 ? owner[i - AW] : -1, gy = owner[i];
    if (above >= 0 && above < gy - 1 && k > 1 && dist[gy * AW + px] < RISE + 6) {
      if (valueNoise(px / 3, gy / 3, SEED + 42) < 0.3) { k--; if (sy + 1 < AH) chipped[i + AW] = 1; } else k = Math.min(ROCK.length - 1, k + 1);
    } else if (chipped[i] && k > 1) k--;
    out.set(px, sy, ROCK[k]);
  }
  /** A pixel of the walls' faces, steep and turned to the view, below the roof. */
  const face = (px: number, sy: number, lo = 4, hi = 46) => {
    if (px < 1 || sy < 0 || px >= AW - 1 || sy >= AH) return false;
    const i = sy * AW + px, gy = owner[i];
    return cells[i] >= 0 && zb[i] >= lo && zb[i] <= hi && normal[i * 3 + 1] > 0.4 && dist[gy * AW + px] < RISE + 2;
  };
  const rockStep = (px: number, sy: number, dk: number) => { const k = ROCK.indexOf(out.get(px, sy)); if (k >= 0) out.set(px, sy, ROCK[Math.max(1, Math.min(ROCK.length - 1, k + dk))]); };
  // Joints: cracks running down through several beds (a short one reads as a brick's end), two steps dark, lit along their west edge where they open.
  {
    const r = rng(SEED + 43);
    for (let n = 0, made = 0; n < 6000 && made < 45; n++) {
      let x = 1 + Math.floor(r() * (AW - 2));
      const y0 = Math.floor(r() * AH);
      if (!face(x, y0, 8)) continue;
      made++;
      const len = 9 + Math.floor(r() * 14), lit = r() < 0.6;
      for (let y = y0; y < y0 + len && face(x, y, 1); y++) {
        if (y > y0 + 1 && r() < 0.2) { const s = r() < 0.5 ? -1 : 1; if (face(x + s, y, 1)) x += s; }
        rockStep(x, y, -2);
        if (lit && y < y0 + len - 1 && face(x - 1, y, 1)) rockStep(x - 1, y, 1);
      }
    }
  }
  // Seeps: water weeping down the faces from the beds, a dark wet streak with the iron it carries staining either side
  // ochre, widening as it runs, to a damp patch where it reaches the floor. More over the pools, which they feed.
  const seepFeet: Pt[] = [];
  {
    const r = rng(SEED + 44);
    for (let n = 0, made = 0; n < 8000 && made < 24; n++) {
      const pool = n % 2 === 0 ? plan.pools[(n >> 1) % plan.pools.length] : null;
      let x = pool ? Math.round(pool.x + (r() - 0.5) * pool.rx * 3) : 1 + Math.floor(r() * (AW - 2));
      const y0 = pool ? Math.round(pool.y - 20 - r() * 50) : Math.floor(r() * AH);
      if (!face(x, y0, 14, 40) || ROCK.indexOf(out.get(x, y0)) < 2) continue;
      made++;
      const wet = r() < 0.7, foot = 12 + Math.floor(r() * 26);
      let y = y0;
      for (; y < y0 + foot && face(x, y, 0, 46); y++) {
        const t = (y - y0) / foot, half = (t < 0.25 ? 0 : t < 0.6 ? 1 : 2) + (wet ? 0 : 1);
        if (y > y0 + 3 && r() < 0.12) { const s = r() < 0.5 ? -1 : 1; if (face(x + s, y, 0)) x += s; }
        for (let o = -half; o <= half; o++) {
          if (!face(x + o, y, 0)) continue;
          const k = ROCK.indexOf(out.get(x + o, y));
          if (k < 0) continue;
          if (wet && o === 0) out.set(x + o, y, ROCK[Math.max(1, k - 1)]);
          else if (k >= 2) out.set(x + o, y, RUST[k]);
        }
      }
      if (!face(x, y, 0, 46)) seepFeet.push({ x, y });
    }
  }

  // ------------------------------------------------ floor
  // Packed earth in broad fields a step apart, the ways smooth and the ground off them loose and rough (drifts, grit,
  // clods, scuffs, cracks), bedrock showing through toward the walls, a few patches of flagstones; the light map gives
  // the floor its big changes.
  const pathDist = (x: number, y: number) => {
    const pts = [[19.8 * P, AH], [19.5 * P, 25 * P], [20.4 * P, 20 * P], [20.5 * P, 14.5 * P], [20.5 * P, (plan.altar.y + 1) * P]];
    let d = Infinity;
    for (let k = 0; k + 1 < pts.length; k++) d = nearer(d, x, y, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
    return d;
  };
  const poolRing = (x: number, y: number) => {
    let best = Infinity;
    for (const p of plan.pools) {
      // A pool farther along either axis alone than the nearest yet is no nearer (by more than any rounding).
      const ax = Math.abs(x - p.x) / p.rx, ay = Math.abs(y - p.y) / p.ry;
      if (ax > best + 1e-9 || ay > best + 1e-9) continue;
      best = Math.min(best, Math.hypot((x - p.x) / p.rx, (y - p.y) / p.ry));
    }
    return best;
  };
  const poolAt = (x: number, y: number) => poolRing(x, y) + (fbm(x / 7, y / 5, SEED + 9, 2) - 0.5) * 0.5;
  /** `poolAt` at an art pixel. */
  const poolNoise = fbmArt(spare, 7, 5, SEED + 9, 2);
  const poolPx = (px: number, sy: number) => poolRing(px, sy) + (poolNoise[sy * AW + px] - 0.5) * 0.5;
  // The floor's albedo follows its use, in half steps (a checker of two tones) and one whole step at most: trodden
  // earth paler along the way from the tunnel to the altar and out to the clusters, dry and pale under the shaft,
  // damp and dark only under the walls and round the pools. The light map does the rest.
  const wayTo = plan.gems.concat(plan.gold).map(c => ({ x: (c.x + 0.5) * P, y: (c.y + 0.5) * P }));
  const branches = wayTo.map((c, n) => {
    // From the main way, bowed through a point off the straight line, so the ways don't radiate like spokes.
    const mx = 20.5 * P, my = Math.max(14.5 * P, Math.min(25 * P, c.y)), bow = (hash(n, 3, SEED + 20) - 0.5) * 0.6;
    return { mx, my, bx: (mx + c.x) / 2 - (c.y - my) * bow, by: (my + c.y) / 2 + (c.x - mx) * bow, cx: c.x, cy: c.y };
  });
  const branchDist = (x: number, y: number) => {
    let d = Infinity;
    for (const b of branches) d = nearer(nearer(d, x, y, b.mx, b.my, b.bx, b.by), x, y, b.bx, b.by, b.cx, b.cy);
    return d;
  };
  const shaftX0 = (plan.shaft.x + 0.5) * P, shaftY0 = (plan.shaft.y + 0.5) * P;
  const floorLabels = new Int32Array(AW * AH).fill(-1);
  const ragCoarse = fbmArt(spare, 8, 6, SEED + 11, 2), ragFine = fbmArt(spare, 3, 2.5, SEED + 19, 1), drift = fbmArt(spare, 30, 22, SEED + 60, 2), bare = fbmArt(spare, 40, 30, SEED + 62, 2);
  for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    if (!isFloor(px, sy)) continue;
    // Ragged at two scales, so no outline is a smooth blob.
    const j = sy * AW + px, rag = (ragCoarse[j] - 0.5) * 10 + (ragFine[j] - 0.5) * 4;
    const edge = distOutside(floor, px, sy) + rag * 0.7, odd = (px + sy) & 1;
    const way = pathDist(px, sy) + rag, branch = branchDist(px, sy) + rag * 1.2;
    const dry = Math.hypot(px - shaftX0, (sy - shaftY0) * 1.3) + rag * 1.6;
    // Pale: 2 a whole step, 1 a half step, 0 none.
    const pale = way < 6 || dry < 34 ? 2 : way < 14 || branch < 5 || dry < 62 ? 1 : 0;
    let k = pale === 2 || (pale === 1 && odd) ? 5 : 4;
    const pool = poolPx(px, sy);
    if (pool < 1.6) k = pool < 1.25 ? 2 : 3;
    else if (edge < 3) k = 2;
    else if (edge < 8 || (edge < 12 && odd)) k = 3;
    // Off the ways the earth lies loose, in broad drifts a half step darker, a whole one at their hearts; the ways are
    // packed smooth.
    if (way > 9 && branch > 3 && pool >= 1.6 && edge >= 3) {
      const m = drift[j] + rag * 0.01;
      if (m > 0.73 || (m > 0.64 && odd)) k--;
    }
    // Bedrock breaking through where the earth is thin, mostly toward the walls, never on the ways.
    const crop = bare[j] + 0.2 * (1 - smoothstep(10, 50, edge)) - 0.3 * (1 - smoothstep(12, 30, way)) + rag * 0.01;
    if (crop > 0.77 && pool >= 1.9 && edge >= 5) k = OUTCROP;
    floorLabels[sy * AW + px] = k;
  }
  spare.push(ragCoarse, ragFine, drift, bare);
  despeckle(floorLabels, AW, AH, 40);
  const outcrop = (x: number, y: number) => x >= 0 && y >= 0 && x < AW && y < AH && floorLabels[y * AW + x] === OUTCROP;
  /** The outcrops' beds: bands running across them at a dip, wandering a little, a few pixels thick. */
  const stratum = (x: number, y: number) => (y + x * 0.32 + (fbm(x / 23, y / 17, SEED + 63, 2) - 0.5) * 12) / 4;
  for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    const k = floorLabels[sy * AW + px];
    if (k < 0) continue;
    if (k !== OUTCROP) { out.set(px, sy, EARTH[k]); continue; }
    // Flat rock: its beds a step apart, their partings dark and broken, its north edge lit and its south in shadow
    // where it stands proud of the earth.
    const b = Math.floor(stratum(px, sy)), parting = Math.floor(stratum(px, sy + 1)) !== b && fbm(px / 7, b * 3.1, SEED + 65, 2) > 0.4;
    let rk = hash(b, 7, SEED + 64) < 0.4 ? 2 : 3;
    if (!outcrop(px, sy - 1)) rk = 4;
    else if (!outcrop(px, sy + 1) || parting) rk = 1;
    out.set(px, sy, SHALE[rk]);
  }
  for (let sy = 0; sy + 1 < AH; sy++) for (let px = 0; px < AW; px++) {
    const k = floorLabels[(sy + 1) * AW + px];
    if (outcrop(px, sy) && k > 0 && k !== OUTCROP) out.set(px, sy + 1, EARTH[k - 1]);
  }
  // Mud cracks where the shaft's daylight dries the earth: a broken net of polygons, finer toward the middle, a step
  // dark on the earth only.
  {
    const S = 11, site = (gx: number, gy: number) => ({ x: (gx + 0.15 + 0.7 * hash(gx, gy, SEED + 66)) * S, y: (gy + 0.15 + 0.7 * hash(gx, gy, SEED + 67)) * S });
    const cellAt = (x: number, y: number) => {
      const cx = Math.floor(x / S), cy = Math.floor(y / S);
      let best = Infinity, id = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const c = site(cx + i, cy + j), d = (x - c.x) ** 2 + (y - c.y) ** 2;
        if (d < best) { best = d; id = ((cy + j + 512) << 12) | (cx + i + 512); }
      }
      return id;
    };
    for (let sy = Math.floor(shaftY0 - 60); sy < shaftY0 + 60; sy++) for (let px = Math.floor(shaftX0 - 80); px < shaftX0 + 80; px++) {
      const dry = Math.hypot(px - shaftX0, (sy - shaftY0) * 1.3) + (fbm(px / 8, sy / 6, SEED + 11, 2) - 0.5) * 16;
      if (dry > 52 || !isFloor(px, sy)) continue;
      const c = cellAt(px, sy), o = cellAt(px + 1, sy) !== c ? cellAt(px + 1, sy) : cellAt(px, sy + 1);
      if (o === c || hash(Math.min(c, o) & 4095, Math.max(c, o) & 4095, SEED + 68) > 0.78 - dry / 120) continue;
      const k = EARTH.indexOf(out.get(px, sy));
      if (k >= 3) out.set(px, sy, EARTH[k - 1]);
    }
  }

  // Flagstones paving the apse round the altar and a few patches where the earth wears thin: large slabs of one
  // tone with dark joints, each lit along its north edge and shaded along its south. Whole slabs or none.
  {
    const ax = (plan.altar.x + 0.5) * P, ay = (plan.altar.y + 1) * P, S = 19, SQ = 1.3;
    // Each slab's site once (its grid cell's, keyed as the slab's id is).
    const sites = new Map<number, Pt>();
    const site = (gx: number, gy: number) => {
      const key = ((gy + 512) << 12) | (gx + 512);
      let c = sites.get(key);
      if (!c) sites.set(key, (c = { x: (gx + 0.2 + 0.6 * hash(gx, gy, SEED + 50)) * S, y: ((gy + 0.2 + 0.6 * hash(gx, gy, SEED + 51)) * S) / SQ }));
      return c;
    };
    const stoneId = new Int32Array(AW * AH).fill(-1), joint = new Uint8Array(AW * AH), sq = new Float64Array(9);
    for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
      if (!isFloor(px, sy) || poolPx(px, sy) < 1.5 || distOutside(floor, px, sy) < 6) continue;
      const u = px / S, v = (sy * SQ) / S, cx = Math.floor(u), cy = Math.floor(v);
      // Only the two nearest sites count: a site farther than the second nearest by squared distance (by more than
      // any rounding) can be neither, so it is passed over without its exact distance.
      let q1 = Infinity, q2 = Infinity;
      for (let k = 0; k < 9; k++) {
        const c = site(cx + (k % 3) - 1, cy + Math.floor(k / 3) - 1), dx = px - c.x, dy = (sy - c.y) * SQ, q = dx * dx + dy * dy;
        sq[k] = q;
        if (q < q1) { q2 = q1; q1 = q; } else if (q < q2) q2 = q;
      }
      const cut = q2 * (1 + 1e-9) + 1e-9;
      let f1 = Infinity, f2 = Infinity, id = 0, best: Pt = { x: 0, y: 0 };
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (sq[(j + 1) * 3 + i + 1] > cut) continue;
        const c = site(cx + i, cy + j), d = Math.hypot(px - c.x, (sy - c.y) * SQ);
        if (d < f1) { f2 = f1; f1 = d; id = ((cy + j + 512) << 12) | (cx + i + 512); best = c; } else if (d < f2) f2 = d;
      }
      const apse = Math.hypot((best.x - ax) / 80, (best.y - ay) / 52), patch = fbm(best.x / 110, best.y / 80, SEED + 52, 2);
      const h = hash(id & 4095, id >> 12, SEED + 53);
      // Ragged at a patch's rim: the outer slabs are gone one by one.
      const inApse = apse < 0.8 || (apse < 1.05 && h > 0.45);
      const inPatch = patch > 0.7 || (patch > 0.66 && h > 0.5);
      if (!inApse && !inPatch) continue;
      if (f2 - f1 < 2.2) { joint[sy * AW + px] = 1; continue; }
      stoneId[sy * AW + px] = id;
    }
    for (let sy = 1; sy < AH - 1; sy++) for (let px = 0; px < AW; px++) {
      const i = sy * AW + px, id = stoneId[i];
      if (id < 0) {
        // A joint shows only between two slabs, not at a patch's rim.
        if (joint[i] && (stoneId[i - 1] >= 0 || stoneId[i - AW] >= 0) && (stoneId[i + 1] >= 0 || stoneId[i + AW] >= 0)) out.set(px, sy, EARTH[2]);
        continue;
      }
      const k = hash(id & 4095, id >> 12, SEED + 54) < 0.3 ? 2 : 3;
      const up = stoneId[i - AW] !== id, down = stoneId[i + AW] !== id;
      out.set(px, sy, PEBBLE[up ? k + 1 : down ? k - 2 : k]);
    }
  }
  // The contact line: a pixel of the darkest earth along the foot of every face, where the light can't reach.
  for (let sy = 1; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    if (!isFloor(px, sy) || isFloor(px, sy - 1)) continue;
    out.set(px, sy, EARTH[0]);
    if (sy + 1 < AH && isFloor(px, sy + 1) && hash(px >> 1, sy, SEED + 12) < 0.55) out.set(px, sy + 1, EARTH[1]);
  }
  // Damp under the seeps, where their water reaches the floor: the earth a step dark, ragged.
  for (const f of seepFeet) {
    let fy = f.y;
    while (fy < f.y + 6 && !isFloor(f.x, fy)) fy++;
    for (let sy = fy - 2; sy <= fy + 6; sy++) for (let px = f.x - 9; px <= f.x + 9; px++) {
      if (!isFloor(px, sy) || Math.hypot((px - f.x) / 8, (sy - fy - 1) / 4) + (fbm(px / 3, sy / 3, SEED + 69, 1) - 0.5) * 0.6 > 1) continue;
      const k = EARTH.indexOf(out.get(px, sy));
      if (k >= 2) out.set(px, sy, EARTH[k - 1]);
    }
  }

  // Pools: still water, a dark rim of wet earth, a pale line where the far bank's edge catches the light.
  for (const p of plan.pools) {
    for (let sy = Math.floor(p.y - p.ry * 1.6); sy <= p.y + p.ry * 1.6; sy++) for (let px = Math.floor(p.x - p.rx * 1.6); px <= p.x + p.rx * 1.6; px++) {
      if (!isFloor(px, sy)) continue;
      const d = poolAt(px, sy);
      if (d >= 1) continue;
      const deep = d < 0.55, inner = poolAt(px, sy - 1) >= 1;
      out.set(px, sy, inner ? WATER[4] : deep ? WATER[1] : WATER[2]);
    }
  }
  // Reflections: two short streaks of the light above, across the deeper water.
  for (const [n, p] of plan.pools.entries()) {
    const r = rng(SEED + 40 + n);
    for (let k = 0; k < 2; k++) {
      const len = 3 + Math.floor(r() * 4), x0 = Math.round(p.x - p.rx * 0.4 + r() * p.rx * 0.6), y0 = Math.round(p.y - p.ry * 0.2 + k * 3);
      for (let x = x0; x < x0 + len; x++) if (poolAt(x, y0) < 0.6 && poolAt(x, y0 - 1) < 1) out.set(x, y0, WATER[3]);
    }
  }

  // Pebbles in clusters: scree banked under the walls, a few on the open floor. Each stone is lit along its top row
  // with its shadow a row under, shifted east; on the earth only, never on slabs or water.
  {
    const r = rng(SEED + 13);
    const earthAt = (x: number, y: number) => isFloor(x, y) && EARTH.includes(out.get(x, y)) && out.get(x, y) !== EARTH[0];
    const stone = (x: number, y: number, w: number, dark: number) => {
      const h = w > 3 ? 3 : 2;
      for (let j = -1; j <= h; j++) for (let i = -1; i <= w; i++) if (!earthAt(x + i, y + j)) return;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        // Rounded: a big stone's top corners are earth.
        if (h === 3 && j === 0 && (i === 0 || i === w - 1)) continue;
        out.set(x + i, y + j, PEBBLE[(j === 0 || (h === 3 && j === 1 && i < w - 1) ? 4 : 2) - dark]);
      }
      for (let i = 1; i <= w; i++) {
        const k = EARTH.indexOf(out.get(x + i, y + h));
        if (k > 0) out.set(x + i, y + h, EARTH[k - 1]);
      }
    };
    for (let n = 0; n < 1400; n++) {
      const px = Math.floor(r() * AW), sy = Math.floor(r() * AH);
      if (!isFloor(px, sy) || poolAt(px, sy) < 1.6 || pathDist(px, sy) < 16) continue;
      const edge = distOutside(floor, px, sy), scree = edge >= 2 && edge < 9;
      if (r() > (scree ? 0.26 : 0.04)) continue;
      const count = scree ? 3 + Math.floor(r() * 4) : 2 + Math.floor(r() * 2);
      for (let s = 0; s < count; s++) {
        const a = r() * Math.PI * 2, d = s ? 2 + r() * (scree ? 6 : 4) : 0;
        stone(Math.round(px + Math.cos(a) * d * 1.4), Math.round(sy + Math.sin(a) * d * 0.8), 2 + Math.floor(r() * (scree ? 3 : 2)), scree ? 1 : 0);
      }
    }
    // Grit and clods over the loose ground, thick in drifts and thin between, none on the packed ways: grit as the
    // smallest stones, clods as lumps of the earth itself, lit on top with a shadow under.
    const clod = (x: number, y: number, w: number) => {
      for (let j = -1; j <= 2; j++) for (let i = -1; i <= w; i++) if (!earthAt(x + i, y + j)) return;
      const k = EARTH.indexOf(out.get(x, y));
      if (k < 2 || k > EARTH.length - 2) return;
      for (let i = 0; i < w; i++) { out.set(x + i, y, EARTH[k + 1]); out.set(x + i + 1, y + 1, EARTH[k - 1]); }
    };
    /** A scuff in the earth: its north lip in shadow, its far side catching the light. */
    const pit = (x: number, y: number, w: number) => {
      for (let j = -1; j <= 2; j++) for (let i = -1; i <= w; i++) if (!earthAt(x + i, y + j)) return;
      const k = EARTH.indexOf(out.get(x, y));
      if (k < 2 || k > EARTH.length - 2) return;
      for (let i = 0; i < w; i++) { out.set(x + i, y, EARTH[k - 1]); out.set(x + i, y + 1, EARTH[k + 1]); }
    };
    for (let n = 0; n < 9000; n++) {
      const px = Math.floor(r() * AW), sy = Math.floor(r() * AH);
      if (!isFloor(px, sy) || poolAt(px, sy) < 1.6) continue;
      const loose = Math.max(0, Math.min(1, (pathDist(px, sy) - 8) / 20, (branchDist(px, sy) - 3) / 12)) * Math.max(0, fbm(px / 18, sy / 13, SEED + 70, 2) - 0.42) * 2.4;
      if (r() > 0.15 + loose * 0.6) continue;
      const pick = r();
      if (pick < 0.35) stone(px, sy, 2, r() < 0.5 ? 1 : 0);
      else if (pick < 0.75) clod(px, sy, 2 + Math.floor(r() * 2));
      else pit(px, sy, 2 + Math.floor(r() * 2));
    }
  }

  // Cracks in the dry earth: short wandering lines two steps dark, some forking.
  {
    const r = rng(SEED + 14);
    const crack = (x: number, y: number, a: number, len: number, fork: boolean) => {
      let lastX = -1, lastY = -1;
      for (let k = 0; k < len; k++) {
        if (fork && k === (len >> 1) && r() < 0.6) crack(x, y, a + (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.5), len >> 1, false);
        a += (r() - 0.5) * 0.7;
        x += Math.cos(a); y += Math.sin(a) * 0.8;
        const px = Math.floor(x), sy = Math.floor(y);
        if (!isFloor(px, sy) || (px === lastX && sy === lastY)) continue;
        // A one-pixel line: step whole pixels, never doubling on a turn.
        if (lastX >= 0 && Math.abs(px - lastX) + Math.abs(sy - lastY) === 2) out.set(px, lastY, out.get(px, lastY));
        const c = out.get(px, sy), k0 = EARTH.indexOf(c);
        if (k0 > 1) out.set(px, sy, EARTH[k0 - 2]);
        lastX = px; lastY = sy;
      }
    };
    for (let n = 0; n < 70; n++) {
      const x = r() * AW, y = r() * AH;
      if (!isFloor(Math.floor(x), Math.floor(y)) || distOutside(floor, Math.floor(x), Math.floor(y)) < 12 || poolAt(x, y) < 1.4) continue;
      crack(x, y, r() * Math.PI * 2, 8 + Math.floor(r() * 16), true);
    }
  }

  // ------------------------------------------------ roots and lichen
  // Roots hang down the back faces round where the roof is open, and lichen grows only where its daylight falls.
  const shaftX = (plan.shaft.x + 0.5) * P, shaftY = (plan.shaft.y + 0.5) * P;
  {
    const r = rng(SEED + 15);
    for (let n = 0; n < 34; n++) {
      let x = Math.floor(shaftX + (r() - 0.5) * 520);
      // The top of a face in this column, north of the chamber.
      let sy = 0;
      while (sy < AH && !(owner[sy * AW + x] >= 0 && Hf[owner[sy * AW + x] * AW + x] > CLIFF * 0.75 && zb[sy * AW + x] > 20)) sy++;
      if (sy >= AH * 0.6) continue;
      const len = 6 + Math.floor(r() * 22);
      let lastX = x;
      for (let k = 0; k < len; k++) {
        const y = sy + k, i = y * AW + x;
        if (y >= AH || owner[i] < 0 || !Hf[owner[i] * AW + x]) break;
        if (k > 2 && r() < 0.18) x += r() < 0.5 ? -1 : 1;
        if (x !== lastX) out.set(lastX, y, ROOT[1]);
        out.set(x, y, k === len - 1 ? ROOT[1] : ROOT[2]);
        // Lit on its west side, where it stands off the face.
        if (k % 3 !== 2) out.set(x - 1, y, ROOT[3]);
        lastX = x;
      }
    }
  }
  for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    const i = sy * AW + px, gy = owner[i];
    if (gy < 0 || !Hf[gy * AW + px]) continue;
    const near = Math.hypot((px - shaftX) / 300, (gy - shaftY) / 210);
    if (near > 1 || zb[i] < 6) continue;
    const n = fbm(px / 6, sy / 5, SEED + 16, 2);
    if (n > 0.66 - 0.12 * (1 - near) && dist[gy * AW + px] < RISE + 4) {
      const k = ROCK.indexOf(out.get(px, sy));
      if (k < 0) continue;
      out.set(px, sy, LICHEN[Math.max(0, Math.min(2, k - 4))]);
    }
  }

  // Despeckle floor and rock: no lone pixel of any colour survives the layers above. The veins come after, their
  // glints being lone pixels on purpose.
  {
    const labels = new Int32Array(AW * AH).fill(-1);
    for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) if (owner[sy * AW + px] >= 0) labels[sy * AW + px] = out.get(px, sy);
    // Twice: a speck merged into its neighbour can leave that neighbour alone in turn, where marks overlap.
    despeckle(labels, AW, AH, 2);
    despeckle(labels, AW, AH, 2);
    for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
      const c = labels[sy * AW + px];
      if (c >= 0 && c !== out.get(px, sy)) out.set(px, sy, c);
    }
  }

  // ------------------------------------------------ veins in the faces
  // Clusters of crystal and threads of gold set in the back walls' faces, where a pick would find them.
  const veins: Vein[] = [];
  {
    const r = rng(SEED + 17), spots: Pt[] = [];
    const faceAt = (px: number, sy: number) => {
      const i = sy * AW + px, gy = owner[i];
      return gy >= 0 && Hf[gy * AW + px] > 0 && zb[i] >= 7 && zb[i] <= 36 && normal[i * 3 + 1] > 0.55 && dist[gy * AW + px] < RISE + 2;
    };
    for (let tries = 0; tries < 6000 && veins.length < 26; tries++) {
      const px = 8 + Math.floor(r() * (AW - 16)), sy = 8 + Math.floor(r() * (AH - 16));
      if (!faceAt(px, sy) || spots.some(s => Math.hypot(s.x - px, s.y - sy) < 46)) continue;
      // Not behind a mineable cluster's sprite, which stands in front of the face.
      const kind = r() < 0.62 ? 'gem' : 'gold';
      const pts = kind === 'gem' ? crystals(out, px, sy, r, faceAt) : nuggets(out, px, sy, r, faceAt);
      if (!pts.length) continue;
      spots.push({ x: px, y: sy });
      veins.push({ x: px, y: sy, kind, points: pts });
    }
  }

  // ------------------------------------------------ the light map's ambient
  for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    const i = sy * AW + px, gy = owner[i], j = i * 4;
    groundY[i] = gy;
    ambient[j + 3] = 255;
    if (gy < 0) continue;
    const h = Hf[gy * AW + px], d = dist[gy * AW + px];
    // The floor takes the whole ambient; the faces less as they climb into the dark; the roof none.
    const s = !h ? 1 : Math.max(0, 0.88 - zb[i] * 0.006 - 0.9 * smoothstep(RISE, RISE + 16, d));
    const q = Math.round(s * 255);
    ambient[j] = ambient[j + 1] = ambient[j + 2] = q;
  }
  const amb = document.createElement('canvas');
  amb.width = AW; amb.height = AH;
  amb.getContext('2d')!.putImageData(new ImageData(ambient, AW, AH), 0, 0);
  return { base: out.canvas(), ambient: amb, groundY, z: zb, normal, veins, height: Hf };
}

/** Screen distance (pixels, up to 14) from a floor pixel to the nearest pixel that isn't floor, by a small search. */
let maskRef: Uint8Array | null = null, maskDist: Uint8Array | null = null;
function distOutside(floor: Uint8Array, px: number, sy: number) {
  if (maskRef !== floor) {
    maskRef = floor;
    // A chamfer pass over the ground mask: close enough for shading.
    const d = new Uint8Array(AW * AH);
    for (let i = 0; i < AW * AH; i++) d[i] = floor[i] ? 255 : 0;
    for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
      const i = y * AW + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) v = Math.min(v, d[i - AW] + 1);
      d[i] = v;
    }
    for (let y = AH - 1; y >= 0; y--) for (let x = AW - 1; x >= 0; x--) {
      const i = y * AW + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x < AW - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < AH - 1) v = Math.min(v, d[i + AW] + 1);
      d[i] = v;
    }
    maskDist = d;
  }
  return maskDist![sy * AW + px];
}

/**
 * A cluster of 3 to 5 crystals breaking out of a face at (x, y), leaning out from a common root: each a slim diamond
 * lit on its west facet, shaded on its east, its tip catching a white pixel. Returns the tips, where it glints.
 */
function crystals(out: Raster, x: number, y: number, r: () => number, ok: (x: number, y: number) => boolean): Pt[] {
  const n = 3 + Math.floor(r() * 3), tips: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const lean = (k - (n - 1) / 2) * 0.55 + (r() - 0.5) * 0.3, len = 5 + Math.floor(r() * 5) - Math.abs(k - (n - 1) / 2), wide = len > 7 ? 2 : 1;
    const bx = x + Math.round((k - (n - 1) / 2) * 2), by = y + 2;
    for (let s = 0; s < len; s++) {
      const cx = Math.round(bx + Math.sin(lean) * s), cy = by - s;
      const half = s === len - 1 ? 0 : Math.min(wide, Math.round(Math.min(s + 1, len - s) * 0.5));
      for (let o = -half; o <= half; o++) {
        if (!ok(cx + o, cy)) continue;
        out.set(cx + o, cy, o < 0 ? GEM[4] : o === 0 ? GEM[3] : GEM[2]);
      }
      if (ok(cx + half + 1, cy) && s < len - 1) out.set(cx + half + 1, cy, GEM[1]);
      if (s === len - 1 && ok(cx, cy)) { out.set(cx, cy, GEM[5]); tips.push({ x: cx, y: cy }); }
    }
  }
  // Rock broken round its root, darker.
  for (let i = -n - 1; i <= n + 1; i++) if (ok(x + i, y + 3)) out.set(x + i, y + 3, ROCK[2]);
  return tips;
}

/** A thread of gold along a seam of the face: nuggets two to four pixels across, lit on top, beaded on a dark line. */
function nuggets(out: Raster, x: number, y: number, r: () => number, ok: (x: number, y: number) => boolean): Pt[] {
  const pts: Pt[] = [], len = 12 + Math.floor(r() * 14);
  let cy = y;
  for (let i = 0; i < len; i++) {
    if (i && r() < 0.22) cy += r() < 0.5 ? -1 : 1;
    if (ok(x + i, cy + 1)) out.set(x + i, cy + 1, ROCK[1]);
    if (r() < 0.4 || !ok(x + i, cy)) continue;
    const w = 2 + Math.floor(r() * 3), tall = w > 2 ? 3 : 2;
    for (let j = 0; j < w && i + j < len; j++) for (let t = 0; t < tall; t++) {
      // A nugget: rounded off at its corners, lit on its top and west, deep gold below.
      if ((j === 0 || j === w - 1) && (t === 0 || t === tall - 1) && w > 2) continue;
      if (!ok(x + i + j, cy - t)) continue;
      out.set(x + i + j, cy - t, t === tall - 1 ? (j < 2 ? GOLD[5] : GOLD[4]) : t === 0 ? GOLD[2] : j === w - 1 ? GOLD[3] : GOLD[4]);
    }
    pts.push({ x: x + i + 1, y: cy - (w > 2 ? 2 : 1) });
    i += w;
  }
  return pts;
}

// ---------------------------------------------------------------- props

/**
 * A small piece of rock painted as the walls are: a height field over its footprint (`w` across, `d` deep, art
 * pixels), drawn in the game's projection from the back, each pixel lit by its surface's facing and set on the rock's
 * ramp in whole steps, its silhouette closed by the darkest step along its shaded south and east edges. Anchored at its
 * footprint's front middle.
 */
function rockProp(w: number, d: number, tall: number, height: (x: number, y: number) => number, seed: number, light = 0): Raster {
  const r = new Raster(w, d + tall), hf = new Float32Array(w * d);
  for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) hf[y * w + x] = Math.max(0, height(x + 0.5 - w / 2, y + 0.5 - d / 2));
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= d ? 0 : hf[y * w + x]);
  const owner = new Int32Array(w * (d + tall)).fill(-1);
  for (let x = 0; x < w; x++) for (let y = 0; y < d; y++) {
    const h = at(x, y);
    if (h <= 0.5) continue;
    for (let sy = Math.round(y + tall - h); sy <= y + tall; sy++) owner[sy * w + x] = y;
  }
  const rand = rng(seed);
  const tilt = Array.from({ length: 64 }, () => Math.floor(rand() * 3) - 1);
  for (let sy = 0; sy < d + tall; sy++) for (let x = 0; x < w; x++) {
    const y = owner[sy * w + x];
    if (y < 0) continue;
    const hx = (at(x + 1, y) - at(x - 1, y)) / 2, hy = (at(x, y + 1) - at(x, y - 1)) / 2, len = Math.hypot(hx, hy, 1);
    const lit = Math.max(0, (-hx * LIGHT[0] - hy * LIGHT[1] + LIGHT[2]) / len);
    // Rough facets a few pixels across, a step apart.
    const cell = tilt[((Math.floor(x / 4) * 7 + Math.floor(sy / 3) * 13) >>> 0) % 64];
    let k = Math.round(2.6 + 5 * lit + 0.5 * cell + light);
    const edge = (xx: number, yy: number) => xx < 0 || yy >= d + tall || xx >= w || owner[yy * w + xx] < 0;
    if (edge(x + 1, sy) || edge(x, sy + 1)) k = Math.min(k, 2);
    r.set(x, sy, ROCK[Math.max(1, Math.min(8, k))]);
  }
  return r;
}

/**
 * A stalagmite about `w` art pixels across (odd) and `h` tall, painted as a pixel artist would: a column tapering to a
 * blunt tip, ringed by the ledges its drips leave (each lit on its top, shaded under its lip), on a skirt of flowstone,
 * with a shorter spire beside it standing a little nearer. Shaded as a cylinder lit from the west, in whole steps of the
 * rock's ramp, a pale pixel of wet where the tip catches the light; closed by the darkest step on its shaded side and
 * under it. Anchored at its foot's middle.
 */
export function stalagmite(w: number, h: number, seed: number): Raster {
  const rand = rng(seed), out = new Raster(w, h), side = rand() < 0.5 ? -1 : 1;
  const spires = [
    { cx: (w - 1) / 2 - side * w * 0.06, foot: h - 3, tall: h - 3, r: w * 0.27, rings: Math.max(1, Math.round(h / 15)) + Math.floor(rand() * 2), phase: rand() * 6.3, knob: rand() * 6.3, lean: (rand() - 0.5) * 2.4 },
    { cx: (w - 1) / 2 + side * w * 0.27, foot: h - 1, tall: Math.round((h - 1) * (0.38 + rand() * 0.14)), r: w * 0.16, rings: 1, phase: rand() * 6.3, knob: rand() * 6.3, lean: side * 1.2 },
  ];
  // The flowstone skirt both stand in: a low lens, lit on its top.
  const skirt = { cx: (w - 1) / 2, cy: h - 2.5, rx: w / 2 - 0.25, ry: 2.25 };
  const owner = new Int8Array(w * h).fill(-1), tone = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5 - skirt.cx - 0.5) / skirt.rx, v = (y + 0.5 - skirt.cy) / skirt.ry;
    if (u * u + v * v > 1 || v < -1) continue;
    owner[y * w + x] = 0;
    tone[y * w + x] = 5.2 - 1.4 * v - 1.4 * u;
  }
  spires.forEach((sp, n) => {
    const radius = (t: number) => {
      // Tapering to a blunt tip, a ledge at each ring, flaring at the foot.
      const taper = Math.pow(Math.max(0, 1 - t), 0.62), ring = 0.17 * Math.sin(t * sp.rings * Math.PI + sp.phase) ** 2 + 0.07 * Math.sin(t * 11 + sp.knob);
      const flare = t < 0.16 ? 0.45 * (1 - t / 0.16) ** 2 : 0;
      return Math.max(t > 0.97 ? 0 : 0.85, sp.r * (taper * (1 + ring) + flare));
    };
    for (let y = sp.foot - sp.tall; y <= sp.foot; y++) {
      const t = (sp.foot - y + 0.25) / sp.tall, r = radius(t), cx = sp.cx + sp.lean * t * t;
      // A ledge's slope up the column, the taper's own taken out: its top faces up, into the light; its underside away.
      const bare = (q: number) => sp.r * Math.pow(Math.max(0, 1 - q), 0.62);
      const slope = (radius(t + 0.04) - radius(t - 0.04) - bare(t + 0.04) + bare(t - 0.04)) / 0.08 / sp.tall;
      for (let x = 0; x < w; x++) {
        const a = (x + 0.5 - cx - 0.5) / r;
        if (Math.abs(a) > 1) continue;
        const nz = Math.sqrt(1 - a * a), lit = -0.7 * a + 0.7 * nz;
        let k = 2 + 6 * Math.min(1, Math.max(0, (lit + 0.5) / 1.6)) - 6 * slope;
        // Streaks of flowstone down it, a column apart.
        k += (hash(Math.round((x - cx) * 0.5), n, seed) - 0.5) * 0.6;
        owner[y * w + x] = n + 1;
        tone[y * w + x] = k;
      }
    }
  });
  // Whole steps, specks merged into what's round them.
  const steps = new Int32Array(w * h).fill(-1);
  for (let i = 0; i < w * h; i++) if (owner[i] >= 0) steps[i] = owner[i] * 16 + Math.max(1, Math.min(8, Math.round(tone[i])));
  despeckle(steps, w, h, 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = owner[y * w + x];
    if (o < 0) continue;
    // Closed by the darkest step where its shaded east side and its foot meet what's behind or below it.
    // (The nearer spire is outlined against the taller one behind it too.)
    const edge = (xx: number, yy: number) => { if (xx < 0 || xx >= w || yy >= h) return true; const b = owner[yy * w + xx]; return b < 0 || (o === 2 && b === 1); };
    let k = steps[y * w + x] % 16;
    if (edge(x + 1, y) || edge(x, y + 1)) k = 1;
    else if (x > 0 && owner[y * w + x - 1] < 0) k = Math.max(k, 3);
    out.set(x, y, ROCK[Math.max(1, Math.min(8, k))]);
  }
  // Wet on the tip's lit side.
  const top = spires[0], tipY = top.foot - top.tall + 2, tipX = Math.round(top.cx + top.lean - 0.6);
  if (owner[tipY * w + tipX] === 1) out.set(tipX, tipY, ROCK[9]);
  return out;
}

/** A heap of fallen rock about a tile across: a few boulders on a skirt of grit. Anchored at its foot's middle. */
export function rubble(seed: number): Raster {
  const rand = rng(seed), rocks = [
    { x: 0, y: -1, r: 6.5, h: 10 }, { x: -6 + rand() * 2, y: 2, r: 4.5, h: 6 }, { x: 6 + rand() * 2, y: 1.5, r: 5, h: 7 }, { x: -1 + rand() * 3, y: 4, r: 3.5, h: 4 },
  ];
  return rockProp(23, 13, 12, (x, y) => Math.max(...rocks.map(b => {
    const t = Math.hypot(x - b.x, (y - b.y) * 1.2) / b.r;
    return t >= 1 ? 0 : b.h * Math.sqrt(1 - t * t);
  })), seed, 0.3);
}

/** Hash of a pixel for ordered choices, re-exported for the scene's dither. */
export const dither = bayer;

// ---------------------------------------------------------------- the mouth outside

/** The islands' cliff rock and soil (terrain.ts), and the barren theme's grass, darkest first, a step down from the ground's. */
const CLIFF_ROCK = [0x17151d, 0x292530, 0x3b3541, 0x504851, 0x695e60, 0x857870, 0x9d8f84];
const CLIFF_SOIL = [0x1c1416, 0x382527, 0x543830, 0x6e4d38, 0x8a6444, 0xa47d52];
const DRY = [0x4a4226, 0x776c3c, 0x8c7b40, 0x9d8a48, 0xb9a34f, 0xdbc773];
/**
 * The barren ground's grass as its bake draws it (the ground's lit, quantised palette, read from the bake), darkest
 * first: the tops take their colours from it so they read as the same grass, through the same grade.
 */
const BAKED_GRASS = [0x6a6232, 0x746b37, 0x7e753c, 0x897e40, 0x938745, 0x9c8f48, 0xa5974c, 0xae9f51, 0xb7a756, 0xc0af5c, 0xcab965];
/** The visualiser's gem cluster: its crystal ramp and the stones at its foot. */
const CRYSTAL = [0x4a2152, 0x9d4b9f, 0xc063c3, 0xfc86ff, 0xffffff], STONES = [0x342d40, 0x59596e, 0x9496a2];
/**
 * The outcrop over the cave's mouth, at the characters' 40 art pixels a tile: `w` by `d` over a 3 by 2 tile footprint
 * `m` pixels in from its west edge; `top` rows above the ground's north edge.
 */
export const MOUTH = { P: 40, w: 140, d: 92, m: 10, top: 80, shadowW: 220, shadowTop: 70 };

/** Whether a point is inside a polygon (even-odd). */
function inside(poly: number[][], x: number, y: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** The outward normal, in the ground plane, of a polygon's edge nearest a point (vertices clockwise on screen). */
function edgeNormal(poly: number[][], x: number, y: number): [number, number] {
  let best: [number, number] = [0, 1], bd = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
    if (d < bd) { bd = d; const l = Math.sqrt(l2); best = [dy / l, -dx / l]; }
  }
  return best;
}

/**
 * A small gem cluster after the visualiser's: slender crystals fanning up from a common root, each lit down its west
 * edge and dark down its east, a pale tip, grey stones at its foot. Painted onto `out` rooted at (x, y); returns the tips.
 */
function gemCluster(out: Raster, x: number, y: number, scale: number): Pt[] {
  const spikes = [
    { dx: -1, h: 19, lean: -0.08, w: 6 }, { dx: 5, h: 14, lean: 0.25, w: 5 }, { dx: -7, h: 11, lean: -0.38, w: 5 }, { dx: 10, h: 8, lean: 0.6, w: 4 }, { dx: 2, h: 7, lean: 0.05, w: 4 },
  ];
  const tips: Pt[] = [];
  for (const sp of spikes) {
    const h = Math.round(sp.h * scale);
    for (let s = 0; s < h; s++) {
      const cx = x + sp.dx * scale + sp.lean * s, half = Math.max(0, Math.round((sp.w / 2) * Math.pow(1 - s / h, 0.6) - 0.25));
      const c0 = Math.round(cx - half), c1 = Math.round(cx + half);
      for (let px = c0; px <= c1; px++) out.set(px, y - s, px === c0 && c1 > c0 ? CRYSTAL[3] : px === c1 ? CRYSTAL[1] : CRYSTAL[2]);
      if (s === h - 1) { out.set(c0, y - s, CRYSTAL[3]); tips.push({ x: c0, y: y - s }); }
    }
  }
  // The stones it grows from.
  for (const [dx, w] of [[-8, 5], [0, 6], [8, 5]]) for (let i = 0; i < w; i++) {
    const px = Math.round(x + dx * scale) + i;
    out.set(px, y, i === 0 ? STONES[2] : STONES[1]);
    out.set(px, y + 1, STONES[0]);
  }
  return tips;
}

/**
 * A knot of the barren mesa's own rock over a cave's mouth: a butte in a few tiers of the coast cliffs' stone, flat
 * topped with the theme's dry grass and its lip, a band of soil under the lip as the cliffs have. Each wall is a plane
 * along one edge of its tier's plan, lit flat by its facing (west mid, south a step under, east dark), in strata
 * (beds at constant height, broken partings, joints, grit) and the odd crack, the shadows of the tiers above cast across it. In its south face an arch
 * opens on the dark: a lit lip round it, its east jamb lit by the low sun, the floor going in fading to black. Gem
 * clusters grow at its foot. Returns the body (anchored at the footprint's north-west corner, `MOUTH.top` rows
 * down), its shadow on the ground (`MOUTH.shadowTop` down), and the crystals' tips, where it glints.
 */
export function paintMouth(): { body: Raster; shadow: Raster; tips: Pt[] } {
  const { w: MW, d: MD, top: TOP } = MOUTH;
  /** Tiers: the plan (clockwise on screen) and the height of its flat top. */
  const tiers = [
    { poly: [[22, 30], [34, 14], [60, 8], [90, 10], [112, 22], [116, 44], [102, 66], [82, 72], [52, 72], [30, 60]], h: 48 },
    { poly: [[96, 40], [122, 32], [137, 50], [133, 74], [112, 85], [93, 77]], h: 28 },
    { poly: [[3, 54], [15, 40], [36, 45], [46, 70], [31, 85], [9, 79]], h: 18 },
    { poly: [[40, 18], [62, 11], [86, 15], [93, 32], [72, 41], [46, 37]], h: 62 },
  ];
  const ARCH = { x: 67, half: 12, spring: 15, crown: 26 };
  const hf = new Int16Array(MW * MD), tierOf = new Int8Array(MW * MD).fill(-1);
  for (let gy = 0; gy < MD; gy++) for (let x = 0; x < MW; x++) tiers.forEach((t, n) => {
    if (t.h > hf[gy * MW + x] && inside(t.poly, x + 0.5, gy + 0.5)) { hf[gy * MW + x] = t.h; tierOf[gy * MW + x] = n; }
  });
  const H = (x: number, gy: number) => (x < 0 || gy < 0 || x >= MW || gy >= MD ? 0 : hf[(gy | 0) * MW + (x | 0)]);
  const hmax = Math.max(...hf);
  const shadowed = (x: number, gy: number, z: number, ray = { length: 1, east: 1 }) => {
    z += 0.6;
    for (;;) {
      x -= ray.east; gy += 0.8; z += 1.05 / ray.length;
      if (z > hmax || x < 0 || gy >= MD) return false;
      if (H(x, gy) > z) return true;
    }
  };
  const ROWS = MD + TOP, N = MW * ROWS;
  const own = new Int32Array(N).fill(-1), ownZ = new Int16Array(N);
  for (let x = 0; x < MW; x++) for (let gy = 0; gy < MD; gy++) {
    const h = H(x, gy);
    for (let z = 0; z <= h && h > 0; z++) { const sy = gy + TOP - z; if (sy >= 0 && sy < ROWS) { own[sy * MW + x] = gy; ownZ[sy * MW + x] = z; } }
  }
  const footSy = 72 + TOP;
  const inArch = (x: number, sy: number) => {
    const z = footSy - sy, dx = Math.abs(x + 0.5 - ARCH.x);
    if (z < 0 || dx > ARCH.half) return false;
    if (z <= ARCH.spring) return true;
    const e = (z - ARCH.spring) / (ARCH.crown - ARCH.spring);
    return e * e + (dx / ARCH.half) ** 2 <= 1;
  };
  // The beds, from the ground up, 4 to 8 pixels thick: at constant height, so each runs on round every tier.
  const Z0 = 8, bedOf = new Int16Array(hmax + 2 * Z0), bedRow = new Int8Array(bedOf.length);
  for (let z = 0, b = 0; z < bedOf.length; b++) {
    const thick = 4 + Math.floor(hash(b, 0, 65) * 5);
    for (let j = 0; j < thick && z < bedOf.length; j++, z++) { bedOf[z] = b; bedRow[z] = j; }
  }
  /** Whether bed `b`'s parting with the one under it shows at column `x`: a broken line, in runs of 4. */
  const parting = (b: number, x: number) => hash((x + b * 7) >> 2, b, 66) < 0.72;
  /** Whether a joint runs down through bed `b` at column `x`, starting in it or carried on from the bed above. */
  const joint = (b: number, x: number) => hash(x, b, 67) < 0.03 || (hash(x, b + 1, 67) < 0.03 && hash(x, b + 1, 68) < 0.5);
  /** What each pixel is: 0 none, 1 grass top, 2 soil, 3 rock, 4 the mouth. */
  const kind = new Uint8Array(N), tone = new Int8Array(N), shade = new Uint8Array(N);
  for (let sy = 0; sy < ROWS; sy++) for (let x = 0, runEnd = 0, run = 0, clump = 0; x < MW; x++) {
    // Fine texture in runs of 2 or 3 pixels, so it leaves no lone pixel: `run` one row's, for grit along the grain;
    // `clump` shared by a pair of rows, the lower row now and then its own, for the grass's mottle.
    if (x >= runEnd) {
      const pair = sy >> 1;
      runEnd = x + 2 + (hash(x, pair, 72) < 0.4 ? 1 : 0);
      run = hash(x, sy, 73);
      clump = sy & 1 && hash(x, sy, 75) < 0.35 ? run : hash(x, pair, 74);
    }
    const i = sy * MW + x, gy = own[i];
    if (inArch(x, sy)) { kind[i] = 4; continue; }
    if (gy < 0) continue;
    const z = ownZ[i], h = H(x, gy);
    if (z === h) {
      kind[i] = 1;
      // Grass as the ground's: broad patches a step apart, the shade where a higher tier falls, and over them the
      // ground's mottle of neighbouring steps, leaning light.
      const v = fbm(x * 0.07, gy * 0.1, 61, 3);
      shade[i] = shadowed(x, gy, z) ? 1 : 0;
      const base = shade[i] ? 4 : v < 0.36 ? 7 : v > 0.7 ? 9 : 8;
      tone[i] = Math.min(10, base + (clump < 0.06 ? -2 : clump < 0.32 ? -1 : clump < 0.58 ? 0 : clump < 0.88 ? 1 : 2));
      continue;
    }
    const t = tiers[tierOf[gy * MW + x]], [nx, ny] = edgeNormal(t.poly, x + 0.5, gy + 0.5);
    // A wall facing from the sun is in its own shade; one facing it is shadowed only by a tier above, traced from
    // just off its face so the ray doesn't graze its own wall.
    const lit = -nx + 0.8 * ny > 0 && !shadowed(x + nx * 2, gy + ny * 2, z);
    const down = h - z;
    if (down <= 3 + Math.floor(hash(x >> 2, t.h, 63) * 2)) { kind[i] = 2; tone[i] = (nx < -0.3 ? 4 : nx > 0.45 ? 2 : 3) - (lit ? 0 : 1); continue; }
    kind[i] = 3;
    // A plane per edge: west mid, south a step under it, east dark; a step down in shadow and at the foot.
    let k = Math.round(3.6 - 1.6 * nx + 0.3 * ny);
    if (!lit) k--;
    if (z <= 2) k--;
    // Strata, wavering a pixel or two along a face: some beds a step darker or paler; each parting a broken line a
    // step dark (the bed above overhanging) over a step lit (the ledge under it); joints down through a bed or two;
    // grit in short dashes along the grain.
    const zz = z + Z0 + Math.round((fbm(x * 0.05, t.h * 0.13, 64, 2) - 0.5) * 5), b = bedOf[zz], j = bedRow[zz];
    const bt = hash(b, 1, 65);
    k += bt < 0.18 ? -1 : bt > 0.84 ? 1 : 0;
    const top = bedOf[zz + 1] !== b;
    if (j === 0 && parting(b, x)) k--;
    else if (top && parting(b + 1, x)) k++;
    else if (joint(b, x)) k--;
    else k += run < 0.1 ? -1 : run > 0.9 && lit ? 1 : 0;
    tone[i] = Math.max(1, Math.min(6, k));
  }
  // A few cracks: short lines stepping down and across a face.
  for (const [cx, cy, len, dir] of [[40, 108, 9, 1], [100, 120, 7, -1], [16, 128, 6, 1], [88, 98, 6, 1]]) {
    for (let s = 0; s < len; s++) {
      const x = cx + Math.round(s * 0.5 * dir), y = cy + s, i = y * MW + x;
      if (kind[i] === 3) tone[i] = Math.max(1, tone[i] - 2);
    }
  }
  const body = new Raster(MW, ROWS), K = (x: number, y: number) => (x < 0 || y < 0 || x >= MW || y >= ROWS ? 0 : kind[y * MW + x]);
  for (let sy = 0; sy < ROWS; sy++) for (let x = 0; x < MW; x++) {
    const i = sy * MW + x, k = kind[i];
    if (!k) continue;
    if (k === 4) {
      const z = footSy - sy, fromWest = ARCH.x + ARCH.half - (x + 0.5);
      let c = z < 2 ? CLIFF_SOIL[2] : z < 4 ? CLIFF_SOIL[1] : 0x0a090c;
      if (fromWest < 2.5 && z >= 2 && z < ARCH.spring + 2) c = CLIFF_ROCK[z < 6 ? 4 : 3];
      else if (fromWest < 4 && z >= 2 && z < ARCH.spring) c = CLIFF_ROCK[2];
      body.set(x, sy, c);
      continue;
    }
    // The lip round the arch: lit along its crown and west side, dark down its east.
    const nearArch = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [-1, 1], [1, 1]].some(([dx, dy]) => K(x + dx, sy + dy) === 4);
    const voids = (dx: number, dy: number) => K(x + dx, sy + dy) === 0;
    let c: number;
    if (k === 1) {
      c = BAKED_GRASS[tone[i]];
      // The lip: lit where the top breaks over a wall, outlined against the sky behind.
      if (K(x, sy + 1) > 1) c = BAKED_GRASS[shade[i] ? 2 : 10];
      if (voids(0, -1) || voids(-1, 0) || voids(1, 0)) c = DRY[0];
    } else if (k === 2) {
      c = CLIFF_SOIL[tone[i]];
      // Tufts hanging over the soil from the lip.
      if (K(x, sy - 1) === 1 && hash(x, 3, 71) < 0.5) c = BAKED_GRASS[7];
      if (voids(1, 0) || voids(-1, 0)) c = CLIFF_SOIL[0];
    } else {
      let t = tone[i];
      if (nearArch) t = K(x + 1, sy) === 4 || K(x + 2, sy) === 4 || K(x, sy + 1) === 4 || K(x, sy + 2) === 4 ? Math.max(t, 5) : Math.min(t, 2);
      c = CLIFF_ROCK[t];
      if (voids(1, 0) || voids(0, 1) || voids(-1, 0)) c = CLIFF_ROCK[0];
    }
    body.set(x, sy, c);
  }
  // Despeckled as the cave's floor and rock (twice, as a merged speck can strand its neighbour), but for the outline.
  {
    const labels = new Int32Array(N).fill(-1), outline = new Set([DRY[0], CLIFF_SOIL[0], CLIFF_ROCK[0]]);
    for (let i = 0; i < N; i++) if (kind[i] && kind[i] < 4) labels[i] = body.get(i % MW, (i / MW) | 0);
    despeckle(labels, MW, ROWS, 2, c => outline.has(c));
    despeckle(labels, MW, ROWS, 2, c => outline.has(c));
    for (let i = 0; i < N; i++) if (labels[i] >= 0) body.set(i % MW, (i / MW) | 0, labels[i]);
  }
  // Gem clusters at the face's foot either side of the arch.
  const tips = [...gemCluster(body, ARCH.x + ARCH.half + 11, footSy - 1, 1), ...gemCluster(body, ARCH.x - ARCH.half - 12, footSy - 2, 0.7)];

  // The shadow cast east and north, and a contact shade along the foot.
  const { shadowW: SW, shadowTop: ST } = MOUTH, shadow = new Raster(SW, ST + MD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < SW; x++) {
    const gy = sy - ST;
    if (H(x, gy) > 0) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    if (H(x - 1, gy) > 0 || H(x, gy - 1) > 0 || H(x + 1, gy) > 0) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  return { body, shadow, tips };
}
