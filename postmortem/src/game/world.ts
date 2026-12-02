import { fbm, hash, rng } from './noise';
import { pondShape, pondTiles, type PondShape } from './pondshape';
import { VAT_PLAQUE } from './rooms/brainvat-plaque';
import { AUTUMN, BARREN, MEADOW, SLATE, SNOW, type Theme } from './themes';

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
  /** A bobbing arrow over it (`marker.ts`) until the player first presses E on it. */
  marker?: boolean;
  /** E on it shows the credits rather than dialogue. */
  credits?: boolean;
  /** A stray cat's coat (`strays-art.ts`' `COATS`). */
  coat?: string;
  /** The ward's (`ward.ts`): the tile its first E sends it flying to. */
  ward?: Point;
  /** A pond's (`rooms/pond.ts`): its shape, and a byte a tile over its footprint for its water tiles, which alone it stands on. */
  pond?: { shape: PondShape; water: Uint8Array };
}

/** A ward's sight, as the game's: a 13x13 square round its tile. */
export const WARD_SIGHT = 6;

/** A tile in a level: `outdoor` or a room's name. */
export interface Portal { level: string; x: number; y: number; facing?: number }

/**
 * Tiles that take the player elsewhere on stepping onto them; with no `to`, back out through the door they came in by.
 * With `reach`, the level changes as the step starts, and the step goes only that fraction of the way in: for an
 * opening too low to stand in.
 */
export interface Exit extends Rect { to?: Portal; reach?: number }

export interface Rect { x0: number; y0: number; width: number; height: number }

export interface Point { x: number; y: number }

/**
 * A rectangle of the world holding one island, painted in its own theme. Neighbours' rectangles overlap across the
 * land bridges between them, where `World.islandAt` decides which one owns each point.
 */
export interface Island extends Rect {
  /** Its part in the world: `heartland`, `east`, `north`, `west` or `shoals`. */
  name: string;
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
  /** Write tiles through `set`, or bump `version` after writing them directly. */
  readonly tiles: Uint8Array;
  /** Bumped whenever a tile changes, so what was cast over the tiles (a room's sight) can tell it still holds. */
  version = 0;
  readonly entities: Entity[] = [];
  readonly islands: Island[] = [];
  readonly seams: Seam[] = [];
  readonly exits: Exit[] = [];
  readonly occupied: Int32Array;
  start = { x: 0, y: 0 };
  /** The spawn's tiles, round the start: drawn as the game's spawn decals. */
  spawn: Rect = { x0: 0, y0: 0, width: 0, height: 0 };
  /** Where things wait, by name: `fish`, the tile Fish's crew holds. */
  readonly landmarks: Record<string, Point> = {};

  /**
   * @param origin The heartland's corner. Noise is sampled relative to it, so land added north or west of it
   * doesn't reshape or repaint anything that was already there.
   */
  constructor(readonly width: number, readonly height: number, readonly origin = { x: 0, y: 0 }) {
    this.tiles = new Uint8Array(width * height);
    this.occupied = new Int32Array(width * height).fill(-1);
  }

  inBounds(x: number, y: number) { return x >= 0 && y >= 0 && x < this.width && y < this.height; }
  at(x: number, y: number): Tile { return this.inBounds(x, y) ? (this.tiles[y * this.width + x] as Tile) : Tile.Void; }
  set(x: number, y: number, t: Tile) {
    if (!this.inBounds(x, y)) return;
    const i = y * this.width + x;
    if (this.tiles[i] !== t) { this.tiles[i] = t; this.version++; }
  }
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

  /** A camp that died frees its tile until it returns. An entity released (and its id perhaps taken) holds none. */
  vacate(e: Entity) { if (this.held(e)) this.occupied[e.y * this.width + e.x] = -1; }
  occupy(e: Entity) { if (this.held(e)) this.occupied[e.y * this.width + e.x] = e.id; }
  private held(e: Entity) { return this.entities[e.id] === e && !this.spare.has(e.id); }

  /** Ids of entities gone for good, for `add` to give out again, so a world refought in doesn't grow without end. */
  private spare = new Set<number>();
  /** An entity gone for good (a boss's body faded out): its tiles are freed and its id is the next added's. */
  release(e: Entity) {
    if (!this.held(e)) return;
    for (let i = 0; i < this.occupied.length; i++) if (this.occupied[i] === e.id) this.occupied[i] = -1;
    this.spare.add(e.id);
  }

