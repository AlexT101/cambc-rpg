import { clamp, fbm, hash, rng } from './noise';
import { BARREN, MEADOW, type Theme } from './themes';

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
}

/**
 * A rectangle of the world holding one island, painted in its own theme. Neighbours' rectangles overlap across the
 * land bridge between them, where `World.islandAt` decides which one owns each point.
 */
export interface Island { x0: number; y0: number; width: number; height: number; theme: Theme }

export class World {
  readonly tiles: Uint8Array;
  readonly entities: Entity[] = [];
  readonly islands: Island[] = [];
  readonly occupied: Int32Array;
  start = { x: 0, y: 0 };
  /** Columns (in tiles) over which the land bridge turns from the western island's theme to the eastern one's. */
  seam = { x0: 0, x1: 0 };

  constructor(readonly width: number, readonly height: number) {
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
   * The island whose theme paints a point (in tiles; fractional for art pixels). West of the seam it is the first,
   * east of it the second; across it the second takes over in ragged clumps, thickening eastward.
   */
  islandAt(x: number, y: number): Island {
    if (this.islands.length < 2) return this.islands[0];
    const t = clamp((x - this.seam.x0) / (this.seam.x1 - this.seam.x0), 0, 1);
    if (t <= 0 || t >= 1) return this.islands[t >= 1 ? 1 : 0];
    const clumps = fbm(x * 0.45, y * 0.45, 41, 3), speckle = hash(Math.floor(x * 25), Math.floor(y * 25), 43);
    return this.islands[clumps * 0.88 + speckle * 0.12 < 0.06 + t * 0.88 ? 1 : 0];
  }
  walkable(x: number, y: number) {
    const t = this.at(x, y);
    return (t === Tile.Ground || t === Tile.Bush) && this.entityAt(x, y) < 0;
  }

  add(e: Omit<Entity, 'id'>): Entity {
    const entity = { ...e, id: this.entities.length };
    this.entities.push(entity);
    this.occupied[entity.y * this.width + entity.x] = entity.id;
    return entity;
  }
}

/** Gap between the islands' rectangles, in tiles. */
const GAP = 5;

/**
 * The world: the first island (ruined walls, bush patches, camps, an altar and Tavi's cart) and, to its east, a
 * smaller one in the finals' barren theme, joined by a neck of land.
 */
export function generateWorld(seed = 7, themes: Theme[] = [MEADOW, BARREN]): World {
  const first: Island = { x0: 0, y0: 0, width: 72, height: 58, theme: themes[0] };
  const second: Island = { x0: first.width + GAP, y0: 9, width: 46, height: 40, theme: themes[1] ?? BARREN };
  const w = new World(second.x0 + second.width, first.height);
  w.islands.push(first, second);
  firstIsland(w, first, seed);
  secondIsland(w, second, seed + 1);
  const bridge = landBridge(w, { x: 56, y: 32.5 }, { x: 85, y: 29.5 }, seed + 2);
  // The theme turns over the bridge's open middle; each island's rectangle (its ground image) stretches over it.
  w.seam = { x0: bridge.x0 + 6, x1: bridge.x1 - 6 };
  first.width = Math.ceil(w.seam.x1) + 1;
  const east = Math.floor(w.seam.x0) - 1;
  second.width += second.x0 - east;
  second.x0 = east;
  return w;
}

/**
 * A neck of land from `a` to `b`, drawn after both coasts: wide where it leaves each shore, pinched in the middle,
 * wandering a little, with scrub where it meets the land. Returns its span in columns.
 */
function landBridge(w: World, a: { x: number; y: number }, b: { x: number; y: number }, seed: number) {
  const x0 = Math.floor(a.x), x1 = Math.ceil(b.x);
  let top = Infinity, bottom = -Infinity;
  for (let x = x0; x <= x1; x++) {
    const u = (x - a.x) / (b.x - a.x);
    const mid = a.y + (b.y - a.y) * (u * u * (3 - 2 * u)) + Math.sin(u * Math.PI * 2) * 1.1;
    const half = 2.1 + 2.6 * Math.pow(Math.abs(2 * u - 1), 2.5);
    // Each shore wanders on its own, so the neck isn't a ribbon.
    const north = mid - half - (fbm(x * 0.22, 3.1, seed, 3) - 0.5) * 2.6, south = mid + half + (fbm(x * 0.22, 7.7, seed, 3) - 0.5) * 2.6;
    top = Math.min(top, Math.floor(north)); bottom = Math.max(bottom, Math.ceil(south));
    for (let y = Math.floor(north); y <= Math.ceil(south); y++) {
      if (y + 0.5 < north || y + 0.5 > south || w.isLand(x, y)) continue;
      w.set(x, y, fbm(x * 0.25, y * 0.25, seed + 99, 3) > 0.62 && Math.abs(2 * u - 1) > 0.5 ? Tile.Bush : Tile.Ground);
    }
  }
  // Rounds the corners where the neck meets each shore.
  smoothLand(w, { x0: x0 - 2, y0: top - 2, width: x1 - x0 + 5, height: bottom - top + 5 }, 2);
  return { x0, x1 };
}

/** A coastline in the island's rectangle: an ellipse pushed around by noise, with bays bitten out. */
function shapeCoast(w: World, r: Island, seed: number, bays: { x: number; y: number; r: number }[]) {
  const cx = r.x0 + r.width / 2, cy = r.y0 + r.height / 2;
  for (let y = r.y0; y < r.y0 + r.height; y++) for (let x = r.x0; x < r.x0 + r.width; x++) {
    const dx = (x + 0.5 - cx) / (r.width * 0.45), dy = (y + 0.5 - cy) / (r.height * 0.45);
    let d = Math.sqrt(dx * dx + dy * dy) + (fbm(x * 0.07, y * 0.07, seed, 4) - 0.5) * 0.7;
    for (const b of bays) d += Math.max(0, 1 - Math.hypot(x - b.x, y - b.y) / b.r) * 0.6;
    if (d < 0.86) w.set(x, y, Tile.Ground);
  }
  smoothLand(w, r, 3);
  keepLargestIsland(w, r);
}

function firstIsland(w: World, r: Island, seed: number) {
  const W = r.width, H = r.height;
  const rand = rng(seed);
  const cx = W / 2, cy = H / 2;
  shapeCoast(w, r, seed, [[0.92, 0.35], [0.1, 0.62], [0.55, 0.06]].map(([bx, by]) => ({ x: bx * W, y: by * H, r: 5 + rand() * 4 })));

  const ground = (x: number, y: number) => w.at(x, y) === Tile.Ground;
  const wall = (x: number, y: number) => { if (ground(x, y)) w.set(x, y, Tile.Wall); };
  const line = (x0: number, y0: number, x1: number, y1: number, gaps: number[] = []) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) if (!gaps.includes(i)) wall(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n));
  };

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

  // Bush patches: thresholded noise away from the walls and the altar.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!ground(x, y) || Math.hypot(x - ax, y - ay) < 8) continue;
    if (fbm(x * 0.16, y * 0.16, seed + 99, 3) > 0.63) w.set(x, y, Tile.Bush);
  }

  const free = (x: number, y: number) => ground(x, y) && w.entityAt(x, y) < 0;
  /** The free ground tile nearest (x, y). */
  const near = (x: number, y: number): [number, number] => {
    for (let r = 0; r < 20; r++)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (free(x + dx, y + dy)) return [x + dx, y + dy];
      }
    throw new Error('no free tile');
  };
  const place = (sprite: string, x: number, y: number, extra: Partial<Entity> = {}) => {
    const [px, py] = near(Math.round(x), Math.round(y));
    return w.add({ sprite, x: px, y: py, ...extra });
  };

  place('altar', ax, ay, {
    label: 'Altar',
    lines: ['Gems only count once you tribute them here.', 'Carry them a little longer and Prism grows stronger. Get caught carrying them, and they are gone.'],
  });
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) place('gem-cluster', ax + 14 + dx, ay - 4 + dy);
  for (const [dx, dy] of [[0, 0], [1, 0]]) place('gold-cluster', ax - 15 + dx, ay + 5 + dy);
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) place('wolf', ax + 9 + dx, ay + 14 + dy, { flip: dx > 0 });
  place('elk', ax - 17, ay - 8);
  place('golem-sprite', ax + 16, ay - 11);
  const start = near(ax - 2, Math.round(cy + H * 0.3));
  place('tavi', start[0] + 3, start[1] - 1, {
    label: 'Tavi',
    lines: ['Welcome to the first island, champion.', 'Walk with WASD or the arrow keys. The fog lifts wherever you can see.'],
  });
  w.start = { x: start[0], y: start[1] };
}

