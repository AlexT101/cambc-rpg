import { BufferImageSource, Container, Rectangle, Sprite, Texture, type DestroyOptions } from 'pixi.js';
import type { Atlases, Frame } from './atlas';
import { blurAlpha, canvasBlurWorks } from './blur';
import { B } from './foliage';
import { ART_RES, CLIFF_ROWS, type LandMask } from './landmask';
import { clamp, fbm, mixColor, scaleColor } from './noise';
import type { World } from './world';

/** Wall height and cliff depth, in tiles. */
export const WALL_HEIGHT = 0.42;
/** How far below its row's key a wall's sits: so little that no other key falls in between, short of a coincidence. */
const WALL_Z_NUDGE = 1e-6;

// Lighting as the visualiser does it: ambient 0.2 plus diffuse from direction (1, 0.8, -1).
const AMBIENT = 0.2;
const light = (nx: number, ny: number, nz: number) => {
  const l = [-1, -0.8, 1], len = Math.hypot(...l), n = Math.hypot(nx, ny, nz);
  const d = Math.max(0, (nx * l[0] + ny * l[1] + nz * l[2]) / (len * n));
  return AMBIENT + (1 - AMBIENT) * d;
};
const TOP_LIGHT = light(0, 0, 1);
// A south-facing side, relative to the top so tops keep their sprite colours.
const SIDE_SHADE = light(0, -1, 0) / TOP_LIGHT;

type Same = (x: number, y: number) => boolean;

/**
 * The visualiser's quarter-tile autotiling: each tile is four quarter sprites, picked from 32 by corner
 * (topLeft 0, topRight 8, bottomLeft 16, bottomRight 24) plus a mask of matching neighbours:
 * horizontal 1, vertical 2, diagonal 4. Our y grows southward, so "top" is y - 1.
 */
function quarters(same: Same, x: number, y: number) {
  const w = +same(x - 1, y), e = +same(x + 1, y), n = +same(x, y - 1) << 1, s = +same(x, y + 1) << 1;
  return {
    topLeft: 0 | w | n | (+same(x - 1, y - 1) << 2),
    topRight: 8 | e | n | (+same(x + 1, y - 1) << 2),
    bottomLeft: 16 | w | s | (+same(x - 1, y + 1) << 2),
    bottomRight: 24 | e | s | (+same(x + 1, y + 1) << 2),
  };
}

function quarter(frame: Frame, x: number, y: number, w: number, h: number, tint = 0xffffff): Sprite {
  const s = new Sprite(frame.texture);
  s.position.set(x, y);
  s.width = w;
  s.height = h;
  s.tint = tint;
  return s;
}

