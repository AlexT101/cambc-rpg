import { fbm } from './noise';
import { Tile, type World } from './world';

/**
 * The koi pond's shape (`rooms/pond.ts` paints it): a field over the world in tiles, below 0 in the water, from a few
 * overlapping lobes pushed about by noise, so its shore wanders as a natural pond's does, and kept a wandering tile
 * or more from anything standing (walls, bushes, camps, the void), so there is always shore to walk round it and
 * nothing stands in the water. A tile is water where its middle is; the water drawn follows the field to the art pixel, eased toward
 * the water tiles' edges, so the shore the player walks matches the one they see (a shore tile's water side may be
 * painted as water up to some ten art pixels in, short of where the player's feet stand).
 */
export interface PondShape {
  /** The footprint, in tiles: every water tile lies in it. */
  x0: number; y0: number; w: number; h: number;
  /** The field at a point (tiles): negative in the water. */
  field(x: number, y: number): number;
  /** The noise's seed, for anything else painted to the shape. */
  seed: number;
  /** The world's origin (`World.origin`), which noise is sampled from. */
  origin: { x: number; y: number };
}

interface Lobe { x: number; y: number; rx: number; ry: number }

/** The pond round (cx, cy): its lobes as offsets from there, in tiles. */
const LOBES: Lobe[] = [
  { x: 0, y: 0, rx: 5.2, ry: 3.3 },
  { x: 2.6, y: 2.4, rx: 3.2, ry: 2.6 },
  { x: -3.1, y: 1.4, rx: 2.3, ry: 2.4 },
  { x: -1, y: -1.6, rx: 2.4, ry: 1.6 },
];

/** How far the shore wanders, and over how many tiles its bays and points come and go. */
const ROUGH = 0.34, SCALE = 0.42;
/** The least shore round the water, in tiles from anything standing: room to walk round it. */
const SHORE = 0.95;

/** The pond round (cx, cy) in tiles, its lobes stretched by sx and sy, its noise seeded by `seed`. */
export function pondShape(world: World, cx: number, cy: number, seed: number, sx = 1, sy = 1): PondShape {
  const x0 = Math.floor(cx - 10), y0 = Math.floor(cy - 8), w = 20, h = 16, M = 2;
  // What the water keeps a tile's breadth of shore from: anything but open ground (walls, bushes, camps, the void).
  const blocked = new Uint8Array((w + 2 * M) * (h + 2 * M));
  for (let y = -M; y < h + M; y++) for (let x = -M; x < w + M; x++) {
    const tx = x0 + x, ty = y0 + y;
    blocked[(y + M) * (w + 2 * M) + x + M] = world.at(tx, ty) !== Tile.Ground || world.entityAt(tx, ty) >= 0 ? 1 : 0;
  }
  /** How far a point is from the nearest such tile's edge, in tiles, up to 2. */
  const clearance = (x: number, y: number) => {
    let d = 2;
    const fx = Math.floor(x), fy = Math.floor(y);
    for (let j = fy - 2; j <= fy + 2; j++) for (let i = fx - 2; i <= fx + 2; i++) {
      const bx = i - x0 + M, by = j - y0 + M;
      if (bx < 0 || by < 0 || bx >= w + 2 * M || by >= h + 2 * M || blocked[by * (w + 2 * M) + bx])
        d = Math.min(d, Math.hypot(Math.max(i - x, 0, x - i - 1), Math.max(j - y, 0, y - j - 1)));
    }
    return d;
  };
  const field = (x: number, y: number) => {
    let d = Infinity;
    for (const l of LOBES) d = Math.min(d, Math.hypot((x - cx - l.x * sx) / (l.rx * sx), (y - cy - l.y * sy) / (l.ry * sy)));
    const nx = x - world.origin.x, ny = y - world.origin.y;
    const lobes = d - 1 + (fbm(nx * SCALE, ny * SCALE, seed, 3) - 0.5) * ROUGH;
    // The shore it keeps wanders too, out to two tiles, so where something stands near it doesn't run straight.
    const keep = (SHORE + fbm(nx * 0.7, ny * 0.7, seed + 5, 3) * 0.7 - clearance(x, y)) * 0.8;
    // A soft maximum: where the two meet, the shore rounds the corner.
    return (lobes + keep + Math.sqrt((lobes - keep) ** 2 + 0.12)) / 2;
  };
  return { x0, y0, w, h, field, seed, origin: { ...world.origin } };
}

/** A shape's water tiles, a byte a tile over its footprint: open ground under the field's zero, nothing on it. */
export function pondTiles(world: World, s: PondShape): { water: Uint8Array } {
  const water = new Uint8Array(s.w * s.h);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const tx = s.x0 + x, ty = s.y0 + y;
    if (world.at(tx, ty) === Tile.Ground && world.entityAt(tx, ty) < 0 && s.field(tx + 0.5, ty + 0.5) < 0) water[y * s.w + x] = 1;
  }
  return { water };
}
