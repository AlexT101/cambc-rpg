import { Container, Sprite, Texture } from 'pixi.js';
import type { Atlases, Frame } from './atlas';
import { B } from './foliage';
import { ART_RES, type LandMask } from './landmask';
import { clamp, fbm, scaleColor } from './noise';
import type { World } from './world';

/** Wall height and cliff depth, in tiles. */
export const WALL_HEIGHT = 0.42;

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
const Mat = { None: 0, Grass: 1, Soil: 2, Rock: 3, Vine: 4 } as const;

/**
 * Rock slabs across the cliff, each a pillar ending in its own point, split by joints into blocks lit from the
 * west and above. `rows` marks each stone row below the soil: 0 inside a block, 1 a joint, 2 a block's lit top,
 * 3 inside a block a tone darker.
 */
interface Slab { x0: number; x1: number; tip: number; band: number; rows: Uint8Array; kinkAt: number; kink: number }

function slabs(W: number): { of: Int32Array; list: Slab[] } {
  const of = new Int32Array(W), list: Slab[] = [];
  for (let x = 0, k = 0; x < W; k++) {
    const r = (j: number) => hash(k, j);
    const x1 = Math.min(W, x + 6 + Math.floor(r(1) * 8));
    // Joints staggered from slab to slab, like stacked stone.
    const rows = new Uint8Array(ART_RES * 5);
    for (let y = Math.floor(r(4) * 7), b = 0; y < rows.length; b++) {
      const h = 7 + Math.floor(hash(k * 64 + b, 9) * 9);
      const dark = hash(k * 64 + b, 10) < 0.3;
      for (let i = 0; i < h && y + i < rows.length; i++) rows[y + i] = i === 0 ? 1 : i === 1 ? 2 : dark ? 3 : 0;
      y += h;
    }
    list.push({
      x0: x, x1,
      // Most slabs end bluntly; some hang down in a long point.
      tip: r(2) < 0.3 ? 6 + Math.floor(r(3) * 10) : Math.floor(r(3) * 4),
      band: Math.floor(r(5) * 5) - 2,
      rows,
      // Joints step a pixel partway across, so they read as fractures rather than laid courses.
      kinkAt: x + 2 + Math.floor(r(6) * (x1 - x - 3)),
      kink: Math.floor(r(7) * 3) - 1,
    });
    for (; x < x1; x++) of[x] = k;
  }
  return { of, list };
}

/**
 * Pixel-art rock under every south-facing stretch of coast, on the coast's art-pixel grid: a grass lip with
 * hanging tufts, a band of soil with roots and stones, then stone pillars split into blocks, darkening with depth
 * and ending in points, a dark outline and the odd hanging vine.
 */
