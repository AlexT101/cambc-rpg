import { fbm, hash, rng } from './noise';
import { AUTUMN, BARREN, MEADOW, SNOW, type Theme } from './themes';

export const Tile = { Void: 0, Ground: 1, Wall: 2, Bush: 3 } as const;
export type Tile = (typeof Tile)[keyof typeof Tile];

export interface Entity {
  id: number;
  /** Sprite name in the visualiser's `characters` group. */
  sprite: string;
  x: number;
  y: number;
  flip?: boolean;
  /** Shown in the prompt when the player stands next to it. */
  label?: string;
  lines?: string[];
  /** Tiles it covers east and south of (x, y): a building's footprint. 1 by default. */
  w?: number;
  h?: number;
  /** The room its door opens into, entered with E. */
  door?: string;
}

/** A tile in a level: `outdoor` or a room's name. */
export interface Portal { level: string; x: number; y: number; facing?: number }

/** Tiles that take the player elsewhere on stepping onto them; with no `to`, back out through the door they came in by. */
export interface Exit extends Rect { to?: Portal }

export interface Rect { x0: number; y0: number; width: number; height: number }

/**
 * A rectangle of the world holding one island, painted in its own theme. Neighbours' rectangles overlap across the
 * land bridges between them, where `World.islandAt` decides which one owns each point.
 */
export interface Island extends Rect {
  theme: Theme;
  /** The rectangle its land was shaped in; the island's own rectangle grows from it over its bridges' seams. */
  area: Rect;
}

/**
 * Where a land bridge turns from island `a`'s theme to island `b`'s: along `axis` (x for an east-west bridge),
 * from `from` (all `a`) to `to` (all `b`), over `lo`..`hi` across the bridge. In tiles; `a` is on the low side.
 */
export interface Seam { a: number; b: number; axis: 'x' | 'y'; from: number; to: number; lo: number; hi: number }

export class World {
  readonly tiles: Uint8Array;
  readonly entities: Entity[] = [];
  readonly islands: Island[] = [];
  readonly seams: Seam[] = [];
  readonly exits: Exit[] = [];
  readonly occupied: Int32Array;
  start = { x: 0, y: 0 };

  /**
   * @param origin The starting island's corner. Noise is sampled relative to it, so land added north or west of it
   * doesn't reshape or repaint anything that was already there.
   */
  constructor(readonly width: number, readonly height: number, readonly origin = { x: 0, y: 0 }) {
    this.tiles = new Uint8Array(width * height);
    this.occupied = new Int32Array(width * height).fill(-1);
  }

  inBounds(x: number, y: number) { return x >= 0 && y >= 0 && x < this.width && y < this.height; }
  at(x: number, y: number): Tile { return this.inBounds(x, y) ? (this.tiles[y * this.width + x] as Tile) : Tile.Void; }
  set(x: number, y: number, t: Tile) { if (this.inBounds(x, y)) this.tiles[y * this.width + x] = t; }
  isLand(x: number, y: number) { return this.at(x, y) !== Tile.Void; }
  isWall(x: number, y: number) { return this.at(x, y) === Tile.Wall; }
  isBush(x: number, y: number) { return this.at(x, y) === Tile.Bush; }
  /** Walls block sight; so do bushes, though their own tiles stay visible. */
  blocksSight(x: number, y: number) { const t = this.at(x, y); return t === Tile.Wall || t === Tile.Bush; }
  entityAt(x: number, y: number) { return this.inBounds(x, y) ? this.occupied[y * this.width + x] : -1; }
  /**
   * The island whose theme paints a point (in tiles; fractional for art pixels). Across a seam its far island takes
   * over in ragged clumps, thickening toward it; elsewhere it is the island whose area holds the point, or the
   * nearest.
   */
  islandAt(x: number, y: number): Island {
    for (const s of this.seams) {
      const across = s.axis === 'x' ? y : x;
      if (across < s.lo || across > s.hi) continue;
      const t = ((s.axis === 'x' ? x : y) - s.from) / (s.to - s.from);
      if (t <= 0 || t >= 1) continue;
      const nx = x - this.origin.x, ny = y - this.origin.y;
      const clumps = fbm(nx * 0.45, ny * 0.45, 41, 3), speckle = hash(Math.floor(nx * 25), Math.floor(ny * 25), 43);
      return this.islands[clumps * 0.88 + speckle * 0.12 < 0.06 + t * 0.88 ? s.b : s.a];
    }
    let best = this.islands[0], far = Infinity;
    for (const island of this.islands) {
      const { x0, y0, width, height } = island.area;
      const d = Math.max(x0 - x, x - x0 - width, y0 - y, y - y0 - height);
      if (d < far) { far = d; best = island; }
    }
    return best;
  }
  walkable(x: number, y: number) {
    const t = this.at(x, y);
    return (t === Tile.Ground || t === Tile.Bush) && this.entityAt(x, y) < 0;
  }