  add(e: Omit<Entity, 'id'>): Entity {
    const id = this.spare.values().next().value ?? this.entities.length, entity = { ...e, id };
    this.spare.delete(id);
    this.entities[id] = entity;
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

/** A seam starts this far into a bridge from each end, and reaches this far past its sides. */
const SEAM_INSET = 6;
/** Bridges start and end this far inland of each coast, so their flared ends merge into the shore. */
const INLAND = 8;

/**
 * A neck's shape, in tiles: its half-width at the pinch, the extra half-width it flares to at each end, how far each
 * shore wanders, and how far its line sways.
 */
interface Neck { half: number; flare: number; wander: number; sway: number }
const BROAD: Neck = { half: 2.1, flare: 2.6, wander: 2.6, sway: 1.1 };
/** A spit between islets: walkable all the way, two tiles at its narrowest. */
const THIN: Neck = { half: 1.4, flare: 1.8, wander: 1.2, sway: 0.7 };

/**
 * The world, round the heartland: a meadow with the altar's broken ring to the west and, to the east, a chasm
 * ringing an inner isle where the coliseum stands. The start is an islet off its south coast. North is a glacier in
 * snow, west a crescent in autumn curled round a cove and the isle in it, east a mesa in the finals' barren theme,
 * and south-east a chain of slate islets that joins the mesa back to the heartland. Each joins its neighbours by
 * necks of land.
 */
export function generateWorld(seed = 7, themes: Theme[] = [MEADOW, BARREN, SNOW, AUTUMN, SLATE]): World {
  // Laid out from the heartland's corner, then shifted so every tile is in the world.
  const heart = island('heartland', 0, 0, 90, 84, themes[0]);
  const east = island('east', 96, 2, 50, 46, themes[1] ?? BARREN);
  const north = island('north', 2, -38, 92, 32, themes[2] ?? SNOW);
  const west = island('west', -54, -10, 48, 78, themes[3] ?? AUTUMN);
  const shoals = island('shoals', 96, 54, 60, 30, themes[4] ?? SLATE);
  const all = [heart, east, north, west, shoals];
  const left = Math.min(...all.map(i => i.x0)), top = Math.min(...all.map(i => i.y0));
  const right = Math.max(...all.map(i => i.x0 + i.width)), bottom = Math.max(...all.map(i => i.y0 + i.height));
  for (const i of all) { i.x0 -= left; i.y0 -= top; i.area = { x0: i.x0, y0: i.y0, width: i.width, height: i.height }; }
  const w = new World(right - left, bottom - top, { x: -left, y: -top });
  w.islands.push(...all);
  heartland(w, heart, seed);
  mesa(w, east, seed + 1);
  glacier(w, north, seed + 3);
  crescent(w, west, seed + 4);
  const { A, B } = chain(w, shoals, seed + 7);

  const O = w.origin;
  // Rows and columns (from the heartland's corner) where the necks between the islands cross.
  const ey = O.y + 25, ec = shore(w, heart.x0 + heart.width - 1, ey, -1, 0), ew = shore(w, east.x0, ey + 1, 1, 0);
  // Shallow on the heartland's side, which the chasm comes close to.
  const eastBridge = landBridge(w, { x: ec - 4, y: ey - 0.5 }, { x: ew + INLAND, y: ey + 1.5 }, seed + 2);
  const nx = O.x + 30, south = shore(w, nx + 1, heart.y0, 0, 1), up = shore(w, nx, north.y0 + north.height - 1, 0, -1);
  const northBridge = landBridge(w, { x: nx - 0.5, y: up - INLAND }, { x: nx + 1.5, y: south + INLAND }, seed + 5, 'y');
  const wy = O.y + 31, coast = shore(w, heart.x0, wy, 1, 0), far = shore(w, west.x0 + west.width - 1, wy - 1, -1, 0);
  const westBridge = landBridge(w, { x: far - INLAND, y: wy - 1.5 }, { x: coast + INLAND, y: wy + 0.5 }, seed + 6);
  // Off the heartland's south-east point to the first islet, and down from the mesa to the second.
  const sy = O.y + 53, point = shore(w, heart.x0 + heart.width - 1, sy, -1, 0);
  const spit = landBridge(w, { x: point - 4, y: sy }, A, seed + 8, 'x', THIN);
  const mx = B.x - 1, mesaFoot = shore(w, mx, east.y0 + east.height - 1, 0, -1);
  const ramp = landBridge(w, { x: mx, y: mesaFoot - 4 }, B, seed + 9, 'y', THIN);
  for (const [a, b, bridge] of [[heart, east, eastBridge], [north, heart, northBridge], [west, heart, westBridge], [heart, shoals, spit], [east, shoals, ramp]] as const) {
    const seam: Seam = {
      a: all.indexOf(a), b: all.indexOf(b), axis: bridge.axis, from: bridge.from + SEAM_INSET, to: bridge.to - SEAM_INSET,
      lo: bridge.lo - SEAM_INSET, hi: bridge.hi + SEAM_INSET,
    };
    w.seams.push(seam);
    // The theme turns over the bridge's open middle; each island's rectangle (its ground image) stretches over it.
    for (const i of [a, b]) cover(i, seam);
  }
  // The brain in a vat, out of the way in the open meadow north of the causeway's head, found only once the chasm is
  // crossed. Placed last, so nothing laid out before it moves.
  building(w, 'brainvat', heart.area.x0 + 62, heart.area.y0 + 7, 2, 2, { label: VAT_PLAQUE.label, lines: VAT_PLAQUE.lines });
  // Stray cats asleep round the cave mouth, where BattleCats bank their gems, each a tile or two clear of where the
  // cave's door prompts. Placed last, so nothing laid out before them moves.
  const cave = w.entities.find(e => e.sprite === 'cave')!, { place } = builder(w);
  for (const [coat, dx, dy, flip] of STRAYS) place('stray', cave.x + dx, cave.y + dy, { label: 'Pet Cat', coat, flip });
  // A ward in the middle of the neck, four rows past Tavi, so the way to the heartland passes it, well clear of the
  // spawn. It flies to the meadow south-east of the museum, where its sight's north-west corner just takes the museum in, with the row behind it that its roof rises
  // over. Placed last, so nothing laid out before it moves.
  const museum = w.entities.find(e => e.sprite === 'museum')!;
  place('ward', w.start.x, w.start.y - 14, {
    label: 'Ward', marker: true, ward: { x: museum.x + WARD_SIGHT, y: museum.y - 1 + WARD_SIGHT },
    lines: [
      'Wards see a 13x13 square around them, and they never expire.',
      "This one has found the museum. It'll keep watch over it from here.",
    ],
  });
  // An islet off the heartland's south coast, east of the start's neck, a tile of void from the shore all round: no
  // walk reaches it, only a dash. Heart of Ruin waits on it. Laid last, so nothing laid out before it moves.
  const R = { x: heart.area.x0 + 50, y: heart.area.y0 + 58 };
  dashIslet(w, { ...R, rx: 4, ry: 3.8 }, seed + 30);
  place('heart-of-ruin-sprite', R.x, R.y, {
    label: 'Heart of Ruin', flip: true,
    lines: [
      'Good thing you have a champion that can dash!',
      'Back in the day our bot only built paths out of walkable tiles. Dashes were just a shortcut along the way.',
      'So a little island like this one? Totally unreachable, as far as it knew. Nobody ever came to visit.',
      'Eventually we refactored the pathfinding to consider dash-only paths too. Now it hops gaps like this, no problem.',
    ],
  });
  // More camps strewn over every island, so there is more to farm on the way between places. Placed last, so
  // nothing laid out before them moves.
  const isles: Record<string, Island> = { heart, east, north, west, shoals };
  const { camp } = builder(w);
  for (const [name, sprite, x, y, offsets] of STREWN) camp(sprite, isles[name].area.x0 + x, isles[name].area.y0 + y, offsets);
  // A koi pond on the crescent's open ground north of where the spit from Fish's isle lands, between the cove's cliff
  // and the rampart's bend. Placed last, so nothing laid out before it moves.
  placePond(w, pondShape(w, west.area.x0 + 29, west.area.y0 + 30, seed + 40, 1.1, 0.9));
  // The Core, an easter egg on the glacier's east lobe east of the watchtower: the land farthest from the spawn on
  // foot. Placed last, so nothing laid out before it moves.
  building(w, 'core', north.area.x0 + 61, north.area.y0 + 15, 3, 3, { label: 'The Core', lines: ['Wrong Cambridge Battlecode...'] });
  // The arcade, at the crossroads in the middle of the heartland, between the altar's ring and the chasm's west rim,
  // its door on the path that forks there. Placed last, so nothing laid out before it moves.
  building(w, 'arcade', heart.area.x0 + 45, heart.area.y0 + 25, 4, 3, { label: 'Arcade', door: 'arcade' });
  return w;
}

/** A pond: an entity over its shape's footprint that stands on its water tiles only, leaving the rest as they were. */
function placePond(w: World, shape: PondShape) {
  const { water } = pondTiles(w, shape), before: number[] = [];
  for (let y = 0; y < shape.h; y++) for (let x = 0; x < shape.w; x++) before.push(w.entityAt(shape.x0 + x, shape.y0 + y));
  const e = w.add({ sprite: 'pond', x: shape.x0, y: shape.y0, w: shape.w, h: shape.h, pond: { shape, water } });
  for (let y = 0; y < shape.h; y++) for (let x = 0; x < shape.w; x++) {
    const i = y * shape.w + x;
    w.occupied[(shape.y0 + y) * w.width + shape.x0 + x] = water[i] ? e.id : before[i];
  }
}

/**
 * The camps added over the first ones: island, sprite, tile from the island's corner, and the group's offsets. Each
 * clear of the other camps, so it stays a group of its own, and of every door and prompt.
 */
const STREWN: [string, string, number, number, number[][]][] = [
  // The heartland: gems in the open meadow north of the war room, wolves on the west shore, an elk south-west of the
  // chasm, gold by the path up from the start.
  ['heart', 'gem-cluster', 46, 20, [[0, 0], [1, 0]]],
  ['heart', 'wolf', 10, 28, [[0, 0], [1, 0]]],
  ['heart', 'elk', 50, 37, [[0, 0]]],
  ['heart', 'gold-cluster', 43, 55, [[0, 0], [0, 1]]],
  // The crescent: wolves on its middle, gems on the cove's shore, a golem in the south.
  ['west', 'wolf', 30, 28, [[0, 0], [1, 0]]],
  ['west', 'gem-cluster', 40, 38, [[0, 0], [1, 0], [0, 1]]],
  ['west', 'golem-sprite', 24, 54, [[0, 0]]],
  // The glacier: an elk on the west lobe, wolves by the crevasse's foot, gold south of the watchtower.
  ['north', 'elk', 32, 12, [[0, 0]]],
  ['north', 'wolf', 17, 21, [[0, 0], [1, 0]]],
  ['north', 'gold-cluster', 60, 24, [[0, 0], [1, 0]]],
  // The mesa: a golem at the court's east gate, wolves south-east of it, gems among the sinkholes.
  ['east', 'golem-sprite', 42, 25, [[0, 0]]],
  ['east', 'wolf', 40, 32, [[0, 0], [1, 0]]],
  ['east', 'gem-cluster', 22, 39, [[0, 0], [1, 0]]],
  // The shoals: gems on the first islet, where the heartland's spit lands.
  ['shoals', 'gem-cluster', 8, 10, [[0, 0], [1, 0]]],
];

/** The strays by the cave mouth: coat, tile from the cave's corner, and whether its head is east. */
const STRAYS: [string, number, number, boolean][] = [['ginger', -4, 1, false], ['grey', 5, 4, true], ['black', -3, -2, false]];

function island(name: string, x0: number, y0: number, width: number, height: number, theme: Theme): Island {
  return { name, x0, y0, width, height, theme, area: { x0, y0, width, height } };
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
 * A neck of land from `a` to `b` along `axis` (`a` on the low side), drawn after both coasts: wide where it leaves
 * each shore, pinched in the middle, wandering a little, with scrub where it meets the land. It fills only void.
 * Returns its span along and across it.
 */
function landBridge(w: World, a: Point, b: Point, seed: number, axis: 'x' | 'y' = 'x', neck: Neck = BROAD) {
  const [along, across] = axis === 'x' ? ['x', 'y'] as const : ['y', 'x'] as const;
  const s0 = Math.floor(a[along]), s1 = Math.ceil(b[along]), o = w.origin[along];
  const at = (s: number, c: number) => (axis === 'x' ? [s, c] : [c, s]) as [number, number];
  let lo = Infinity, hi = -Infinity, first = Infinity, last = -Infinity;
  const line: number[] = [];
  for (let s = s0; s <= s1; s++) {
    const u = (s - a[along]) / (b[along] - a[along]);
    const mid = a[across] + (b[across] - a[across]) * (u * u * (3 - 2 * u)) + Math.sin(u * Math.PI * 2) * neck.sway;
    line.push(mid);
    const half = neck.half + neck.flare * Math.pow(Math.abs(2 * u - 1), 2.5);
    // Each shore wanders on its own, so the neck isn't a ribbon.
    const near = mid - half - (fbm((s - o) * 0.22, 3.1, seed, 3) - 0.5) * neck.wander, far = mid + half + (fbm((s - o) * 0.22, 7.7, seed, 3) - 0.5) * neck.wander;
    lo = Math.min(lo, Math.floor(near)); hi = Math.max(hi, Math.ceil(far));
    for (let c = Math.floor(near); c <= Math.ceil(far); c++) {
      const [x, y] = at(s, c);
      if (c + 0.5 < near || c + 0.5 > far || w.isLand(x, y)) continue;
      const scrub = fbm((x - w.origin.x) * 0.25, (y - w.origin.y) * 0.25, seed + 99, 3) > 0.62 && Math.abs(2 * u - 1) > 0.5;
      w.set(x, y, scrub ? Tile.Bush : Tile.Ground);
      first = Math.min(first, s); last = Math.max(last, s);
    }
  }
  // Rounds the corners where the neck meets each shore, leaving the land it runs over alone.
  const box = { x0: first - 2, y0: lo - 2, width: last - first + 5, height: hi - lo + 5 };
  smoothLand(w, axis === 'x' ? box : { x0: box.y0, y0: box.x0, width: box.height, height: box.width }, 2);
  // Smoothing can thin a narrow neck: its two middle tiles stay land, so it never breaks.
  line.forEach((mid, k) => {
    for (const c of [Math.floor(mid), Math.floor(mid + 0.5) === Math.floor(mid) ? Math.floor(mid) - 1 : Math.floor(mid) + 1]) {
      const [x, y] = at(s0 + k, c);
      if (!w.isLand(x, y)) w.set(x, y, Tile.Ground);
    }
  });
  return { axis, from: s0, to: s1, lo, hi };
}

/** An elliptical lobe of land: centre and radii, in tiles. */
interface Lobe { x: number; y: number; rx: number; ry: number }

/**
 * A coastline in a rectangle: its lobes (by default one ellipse filling it) pushed around by noise of `rough`
 * amplitude at `scale`, with bays bitten out. It keeps only its largest piece of land within the rectangle.
 */
function shapeCoast(w: World, r: Rect, seed: number, bays: { x: number; y: number; r: number }[], shape: { lobes?: Lobe[]; rough?: number; scale?: number } = {}) {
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

/** An islet: one ragged ellipse of new land, kept in one piece, leaving any land already near it alone. */
function islet(w: World, l: Lobe, seed: number, rough = 0.5, scale = 0.12) {
  const box = { x0: Math.floor(l.x - l.rx) - 1, y0: Math.floor(l.y - l.ry) - 1, width: Math.ceil(2 * l.rx) + 3, height: Math.ceil(2 * l.ry) + 3 };
  const before = w.tiles.slice();
  for (let y = box.y0; y < box.y0 + box.height; y++) for (let x = box.x0; x < box.x0 + box.width; x++) {
    const dx = (x + 0.5 - l.x) / l.rx, dy = (y + 0.5 - l.y) / l.ry;
    if (Math.hypot(dx, dy) + (fbm((x - w.origin.x) * scale, (y - w.origin.y) * scale, seed, 3) - 0.5) * rough < 0.86 && !w.isLand(x, y)) w.set(x, y, Tile.Ground);
  }
  smoothLand(w, box, 2);
  keepLargestIsland(w, box, i => before[i] === Tile.Void);
}

/**
 * An islet reached only by a dash: as `islet`, then cut back wherever it comes within a king step of land that was
 * there before, so a tile of void parts it from every shore and no walk (diagonals included) crosses.
 */
function dashIslet(w: World, l: Lobe, seed: number) {
  const before = w.tiles.slice();
  islet(w, l, seed, 0.35, 0.2);
  const old = (x: number, y: number) => w.inBounds(x, y) && before[y * w.width + x] !== Tile.Void;
  const box = { x0: Math.floor(l.x - l.rx) - 3, y0: Math.floor(l.y - l.ry) - 3, width: Math.ceil(2 * l.rx) + 7, height: Math.ceil(2 * l.ry) + 7 };
  for (let y = box.y0; y < box.y0 + box.height; y++) for (let x = box.x0; x < box.x0 + box.width; x++) {
    if (old(x, y) || !w.isLand(x, y)) continue;
    let near = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (old(x + dx, y + dy)) near = true;
    if (near) w.set(x, y, Tile.Void);
  }
  keepLargestIsland(w, box, i => before[i] === Tile.Void);
}

/** Helpers for laying out an island's walls and camps. */
function builder(w: World) {
  const ground = (x: number, y: number) => w.at(x, y) === Tile.Ground;
  const wall = (x: number, y: number) => { if (ground(x, y) && w.entityAt(x, y) < 0) w.set(x, y, Tile.Wall); };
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
  /**
   * A camp group: one sprite on each offset from the free spot nearest (x, y) that has room for all of them, so
   * they stay one group, facing alternately.
   */
  const camp = (sprite: string, x: number, y: number, offsets: number[][]) => {
    const cx = Math.round(x), cy = Math.round(y);
    for (let r = 0; r < 20; r++)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !offsets.every(([ox, oy]) => free(cx + dx + ox, cy + dy + oy))) continue;
        offsets.forEach(([ox, oy], i) => w.add({ sprite, x: cx + dx + ox, y: cy + dy + oy, flip: i % 2 === 1 }));
        return;
      }
    throw new Error(`no room for ${sprite}s`);
  };
  /** Bush patches: noise at `scale` above `threshold` on open ground, except where `clear` says. */
  const scrub = (r: Rect, seed: number, scale: number, threshold: number, clear: (x: number, y: number) => boolean) => {
    for (let y = r.y0; y < r.y0 + r.height; y++) for (let x = r.x0; x < r.x0 + r.width; x++) {
      if (!ground(x, y) || clear(x, y) || w.entityAt(x, y) >= 0) continue;
      if (fbm((x - w.origin.x) * scale, (y - w.origin.y) * scale, seed + 99, 3) > threshold) w.set(x, y, Tile.Bush);
    }
  };
  /** A ring of wall round (cx, cy), radius `r` (tiles, Euclidean), open where `gap` says. */
  const ring = (cx: number, cy: number, r: number, gap: (dx: number, dy: number) => boolean) => {
    const n = Math.ceil(r) + 1;
    for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++)
      if (Math.round(Math.hypot(dx, dy)) === r && !gap(dx, dy)) wall(cx + dx, cy + dy);
  };
  return { ground, wall, line, near, place, camp, scrub, ring };
}

/**
 * The heartland: the altar inside its broken ring, ruins and bush patches to the west; a grove in the north-west
 * hiding a clearing; and in the east a chasm round an inner isle, the coliseum at its middle in a colonnade,
 * crossed by one causeway from the north (a golem keeps its head) and the stumps of a fallen bridge on the south.
 * The start is an islet off the south coast, on a short neck: a spawn's three by three tiles, and Tavi.
 */
function heartland(w: World, r: Island, seed: number) {
  const rand = rng(seed);
  const at = (x: number, y: number) => ({ x: r.x0 + x, y: r.y0 + y });
  const main: Rect = { x0: r.x0, y0: r.y0, width: 90, height: 64 };
  shapeCoast(w, main, seed, [{ ...at(41, 0), r: 7 }, { ...at(0, 52), r: 7 }, { ...at(56, 63), r: 9 }, { ...at(4, 3), r: 7 }], {
    lobes: [
      { ...at(40, 34), rx: 33, ry: 25 },
      // Round the chasm.
      { ...at(64, 27), rx: 28, ry: 26 },
      // The grove's.
      { ...at(18, 18), rx: 16, ry: 13 },
      // Where the start's neck lands, and the point the shoals' spit leaves from.
      { ...at(34, 52), rx: 15, ry: 10 },
      { ...at(73, 47), rx: 15, ry: 10 },
    ],
  });
  const { ground, wall, line, place, camp, scrub } = builder(w);
  const noise = (x: number, y: number, s: number) => fbm((x - w.origin.x) * 0.16, (y - w.origin.y) * 0.16, seed + s, 3) - 0.5;

  // The chasm: a ring of void, thinner to the south, round the inner isle; the causeway crosses from the north.
  const C = at(64, 28), cx = C.x + 0.5, cy = C.y + 0.5;
  const rim = { rx: 14.5, ry: 11, dy: -1 }, isle = { rx: 8, ry: 6.2 };
  const inChasm = (x: number, y: number, grow = 0) => Math.hypot((x + 0.5 - cx) / (rim.rx + grow), (y + 0.5 - cy - rim.dy) / (rim.ry + grow)) < 1;
  for (let y = C.y - 16; y <= C.y + 16; y++) for (let x = C.x - 20; x <= C.x + 20; x++) {
    const px = x + 0.5 - cx, py = y + 0.5 - cy;
    const outer = Math.hypot(px / rim.rx, (py - rim.dy) / rim.ry) + noise(x, y, 11) * 0.36;
    const inner = Math.hypot(px / isle.rx, py / isle.ry) + noise(x, y, 12) * 0.25;
    const causeway = py < 0 && Math.abs(px - Math.sin(py * 0.45) * 0.8) < 1.5;
    if (outer < 1 && inner > 1 && !causeway) w.set(x, y, Tile.Void);
  }
  smoothLand(w, { x0: C.x - 21, y0: C.y - 17, width: 43, height: 35 }, 1);
  // The fallen bridge: its abutments on the isle's south edge and on the rim facing it, each on the last row
  // with ground under both.
  const both = (y: number) => ground(C.x - 1, y) && ground(C.x + 1, y);
  let edge = C.y + 2;
  while (w.isLand(C.x, edge + 1)) edge++;
  let facing = edge + 1;
  while (!w.isLand(C.x, facing) && facing < C.y + 16) facing++;
  while (!both(edge) && edge > C.y + 2) edge--;
  while (!both(facing) && facing < C.y + 16) facing++;
  for (const y of [edge, facing]) { wall(C.x - 1, y); wall(C.x + 1, y); }

  building(w, 'coliseum', C.x - 1, C.y - 1, 3, 3, { label: 'Coliseum', door: 'coliseum' });
  // A colonnade round it, open to the causeway and to the door.
  for (let k = 0; k < 14; k++) {
    const a = ((2 * k + 1) / 14) * Math.PI;
    if (Math.abs(Math.sin(a)) < 0.9) wall(Math.floor(cx + Math.cos(a) * 5.4), Math.floor(cy + Math.sin(a) * 4.3));
  }

  // A broken ring of walls around the altar.
  const A = at(25, 31), ax = A.x, ay = A.y;
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const gap = Math.abs(Math.sin(a * 2 + 0.4)) > 0.82 || (a > 1.2 && a < 1.9);
    if (!gap) wall(Math.round(ax + Math.cos(a) * 6.5), Math.round(ay + Math.sin(a) * 5.5));
  }
  // Ruins scattered around it.
  line(ax - 19, ay - 4, ax - 12, ay - 4, [3]); line(ax - 19, ay - 4, ax - 19, ay + 3);
  line(ax + 9, ay - 15, ax + 17, ay - 15); line(ax + 17, ay - 15, ax + 17, ay - 9, [3]);
  line(ax - 14, ay + 11, ax - 7, ay + 11); line(ax - 7, ay + 11, ax - 7, ay + 16);
  line(ax + 9, ay + 10, ax + 16, ay + 10, [2, 3]); line(ax + 16, ay + 10, ax + 16, ay + 5);
  line(ax + 1, ay - 19, ax + 6, ay - 19);
  for (let i = 0; i < 14; i++) {
    const x = Math.round(r.x0 + 6 + rand() * 80), y = Math.round(r.y0 + 6 + rand() * 52);
    if (Math.hypot(x - ax, y - ay) > 9 && !inChasm(x, y, 3)) { wall(x, y); if (rand() < 0.6) wall(x + 1, y); }
  }