/** A dry, flatter island: a ruined gatehouse, scrub and a few camps. */
function secondIsland(w: World, r: Island, seed: number) {
  const W = r.width, H = r.height;
  const rand = rng(seed);
  shapeCoast(w, r, seed, [[0.85, 0.2], [0.2, 0.9]].map(([bx, by]) => ({ x: r.x0 + bx * W, y: r.y0 + by * H, r: 4 + rand() * 3 })));
  const cx = Math.round(r.x0 + W / 2), cy = Math.round(r.y0 + H / 2);
  const ground = (x: number, y: number) => w.at(x, y) === Tile.Ground;
  const wall = (x: number, y: number) => { if (ground(x, y)) w.set(x, y, Tile.Wall); };
  // A gatehouse: two short walls with a gap, and some broken pillars.
  for (let i = -5; i <= 5; i++) if (Math.abs(i) > 1) wall(cx + i, cy - 4);
  for (const [dx, dy] of [[-5, -3], [-5, -2], [5, -3], [5, -2], [-9, 5], [-9, 6], [-8, 6], [8, 4], [10, -7], [11, -7]]) wall(cx + dx, cy + dy);
  for (let y = r.y0; y < r.y0 + H; y++) for (let x = r.x0; x < r.x0 + W; x++) {
    if (!ground(x, y) || Math.hypot(x - cx, y - cy) < 6) continue;
    if (fbm(x * 0.2, y * 0.2, seed + 99, 3) > 0.66) w.set(x, y, Tile.Bush);
  }
  const free = (x: number, y: number) => ground(x, y) && w.entityAt(x, y) < 0;
  const place = (sprite: string, x: number, y: number, extra: Partial<Entity> = {}) => {
    for (let d = 0; d < 12; d++)
      for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === d && free(x + dx, y + dy)) return w.add({ sprite, x: x + dx, y: y + dy, ...extra });
  };
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) place('gold-cluster', cx + 9 + dx, cy + 7 + dy);
  place('monolith', cx, cy - 1);
  place('elk', cx - 12, cy - 3);
  for (const [dx, dy] of [[0, 0], [1, 1]]) place('wolf', cx + 4 + dx, cy + 9 + dy, { flip: dx > 0 });
}

type Rect = Pick<Island, 'x0' | 'y0' | 'width' | 'height'>;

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

function keepLargestIsland(w: World, r: Island) {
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