  /** A camp that died frees its tile until it returns. */
  vacate(e: Entity) { this.occupied[e.y * this.width + e.x] = -1; }
  occupy(e: Entity) { this.occupied[e.y * this.width + e.x] = e.id; }

  add(e: Omit<Entity, 'id'>): Entity {
    const entity = { ...e, id: this.entities.length };
    this.entities.push(entity);
    for (let y = entity.y; y < entity.y + (entity.h ?? 1); y++)
      for (let x = entity.x; x < entity.x + (entity.w ?? 1); x++) this.occupied[y * this.width + x] = entity.id;
    return entity;
  }

  /** Chebyshev distance from a tile to an entity's footprint. */
  reach(e: Entity, x: number, y: number) {
    const dx = Math.max(e.x - x, 0, x - (e.x + (e.w ?? 1) - 1)), dy = Math.max(e.y - y, 0, y - (e.y + (e.h ?? 1) - 1));
    return Math.max(dx, dy);
  }

  /** The walkable tile in front of a door: below the middle of its footprint, or the nearest free one. */
  doorstep(e: Entity): { x: number; y: number } {
    const x = e.x + ((e.w ?? 1) >> 1), y = e.y + (e.h ?? 1);
    for (let r = 0; r < 6; r++)
      for (let dy = 0; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
        if (Math.max(Math.abs(dx), dy) === r && this.walkable(x + dx, y + dy)) return { x: x + dx, y: y + dy };
    return { x, y };
  }
}

/** Gap between the first two islands' rectangles, in tiles. */
const GAP = 5;
/** A seam starts this far into a bridge from each end, and reaches this far past its sides. */
const SEAM_INSET = 6;
/** Bridges start and end this far inland of each coast, so their flared ends merge into the shore. */
const INLAND = 8;

/**
 * The world: the first island (ruined walls, bush patches, camps, an altar and Tavi's cart); east of it, a smaller
 * one in the finals' barren theme; north, a glacier in snow; west, a crescent in autumn. Each joins the first by a
 * neck of land.
 */
export function generateWorld(seed = 7, themes: Theme[] = [MEADOW, BARREN, SNOW, AUTUMN]): World {
  // Laid out from the first island's corner, then shifted so every tile is in the world.
  const first = island(0, 0, 72, 58, themes[0]);
  const second = island(first.width + GAP, 9, 46, 40, themes[1] ?? BARREN);
  const north = island(0, -32, 70, 32, themes[2] ?? SNOW);
  const west = island(-46, -8, 38, 70, themes[3] ?? AUTUMN);
  const all = [first, second, north, west];
  const left = Math.min(...all.map(i => i.x0)), top = Math.min(...all.map(i => i.y0));
  const right = Math.max(...all.map(i => i.x0 + i.width)), bottom = Math.max(...all.map(i => i.y0 + i.height));
  for (const i of all) { i.x0 -= left; i.y0 -= top; i.area = { x0: i.x0, y0: i.y0, width: i.width, height: i.height }; }
  const w = new World(right - left, bottom - top, { x: -left, y: -top });
  w.islands.push(...all);
  firstIsland(w, first, seed);
  secondIsland(w, second, seed + 1);
  snowIsland(w, north, seed + 3);
  autumnIsland(w, west, seed + 4);
  const O = w.origin;
  const east = landBridge(w, { x: O.x + 56, y: O.y + 32.5 }, { x: O.x + 85, y: O.y + 29.5 }, seed + 2);
  // The north and west necks run between the facing coasts, a little askew.
  const nx = O.x + 30, south = shore(w, nx, first.y0, 0, 1), up = shore(w, nx, north.y0 + north.height - 1, 0, -1);
  const northBridge = landBridge(w, { x: nx - 0.5, y: up - INLAND }, { x: nx + 1.5, y: south + INLAND }, seed + 5, 'y');
  const wy = O.y + 29, coast = shore(w, first.x0, wy, 1, 0), far = shore(w, west.x0 + west.width - 1, wy, -1, 0);
  const westBridge = landBridge(w, { x: far - INLAND, y: wy - 1.5 }, { x: coast + INLAND, y: wy + 0.5 }, seed + 6);
  for (const [a, b, bridge] of [[first, second, east], [north, first, northBridge], [west, first, westBridge]] as const) {
    const seam: Seam = {
      a: all.indexOf(a), b: all.indexOf(b), axis: bridge.axis, from: bridge.from + SEAM_INSET, to: bridge.to - SEAM_INSET,
      lo: bridge.lo - SEAM_INSET, hi: bridge.hi + SEAM_INSET,
    };
    w.seams.push(seam);
    // The theme turns over the bridge's open middle; each island's rectangle (its ground image) stretches over it.
    for (const i of [a, b]) cover(i, seam);
  }
  return w;
}

function island(x0: number, y0: number, width: number, height: number, theme: Theme): Island {
  return { x0, y0, width, height, theme, area: { x0, y0, width, height } };
}

/** Grows an island's rectangle over a seam, a tile past each end. */
function cover(i: Island, s: Seam) {
  const [p, q, a0, a1] = s.axis === 'x' ? ['x0', 'y0', 'width', 'height'] as const : ['y0', 'x0', 'height', 'width'] as const;
  const lo = Math.min(i[p], Math.floor(s.from) - 1), hi = Math.max(i[p] + i[a0], Math.ceil(s.to) + 1);
  const clo = Math.min(i[q], Math.floor(s.lo)), chi = Math.max(i[q] + i[a1], Math.ceil(s.hi));
  i[p] = lo; i[a0] = hi - lo; i[q] = clo; i[a1] = chi - clo;
}

/** The first land met walking from (x, y) by (dx, dy): its x for a step along x, else its y. */
function shore(w: World, x: number, y: number, dx: number, dy: number): number {
  while (!w.isLand(x, y)) {
    x += dx; y += dy;
    if (!w.inBounds(x, y)) throw new Error('no shore to bridge to');
  }
  return dx ? x : y;
}

/**
 * A neck of land from `a` to `b` along `axis`, drawn after both coasts: wide where it leaves each shore, pinched in
 * the middle, wandering a little, with scrub where it meets the land. Returns its span along and across it.
 */
function landBridge(w: World, a: { x: number; y: number }, b: { x: number; y: number }, seed: number, axis: 'x' | 'y' = 'x') {
  const [along, across] = axis === 'x' ? ['x', 'y'] as const : ['y', 'x'] as const;
  const s0 = Math.floor(a[along]), s1 = Math.ceil(b[along]), o = w.origin[along];
  let lo = Infinity, hi = -Infinity, first = Infinity, last = -Infinity;
  for (let s = s0; s <= s1; s++) {
    const u = (s - a[along]) / (b[along] - a[along]);
    const mid = a[across] + (b[across] - a[across]) * (u * u * (3 - 2 * u)) + Math.sin(u * Math.PI * 2) * 1.1;
    const half = 2.1 + 2.6 * Math.pow(Math.abs(2 * u - 1), 2.5);
    // Each shore wanders on its own, so the neck isn't a ribbon.
    const near = mid - half - (fbm((s - o) * 0.22, 3.1, seed, 3) - 0.5) * 2.6, far = mid + half + (fbm((s - o) * 0.22, 7.7, seed, 3) - 0.5) * 2.6;
    lo = Math.min(lo, Math.floor(near)); hi = Math.max(hi, Math.ceil(far));
    for (let c = Math.floor(near); c <= Math.ceil(far); c++) {
      const [x, y] = axis === 'x' ? [s, c] : [c, s];
      if (c + 0.5 < near || c + 0.5 > far || w.isLand(x, y)) continue;
      const scrub = fbm((x - w.origin.x) * 0.25, (y - w.origin.y) * 0.25, seed + 99, 3) > 0.62 && Math.abs(2 * u - 1) > 0.5;
      w.set(x, y, scrub ? Tile.Bush : Tile.Ground);
      first = Math.min(first, s); last = Math.max(last, s);
    }
  }
  // Rounds the corners where the neck meets each shore, leaving the land it runs over alone.
  const box = { x0: first - 2, y0: lo - 2, width: last - first + 5, height: hi - lo + 5 };
  smoothLand(w, axis === 'x' ? box : { x0: box.y0, y0: box.x0, width: box.height, height: box.width }, 2);
  return { axis, from: s0, to: s1, lo, hi };
}

/** An elliptical lobe of land: centre and radii, in tiles. */
interface Lobe { x: number; y: number; rx: number; ry: number }

/**
 * A coastline in the island's rectangle: its lobes (by default one ellipse filling it) pushed around by noise of
 * `rough` amplitude at `scale`, with bays bitten out.
 */
function shapeCoast(w: World, r: Island, seed: number, bays: { x: number; y: number; r: number }[], shape: { lobes?: Lobe[]; rough?: number; scale?: number } = {}) {
  const { rough = 0.7, scale = 0.07 } = shape;
  const lobes = shape.lobes ?? [{ x: r.x0 + r.width / 2, y: r.y0 + r.height / 2, rx: r.width * 0.45, ry: r.height * 0.45 }];
  for (let y = r.y0; y < r.y0 + r.height; y++) for (let x = r.x0; x < r.x0 + r.width; x++) {
    let d = Infinity;
    for (const l of lobes) { const dx = (x + 0.5 - l.x) / l.rx, dy = (y + 0.5 - l.y) / l.ry; d = Math.min(d, Math.sqrt(dx * dx + dy * dy)); }
    d += (fbm((x - w.origin.x) * scale, (y - w.origin.y) * scale, seed, 4) - 0.5) * rough;
    for (const b of bays) d += Math.max(0, 1 - Math.hypot(x - b.x, y - b.y) / b.r) * 0.6;
    if (d < 0.86) w.set(x, y, Tile.Ground);
  }
  smoothLand(w, r, 3);
  keepLargestIsland(w, r);
}

/** Helpers for laying out an island's walls and camps. */
function builder(w: World) {
  const ground = (x: number, y: number) => w.at(x, y) === Tile.Ground;
  const wall = (x: number, y: number) => { if (ground(x, y)) w.set(x, y, Tile.Wall); };
  const line = (x0: number, y0: number, x1: number, y1: number, gaps: number[] = []) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) if (!gaps.includes(i)) wall(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n));
  };
  const free = (x: number, y: number) => ground(x, y) && w.entityAt(x, y) < 0;
  /** The free ground tile nearest (x, y), searched in square rings. */
  const near = (x: number, y: number, reach = 20): [number, number] | null => {
    for (let r = 0; r < reach; r++)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && free(x + dx, y + dy)) return [x + dx, y + dy];
    return null;
  };
  const place = (sprite: string, x: number, y: number, extra: Partial<Entity> = {}) => {
    const at = near(Math.round(x), Math.round(y));
    if (!at) throw new Error(`no room for ${sprite}`);
    return w.add({ sprite, x: at[0], y: at[1], ...extra });
  };
  /** A camp group: one sprite on each offset from (x, y), facing alternately. */
  const camp = (sprite: string, x: number, y: number, offsets: number[][]) =>
    offsets.forEach(([dx, dy], i) => place(sprite, x + dx, y + dy, { flip: i % 2 === 1 }));
  /** Bush patches: noise at `scale` above `threshold` on open ground, except where `clear` says. */
  const scrub = (r: Rect, seed: number, scale: number, threshold: number, clear: (x: number, y: number) => boolean) => {
    for (let y = r.y0; y < r.y0 + r.height; y++) for (let x = r.x0; x < r.x0 + r.width; x++) {
      if (!ground(x, y) || clear(x, y)) continue;
      if (fbm((x - w.origin.x) * scale, (y - w.origin.y) * scale, seed + 99, 3) > threshold) w.set(x, y, Tile.Bush);
    }
  };
  return { ground, wall, line, near, place, camp, scrub };
}