function hash(a: number, b: number) {
  let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b + 0x165667b1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Ramps from the outline (0) to the lightest tone (5), hue-shifted: shadows go cool, lights warm.
const ROCK = [0x17151d, 0x292530, 0x3b3541, 0x504851, 0x695e60, 0x857870];
const SOIL = [0x1c1416, 0x382527, 0x543830, 0x6e4d38, 0x8a6444, 0xa47d52];
const luma = (c: number) => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11;
const Mat = { None: 0, Grass: 1, Soil: 2, Rock: 3, Vine: 4, Moss: 5 } as const;
const Row = { Inside: 0, Joint: 1, Top: 2, Bottom: 3 } as const;

/**
 * Rock slabs across the cliff, each a pillar of its own depth ending in its own point, split by joints into
 * blocks lit from the west and above. `rows` marks each stone row below the soil (`Row`), `block` its block, and
 * `tone` each block's base tone: by depth, so lower blocks are darker, but per block, so tones change at the
 * slab's own joints rather than in bands across the whole cliff.
 */
interface Slab {
  x0: number; x1: number; tip: number; stretch: number;
  rows: Uint8Array; block: Uint8Array; start: number[]; tone: number[]; moss: boolean[];
  kinkAt: number; kink: number;
}

/**
 * The slabs, laid east from column `start` (the first island's west edge) and then west from it, so land added to
 * the west doesn't move any joint east of it.
 */
function slabs(W: number, seed: number, start: number): { of: Int32Array; list: Slab[] } {
  const of = new Int32Array(W), list: Slab[] = [];
  const width = (id: number) => 6 + Math.floor(hash(id, 1) * 8);
  for (let x = start, k = 0; x < W; k++) {
    const id = k + seed * 4099, x1 = Math.min(W, x + width(id));
    list.push(slab(id, x, x1));
    for (; x < x1; x++) of[x] = list.length - 1;
  }
  for (let x = start, k = -1; x > 0; k--) {
    const id = k + seed * 4099, x0 = Math.max(0, x - width(id));
    list.push(slab(id, x0, x));
    for (let i = x0; i < x; i++) of[i] = list.length - 1;
    x = x0;
  }
  return { of, list };
}

function slab(id: number, x: number, x1: number): Slab {
  const r = (j: number) => hash(id, j);
  const stretch = 0.8 + r(8) * 0.45;
  const rows = new Uint8Array(ART_RES * 5), block = new Uint8Array(rows.length), start: number[] = [], tone: number[] = [], moss: boolean[] = [];
  // Joints staggered from slab to slab, like stacked stone.
  for (let y = Math.floor(r(4) * 7), b = 0; y < rows.length; b++) {
    const h = 7 + Math.floor(hash(id * 64 + b, 9) * 9);
    start.push(y);
    const mid = (y + h / 2) / (ART_RES * stretch);
    const jitter = hash(id * 64 + b, 10);
    tone.push((mid < 0.3 ? 4 : mid < 0.62 ? 3 : 2) - (jitter < 0.22 ? 1 : 0));
    // Moss settles on ledges near the top more than low down.
    moss.push(hash(id * 64 + b, 11) < (mid < 0.4 ? 0.12 : 0.05));
    for (let i = 0; i < h && y + i < rows.length; i++) {
      rows[y + i] = i === 0 ? Row.Joint : i === 1 ? Row.Top : i === h - 1 ? Row.Bottom : Row.Inside;
      block[y + i] = b;
    }
    y += h;
  }
  return {
    x0: x, x1, stretch, rows, block, start, tone, moss,
    // Most slabs end bluntly; some hang down in a long point.
    tip: r(2) < 0.3 ? 6 + Math.floor(r(3) * 10) : Math.floor(r(3) * 4),
    // Joints step a pixel partway across, so they read as fractures rather than laid courses.
    kinkAt: x + 2 + Math.floor(r(6) * (x1 - x - 3)),
    kink: Math.floor(r(7) * 3) - 1,
  };
}

/**
 * Extra soil thickness per column: runs of a few columns at their own depth, now and then a deep pocket, eased
 * so the band's lower edge steps at most two pixels a column.
 */
function soilProfile(W: number, seed: number, start: number): Int8Array {
  const v = new Float32Array(W);
  // Runs east from `start`, then west from it, as the slabs are laid.
  const run = (k: number) => {
    const id = k + seed * 4099, r = hash(id, 52), q = hash(id, 53);
    return { len: 3 + Math.floor(hash(id, 51) * 8), extra: r < 0.12 ? 6 + Math.floor(q * 6) : Math.floor(q * 6) - 2 };
  };
  for (let x = start, k = 0; x < W; k++) {
    const { len, extra } = run(k);
    for (let i = 0; i < len && x < W; i++, x++) v[x] = extra;
  }
  for (let x = start - 1, k = -1; x >= 0; k--) {
    const { len, extra } = run(k);
    for (let i = 0; i < len && x >= 0; i++, x--) v[x] = extra;
  }
  for (let x = 1; x < W; x++) v[x] = Math.min(v[x], v[x - 1] + 2);
  for (let x = W - 2; x >= 0; x--) v[x] = Math.min(v[x], v[x + 1] + 2);
  return Int8Array.from(v);
}

/**
 * Pixel-art rock under every south-facing stretch of coast, on the coast's art-pixel grid: a grass lip with
 * hanging tufts, a band of soil of uneven depth with roots and stones, then stone pillars split into blocks,
 * darkening with depth and ending in points and drips, with moss on some ledges, a dark outline and the odd
 * hanging vine. Greens come from the theme of the island owning each column, so they turn over a land bridge.
 */
export function buildCliffs(world: World, land: LandMask): Container {
  const layer = new Container();
  const R = ART_RES;
  const W = world.width * R, H = (world.height + CLIFF_ROWS) * R;
  const solid = land.raster(0, 0, world.width, world.height + CLIFF_ROWS);
  // Per island: grass, vine and moss ramps from its theme.
  const themed = world.islands.map(({ theme: { palette: pal, bushBase } }) => {
    // A plant paler than the lightest stone reads as bare rock (snow's grey-white shade and moss), so such a theme
    // hangs its bushes' root green instead, which the visualiser keeps dark under snow.
    const plant = (c: number) => (luma(c) > luma(ROCK[5]) ? bushBase : c);
    const grass = [scaleColor(pal.shade, 0.32), scaleColor(pal.shade, 0.6), pal.shade, pal.grass, pal.highlight, pal.highlight];
    return {
      grass,
      vine: grass.map((c, t) => (t <= 2 ? scaleColor(plant(pal.shade), [0.32, 0.6, 1][t]) : c)),
      // Moss: the theme's moss colour, darkened down the ramp and half blended into the stone it grows on.
      moss: ROCK.map((c, t) => mixColor(c, scaleColor(plant(pal.dirtMoss), [0.45, 0.6, 0.75, 0.9, 1, 1.1][t]), 0.5)),
    };
  });
  // Each cliff's theme: the island owning the land just above it, in two-pixel clumps like the grass lip.
  const UNOWNED = 255, own = new Uint8Array(W * H).fill(UNOWNED);
  const seed = 0;
  // Pixel noise relative to the first island's corner, so land added north or west doesn't change its cliffs.
  const start = world.origin.x * R;
  const gx = (x: number) => x - start, gy = (y: number) => y - world.origin.y * R;

  // Soft shadow the islands cast on the void below them.
  const shadow = blurredRects(world.width, world.height + 3, 4, B * 0.55, 0.45, add => {
    for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++)
      if (world.isLand(x, y)) add(x + 0.3, y + 1.4, 1, 1);
  });
  layer.addChild(shadow);

  const mat = new Uint8Array(W * H), tone = new Uint8Array(W * H);
  // Each row's span of painted pixels, so the passes over them skip the void between cliffs.
  const rowLo = new Int32Array(H).fill(W), rowHi = new Int32Array(H).fill(-1);
  const set = (x: number, y: number, m: number, t: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    mat[y * W + x] = m;
    tone[y * W + x] = clamp(t, 0, 5);
    if (x < rowLo[y]) rowLo[y] = x;
    if (x > rowHi[y]) rowHi[y] = x;
  };
  const { of, list } = slabs(W, seed, start);
  const soil = soilProfile(W, seed, start);
  const bottoms: [number, number][] = [];
  const roots: [number, number, number][] = [];
  const tufts: [number, number][] = [];

  // Where land gives way to void below it, by column in order down it: found a row at a time, as the raster lies.
  let found = new Int32Array(1 << 16), n = 0;
  for (let i = W; i < W * H; i++) if (solid[i - W] && !solid[i]) {
    if (n === found.length) { const f = new Int32Array(n * 2); f.set(found); found = f; }
    found[n++] = i;
  }
  const count = new Int32Array(W + 1);
  for (let k = 0; k < n; k++) count[(found[k] % W) + 1]++;
  for (let x = 0; x < W; x++) count[x + 1] += count[x];
  const edges = new Int32Array(n), fill = count.slice(0, W);
  for (let k = 0; k < n; k++) { const x = found[k] % W; edges[fill[x]++] = (found[k] - x) / W; }

  for (let x = 0; x < W; x++) {
    const s = list[of[x]];
    const half = (s.x1 - s.x0) / 2, v = 1 - Math.abs(x + 0.5 - (s.x0 + half)) / half;
    const spike = Math.round(s.tip * Math.min(1, v * 1.6));
    const base = R * (1.05 + 0.8 * fbm(gx(x) / (R * 3), 0.5, 17, 3)) * s.stretch;
    // Hanging grass in clumps two pixels wide.
    const th = hash(gx(x) >> 1, 11);
    const lip = 2 + (th < 0.22 ? 1 : th < 0.3 ? 2 : th < 0.34 ? 3 : 0);
    const soilEnd = lip + 1 + Math.max(2, Math.round(R * 0.24 + soil[x] + (fbm(gx(x) / (R * 0.7), 9.3, 29, 2) - 0.5) * R * 0.2));
    const edge = x === s.x0, crackCol = x === s.x1 - 1, shaded = x === s.x1 - 2;
    // Moss on a ledge covers part of the block's width, its strands hanging a pixel or three.
    const mossSpan = x > s.x0 + Math.floor(hash(of[x] + seed, 61) * 3) && x < s.x1 - 1 - Math.floor(hash(of[x] + seed, 62) * 3);
    const strand = hash(gx(x), 63) < 0.45 ? 1 + Math.floor(hash(gx(x), 64) * 3) : 0;
    for (let e = count[x], next = 1; e < count[x + 1]; e++) {
      let y = edges[e];
      // A cliff hung from an edge covers what lies under it down to the next edge it skips.
      if (y < next) continue;
      // A thin neck of land hangs a shallower cliff.
      let thick = 0;
      while (thick < R * 2 && y - 1 - thick >= 0 && solid[(y - 1 - thick) * W + x]) thick++;
      const depth = Math.max(lip + 2, Math.round((base + spike) * clamp(thick / (R * 1.2), 0.3, 1)));
      const owner = Math.max(0, world.islands.indexOf(world.islandAt(((x >> 1) * 2 + 1) / R, (y - 1) / R)));
      let d = 0;
      for (; d < depth && y + d < H && !solid[(y + d) * W + x]; d++) {
        const py = y + d;
        if (d < lip) { set(x, py, Mat.Grass, d === 0 ? 4 : d === 1 ? 3 : d === lip - 1 ? 1 : 2); continue; }
        if (d === lip) { set(x, py, Mat.Soil, 1); continue; }
        if (d < soilEnd) {
          // Stones bedded in the soil, on a two-pixel grid.
          if (d > lip + 2 && hash((gx(x) >> 1) * 977 + (gy(py) >> 1), 13) < 0.035) { set(x, py, Mat.Rock, (x & 1) || (py & 1) ? 3 : 5); continue; }
          set(x, py, Mat.Soil, (d <= lip + 2 ? 2 : 3) - +shaded + +(edge && d > lip + 2));
          continue;
        }
        if (d === soilEnd) { set(x, py, Mat.Soil, 1); continue; }
        const ri = clamp(d - soilEnd - 1 + (x >= s.kinkAt ? s.kink : 0), 0, s.rows.length - 1);
        const row = s.rows[ri], b = s.block[ri];
        let k = s.tone[b];
        if (row === Row.Top || edge) k++;
        if (row === Row.Bottom || shaded) k--;
        // The last few pixels before the void fall into shadow.
        if (d >= depth - 3) k--;
        if (crackCol || row === Row.Joint) k = 1;
        if (hash(gx(x) * 7919 + gy(py), 19) < 0.015) k--;
        // The lightest tone stays for stones in the soil: on the face it reads as near white.
        set(x, py, Mat.Rock, clamp(k, 1, 4));
        // Moss on the ledge: a lit top on the block's first row below the joint, then strands down its face.
        const ledge = ri - s.start[b] - 1;
        if (s.moss[b] && mossSpan && !crackCol && d < depth - 4 && ledge >= 0 && ledge <= strand)
          set(x, py, Mat.Moss, ledge === 0 ? 3 : ledge === strand ? 1 : 2);
      }
      for (let k = 0; k < d; k++) own[(y + k) * W + x] = owner;
      bottoms.push([x, y + d]);
      if (hash(gx(x), 21) < 0.06) roots.push([x, y + lip + 1, 4 + Math.floor(hash(gx(x), 22) * 10)]);
      if (hash(gx(x) >> 2, 65) < 0.07) tufts.push([x, y + soilEnd + 1]);
      y += d;
      next = y + 1;
    }
  }

  // Roots wandering down through the soil and the top of the stone.
  for (const [x0, y0, len] of roots) {
    let x = x0;
    for (let d = 0; d < len; d++) {
      if (d > 0 && d % 3 === 0) x += hash(gx(x0) * 31 + d, 23) < 0.5 ? -1 : 1;
      const i = (y0 + d) * W + x;
      if (x < 0 || x >= W || y0 + d >= H || mat[i] === Mat.None || mat[i] === Mat.Grass) break;
      set(x, y0 + d, Mat.Soil, 1);
    }
  }

  // Moss creeping out from under the soil, in clumps four pixels wide.
  for (const [x, y] of tufts) {
    const len = 1 + Math.floor(hash(gx(x), 66) * 3);
    for (let d = 0; d < len; d++) {
      const i = (y + d) * W + x;
      if (y + d >= H || mat[i] !== Mat.Rock) break;
      set(x, y + d, Mat.Moss, d === 0 ? 3 : d === len - 1 ? 1 : 2);
    }
  }

  // Drips: short tapering stalactites under some slabs, away from their points.
  for (const [x, y] of bottoms) {
    const s = list[of[x]];
    if (x - s.x0 < 1 || s.x1 - x < 3 || Math.abs(x - (s.x0 + s.x1) / 2) < 2 || hash(gx(x), 71) > 0.07) continue;
    if (mat[(y - 1) * W + x] !== Mat.Rock || mat[(y - 1) * W + x + 2] !== Mat.Rock) continue;
    const len = 3 + Math.floor(hash(gx(x), 72) * 5);
    for (let d = 0; d < len; d++) {
      const width = d < len / 3 ? 3 : d < (2 * len) / 3 ? 2 : 1;
      for (let i = 0; i < width; i++) if (y + d < H && !solid[(y + d) * W + x + i] && !mat[(y + d) * W + x + i]) set(x + i, y + d, Mat.Rock, i === 0 ? 3 : 2);
    }
  }

  // A one-pixel outline in each material's darkest tone, wherever the cliff meets open void.
  const open = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || (!mat[y * W + x] && !solid[y * W + x]);
  for (let y = 0; y < H; y++) for (let x = rowLo[y]; x <= rowHi[y]; x++) {
    const i = y * W + x;
    if (mat[i] && (open(x - 1, y) || open(x + 1, y) || open(x, y + 1))) tone[i] = 0;
  }

  // Vines hanging from some slabs' points.
  for (const [x, y] of bottoms) {
    const k = of[x], s = list[k];
    if (x !== Math.floor((s.x0 + s.x1) / 2) || hash(k + seed, 31) > 0.2) continue;
    const len = 3 + Math.floor(hash(k + seed, 32) * 8);
    for (let d = 0; d < len; d++) {
      if (y + d >= H || solid[(y + d) * W + x]) break;
      set(x, y + d, Mat.Vine, d === len - 1 ? 2 : 1);
      if (d % 3 === 1) set(x + (d % 6 === 1 ? 1 : -1), y + d, Mat.Vine, 2);
    }
  }

  // Drips and vines below a cliff take the theme of the cliff above them.
  const above = new Uint8Array(W), data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = rowLo[y], i = y * W + x; x <= rowHi[y]; x++, i++) {
    if (!mat[i]) continue;
    if (own[i] !== UNOWNED) above[x] = own[i];
    const m = mat[i], t = themed[above[x]];
    const c = (m === Mat.Grass ? t.grass : m === Mat.Vine ? t.vine : m === Mat.Moss ? t.moss : m === Mat.Soil ? SOIL : ROCK)[tone[i]];
    data[i * 4] = (c >> 16) & 255; data[i * 4 + 1] = (c >> 8) & 255; data[i * 4 + 2] = c & 255;
    data[i * 4 + 3] = 255;
  }
  const cliffs = rasterPieces(data, W, H, CLIFF_CELL, rowLo, rowHi);
  cliffs.scale.set(B / R);
  layer.addChild(cliffs);
  // Never changing, the cliffs and their shadow draw from instructions built once, rather than adding their pieces to
  // every rebuild of the level's draw order.
  layer.isRenderGroup = true;
  return layer;
}

