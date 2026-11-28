import { BlurFilter, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { Atlases, Frame } from './atlas';
import { B } from './foliage';
import type { LandMask } from './landmask';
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

/** Pixels per tile for the cliff art: the characters' pixel size (40 a tile). */
const CLIFF_RES = 40;

const rgb = (c: number): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
function hash1(x: number, s: number) {
  let h = Math.imul(x ^ (s * 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Pixel-art rock under every south-facing stretch of coast: a grass overhang, banded strata darkening with
 * depth, a few pebbles, and a ragged underside.
 */
export function buildCliffs(world: World, land: LandMask, palette: Record<string, number>): Container {
  const layer = new Container();
  const C = CLIFF_RES;
  const W = world.width * C, H = (world.height + 4) * C;
  const isLand = new Uint8Array(W * H);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++)
    isLand[py * W + px] = +(land.sample((px + 0.5) / C, (py + 0.5) / C) > 0.5);

  // Soft shadow the island casts on the void below it.
  const shadow = new Graphics();
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++)
    if (world.isLand(x, y)) shadow.rect((x + 0.3) * B, (y + 1.4) * B, B, B);
  shadow.fill({ color: 0x000000, alpha: 1 });
  shadow.alpha = 0.45;
  shadow.filters = [new BlurFilter({ strength: B * 1.1, quality: 4 })];
  layer.addChild(shadow);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const put = (px: number, py: number, c: [number, number, number], f: number) => {
    const i = (py * W + px) * 4;
    img.data[i] = clamp(c[0] * f, 0, 255); img.data[i + 1] = clamp(c[1] * f, 0, 255); img.data[i + 2] = clamp(c[2] * f, 0, 255);
    img.data[i + 3] = 255;
  };
  // Brown soil over grey stone: the palette's olive dirt would melt into the grass.
  const soil = rgb(0x5e4a33), rock = rgb(0x4d4945), pebble = rgb(0x6b675e);
  const grassTop = rgb(palette.grass), grassShade = rgb(palette.shade);
  const shade = SIDE_SHADE * 1.25;
  for (let px = 0; px < W; px++) {
    // Columns two pixels wide, so the ragged edges read at the sprites' pixel size.
    const col = px >> 1;
    for (let py = 1; py < H; py++) {
      if (!isLand[(py - 1) * W + px] || isLand[py * W + px]) continue;
      const depth = Math.round(C * (1.1 + 1.3 * fbm(px / (C * 2.5), 3.1, 17, 3)) + hash1(col, 1) * C * 0.22);
      const overhang = 2 + Math.floor(hash1(col, 2) * 3) + (hash1(col >> 2, 3) < 0.25 ? Math.floor(hash1(col, 4) * 7) : 0);
      for (let d = 0; d < depth && py + d < H; d++) {
        const y = py + d;
        if (isLand[y * W + px]) break;
        const t = d / depth;
        if (d < overhang) { put(px, y, d < overhang - 1 ? grassTop : grassShade, 0.92); continue; }
        // Strata: bands that wander with the noise, in three quantised tones.
        const band = Math.sin((y + fbm(px / 60, y / 90, 23, 2) * 26) / 4.2);
        const tone = band > 0.45 ? 1.12 : band < -0.5 ? 0.86 : 1;
        let c = t < 0.35 ? soil : rock;
        if (hash1(col * 131 + (y >> 1), 5) < 0.012) c = pebble;
        const ao = d < overhang + 3 ? 0.7 : 1;
        // Flat tones, as pixel art would shade it.
        const fall = Math.round((1 - 0.62 * t * t) * 5) / 5;
        put(px, y, c, shade * tone * ao * fall);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'nearest';
  const cliffs = new Sprite(texture);
  cliffs.scale.set(B / C);
  layer.addChild(cliffs);
  return layer;
}

/** Ambient-occlusion shadow on the ground round each wall, offset away from the light. */
export function buildWallShadows(world: World): Container {
  const g = new Graphics();
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++)
    if (world.isWall(x, y)) g.rect(x * B - 3, y * B - 2, B + 10, B + 12);
  g.fill({ color: 0x000000, alpha: 1 });
  g.alpha = 0.32;
  g.filters = [new BlurFilter({ strength: 10, quality: 3 })];
  return g;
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