function firstIsland(w: World, r: Island, seed: number) {
  const W = r.width, H = r.height;
  const rand = rng(seed);
  const cx = r.x0 + W / 2, cy = r.y0 + H / 2;
  shapeCoast(w, r, seed, [[0.92, 0.35], [0.1, 0.62], [0.55, 0.06]].map(([bx, by]) => ({ x: r.x0 + bx * W, y: r.y0 + by * H, r: 5 + rand() * 4 })));
  const { wall, line, near, place, scrub } = builder(w);

  // A broken ring of walls around the altar.
  const ax = Math.round(cx), ay = Math.round(cy) - 2;
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const gap = Math.abs(Math.sin(a * 2 + 0.4)) > 0.82 || (a > 1.2 && a < 1.9);
    if (!gap) wall(Math.round(ax + Math.cos(a) * 6.5), Math.round(ay + Math.sin(a) * 5.5));
  }
  // Ruins scattered around.
  line(ax - 20, ay - 12, ax - 11, ay - 12, [4]); line(ax - 20, ay - 12, ax - 20, ay - 5);
  line(ax + 12, ay - 14, ax + 21, ay - 14); line(ax + 21, ay - 14, ax + 21, ay - 7, [3]);
  line(ax - 16, ay + 10, ax - 9, ay + 10); line(ax - 9, ay + 10, ax - 9, ay + 15);
  line(ax + 10, ay + 9, ax + 17, ay + 9, [2, 3]); line(ax + 17, ay + 9, ax + 17, ay + 4);
  line(ax + 3, ay - 18, ax + 8, ay - 18);
  for (let i = 0; i < 9; i++) {
    const x = Math.round(cx + (rand() - 0.5) * W * 0.75), y = Math.round(cy + (rand() - 0.5) * H * 0.7);
    if (Math.hypot(x - ax, y - ay) > 9) { wall(x, y); if (rand() < 0.6) wall(x + 1, y); }
  }
  // Bush patches, away from the altar.
  scrub(r.area, seed, 0.16, 0.63, (x, y) => Math.hypot(x - ax, y - ay) < 8);

  place('altar', ax, ay, {
    label: 'Altar',
    lines: ['Gems only count once you tribute them here.', 'Carry them a little longer and Prism grows stronger. Get caught carrying them, and they are gone.'],
  });
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) place('gem-cluster', ax + 14 + dx, ay - 4 + dy);
  for (const [dx, dy] of [[0, 0], [1, 0]]) place('gold-cluster', ax - 15 + dx, ay + 5 + dy);
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) place('wolf', ax + 9 + dx, ay + 14 + dy, { flip: dx > 0 });
  place('elk', ax - 17, ay - 8);
  place('golem-sprite', ax + 16, ay - 11);
  const start = near(ax - 2, Math.round(cy + H * 0.3))!;
  place('tavi', start[0] + 3, start[1] - 1, {
    label: 'Tavi',
    lines: ['Welcome to the first island, champion.', 'Walk with WASD or the arrow keys. The fog lifts wherever you can see.'],
  });
  w.start = { x: start[0], y: start[1] };
  // West of the start, in the lee of the ruin's corner.
  building(w, 'coliseum', start[0] - 11, start[1] - 2, 2, 2, { label: 'Coliseum', door: 'coliseum' });
}