/**
 * Disjoint rects of a W x H RGBA raster that hold every texel with alpha, each with a rim a texel wide holding none:
 * the bounding boxes of 8-connected groups of `cell`-texel cells that hold some, a texel larger each way, merged
 * while any two overlap. Cut so, a device pixel whose centre falls on a rect's edge draws nothing either way, as the
 * whole raster would have drawn it, so the pieces draw exactly what the one texture did.
 */
function shadowRects(data: Uint8ClampedArray, W: number, H: number, cell: number) {
  const CW = Math.ceil(W / cell), CH = Math.ceil(H / cell), held = new Uint8Array(CW * CH);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3]) held[Math.floor(y / cell) * CW + Math.floor(x / cell)] = 1;
  let rects: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const seen = new Uint8Array(CW * CH);
  for (let i = 0; i < CW * CH; i++) {
    if (!held[i] || seen[i]) continue;
    let cx0 = CW, cy0 = CH, cx1 = -1, cy1 = -1;
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!, cx = j % CW, cy = Math.floor(j / CW);
      cx0 = Math.min(cx0, cx); cy0 = Math.min(cy0, cy); cx1 = Math.max(cx1, cx); cy1 = Math.max(cy1, cy);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy, k = ny * CW + nx;
        if (nx >= 0 && ny >= 0 && nx < CW && ny < CH && held[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    rects.push({ x0: Math.max(0, cx0 * cell - 1), y0: Math.max(0, cy0 * cell - 1), x1: Math.min(W, (cx1 + 1) * cell + 1), y1: Math.min(H, (cy1 + 1) * cell + 1) });
  }
  // A rim texel inside another rect may hold alpha: merged until none overlap, every rim lies outside every held cell.
  for (let merged = true; merged;) {
    merged = false;
    const out: typeof rects = [];
    for (const r of rects) {
      const o = out.find(q => q.x0 < r.x1 && r.x0 < q.x1 && q.y0 < r.y1 && r.y0 < q.y1);
      if (!o) { out.push({ ...r }); continue; }
      o.x0 = Math.min(o.x0, r.x0); o.y0 = Math.min(o.y0, r.y0); o.x1 = Math.max(o.x1, r.x1); o.y1 = Math.max(o.y1, r.y1);
      merged = true;
    }
    rects = out;
  }
  return rects;
}

/** The cells the cliffs' raster is cut on, in texels: small enough that a piece is mostly cliff. */
const CLIFF_CELL = 64;

/**
 * A W x H RGBA raster of opaque and empty texels (opaque only from `rowLo` to `rowHi` in each row) as sprites on one
 * texture, laid out in texels. The raster is cut on a grid of `cell`-texel cells; each cell holding an opaque texel is
 * cropped to their bounds and packed on shelves into a sheet whose sides are powers of two, bordered by the texels
 * round it in the raster (clamped at the raster's edges, as a texture is sampled), so a sample at a piece's very edge
 * reads what the whole raster held there. The islands' cliffs, 5250 by 3175 texels whole (past the 4096 some GPUs
 * allow, and 67 MB on the GPU), pack into 554 pieces on a 1024-square sheet (4 MB). Each piece sits on the raster's
 * texel grid, abutting its neighbours, and is sampled unfiltered, so the pieces draw what the raster drew; only at
 * zooms that aren't whole may a device pixel whose centre falls exactly on a seam take the texel on its other side.
 */
function rasterPieces(data: Uint8Array, W: number, H: number, cell: number, rowLo: Int32Array, rowHi: Int32Array): Container {
  // Each cell's bounds, found over each row's span of texels that may be opaque (`rowLo` to `rowHi`).
  const CW = Math.ceil(W / cell), CH = Math.ceil(H / cell), bounds = new Int32Array(CW * CH * 4);
  for (let c = 0; c < CW * CH; c++) bounds.set([W, H, -1, -1], c * 4);
  for (let y = 0; y < H; y++) for (let x = rowLo[y]; x <= rowHi[y]; x++) {
    if (!data[(y * W + x) * 4 + 3]) continue;
    const b = (Math.floor(y / cell) * CW + Math.floor(x / cell)) * 4;
    if (x < bounds[b]) bounds[b] = x;
    if (y < bounds[b + 1]) bounds[b + 1] = y;
    if (x > bounds[b + 2]) bounds[b + 2] = x;
    bounds[b + 3] = y;
  }
  const pieces: { x0: number; y0: number; w: number; h: number; sx: number; sy: number }[] = [];
  for (let b = 0; b < bounds.length; b += 4) {
    const [x0, y0, x1, y1] = bounds.subarray(b, b + 4);
    if (x1 >= 0) pieces.push({ x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, sx: 0, sy: 0 });
  }
  const layer = new Container();
  if (!pieces.length) return layer;
  // Shelves, tallest first, each piece with its border; widened until the shelves stand no taller than twice across.
  const order = pieces.map((_, i) => i).sort((a, b) => pieces[b].h - pieces[a].h || a - b);
  const area = pieces.reduce((a, p) => a + (p.w + 2) * (p.h + 2), 0);
  let SW = 2 ** Math.ceil(Math.log2(Math.max(cell + 2, Math.sqrt(area)))), SH = 0;
  for (;;) {
    let x = 0, y = 0, shelf = 0;
    for (const k of order) {
      const p = pieces[k];
      if (x + p.w + 2 > SW) { y += shelf; x = 0; shelf = 0; }
      p.sx = x + 1;
      p.sy = y + 1;
      x += p.w + 2;
      shelf = Math.max(shelf, p.h + 2);
    }
    SH = y + shelf;
    if (SH <= SW * 2) break;
    SW *= 2;
  }
  SH = 2 ** Math.ceil(Math.log2(SH));
  if (SW > 4096 || SH > 4096) console.warn(`cliff sheet ${SW}x${SH} is past the 4096 some GPUs allow: cut larger cells`);
  const sheet = new Uint8Array(SW * SH * 4);
  for (const p of pieces) for (let j = -1; j <= p.h; j++) {
    const ry = Math.min(H - 1, Math.max(0, p.y0 + j)), row = (p.sy + j) * SW;
    for (let i = -1; i <= p.w; i++) {
      const rx = Math.min(W - 1, Math.max(0, p.x0 + i)), from = (ry * W + rx) * 4, to = (row + p.sx + i) * 4;
      sheet[to] = data[from]; sheet[to + 1] = data[from + 1]; sheet[to + 2] = data[from + 2]; sheet[to + 3] = data[from + 3];
    }
  }
  const source = new BufferImageSource({ resource: sheet, width: SW, height: SH, scaleMode: 'nearest', format: 'rgba8unorm' });
  for (const p of pieces) {
    const sprite = new Sprite(new Texture({ source, frame: new Rectangle(p.sx, p.sy, p.w, p.h) }));
    sprite.position.set(p.x0, p.y0);
    layer.addChild(sprite);
  }
  return layer;
}

/**
 * Sprites on textures of their own, freed with the layer: the rooms that redraw their walls (the Deep Mine on each
 * floor, the Hedge Garden as its gate sinks) destroy the old shadow with its children, which frees no texture, and a
 * buffer's texture isn't garbage-collected, so each redraw's pieces stayed on the GPU and in memory for good.
 */
class OwnedPieces extends Container {
  readonly textures: Texture[] = [];

  override destroy(options?: DestroyOptions): void {
    super.destroy(options);
    for (const t of this.textures) t.destroy(true);
    this.textures.length = 0;
  }
}

/**
 * Black rectangles (in tiles) blurred by `blur` world pixels, pre-rendered at `res` pixels a tile: a Pixi blur
 * filter over the whole world needs textures past the GPU's limit when zoomed in. With `steps`, the blur's alpha
 * is cut to that many flat levels and drawn unfiltered, as pixel art, in pieces (`shadowRects`): only the rects holding
 * some shadow are kept, each its own texture, so the world's mostly empty raster isn't kept on the GPU (nor sent to
 * it whole, past some GPUs' texture size limit). The blur and the levels are the whole raster's, as before.
 *
 * The wall shadows' two canvases span the world at 25 pixels a tile, 5300 by 3100 (16.4 million pixels each), just
 * short of the most iOS Safari allows a canvas (16,777,216): past it, a canvas may give no context, and the layer is
 * then left empty rather than stop the game. They are let go as soon as read: Safari frees a canvas's memory only
 * when it is sized to nothing, and counts every live canvas against a budget of its own.
 */
function blurredRects(cols: number, rows: number, res: number, blur: number, alpha: number, draw: (add: (x: number, y: number, w: number, h: number) => void) => void, steps = 0): Container {
  const pad = Math.ceil((blur * 3) / B);
  const c = document.createElement('canvas');
  c.width = (cols + 2 * pad) * res;
  c.height = (rows + 2 * pad) * res;
  const sharp = document.createElement('canvas');
  sharp.width = c.width;
  sharp.height = c.height;
  const release = (...canvases: HTMLCanvasElement[]) => { for (const k of canvases) k.width = k.height = 0; };
  const sctx = sharp.getContext('2d'), ctx = c.getContext('2d');
  if (!sctx || !ctx) {
    console.warn(`no ${c.width}x${c.height} canvas for a blurred shadow, so it is left out`);
    release(c, sharp);
    return new Container();
  }
  sctx.fillStyle = '#000';
  draw((x, y, w, h) => sctx.fillRect((x + pad) * res, (y + pad) * res, w * res, h * res));
  const sigma = (blur / B) * res;
  if (canvasBlurWorks()) {
    ctx.filter = `blur(${sigma}px)`;
    ctx.drawImage(sharp, 0, 0);
  } else {
    // Where the canvas draws a blur sharp (older Safari), the same blur in JavaScript: black, its alpha blurred.
    const img = sctx.getImageData(0, 0, c.width, c.height), px = img.data, n = c.width * c.height, a = new Uint8Array(n);
    for (let i = 0; i < n; i++) a[i] = px[i * 4 + 3];
    const soft = blurAlpha(a, c.width, c.height, sigma);
    for (let i = 0; i < n; i++) { px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 0; px[i * 4 + 3] = soft[i]; }
    ctx.putImageData(img, 0, 0);
  }
  release(sharp);
  if (!steps) {
    const sprite = new Sprite(Texture.from(c));
    sprite.scale.set(B / res);
    sprite.position.set(-pad * B, -pad * B);
    sprite.alpha = alpha;
    return sprite;
  }
  // Its alpha cut to the levels by a table, and the black with it uploaded as it is rather than put back.
  const W = c.width, H = c.height, data = ctx.getImageData(0, 0, W, H).data;
  release(c);
  const level = Uint8Array.from({ length: 256 }, (_, a) => Math.round(Math.round((a / 255) * steps) * (255 / steps)));
  for (let i = 3; i < data.length; i += 4) if (data[i]) data[i] = level[data[i]];
  // Laid out in texels, scaled up as the one sprite was, so each piece sits on whole texels of the same grid.
  const layer = new OwnedPieces();
  layer.scale.set(B / res);
  layer.position.set(-pad * B, -pad * B);
  layer.alpha = alpha;
  for (const r of shadowRects(data, W, H, res)) {
    const w = r.x1 - r.x0, h = r.y1 - r.y0, piece = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) piece.set(data.subarray(((r.y0 + y) * W + r.x0) * 4, ((r.y0 + y) * W + r.x1) * 4), y * w * 4);
    const texture = new Texture({ source: new BufferImageSource({ resource: piece, width: w, height: h, scaleMode: 'nearest' }) });
    const sprite = new Sprite(texture);
    sprite.position.set(r.x0, r.y0);
    layer.addChild(sprite);
    layer.textures.push(texture);
  }
  return layer;
}