  // The grove: dense bush thinning outward, round a clearing.
  const G = at(16, 15);
  for (let y = G.y - 11; y <= G.y + 11; y++) for (let x = G.x - 13; x <= G.x + 13; x++) {
    const d = Math.hypot((x - G.x) / 12, (y - G.y) / 10);
    if (ground(x, y) && d > 0.26 && d < 1 && noise(x, y, 21) + 0.5 > 0.28 + d * 0.32) w.set(x, y, Tile.Bush);
  }
  scrub(main, seed, 0.16, 0.63, (x, y) => Math.hypot(x - ax, y - ay) < 8 || inChasm(x, y, 1.5) || Math.hypot(x - G.x, y - G.y) < 4);

  place('altar', ax, ay, {
    label: 'Altar',
    lines: ['Gems only count once you tribute them here.', 'But the longer Prism carries them, the stronger she gets. Just don\'t die holding them.'],
  });
  camp('gem-cluster', G.x, G.y, [[0, 0], [1, 0]]);
  camp('gold-cluster', ax - 13, ay + 6, [[0, 0], [1, 0]]);
  camp('wolf', r.x0 + 47, r.y0 + 49, [[0, 0], [1, 0], [0, 1]]);
  place('elk', ax - 16, ay - 9);
  // The causeway's keeper.
  place('golem-sprite', C.x - 4, C.y - 16);
  camp('gem-cluster', r.x0 + 79, r.y0 + 51, [[0, 0], [1, 0], [0, 1]]);
  camp('gold-cluster', r.x0 + 84, r.y0 + 14, [[0, 0], [0, 1]]);
  // The museum, in the open meadow south of the altar, its door facing the path up from the start.
  building(w, 'museum', r.x0 + 24, r.y0 + 46, 5, 3, { label: 'Museum', door: 'museum' });
  // The war room, a keep in the south-east meadow between the chasm and the coast, its door facing south.
  building(w, 'warroom', r.x0 + 68, r.y0 + 44, 4, 3, { label: 'War Room', door: 'warroom' });