/** A building on clear, open ground: the free footprint nearest (x, y) with a tile of open ground all round. */
function building(w: World, sprite: string, x: number, y: number, bw: number, bh: number, extra: Partial<Entity> = {}) {
  const clear = (x0: number, y0: number) => {
    for (let ty = y0 - 1; ty <= y0 + bh; ty++) for (let tx = x0 - 1; tx <= x0 + bw; tx++)
      if (w.at(tx, ty) !== Tile.Ground || w.entityAt(tx, ty) >= 0) return false;
    return true;
  };
  for (let r = 0; r < 12; r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
      if (Math.max(Math.abs(dx), Math.abs(dy)) === r && clear(x + dx, y + dy)) return w.add({ sprite, x: x + dx, y: y + dy, w: bw, h: bh, ...extra });
  throw new Error(`no room for ${sprite}`);
}

/** A dry, flatter island: a ruined gatehouse, scrub and a few camps. */
function secondIsland(w: World, r: Island, seed: number) {
  const W = r.width, H = r.height;
  const rand = rng(seed);
  shapeCoast(w, r, seed, [[0.85, 0.2], [0.2, 0.9]].map(([bx, by]) => ({ x: r.x0 + bx * W, y: r.y0 + by * H, r: 4 + rand() * 3 })));
  const cx = Math.round(r.x0 + W / 2), cy = Math.round(r.y0 + H / 2);
  const { wall, place, scrub } = builder(w);
  // A gatehouse: two short walls with a gap, and some broken pillars.
  for (let i = -5; i <= 5; i++) if (Math.abs(i) > 1) wall(cx + i, cy - 4);
  for (const [dx, dy] of [[-5, -3], [-5, -2], [5, -3], [5, -2], [-9, 5], [-9, 6], [-8, 6], [8, 4], [10, -7], [11, -7]]) wall(cx + dx, cy + dy);
  scrub(r.area, seed, 0.2, 0.66, (x, y) => Math.hypot(x - cx, y - cy) < 6);
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) place('gold-cluster', cx + 9 + dx, cy + 7 + dy);
  place('monolith', cx, cy - 1);
  place('elk', cx - 12, cy - 3);
  for (const [dx, dy] of [[0, 0], [1, 1]]) place('wolf', cx + 4 + dx, cy + 9 + dy, { flip: dx > 0 });
}