/** Ambient-occlusion shadow on the ground round each wall, offset away from the light. */
export function buildWallShadows(world: World): Container {
  return blurredRects(world.width, world.height, ART_RES, 6, 0.32, add => {
    for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++)
      if (world.isWall(x, y)) add(x - 3 / B, y - 2 / B, 1 + 10 / B, 1 + 12 / B);
  }, 3);
}

/**
 * Each wall: a stone top raised by WALL_HEIGHT and, where open to the south, a lit brick face. Each tile's wall is
 * handed to `hold` with its root, the tile's bottom-left corner, to go in the sorted layer (all at once, or by chunk
 * as the view reaches it).
 */
export function buildWalls(world: World, atlases: Atlases, hold: (wall: Container, x: number, y: number) => void): void {
  const tops = atlases.animation('tiles', 'walls', 0);
  const faces = atlases.animation('tiles', 'walls', 1);
  const wall: Same = (x, y) => world.isWall(x, y);
  const h = WALL_HEIGHT * B, half = B / 2;
  const faceTint = scaleColor(0xffffff, SIDE_SHADE);
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    if (!wall(x, y)) continue;
    const c = new Container();
    c.position.set(x * B, (y + 1) * B);
    // Just under its row's key, so it sorts before anything else at that key (a building's body ends on one) however
    // late it comes back into the layer, as it did when every wall went in first.
    c.zIndex = (y + 1) * B - 1 - WALL_Z_NUDGE;
    const q = quarters(wall, x, y);
    if (!wall(x, y + 1)) {
      c.addChild(quarter(faces[q.bottomLeft], 0, -h, half, h, faceTint));
      c.addChild(quarter(faces[q.bottomRight], half, -h, half, h, faceTint));
    }
    const top = -B - h;
    c.addChild(quarter(tops[q.topLeft], 0, top, half, half));
    c.addChild(quarter(tops[q.topRight], half, top, half, half));
    c.addChild(quarter(tops[q.bottomLeft], 0, top + half, half, half));
    c.addChild(quarter(tops[q.bottomRight], half, top + half, half, half));
    hold(c, x * B, (y + 1) * B);
  }
}