  // The start: an islet on a short neck below the south coast.
  const S = at(36, 75);
  islet(w, { x: S.x, y: S.y - 0.5, rx: 12.5, ry: 7 }, seed + 20);
  const isletTop = shore(w, S.x, main.y0 + main.height, 0, 1), coast = shore(w, S.x, isletTop - 1, 0, -1);
  landBridge(w, { x: S.x - 0.5, y: coast - 4 }, { x: S.x + 0.5, y: isletTop + 3 }, seed + 22, 'y');
  // The spawn sits low on the islet, so the first view takes in its south coast and leads the eye north.
  const P = { x: S.x, y: S.y + 2 };
  w.spawn = { x0: P.x - 1, y0: P.y - 1, width: 3, height: 3 };
  for (let y = P.y - 1; y <= P.y + 1; y++) for (let x = P.x - 1; x <= P.x + 1; x++) w.set(x, y, Tile.Ground);
  w.start = { ...P };
  // Two standing stones where the path leaves for the heartland.
  wall(S.x - 2, isletTop + 1); wall(S.x + 2, isletTop + 1);
  scrub({ x0: S.x - 14, y0: isletTop, width: 29, height: 16 }, seed + 23, 0.2, 0.6, (x, y) => Math.max(Math.abs(x - P.x), Math.abs(y - P.y)) < 4 || Math.abs(x - S.x) < 2);
  // Tavi on the neck three tiles past the west stone, facing the path out, so the way to the heartland passes her.
  place('tavi', S.x - 2, isletTop - 2, {
    label: 'Tavi', marker: true,
    lines: [
      'Welcome to the islands, champion. Every building here tells part of how team Pantheon won Cambridge Battlecode Autumn 2026.',
      "There's gold and gems up ahead, and three of our toughest rivals waiting as bosses: Mite, Intercontinental Fish and BattleCats.",
    ],
  });
  // A signpost beside the spawn, naming the keys nothing else on screen does; across from it, the credits' tome on its altar.
  w.add({ sprite: 'signpost', x: P.x - 3, y: P.y - 1 });
  w.add({ sprite: 'tome', x: P.x + 3, y: P.y - 1, label: 'Credits', credits: true });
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

/**
 * A dry mesa: the monolith in a square walled court with a gate in each side, a ruined hall of pillars to the
 * north-west, scrub, a few camps, and the mouth of a cave to the north.
 */
function mesa(w: World, r: Island, seed: number) {
  const at = (x: number, y: number) => ({ x: r.x0 + x, y: r.y0 + y });
  shapeCoast(w, r.area, seed, [{ ...at(47, 5), r: 7 }, { ...at(6, 44), r: 6 }, { ...at(36, 46), r: 5 }, { ...at(0, 30), r: 5 }], {
    lobes: [{ ...at(24, 21), rx: 24, ry: 20 }, { ...at(36, 33), rx: 13, ry: 12 }],
    rough: 0.6,
  });
  const { wall, line, place, camp, scrub } = builder(w);
  // The court: a square of wall, a three-tile gate in the middle of each side, a corner fallen here and there.
  const K = at(28, 22), half = 6;
  for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== half || Math.min(Math.abs(dx), Math.abs(dy)) <= 1) continue;
    if (hash(dx, dy, seed) < 0.12) continue;
    wall(K.x + dx, K.y + dy);
  }
  // The hall: pillars on a three-tile grid, some fallen, under a broken north wall.
  const H = at(7, 8);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) if (hash(i, j, seed + 1) > 0.22) wall(H.x + 3 * i, H.y + 3 * j);
  line(H.x - 1, H.y - 2, H.x + 13, H.y - 2, [3, 4, 9, 13]);
  // Sinkholes pocking the south: the ground fallen through, a tile or two across.
  const rand = rng(seed);
  for (let n = 0, tries = 0; n < 9 && tries < 200; tries++) {
    const x = r.x0 + 6 + rand() * 38, y = r.y0 + 26 + rand() * 16, rad = 1 + rand() * 1.3;
    if (Math.max(Math.abs(x - K.x), Math.abs(y - K.y)) < half + 4) continue;
    let ok = true;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (!w.isLand(Math.floor(x) + dx, Math.floor(y) + dy)) ok = false;
    if (!ok) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const tx = Math.floor(x) + dx, ty = Math.floor(y) + dy;
      if (Math.hypot(tx + 0.5 - x, (ty + 0.5 - y) * 1.2) < rad) w.set(tx, ty, Tile.Void);
    }
    n++;
  }
  scrub(r.area, seed, 0.2, 0.66, (x, y) => Math.max(Math.abs(x - K.x), Math.abs(y - K.y)) <= half + 2 || (x >= H.x - 1 && x <= H.x + 13 && y >= H.y - 2 && y <= H.y + 10));
  place('monolith', K.x, K.y);
  camp('gold-cluster', K.x + 3, K.y + 3, [[0, 0], [1, 0]]);
  place('elk', K.x + 14, K.y - 5);
  camp('wolf', r.x0 + 12, r.y0 + 34, [[0, 0], [1, 0]]);
  camp('gold-cluster', r.x0 + 38, r.y0 + 38, [[0, 0], [1, 0], [0, 1]]);
  // The cave's mouth, north of the court, its back to the north shore.
  building(w, 'cave', r.x0 + 31, r.y0 + 9, 3, 2, { label: 'Cave', door: 'cave' });
  // A cellar stair down to the fight pit, in a bay of the hall between four standing pillars, nearest its middle: off
  // every path, found only by poking round the ruins. Placed last, so nothing laid out before it moves.
  let bay: { x: number; y: number; d: number } | null = null;
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) {
    const x = H.x + 3 * i + 1, y = H.y + 3 * j + 1;
    const pillars = [[-1, -1], [2, -1], [-1, 2], [2, 2]].every(([dx, dy]) => w.isWall(x + dx, y + dy));
    const open = [[0, 0], [1, 0], [0, 1], [1, 1], [1, 2]].every(([dx, dy]) => w.at(x + dx, y + dy) === Tile.Ground && w.entityAt(x + dx, y + dy) < 0);
    const d = Math.hypot(i - 1.5, j - 1);
    if (pillars && open && (!bay || d < bay.d)) bay = { x, y, d };
  }
  if (bay) w.add({ sprite: 'arena', x: bay.x, y: bay.y, w: 2, h: 2, label: 'Combat Arena', door: 'arena' });
}