/**
 * A glacier in two lobes, wide and low, split from the north by a crevasse: the stumps of a bridge that once
 * crossed it, a watchtower on the east lobe, sparse scrub, and a golem at the crack's foot.
 */
function snowIsland(w: World, r: Island, seed: number) {
  const W = r.width, H = r.height;
  const rand = rng(seed);
  const at = (fx: number, fy: number) => ({ x: r.x0 + fx * W, y: r.y0 + fy * H });
  shapeCoast(w, r, seed, [
    { ...at(0.53, 0.0), r: 6 }, { ...at(0.16, 0.97), r: 5 + rand() * 2 }, { ...at(0.99, 0.42), r: 4 + rand() * 2 },
  ], {
    lobes: [{ ...at(0.32, 0.5), rx: W * 0.31, ry: H * 0.44 }, { ...at(0.72, 0.58), rx: W * 0.23, ry: H * 0.36 }],
    // Ice, smoothed by the wind: a gentler coast than the first island's.
    rough: 0.5, scale: 0.06,
  });
  const { ground, wall, line, place, camp, scrub } = builder(w);

  // The crevasse: a jagged crack from the north shore, wandering south-east and pinching shut.
  const top = r.y0, len = Math.round(H * 0.6), x0 = r.x0 + W * 0.24;
  const crack: number[] = [];
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const c = x0 + u * W * 0.1 + (fbm(i * 0.18, 1.7, seed + 5, 2) - 0.5) * 5 + (hash(i, 3, seed) - 0.5) * 0.9;
    const half = 1.1 * (1 - u) + 0.5, prev = crack[i - 1] ?? c;
    crack.push(c);
    // Each row reaches back to the last one's centre, so the crack never breaks into separate holes.
    for (let x = Math.floor(Math.min(c, prev) - half + 0.5); x <= Math.floor(Math.max(c, prev) + half - 0.5); x++) w.set(x, top + i, Tile.Void);
  }
  keepLargestIsland(w, r);
  // A bridge's stumps facing each other across the crack, a third of the way down.
  const by = top + Math.round(len * 0.4), bc = Math.round(crack[by - top]);
  let westRim = bc, eastRim = bc;
  while (!ground(westRim, by) && westRim > bc - 5) westRim--;
  while (!ground(eastRim, by) && eastRim < bc + 5) eastRim++;
  for (const x of [westRim, eastRim]) { wall(x, by - 1); wall(x, by + 1); }

  // A watchtower on the east lobe: a square of wall with a door to the south and a fallen corner.
  const tx = Math.round(r.x0 + W * 0.76), ty = Math.round(r.y0 + H * 0.52);
  line(tx - 3, ty - 3, tx + 3, ty - 3, [6]); line(tx - 3, ty - 3, tx - 3, ty + 3);
  line(tx + 3, ty - 2, tx + 3, ty + 3, [0]); line(tx - 3, ty + 3, tx + 3, ty + 3, [3, 4]);
  // A wall half-buried in drifts across the west lobe, showing through in stretches.
  line(r.x0 + Math.round(W * 0.08), r.y0 + Math.round(H * 0.7), r.x0 + Math.round(W * 0.42), r.y0 + Math.round(H * 0.82), [2, 3, 4, 8, 9, 12, 13, 14, 15, 19, 20, 22, 23, 24]);
  // Thin, low scrub: snow lies over most of it.
  scrub(r.area, seed, 0.24, 0.69, (x, y) => Math.abs(x - tx) <= 4 && Math.abs(y - ty) <= 4);

  place('golem-sprite', crack[len - 1] + 1, top + len + 1);
  camp('gem-cluster', tx - 1, ty - 1, [[0, 0], [1, 0], [0, 1], [1, 1]]);
  camp('wolf', r.x0 + W * 0.14, r.y0 + H * 0.45, [[0, 0], [1, 0], [1, 1]]);
  camp('gold-cluster', r.x0 + W * 0.55, r.y0 + H * 0.62, [[0, 0], [0, 1]]);
}