export function buildCliffs(world: World, land: LandMask, palette: Record<string, number>): Container {
  const layer = new Container();
  const R = ART_RES;
  const W = world.width * R, H = (world.height + 5) * R;
  const solid = land.raster(world.width, world.height + 5);
  const grass = [0x121a0d, 0x22321a, palette.shade, palette.grass, palette.highlight, palette.highlight];
  const ramps = [ROCK, grass, SOIL, ROCK, grass];

  // Soft shadow the island casts on the void below it.
  const shadow = blurredRects(world.width, world.height + 3, 4, B * 0.55, 0.45, add => {
    for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++)
      if (world.isLand(x, y)) add(x + 0.3, y + 1.4, 1, 1);
  });
  layer.addChild(shadow);

  const mat = new Uint8Array(W * H), tone = new Uint8Array(W * H);
  const set = (x: number, y: number, m: number, t: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    mat[y * W + x] = m;
    tone[y * W + x] = clamp(t, 0, 5);
  };
  const { of, list } = slabs(W);
  const bottoms: [number, number][] = [];
  const roots: [number, number, number][] = [];

  for (let x = 0; x < W; x++) {
    const s = list[of[x]];
    const half = (s.x1 - s.x0) / 2, v = 1 - Math.abs(x + 0.5 - (s.x0 + half)) / half;
    const spike = Math.round(s.tip * Math.min(1, v * 1.6));
    const base = R * (1.05 + 0.8 * fbm(x / (R * 3), 0.5, 17, 3));
    // Hanging grass in clumps two pixels wide.
    const th = hash(x >> 1, 11);
    const lip = 2 + (th < 0.22 ? 1 : th < 0.3 ? 2 : th < 0.34 ? 3 : 0);
    const soilEnd = lip + 1 + Math.round(R * 0.3 + (fbm(x / (R * 0.7), 9.3, 29, 2) - 0.5) * R * 0.3);
    const edge = x === s.x0, crackCol = x === s.x1 - 1, shaded = x === s.x1 - 2;
    for (let y = 1; y < H; y++) {
      if (!solid[(y - 1) * W + x] || solid[y * W + x]) continue;
      // A thin neck of land hangs a shallower cliff.
      let thick = 0;
      while (thick < R * 2 && y - 1 - thick >= 0 && solid[(y - 1 - thick) * W + x]) thick++;
      const depth = Math.max(lip + 2, Math.round((base + spike) * clamp(thick / (R * 1.2), 0.3, 1)));
      let d = 0;
      for (; d < depth && y + d < H && !solid[(y + d) * W + x]; d++) {
        const py = y + d;
        if (d < lip) { set(x, py, Mat.Grass, d === 0 ? 4 : d === 1 ? 3 : d === lip - 1 ? 1 : 2); continue; }
        if (d === lip) { set(x, py, Mat.Soil, 1); continue; }
        if (d < soilEnd) {
          // Stones bedded in the soil, on a two-pixel grid.
          if (d > lip + 2 && hash((x >> 1) * 977 + (py >> 1), 13) < 0.035) { set(x, py, Mat.Rock, (x & 1) || (py & 1) ? 3 : 5); continue; }
          set(x, py, Mat.Soil, (d <= lip + 2 ? 2 : 3) - +shaded + +(edge && d > lip + 2));
          continue;
        }
        if (d === soilEnd) { set(x, py, Mat.Soil, 1); continue; }
        // Stone: three tones by depth, a dithered row between them, offset per slab so blocks don't line up.
        const t = (d + s.band) / depth;
        const dither = (x + py) & 1;
        let k = t < 0.42 ? 4 : t < 0.45 ? 4 - dither : t < 0.7 ? 3 : t < 0.73 ? 3 - dither : 2;
        const row = s.rows[clamp(d - soilEnd - 1 + (x >= s.kinkAt ? s.kink : 0), 0, s.rows.length - 1)];
        if (row === 3) k--;
        if (edge || row === 2) k++;
        if (shaded) k--;
        if (crackCol || row === 1) k = 1;
        if (hash(x * 7919 + py, 19) < 0.015) k--;
        set(x, py, Mat.Rock, Math.max(1, k));
      }
      bottoms.push([x, y + d]);
      if (hash(x, 21) < 0.06) roots.push([x, y + lip + 1, 4 + Math.floor(hash(x, 22) * 10)]);
      y += d;
    }
  }

  // Roots wandering down through the soil and the top of the stone.
  for (const [x0, y0, len] of roots) {
    let x = x0;
    for (let d = 0; d < len; d++) {
      if (d > 0 && d % 3 === 0) x += hash(x0 * 31 + d, 23) < 0.5 ? -1 : 1;
      const i = (y0 + d) * W + x;
      if (x < 0 || x >= W || y0 + d >= H || mat[i] === Mat.None || mat[i] === Mat.Grass) break;
      set(x, y0 + d, Mat.Soil, 1);
    }
  }

  // A one-pixel outline in each material's darkest tone, wherever the cliff meets open void.
  const open = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || (!mat[y * W + x] && !solid[y * W + x]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (mat[i] && (open(x - 1, y) || open(x + 1, y) || open(x, y + 1))) tone[i] = 0;
  }

  // Vines hanging from some slabs' points.
  for (const [x, y] of bottoms) {
    const k = of[x], s = list[k];
    if (x !== Math.floor((s.x0 + s.x1) / 2) || hash(k, 31) > 0.2) continue;
    const len = 3 + Math.floor(hash(k, 32) * 8);
    for (let d = 0; d < len; d++) {
      if (y + d >= H || solid[(y + d) * W + x]) break;
      set(x, y + d, Mat.Vine, d === len - 1 ? 2 : 1);
      if (d % 3 === 1) set(x + (d % 6 === 1 ? 1 : -1), y + d, Mat.Vine, 2);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    if (!mat[i]) continue;
    const c = ramps[mat[i]][tone[i]];
    img.data[i * 4] = (c >> 16) & 255; img.data[i * 4 + 1] = (c >> 8) & 255; img.data[i * 4 + 2] = c & 255;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'nearest';
  const cliffs = new Sprite(texture);
  cliffs.scale.set(B / R);
  layer.addChild(cliffs);
  return layer;
}

/**
 * Black rectangles (in tiles) blurred by `blur` world pixels, pre-rendered at `res` pixels a tile: a Pixi blur
 * filter over the whole world needs textures past the GPU's limit when zoomed in.
 */
function blurredRects(cols: number, rows: number, res: number, blur: number, alpha: number, draw: (add: (x: number, y: number, w: number, h: number) => void) => void): Sprite {
  const pad = Math.ceil((blur * 3) / B);
  const c = document.createElement('canvas');
  c.width = (cols + 2 * pad) * res;
  c.height = (rows + 2 * pad) * res;
  const sharp = document.createElement('canvas');
  sharp.width = c.width;
  sharp.height = c.height;
  const sctx = sharp.getContext('2d')!;
  sctx.fillStyle = '#000';
  draw((x, y, w, h) => sctx.fillRect((x + pad) * res, (y + pad) * res, w * res, h * res));
  const ctx = c.getContext('2d')!;
  ctx.filter = `blur(${(blur / B) * res}px)`;
  ctx.drawImage(sharp, 0, 0);
  const sprite = new Sprite(Texture.from(c));
  sprite.scale.set(B / res);
  sprite.position.set(-pad * B, -pad * B);
  sprite.alpha = alpha;
  return sprite;
}

/** Ambient-occlusion shadow on the ground round each wall, offset away from the light. */
export function buildWallShadows(world: World): Container {
  return blurredRects(world.width, world.height, 10, 6, 0.32, add => {
    for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++)
      if (world.isWall(x, y)) add(x - 3 / B, y - 2 / B, 1 + 10 / B, 1 + 12 / B);
  });
}

/** Each wall: a stone top raised by WALL_HEIGHT and, where open to the south, a lit brick face. */
export function buildWalls(world: World, atlases: Atlases, sorted: Container): void {
  const tops = atlases.animation('tiles', 'walls', 0);
  const faces = atlases.animation('tiles', 'walls', 1);
  const wall: Same = (x, y) => world.isWall(x, y);
  const h = WALL_HEIGHT * B, half = B / 2;
  const faceTint = scaleColor(0xffffff, SIDE_SHADE);
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    if (!wall(x, y)) continue;
    const c = new Container();
    c.position.set(x * B, (y + 1) * B);
    c.zIndex = (y + 1) * B - 1;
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
    sorted.addChild(c);
  }
}