/**
 * A glacier in two lobes, wide and low, split from the north by a crevasse: the stumps of a bridge that once
 * crossed it, a watchtower on the east lobe, sparse scrub, and a golem at the crack's foot. Off the east lobe, on a
 * spit, an ice floe holds a cache of gems behind ridges of ice.
 */
function glacier(w: World, isl: Island, seed: number) {
  const r: Rect = { x0: isl.x0, y0: isl.y0, width: 72, height: isl.height };
  const W = r.width, H = r.height;
  const rand = rng(seed);
  const at = (fx: number, fy: number) => ({ x: r.x0 + fx * W, y: r.y0 + fy * H });
  shapeCoast(w, r, seed, [
    { ...at(0.53, 0.0), r: 6 }, { ...at(0.16, 0.97), r: 5 + rand() * 2 }, { ...at(0.99, 0.42), r: 4 + rand() * 2 },
  ], {
    lobes: [{ ...at(0.32, 0.5), rx: W * 0.31, ry: H * 0.44 }, { ...at(0.72, 0.58), rx: W * 0.23, ry: H * 0.36 }],
    // Ice, smoothed by the wind: a gentler coast than the heartland's.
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

  // The floe, on a spit from the east lobe.
  const F = { x: isl.x0 + 84, y: isl.y0 + 11 };
  islet(w, { ...F, rx: 7.5, ry: 5.5 }, seed + 9, 0.45);
  landBridge(w, { x: tx + 5, y: ty - 1 }, F, seed + 10, 'x', THIN);
  line(F.x - 2, F.y - 2, F.x, F.y - 4); line(F.x + 2, F.y + 2, F.x + 4, F.y + 1);

  // Thin, low scrub: snow lies over most of it.
  scrub(isl.area, seed, 0.24, 0.69, (x, y) => (Math.abs(x - tx) <= 4 && Math.abs(y - ty) <= 4) || Math.hypot(x - F.x, y - F.y) < 4);

  place('golem-sprite', crack[len - 1] + 1, top + len + 1);
  camp('gem-cluster', tx - 1, ty - 1, [[0, 0], [1, 0], [0, 1], [1, 1]]);
  camp('wolf', r.x0 + W * 0.14, r.y0 + H * 0.45, [[0, 0], [1, 0], [1, 1]]);
  camp('gold-cluster', r.x0 + W * 0.55, r.y0 + H * 0.62, [[0, 0], [0, 1]]);
  camp('gem-cluster', F.x, F.y, [[0, 0], [1, 0], [-1, 0]]);
  // The painter's workshop, on open ice west of the watchtower, its door facing south. Placed last, so nothing laid
  // out before it moves.
  building(w, 'workshop', tx - 13, ty - 3, 4, 3, { label: 'Workshop', door: 'workshop' });
}

/**
 * A long crescent, tall and narrow, curled round a deep cove on its west side and thick with scrub: a broken
 * rampart along its spine, an elk penned in the south, and gold strewn on the cove's shore. In the cove's mouth,
 * on a spit, an isle of dense thicket round a clearing, where Fish's crew waits.
 */
function crescent(w: World, isl: Island, seed: number) {
  const r: Rect = { x0: isl.x0 + 10, y0: isl.y0, width: 38, height: isl.height };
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
  const { ground, wall, line, place, camp, scrub } = builder(w);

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

  // The cove's isle: thicket round a clearing, on a spit to the crescent.
  const L = { x: isl.x0 + 11, y: isl.y0 + 39 };
  islet(w, { ...L, rx: 9.5, ry: 9 }, seed + 9, 0.6, 0.1);
  landBridge(w, L, { x: L.x + 18, y: L.y - 2 }, seed + 10, 'x', THIN);
  for (let y = L.y - 10; y <= L.y + 10; y++) for (let x = L.x - 10; x <= L.x + 10; x++) {
    const d = Math.hypot(x - L.x, y - L.y);
    if (ground(x, y) && d > 3.8 && fbm((x - w.origin.x) * 0.3, (y - w.origin.y) * 0.3, seed + 31, 3) > 0.36 - (d - 3.8) * 0.02) w.set(x, y, Tile.Bush);
  }
  w.landmarks.fish = L;

  // Dense scrub, kept off the pen.
  scrub(r, seed, 0.15, 0.57, (x, y) => Math.abs(x - px) <= 4 && Math.abs(y - py) <= 3);

  place('elk', px - 1, py);
  camp('gold-cluster', r.x0 + W * 0.46, r.y0 + H * 0.46, [[0, 0], [0, 1], [0, 2]]);
  camp('wolf', r.x0 + W * 0.4, r.y0 + H * 0.2, [[0, 0], [1, 0]]);
  camp('gem-cluster', r.x0 + W * 0.62, r.y0 + H * 0.06, [[0, 0], [1, 0]]);
  // The lab, in the open ground of the north lobe, its door facing south down the crescent. Placed last, so nothing
  // laid out before it moves.
  building(w, 'lab', r.x0 + 10, r.y0 + 7, 4, 3, { label: 'Laboratory', door: 'lab' });
}

/**
 * The shoals: five slate islets strung on thin spits, from the one the heartland's spit reaches to the lighthouse
 * at the far end, a ring of wall round a cache of gems with its door to the west. Wolves on the islet under the
 * mesa, an elk in the middle, gold on the smallest, off on its own. Returns the islets the other islands reach.
 */
function chain(w: World, r: Island, seed: number): { A: Point; B: Point } {
  const at = (x: number, y: number) => ({ x: r.x0 + x, y: r.y0 + y });
  const A = at(8, 10), B = at(24, 5), C = at(34, 21), D = at(51, 20), E = at(45, 5);
  islet(w, { ...A, rx: 7, ry: 5.5 }, seed);
  islet(w, { ...B, rx: 6.5, ry: 4.5 }, seed + 1);
  islet(w, { ...C, rx: 7.5, ry: 6 }, seed + 2);
  islet(w, { ...D, rx: 9, ry: 7.5 }, seed + 3);
  islet(w, { ...E, rx: 4.2, ry: 3.4 }, seed + 4);
  landBridge(w, A, B, seed + 5, 'x', THIN);
  landBridge(w, B, C, seed + 6, 'y', THIN);
  landBridge(w, C, D, seed + 7, 'x', THIN);
  landBridge(w, E, D, seed + 8, 'y', THIN);
  const { ring, place, camp, scrub } = builder(w);
  ring(D.x, D.y, 3, (dx, dy) => dx < 0 && Math.abs(dy) <= 1);
  // Scrub, kept off the cache and the garage's yard.
  scrub(r.area, seed, 0.22, 0.6, (x, y) => Math.hypot(x - D.x, y - D.y) < 5 || (Math.abs(x + 0.5 - C.x) < 4.5 && y >= C.y - 3 && y <= C.y + 3));
  camp('gem-cluster', D.x, D.y, [[0, 0], [1, 0], [0, 1]]);
  place('golem-sprite', D.x - 6, D.y + 2);
  // The garage on the middle islet, its door facing south; the elk grazes by it.
  building(w, 'mechanic', C.x - 2, C.y - 2, 4, 3, { label: 'Garage', door: 'mechanic' });
  place('elk', C.x + 4, C.y + 1);
  camp('wolf', B.x, B.y, [[0, 0], [1, 0]]);
  camp('gold-cluster', E.x, E.y, [[0, 0], [1, 0], [0, 1], [1, 1]]);
  return { A, B };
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
    w.version++;
  }
}

/** Keeps the largest piece of land in a rectangle, among the tiles `only` (an index into the world) allows. */
function keepLargestIsland(w: World, r: Rect, only: (i: number) => boolean = () => true) {
  const label = new Int32Array(w.width * w.height).fill(-1);
  const inside = (x: number, y: number) => x >= r.x0 && y >= r.y0 && x < r.x0 + r.width && y < r.y0 + r.height && only(y * w.width + x);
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
  w.version++;
}