/**
 * A long crescent, tall and narrow, curled round a deep cove on its west side and thick with scrub: a broken
 * rampart along its spine, an elk penned in the south, and gold strewn on the cove's shore.
 */
function autumnIsland(w: World, r: Island, seed: number) {
  const W = r.width, H = r.height;
  const rand = rng(seed);
  const at = (fx: number, fy: number) => ({ x: r.x0 + fx * W, y: r.y0 + fy * H });
  shapeCoast(w, r, seed, [
    { ...at(0.02, 0.5), r: W * 0.5 }, { ...at(0.95, 0.24), r: 4 + rand() * 2 }, { ...at(0.7, 0.99), r: 5 + rand() * 2 },
  ], {
    lobes: [{ ...at(0.42, 0.2), rx: W * 0.34, ry: H * 0.19 }, { ...at(0.62, 0.5), rx: W * 0.33, ry: H * 0.26 }, { ...at(0.44, 0.8), rx: W * 0.42, ry: H * 0.2 }],
    // Crumbling earth: a more ragged coast than the others'.
    rough: 0.85, scale: 0.1,
  });
  const { wall, line, place, camp, scrub } = builder(w);

  // The rampart: wall along the crescent's spine, broken every few tiles.
  const spine = [at(0.52, 0.12), at(0.74, 0.36), at(0.76, 0.62), at(0.56, 0.86)];
  for (let k = 0; k + 1 < spine.length; k++) {
    const a = spine[k], b = spine[k + 1], n = Math.round(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)));
    line(Math.round(a.x), Math.round(a.y), Math.round(b.x), Math.round(b.y), Array.from({ length: n }, (_, i) => i).filter(i => hash(i, k, seed) < 0.3 || i % 7 === 3));
  }
  // A pen in the south, open to the east.
  const px = Math.round(r.x0 + W * 0.36), py = Math.round(r.y0 + H * 0.8);
  line(px - 3, py - 2, px + 2, py - 2); line(px - 3, py - 2, px - 3, py + 2); line(px - 3, py + 2, px + 2, py + 2, [4]);
  for (let i = 0; i < 6; i++) {
    const x = Math.round(r.x0 + W * (0.3 + rand() * 0.4)), y = Math.round(r.y0 + H * (0.1 + rand() * 0.8));
    wall(x, y);
  }
  // Dense scrub, kept off the pen.
  scrub(r.area, seed, 0.15, 0.57, (x, y) => Math.abs(x - px) <= 4 && Math.abs(y - py) <= 3);

  place('elk', px - 1, py);
  camp('gold-cluster', r.x0 + W * 0.46, r.y0 + H * 0.46, [[0, 0], [0, 1], [0, 2]]);
  camp('wolf', r.x0 + W * 0.4, r.y0 + H * 0.2, [[0, 0], [1, 1]]);
  camp('gem-cluster', r.x0 + W * 0.62, r.y0 + H * 0.06, [[0, 0], [1, 0]]);
}

function smoothLand(w: World, r: Rect, passes: number) {
  for (let p = 0; p < passes; p++) {
    const next = w.tiles.slice();
    for (let y = r.y0; y < r.y0 + r.height; y++) for (let x = r.x0; x < r.x0 + r.width; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && w.isLand(x + dx, y + dy)) n++;
      // Only open ground and void flip, so walls, scrub and anything standing there survive.
      const t = w.at(x, y);
      if (t === Tile.Void && n >= 5) next[y * w.width + x] = Tile.Ground;
      else if (t === Tile.Ground && n <= 3 && w.entityAt(x, y) < 0) next[y * w.width + x] = Tile.Void;
    }
    w.tiles.set(next);
  }
}

function keepLargestIsland(w: World, r: Rect) {
  const label = new Int32Array(w.width * w.height).fill(-1);
  const inside = (x: number, y: number) => x >= r.x0 && y >= r.y0 && x < r.x0 + r.width && y < r.y0 + r.height;
  let best = -1, bestSize = 0;
  for (let i = 0; i < label.length; i++) {
    if (label[i] >= 0 || w.tiles[i] === Tile.Void || !inside(i % w.width, (i / w.width) | 0)) continue;
    const stack = [i];
    label[i] = i;
    let size = 0;
    while (stack.length) {
      const j = stack.pop()!;
      size++;
      const x = j % w.width, y = (j / w.width) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, k = ny * w.width + nx;
        if (inside(nx, ny) && w.isLand(nx, ny) && label[k] < 0) { label[k] = i; stack.push(k); }
      }
    }
    if (size > bestSize) { bestSize = size; best = i; }
  }
  for (let i = 0; i < label.length; i++) if (label[i] !== best && inside(i % w.width, (i / w.width) | 0)) w.tiles[i] = Tile.Void;
}
