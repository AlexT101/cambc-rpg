import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { cheb } from '../combat/boss';
import { B } from '../foliage';
import { computeFov } from '../fov';
import { ART_RES } from '../landmask';
import { Banner, INK, ink, Strip } from '../../ui/minigame-hud';
import type { MinigameInfo } from '../minigame/types';
import { buildWalls, buildWallShadows, WALL_HEIGHT } from '../terrain';
import { wardFigure } from '../ward';
import { Tile, World } from '../world';
import { VIEW_TILES, type Point, type RoomContext, type RoomScene } from './index';

/**
 * The Hedge Garden: sneak past the guards to the gem cache and back out to the start pad, as Tavi.
 *
 * Sight is the game's: a guard sees the shadowcast square round it (SIGHT), and walls and bushes block it. A guard
 * never sees into a bush from outside it, so a body in a bush is hidden the moment it steps in. From inside a bush a
 * guard sees that whole bush (within the square), as champions do. Bushes are edge-connected clusters, so two bushes
 * that only touch corners are separate.
 *
 * A guard may own a ward (levels 2 and 5): it stands still and sees its own square (WARD_SIGHT) the same way, a ward on a bush
 * seeing that bush. A guard sees through its own ward, as a champion does, so a ward that spots the player sends its
 * guard after them from wherever it is.
 *
 * The overlay draws every tile in each guard's (and its ward's) square in the guard's colour: solid where it sees,
 * diagonal stripes where it can't (behind a wall, or a bush it can't see into), with a line an art pixel wide where the
 * square ends. The stripes sit on the art-pixel grid, each guard's offset from the others', so two guards' stripes
 * interleave where their squares overlap, and the edges show whose square is whose.
 *
 * Seeing the player for GRACE spots them and starts a chase (the overlay turns red). A guard that sees the player next
 * to it catches them, chasing or not. Out of sight, a chaser searches where it last saw them, and steps into the bush
 * it saw them step into; then it goes back to its route. Guards never share a tile. Caught: a beat, then the arcade's
 * game-over overlay.
 *
 * Taking the cache opens the gate: level 1 sends its middle guard to the north strip, the way in; levels 2 and 5 have a
 * guard re-place its ward (a new ward replaces the old one, placed from within 2 tiles), over the cache's corner and over
 * the way in.
 * The gate is a block of planks and iron bands as tall as the walls, sorted and shadowed as a wall is, so it reads as
 * one; opening, it sinks into the ground and lies flush, a plate on the ground layer that the guards' sight shades.
 * The look stays flat and simple: an arcade game rather than the site's painted rooms. The view follows Tavi at ZOOM,
 * held inside the garden.
 */
const W = 30, H = 20;
const SIGHT = 4;
/** A ward's sight: the game's ward sees 6 to a champion's 8; these guards see 4. */
const WARD_SIGHT = 3;
/** A ward is placed from within this many tiles, as in the game. */
const WARD_REACH = 2;
const GRACE = 0.4;
const PATROL_STEP = 0.42, CHASE_STEP = 0.24, RETURN_STEP = 0.32, SEARCH_STEP = 0.3;
const SEARCH = 3.5;
const CAUGHT_BEAT = 1.4;
/** A chasing guard's sight: a red with some blue in it, which stays red over the green rather than going brown. */
const CHASE = 0xff1a4a;
/** The view's zoom: close enough to read the sprites, following Tavi within the garden. */
const ZOOM = 0.8;
/** The gate's oak, outline to highlight, its south face a step darker as a wall's face is, and its iron bands. */
const OAK = [0x24170d, 0x4a311b, 0x6b4a2a, 0x8a6338, 0xa77c47];
const OAK_FACE = [0x1e130b, 0x3a2614, 0x573b20, 0x70502d];
const IRON = [0x1d1e23, 0x40434b, 0x5a5e68, 0x9aa0aa];
/** Seconds the gate takes to sink into the ground once the gems are taken. */
const GATE_SINK = 0.55;

interface Waypoint { x: number; y: number; wait: number }
const wp = (x: number, y: number, wait = 0): Waypoint => ({ x, y, wait });

interface GuardDef {
  sprite: string;
  /** Its overlay's colour. */
  color: number;
  /** Walked in a loop. */
  route: Waypoint[];
  /** The route once the cache is taken, if it changes. */
  after?: Waypoint[];
  /** Its ward's tile, if it has one, and where it places it once the cache is taken. */
  ward?: Point;
  wardAfter?: Point;
}

interface LevelDef {
  /** `#` wall, `"` bush, `=` gate (a wall until the cache is taken), `S` the start pad, `G` the cache, `.` ground. */
  map: string[];
  /** Tavi's facing at the start. */
  facing: number;
  guards: GuardDef[];
}

const LEVELS: LevelDef[] = [
  // 1. West: up and down the lawn the bush stepping stones sit on. Middle: down the corridor and back, past the north
  // strip; once the cache is taken, along the north strip. East: round the block by the cache. South strip: the way back.
  {
    map: [
      '##############################',
      '#......#""..........#..""....#',
      '#......................""....#',
      '#............................#',
      '#......#............#........#',
      '#""....######...#####........#',
      '#""....######...#####........#',
      '#......######...#####..###...#',
      '#......######...#####..###...#',
      '#""....######...#####..###..G#',
      '#""....######...#####..###...#',
      '#......######...#####..###...#',
      '#......######...#####......#"#',
      '#""....######...#####......#"#',
      '#""....######...#####......#"#',
      '#......#..."".......#......#"#',
      '#......=...................#"#',
      '#SS....=.............."".....#',
      '#SS....#........""..#."".....#',
      '##############################',
    ],
    facing: 1,
    guards: [
      { sprite: 'marcella', color: 0xffd84a, route: [wp(4, 3, 1.2), wp(4, 12, 1.2)] },
      { sprite: 'varg', color: 0x6ad1ff, route: [wp(14, 2, 1.0), wp(14, 17, 1.5)], after: [wp(10, 3, 0.8), wp(19, 3, 0.8)] },
      { sprite: 'ryth', color: 0xff8ad8, route: [wp(22, 6, 1.0), wp(26, 6, 0.4), wp(26, 12, 1.0), wp(22, 12, 0.4)] },
      { sprite: 'ren', color: 0xffffff, route: [wp(9, 17, 1.5), wp(19, 16, 1.5)] },
    ],
  },
  // 2. Wards. The south band's ward stands over a bar of wall: the lane under the bar is its blind side, which its
  // guard walks; the bush past the bar's west end is where to wait while the guard turns. The west column's ward
  // stands in the bush there, so that bush hides nothing; the lane behind the hedge is its blind side. The north
  // band's guard walks past two bushes to the cache's corner. Taking the cache opens the east gate, and the north
  // guard comes to ward the cache's corner, so the way out is a race down the east column.
  {
    map: [
      '##############################',
      '#................"".....#....#',
      '#........""......"".....#..G.#',
      '#........""..................#',
      '#............................#',
      '#.#..###################.....#',
      '#.#..###################.#...#',
      '#.#""###################.#"".#',
      '#.#""###################.#"".#',
      '#.#..###################.#...#',
      '#....###################.....#',
      '#.#######################==###',
      '#............................#',
      '#.......""...................#',
      '#.......""...................#',
      '#..........#####.............#',
      '#""..................""......#',
      '#""..................""....SS#',
      '#..........................SS#',
      '##############################',
    ],
    facing: -1,
    guards: [
      { sprite: 'stella', color: 0x6ad1ff, route: [wp(4, 17, 1.2), wp(19, 17), wp(22, 13, 1.2), wp(19, 17)], ward: { x: 13, y: 14 } },
      {
        sprite: 'xayah', color: 0xffd84a, route: [wp(6, 3, 1.2), wp(22, 3, 1.2)], ward: { x: 4, y: 7 },
        after: [wp(23, 4, 1.5), wp(10, 3, 1.2)], wardAfter: { x: 25, y: 4 },
      },
    ],
  },
  // 3. The ring. Two guards walk the corridor round the walled middle in opposite directions, one in each lane, so
  // whichever way Tavi goes, one comes at her head on: she ducks into a bush alcove in the middle's wall and lets it
  // pass. The start pocket opens onto the west corridor through a bush; the gems are in a pocket off the east one.
  {
    map: [
      '##############################',
      '#............................#',
      '#............................#',
      '#..#####"#####"#####"######..#',
      '#..########################..#',
      '#..########################..#',
      '#..########################..#',
      '#..########################..#',
      '#..########################..#',
      '#.."SS################G......#',
      '#.."SS################.......#',
      '#..########################..#',
      '#..########################..#',
      '#..########################..#',
      '#..########################..#',
      '#..########################..#',
      '#..#####"#####"#####"######..#',
      '#............................#',
      '#............................#',
      '##############################',
    ],
    facing: -1,
    guards: [
      { sprite: 'marcella', color: 0xffd84a, route: [wp(28, 1, 0.5), wp(1, 1, 0.5), wp(1, 18, 0.5), wp(28, 18, 0.5)] },
      { sprite: 'varg', color: 0x6ad1ff, route: [wp(27, 17, 0.5), wp(2, 17, 0.5), wp(2, 2, 0.5), wp(27, 2, 0.5)] },
    ],
  },
  // 4. The hedge walk. The only way east is a walled walk filled with one long bush, and a gardener walks it end to
  // end: inside it, the gardener sees the whole bush round it. Two notches off the walk, a step of open ground and then
  // a bush of their own, are where to let him pass; they sit far enough from his ends that stepping out isn't seen. At
  // the east end, a bush touching the walk only at a corner (so a separate bush) hides Tavi from both the gardener and
  // the sentry walking the east yard past the gems.
  {
    map: [
      '##############################',
      '#######################......#',
      '#######################......#',
      '#######################....G.#',
      '#######################..#...#',
      '#.....#################..#...#',
      '#...".#################......#',
      '#.....#######"#########".....#',
      '#.....#######.#########".....#',
      '#SS..."""""""""""""""""......#',
      '#SS..."""""""""""""""""......#',
      '#.....##########.######".....#',
      '#.....##########"######".....#',
      '#...".#################..##..#',
      '#.....#################......#',
      '#######################""....#',
      '#######################""....#',
      '#######################......#',
      '#######################......#',
      '##############################',
    ],
    facing: 1,
    guards: [
      { sprite: 'ren', color: 0xffffff, route: [wp(7, 9, 1.0), wp(21, 10, 1.5)] },
      { sprite: 'ryth', color: 0xff8ad8, route: [wp(26, 1, 1.0), wp(26, 17, 1.0)] },
    ],
  },
  // 5. The vault. The gems are in the middle, in an alcove of a walled vault that a warden walks round; its ward on
  // the south-west bush makes that bush unsafe. In: round the vault's north side while the warden is on its south.
  // Taking the gems opens the east gate and sends the warden west to ward the way in, so the way out is the gate and
  // the ring of level 3: one ring guard's ward watches the north-east corner, so it's south, ducking the other guard.
  {
    map: [
      '##############################',
      '#............................#',
      '#............................#',
      '#..########"#############.#..#',
      '#..########################..#',
      '#..#####..............#####..#',
      '#..#####.""........"".#####..#',
      '#..#####..............#####..#',
      '#..#####.....####.....#####..#',
      '#.."SS.......#G.......=......#',
      '#.."SS.......#........=......#',
      '#..#####.....####.....#####..#',
      '#..#####..............#####..#',
      '#..#####.""........"".#####..#',
      '#..#####..............#####..#',
      '#..########################..#',
      '#..#####"#####"#####"######..#',
      '#............................#',
      '#............................#',
      '##############################',
    ],
    facing: 1,
    guards: [
      {
        sprite: 'stella', color: 0x6ad1ff, route: [wp(12, 7, 0.3), wp(17, 7, 0.3), wp(17, 12, 0.3), wp(12, 12, 0.3)], ward: { x: 9, y: 13 },
        after: [wp(11, 7, 1.0), wp(11, 12, 1.0)], wardAfter: { x: 10, y: 9 },
      },
      { sprite: 'marcella', color: 0xffd84a, route: [wp(28, 1, 0.5), wp(1, 1, 0.5), wp(1, 18, 0.5), wp(28, 18, 0.5)], ward: { x: 25, y: 3 } },
      { sprite: 'ryth', color: 0xff8ad8, route: [wp(27, 17, 0.5), wp(2, 17, 0.5), wp(2, 2, 0.5), wp(27, 2, 0.5)] },
    ],
  },
];

/** The cabinet's card (`blurb`) and the rules shown on coming in. */
export const info: MinigameInfo = {
  id: 'hedge',
  title: 'Hedge Garden',
  blurb: 'Sneak Tavi past the guards to a cache of gems and back out again.',
  rules: [
    'Take the gems and get back to the start pad.',
    'Guards see the tiles shaded solid, not the striped ones.',
    'A bush hides you, unless a guard or its ward is in that bush.',
  ],
  levels: LEVELS.length,
};

const find = (L: LevelDef, c: string): Point[] => {
  const out: Point[] = [];
  L.map.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === c) out.push({ x, y }); }));
  return out;
};

/** Lays a level's tiles into the room's world (the gate shut). */
function layTiles(w: World, L: LevelDef) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = L.map[y][x];
    w.set(x, y, c === '#' || c === '=' ? Tile.Wall : c === '"' ? Tile.Bush : Tile.Ground);
  }
  w.start = { ...find(L, 'S')[0] };
}

/** An art pixel, in world units. */
const AP = B / ART_RES;

/**
 * A gate tile's top, a colour for each art pixel (u east, v south, 0 to 24): oak planks along the gate's run
 * (`alongX`), a seam between each, crossed by two iron bands with a rivet on each plank. `joinA` and `joinB`: the run
 * goes on past this tile's west (or north) and east (or south) side, so no outline there.
 */
function gateTop(alongX: boolean, joinA: boolean, joinB: boolean) {
  return (u: number, v: number): number => {
    const along = alongX ? u : v, across = alongX ? v : u;
    if (across === 0 || across === ART_RES - 1 || (along === 0 && !joinA) || (along === ART_RES - 1 && !joinB)) return OAK[0];
    const k = (across - 1) % 6;
    if (along === 5 || along === 18) return k === 2 ? IRON[3] : IRON[2];
    if (along === 6 || along === 19) return IRON[1];
    return k === 5 ? OAK[1] : k === 0 ? OAK[3] : OAK[2];
  };
}

/**
 * A gate tile's south face (u east, r down from the top's edge): upright planks, a step darker, under a lit lip, with
 * two iron bands and a dark foot. `joinW`, `joinE`: the gate goes on that way, so no outline there (two tiles side by
 * side meet at a double seam, as the two leaves of a gate do).
 */
function gateFace(joinW: boolean, joinE: boolean) {
  return (u: number, r: number): number => {
    if (r >= 9 || (u === 0 && !joinW) || (u === ART_RES - 1 && !joinE)) return OAK_FACE[0];
    if (r === 0) return OAK_FACE[3];
    const k = (((u - 1) % 6) + 6) % 6;
    if (r === 2 || r === 6) return k === 2 ? IRON[3] : IRON[2];
    if (r === 3 || r === 7) return IRON[1];
    return k === 5 ? OAK_FACE[1] : k === 0 ? OAK_FACE[3] : OAK_FACE[2];
  };
}

/** Paints rows of art pixels from (x0, y0), each row `rows[r]` units tall, merging runs of one colour into one rect. */
function paintCells(g: Graphics, x0: number, y0: number, rows: number[], color: (u: number, r: number) => number) {
  let y = y0;
  rows.forEach((tall, r) => {
    for (let u = 0; u < ART_RES;) {
      const c = color(u, r);
      let e = u + 1;
      while (e < ART_RES && color(e, r) === c) e++;
      g.rect(x0 + u * AP, y, (e - u) * AP, tall).fill(c);
      u = e;
    }
    y += tall;
  });
}

export function hedgeWorld(): World {
  const w = new World(W, H);
  layTiles(w, LEVELS[0]);
  return w;
}

/** A level as text, for notes: `#` wall, `"` bush, `=` gate, `S` start and exit, `G` the cache. */
export function hedgeAscii(level = 0): string {
  return LEVELS[level].map.join('\n');
}

/** Each bush tile's cluster, edge-connected as the game clusters bushes (diagonal ones apart), or -1 off bushes. */
function bushClusters(world: World): Int32Array {
  const labels = new Int32Array(W * H).fill(-1);
  let next = 0;
  for (let i = 0; i < W * H; i++) {
    if (labels[i] >= 0 || !world.isBush(i % W, (i / W) | 0)) continue;
    labels[i] = next;
    const queue = [i];
    for (let k = 0; k < queue.length; k++) {
      const j = queue[k], x = j % W, y = (j / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, n = ny * W + nx;
        if (!world.inBounds(nx, ny) || labels[n] >= 0 || !world.isBush(nx, ny)) continue;
        labels[n] = next;
        queue.push(n);
      }
    }
    next++;
  }
  return labels;
}

/**
 * Diagonal stripes on the art-pixel grid, white (tinted per guard), one tile each. A tile is 25 art pixels, which is 1
 * more than a whole number of 8-pixel periods, so tile (x, y)'s stripes are the pattern shifted by x + y: eight
 * textures, picked per tile, keep the stripes running on unbroken across tiles.
 */
const STRIPE_PERIOD = 8, STRIPE_WIDTH = 2;
let stripes: Texture[] = [];
function stripeTexture(shift: number): Texture {
  if (!stripes.length) {
    stripes = Array.from({ length: STRIPE_PERIOD }, (_, k) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = ART_RES;
      const c = canvas.getContext('2d')!, img = c.createImageData(ART_RES, ART_RES);
      for (let y = 0; y < ART_RES; y++) for (let x = 0; x < ART_RES; x++) {
        if ((x + y + k) % STRIPE_PERIOD >= STRIPE_WIDTH) continue;
        const i = (y * ART_RES + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] = 255;
      }
      c.putImageData(img, 0, 0);
      const t = Texture.from(canvas);
      t.source.scaleMode = 'nearest';
      return t;
    });
  }
  return stripes[((shift % STRIPE_PERIOD) + STRIPE_PERIOD) % STRIPE_PERIOD];
}

type State = 'patrol' | 'chase' | 'search' | 'return';
interface Ward { tile: Point; figure: ReturnType<typeof wardFigure>; phase: number; sight: Set<number>; area: Set<number>; mark: Text; bar: Graphics }

/** A ward's orb in its guard's colour: five whole steps, dark to light, as the start's ward's ramp runs round our blue. */
function orbRamp(color: number): number[] {
  const mix = (to: number, k: number) => {
    let out = 0;
    for (const sh of [16, 8, 0]) out |= Math.round(((color >> sh) & 255) * (1 - k) + ((to >> sh) & 255) * k) << sh;
    return out;
  };
  return [mix(0x101828, 0.62), mix(0x101828, 0.35), color, mix(0xffffff, 0.3), mix(0xffffff, 0.62)];
}
interface Guard {
  def: GuardDef;
  sprite: Sprite; mark: Text; bar: Graphics;
  tile: Point; from: Point; t: number; dur: number; facing: number;
  route: Waypoint[]; leg: number; waitUntil: number;
  state: State; meter: number; searchUntil: number; lookAt: number;
  /** Where it last saw the player, and the bush it saw them step into from there, if they did. */
  lastSeen: Point | null; probe: Point | null; lost: boolean;
  /** The tile it sees from (the one it is on, or past halfway to), and what it sees. */
  eye: Point; sight: Set<number>; area: Set<number>;
  ward: Ward | null; wardTo: Point | null;
  /** Who sees the player now: the guard, its ward, or neither. */
  seer: 'self' | 'ward' | null;
  /** Its overlay: its stripes' shift (apart from the other guards'), and whether its sight changed since drawn. */
  view: { layer: Container; solid: Graphics; stripes: Container; edge: Graphics; shift: number; dirty: boolean };
}

export function buildHedge(ctx: RoomContext): RoomScene {
  const { world, atlases } = ctx;
  const key = (p: Point) => p.y * W + p.x;
  const chars = (name: string, animation = 0) => {
    const f = atlases.sprite('characters', name, animation), s = new Sprite(f.texture);
    s.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
    s.scale.set(B / 40);
    return s;
  };

  // ------------------------------------------------ the layers (filled per level)
  const ground = new Graphics(), bushes = new Graphics(), sightLayer = new Container(), shade = new Container();
  // The sight overlay and the marks churn (a guard's eye changing tile, a meter filling): render groups of their own, so
  // that rebuilds only them rather than the room's whole draw order.
  sightLayer.isRenderGroup = true;
  ctx.ground.addChild(ground, bushes, sightLayer, shade);
  /** The gate as it stands (each tile's piece in the sorted layer, its body sinking) and its shadow; 0 shut, 1 sunk. */
  const WALL_H = WALL_HEIGHT * B;
  let gatePieces: { piece: Container; body: Graphics }[] = [];
  let gateShadow: Container | null = null;
  let gateK = 0, gateTo = 0;
  const marks = new Container();
  marks.isRenderGroup = true;
  /** What each meter's bar last drew: its fill (0 for none) and where. */
  const barDrawn = new WeakMap<Graphics, { fill: number; x: number; y: number }>();
  ctx.over.addChild(marks);
  let walls: Container[] = [];
  const gem = chars('gem-cluster');
  ctx.sorted.addChild(gem);
  const hud = new Strip(), banner = new Banner();

  // ------------------------------------------------ the level being played
  let laid = -1;
  let L = LEVELS[0];
  let cache: Point = { x: 0, y: 0 }, gateTiles: Point[] = [], pad = new Set<number>();
  let clusters: Int32Array = new Int32Array(W * H).fill(-1);
  let guards: Guard[] = [];
  const cluster = (p: Point) => (world.inBounds(p.x, p.y) ? clusters[key(p)] : -1);
  const isStart = (p: Point) => pad.has(key(p));

  const mark = () => {
    const m = new Text({ text: '!', style: { fontFamily: 'monospace', fontSize: 44, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x000000, width: 7 } } });
    m.anchor.set(0.5, 1);
    m.alpha = 0;
    const bar = new Graphics();
    marks.addChild(bar, m);
    return { mark: m, bar };
  };

  const drawGround = () => {
    ground.clear(); bushes.clear();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      ground.rect(x * B, y * B, B, B).fill((x + y) % 2 ? 0x5f8a44 : 0x67934a);
      if (isStart({ x, y })) ground.rect((x + 0.06) * B, (y + 0.06) * B, 0.88 * B, 0.88 * B).fill({ color: 0x4a8fe0, alpha: 0.5 }).stroke({ color: 0x4a8fe0, width: 3 });
      if (!world.isBush(x, y)) continue;
      bushes.rect(x * B, y * B, B, B).fill(0x2f5a2a);
      for (const [ox, oy, r] of [[0.28, 0.3, 0.26], [0.72, 0.32, 0.24], [0.5, 0.7, 0.3], [0.2, 0.75, 0.2], [0.8, 0.75, 0.2]])
        bushes.circle((x + ox) * B, (y + oy) * B, r * B).fill(0x3d7434);
      bushes.circle((x + 0.45) * B, (y + 0.4) * B, 0.1 * B).fill(0x5a9a46);
    }
    // The outdoor walls, but not over the gate.
    const plan = new World(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) plan.set(x, y, world.at(x, y));
    for (const p of gateTiles) plan.set(p.x, p.y, Tile.Ground);
    for (const c of walls) c.destroy({ children: true });
    walls = [];
    shade.removeChildren().forEach(c => c.destroy({ children: true }));
    shade.addChild(buildWallShadows(plan));
    buildWalls(plan, atlases, c => { walls.push(c); ctx.sorted.addChild(c); });

    // The gate: walls in the world while shut, drawn apart so it can sink. Its top lies flush on the ground as a plate,
    // under the gate itself, which stands a wall's height on the tile (its top raised, its face where open to the
    // south), sorted as a wall is (terrain.ts), and shadowed as one.
    for (const { piece } of gatePieces) piece.destroy({ children: true });
    gatePieces = [];
    gateShadow = null;
    const isGate = (x: number, y: number) => L.map[y]?.[x] === '=';
    const solid = (x: number, y: number) => '#='.includes(L.map[y]?.[x] ?? '#');
    const topRows = Array<number>(ART_RES).fill(AP);
    const nFace = Math.floor(WALL_H / AP), faceRows = [...Array<number>(nFace).fill(AP), ...(WALL_H > nFace * AP ? [WALL_H - nFace * AP] : [])];
    for (const p of gateTiles) {
      // Its run: north to south where it joins a gate or stands between walls that way, else west to east.
      const alongX = !(isGate(p.x, p.y - 1) || isGate(p.x, p.y + 1) || (solid(p.x, p.y - 1) && solid(p.x, p.y + 1)));
      const top = alongX ? gateTop(true, isGate(p.x - 1, p.y), isGate(p.x + 1, p.y)) : gateTop(false, isGate(p.x, p.y - 1), isGate(p.x, p.y + 1));
      paintCells(ground, p.x * B, p.y * B, topRows, top);
      const piece = new Container(), body = new Graphics(), mask = new Graphics();
      piece.position.set(p.x * B, (p.y + 1) * B);
      piece.zIndex = (p.y + 1) * B - 1 - 1e-6;
      paintCells(body, 0, -B - WALL_H, topRows, top);
      if (!solid(p.x, p.y + 1)) paintCells(body, 0, -WALL_H, faceRows, gateFace(isGate(p.x - 1, p.y), isGate(p.x + 1, p.y)));
      // Nothing below the ground shows, so the gate sinks into it.
      mask.rect(0, -B - WALL_H, B, B + WALL_H).fill(0xffffff);
      piece.addChild(body, mask);
      body.mask = mask;
      ctx.sorted.addChild(piece);
      gatePieces.push({ piece, body });
    }
    if (gateTiles.length) {
      const only = new World(W, H);
      for (const p of gateTiles) only.set(p.x, p.y, Tile.Wall);
      gateShadow = buildWallShadows(only);
      shade.addChild(gateShadow);
    }
  };

  /** Lays level n: its tiles, its look and its guards. */
  const lay = (n: number) => {
    laid = n;
    L = LEVELS[n];
    layTiles(world, L);
    cache = find(L, 'G')[0];
    gateTiles = find(L, '=');
    pad = new Set(find(L, 'S').map(key));
    clusters = bushClusters(world);
    drawGround();
    gem.position.set((cache.x + 0.5) * B, (cache.y + 0.72) * B);
    gem.zIndex = gem.y;

    for (const gd of guards) {
      gd.sprite.destroy(); gd.mark.destroy(); gd.bar.destroy(); gd.view.layer.destroy({ children: true });
      if (gd.ward) { gd.ward.figure.body.destroy({ children: true }); gd.ward.figure.shadow.destroy(); gd.ward.mark.destroy(); gd.ward.bar.destroy(); }
    }
    guards = L.guards.map((def, i) => {
      const sprite = chars(def.sprite);
      ctx.sorted.addChild(sprite);
      const solid = new Graphics(), edge = new Graphics(), stripes = new Container(), layer = new Container();
      layer.addChild(solid, stripes, edge);
      sightLayer.addChild(layer);
      let ward: Ward | null = null;
      if (def.ward) {
        // The start island's ward, its orb in its guard's colour.
        const figure = wardFigure(atlases, orbRamp(def.color));
        ctx.sorted.addChild(figure.body);
        ctx.shadows.addChild(figure.shadow);
        ward = { tile: { ...def.ward }, figure, phase: i * 0.37, sight: new Set(), area: new Set(), ...mark() };
      }
      const start = { x: def.route[0].x, y: def.route[0].y };
      return {
        def, sprite, ...mark(), tile: { ...start }, from: { ...start }, t: 1, dur: 1, facing: 1, route: def.route, leg: 0, waitUntil: 0,
        state: 'patrol' as State, meter: 0, lastSeen: null, probe: null, lost: false, searchUntil: 0, lookAt: 0,
        eye: { ...start }, sight: new Set<number>(), area: new Set<number>(), ward, wardTo: null, seer: null,
        // Each guard's stripes a quarter period on from the last one's, so overlapping guards' interleave.
        view: { layer, solid, stripes, edge, shift: (i * STRIPE_PERIOD) / 4, dirty: true },
      };
    });
  };

  // ------------------------------------------------ sight
  /** What a viewer on `o` sees within `r`, and its whole square (walls left out). */
  const look = (o: Point, r: number, sight: Set<number>, area: Set<number>) => {
    sight.clear(); area.clear();
    const own = cluster(o);
    const opaque = (x: number, y: number) => !world.inBounds(x, y) || world.isWall(x, y) || (world.isBush(x, y) && clusters[y * W + x] !== own);
    computeFov(o.x, o.y, r, opaque, (x, y) => { if (!opaque(x, y)) sight.add(y * W + x); });
    for (let y = o.y - r; y <= o.y + r; y++) for (let x = o.x - r; x <= o.x + r; x++)
      if (world.inBounds(x, y) && !world.isWall(x, y)) area.add(y * W + x);
  };
  const lookAll = () => {
    for (const gd of guards) {
      look(gd.eye, SIGHT, gd.sight, gd.area);
      if (gd.ward) look(gd.ward.tile, WARD_SIGHT, gd.ward.sight, gd.ward.area);
      gd.view.dirty = true;
    }
  };

  /**
   * Each guard's square and its ward's, in its colour: solid where either sees, striped where neither does, and
   * edged with an art pixel's line where the square ends, so each guard's square reads where two overlap. A chasing
   * guard's turns red.
   */
  const drawSight = () => {
    const px = B / ART_RES;
    for (const gd of guards) {
      const v = gd.view, alarmed = gd.state === 'chase', color = alarmed ? CHASE : gd.def.color;
      v.solid.tint = color; v.stripes.tint = color; v.edge.tint = color;
      v.solid.alpha = alarmed ? 0.5 : 0.3;
      v.stripes.alpha = alarmed ? 0.8 : 0.6;
      v.edge.alpha = alarmed ? 0.9 : 0.7;
      if (!v.dirty) continue;
      v.dirty = false;
      const seen = new Set(gd.sight), area = new Set(gd.area);
      if (gd.ward) { for (const i of gd.ward.sight) seen.add(i); for (const i of gd.ward.area) area.add(i); }
      v.solid.clear(); v.edge.clear();
      // The stripe sprites are kept and reused in place, the spares hidden by alpha (a child added, removed or hidden
      // by `visible` would rebuild the layer's draw order too).
      let used = 0;
      const inSquare = (x: number, y: number) => world.inBounds(x, y)
        && (cheb(gd.eye, { x, y }) <= SIGHT || (!!gd.ward && cheb(gd.ward.tile, { x, y }) <= WARD_SIGHT));
      for (const i of area) {
        const tx = i % W, ty = Math.floor(i / W), x = tx * B, y = ty * B;
        if (seen.has(i)) v.solid.rect(x, y, B, B).fill(0xffffff);
        else {
          let st = v.stripes.children[used] as Sprite | undefined;
          if (!st) { st = new Sprite(); st.scale.set(px); v.stripes.addChild(st); }
          st.texture = stripeTexture(tx + ty + v.shift);
          st.position.set(x, y);
          st.alpha = 1;
          used++;
        }
        if (!inSquare(tx - 1, ty)) v.edge.rect(x, y, px, B).fill(0xffffff);
        if (!inSquare(tx + 1, ty)) v.edge.rect(x + B - px, y, px, B).fill(0xffffff);
        if (!inSquare(tx, ty - 1)) v.edge.rect(x, y, B, px).fill(0xffffff);
        if (!inSquare(tx, ty + 1)) v.edge.rect(x, y + B - px, B, px).fill(0xffffff);
      }
      for (let k = used; k < v.stripes.children.length; k++) v.stripes.children[k].alpha = 0;
    }
  };

  // ------------------------------------------------ the run
  let phase: 'ready' | 'running' | 'caught' | 'won' = 'ready';
  let t0 = 0, clock = 0, spotted = 0, caughtAt = 0, taken = false, attempts = 1;
  /** The best time on each level, kept across visits (`save.ts`; Infinity, unwon, is kept as null). */
  const kept = ctx.saved.get<unknown[]>('best');
  const best: number[] = LEVELS.map((_, n) => { const v = Array.isArray(kept) ? kept[n] : null; return typeof v === 'number' && v > 0 ? v : Infinity; });
  let hiddenNow = false;

  /** The gate drawn `gateK` of the way sunk, eased; gone from the sorted layer once flush, leaving its plate. */
  const drawGate = () => {
    const e = gateK * gateK * (3 - 2 * gateK);
    for (const { piece, body } of gatePieces) { body.y = WALL_H * e; piece.visible = gateK < 1; }
    if (gateShadow) gateShadow.alpha = 1 - e;
  };
  /** Shut at once (a restart), or opening: the tiles walkable now, the gate sinking over GATE_SINK. */
  const setGate = (open: boolean) => {
    for (const p of gateTiles) world.set(p.x, p.y, open ? Tile.Ground : Tile.Wall);
    gateTo = open ? 1 : 0;
    if (!open) gateK = 0;
    drawGate();
  };
  const restart = (again: boolean) => {
    const n = Math.min(Math.max(0, ctx.arcade.level()), LEVELS.length - 1);
    if (n !== laid) { lay(n); attempts = 1; } else if (again) attempts++;
    phase = 'ready'; clock = 0; spotted = 0; taken = false; gem.visible = true;
    setGate(false);
    for (const gd of guards) {
      const s = gd.def.route[0];
      Object.assign(gd, {
        tile: { x: s.x, y: s.y }, from: { x: s.x, y: s.y }, eye: { x: s.x, y: s.y }, t: 1, route: gd.def.route, leg: 0, waitUntil: 0,
        state: 'patrol', meter: 0, lastSeen: null, probe: null, lost: false, seer: null, wardTo: null,
      });
      if (gd.ward && gd.def.ward) gd.ward.tile = { ...gd.def.ward };
    }
    lookAll();
  };

  /**
   * The first king step from `from` toward `goal` (to within `within`), over walkable tiles no other guard holds:
   * 'here' if already there, 'stuck' if no way is open now. Bushes are walked only with `bushes`, or within the bush
   * the guard stands in (so it can always get out).
   */
  const stepTo = (gd: Guard, goal: Point, within: number, bushes: boolean): Point | 'here' | 'stuck' => {
    const from = gd.tile;
    if (cheb(from, goal) <= within) return 'here';
    const held = new Set<number>();
    for (const o of guards) if (o !== gd) { held.add(key(o.tile)); if (o.t < 1) held.add(key(o.from)); }
    const own = cluster(from);
    const prev = new Map<number, number>([[key(from), -1]]), queue = [from];
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i];
      if (cheb(p, goal) <= within) {
        let k = key(p);
        while (prev.get(k) !== key(from)) k = prev.get(k)!;
        return { x: k % W, y: Math.floor(k / W) };
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const q = { x: p.x + dx, y: p.y + dy }, kq = key(q);
        if (prev.has(kq) || !world.walkable(q.x, q.y) || held.has(kq)) continue;
        // No cutting a wall's corner.
        if (dx && dy && (!world.walkable(p.x + dx, p.y) || !world.walkable(p.x, p.y + dy))) continue;
        if (!bushes && world.isBush(q.x, q.y) && clusters[kq] !== own && !(q.x === goal.x && q.y === goal.y)) continue;
        prev.set(kq, key(p));
        queue.push(q);
      }
    }
    return 'stuck';
  };
  const go = (gd: Guard, to: Point, dur: number) => {
    if (to.x !== gd.tile.x) gd.facing = Math.sign(to.x - gd.tile.x);
    gd.from = gd.tile; gd.tile = to; gd.t = 0;
    gd.dur = dur * (to.x !== gd.from.x && to.y !== gd.from.y ? 1.3 : 1);
  };
  /** The route's nearest waypoint, to take up again. */
  const rejoin = (gd: Guard) => {
    let n = 0;
    gd.route.forEach((w, i) => { if (cheb(w, gd.tile) < cheb(gd.route[n], gd.tile)) n = i; });
    gd.leg = n;
  };

  const fmt = (s: number) => s.toFixed(1);
  const drawHud = () => {
    // Only what the garden doesn't show: the level, the clock and the try. Being seen, chased or hidden shows on the
    // map, and the gems' going from the cache.
    hud.set([`${LEVELS.length > 1 ? `${ink(`LEVEL ${laid + 1}`, INK.dim)}   ` : ''}TIME ${fmt(clock)}   ${ink(`TRY ${attempts}`, INK.dim)}`]);
    if (phase === 'won') banner.set('ESCAPED WITH THE GEMS');
    else if (phase === 'caught') banner.set('CAUGHT!', [], INK.red);
    else banner.set(null);
  };

  restart(false);

  const scene: RoomScene & { hedge: unknown } = {
    entry: { ...find(LEVELS[0], 'S')[0], facing: 1 },
    camera: { hold: { x0: 0, y0: 0, x1: W * B, y1: H * B }, margin: 3 * B, bounds: { x0: -B, y0: -B, x1: (W + 1) * B, y1: (H + 1) * B } },
    // Following Tavi, close enough to read the sprites, held inside the garden (and a little round it).
    view: p => {
      const hh = (VIEW_TILES * B) / ZOOM / 2, hw = hh * (window.innerWidth / Math.max(1, window.innerHeight));
      const axis = (at: number, lo: number, hi: number, half: number) => (hi - lo <= 2 * half ? (lo + hi) / 2 : Math.min(Math.max(at, lo + half), hi - half));
      // The strip covers the top of the screen: room above the garden for it.
      return { x: axis(p.x, 0, W * B, hw), y: axis(p.y - 0.4 * B, -1.6 * B, (H + 0.3) * B, hh), zoom: ZOOM };
    },
    minigame: {
      champion: 'Tavi',
      combat: false,
      held: () => phase === 'caught' || phase === 'won',
      overview: () => ({ x0: 0, y0: 0, x1: W * B, y1: H * B }),
      start(again) {
        restart(again);
        hud.show(true);
        const s = find(L, 'S')[0];
        return { x: s.x, y: s.y, facing: L.facing };
      },
      stop() { hud.show(false); banner.set(null); },
      key(k, repeat) {
        if (k !== 'r') return false;
        if (!repeat) ctx.arcade.restart();
        return true;
      },
    },
    // For scripted checks: the run and the guards.
    hedge: {
      get phase() { return phase; }, get spotted() { return spotted; }, get taken() { return taken; }, get clock() { return clock; },
      get attempts() { return attempts; }, get level() { return laid; },
      get raw() { return guards; },
      guards: () => guards.map(gd => ({
        x: gd.tile.x, y: gd.tile.y, eye: { ...gd.eye }, state: gd.state, meter: gd.meter, sees: gd.seer !== null, seer: gd.seer, moving: gd.t < 1, leg: gd.leg,
        waiting: gd.waitUntil, sight: [...gd.sight], area: [...gd.area], ward: gd.ward ? { ...gd.ward.tile, sight: [...gd.ward.sight] } : null,
      })),
      hidden: () => hiddenNow,
      cluster: (x: number, y: number) => cluster({ x, y }),
      ascii: hedgeAscii,
    },
    update({ dt, time }) {
      const p = ctx.playerTile(), pk = key(p);
      if (gateK < gateTo) { gateK = Math.min(gateTo, gateK + dt / GATE_SINK); drawGate(); }

      // The beat over, the game-over overlay (once: it holds the game until Restart).
      if (phase === 'caught' && time - caughtAt >= CAUGHT_BEAT) { banner.set(null); ctx.arcade.fail('Caught!', `Time ${fmt(clock)}. Spotted ${spotted} ${spotted === 1 ? 'time' : 'times'}.`); return; }
      if (phase === 'ready' && !isStart(p)) { phase = 'running'; t0 = time; }
      if (phase === 'running') clock = time - t0;

      // The cache: the gate opens, and the guards take their routes and wards for the way out.
      if (phase === 'running' && !taken && p.x === cache.x && p.y === cache.y) {
        taken = true; gem.visible = false; setGate(true);
        for (const gd of guards) {
          if (gd.def.after) { gd.route = gd.def.after; if (gd.state === 'patrol') gd.state = 'return'; rejoin(gd); }
          if (gd.def.wardAfter) gd.wardTo = { ...gd.def.wardAfter };
        }
        lookAll();
      }
      if (phase === 'running' && taken && isStart(p)) {
        phase = 'won';
        const before = best[laid];
        best[laid] = Math.min(before, clock);
        if (clock < before) ctx.saved.set('best', best.map(v => (Number.isFinite(v) ? v : null)));
        ctx.arcade.win([
          `Time ${fmt(clock)} s`,
          spotted ? `Spotted ${spotted} ${spotted === 1 ? 'time' : 'times'}` : ink('Never spotted', INK.green),
          ...(before === Infinity ? [] : clock < before ? [ink('New best', INK.green)] : [ink(`Best ${fmt(before)} s`, INK.dim)]),
        ]);
      }

      const live = phase === 'running' || phase === 'ready';
      for (const gd of guards) {
        // Moving: it sees from the tile it is past halfway to.
        if (gd.t < 1) gd.t = Math.min(1, gd.t + dt / gd.dur);
        const eye = gd.t >= 0.5 ? gd.tile : gd.from;
        if (eye.x !== gd.eye.x || eye.y !== gd.eye.y) { gd.eye = { ...eye }; look(gd.eye, SIGHT, gd.sight, gd.area); gd.view.dirty = true; }
        // Its ward placed anew once it is within reach of the spot: the old one gone.
        if (gd.ward && gd.wardTo && gd.t >= 1 && cheb(gd.tile, gd.wardTo) <= WARD_REACH) {
          gd.ward.tile = gd.wardTo; gd.wardTo = null;
          look(gd.ward.tile, WARD_SIGHT, gd.ward.sight, gd.ward.area);
          gd.view.dirty = true;
        }
        // Seeing the player, itself or through its ward.
        gd.seer = !live ? null : gd.sight.has(pk) ? 'self' : gd.ward?.sight.has(pk) ? 'ward' : null;
        const seen = gd.seer !== null;
        if (seen) gd.meter = Math.min(1, gd.meter + dt / GRACE);
        else if (gd.state !== 'chase') gd.meter = Math.max(0, gd.meter - dt / 1.2);
        if (seen && gd.meter >= 1) {
          if (gd.state !== 'chase') spotted++;
          gd.state = 'chase';
          gd.lastSeen = { ...p }; gd.lost = false;
        }
        // A chaser that has just lost them: if they stepped into a bush from where it last saw them, it saw that.
        if (gd.state === 'chase' && !seen && !gd.lost) {
          gd.lost = true;
          gd.probe = gd.lastSeen && world.isBush(p.x, p.y) && cheb(p, gd.lastSeen) <= 1 ? { ...p } : null;
        }
        // Next to it and in its own sight: caught, whether it had noticed or not. A chaser its ward shows them to
        // catches them too.
        if ((gd.seer === 'self' || (seen && gd.state === 'chase')) && cheb(gd.tile, p) <= 1 && phase === 'running') {
          if (gd.state !== 'chase') spotted++;
          gd.state = 'chase'; gd.meter = 1;
          phase = 'caught'; caughtAt = time;
        }
        if (!live || gd.t < 1) continue;
        // Deciding the next step.
        if (gd.state === 'chase') {
          if (!seen) { gd.state = 'search'; gd.searchUntil = Infinity; }
          else {
            const s = stepTo(gd, p, 1, true);
            if (typeof s === 'object') go(gd, s, CHASE_STEP);
            continue;
          }
        }
        if (gd.state === 'search') {
          if (gd.searchUntil === Infinity) {
            // To where it last saw them, then into the bush it saw them step into.
            const goal = gd.lastSeen ?? gd.probe;
            if (goal) {
              const s = stepTo(gd, goal, 0, true);
              if (typeof s === 'object') { go(gd, s, SEARCH_STEP); continue; }
              if (goal === gd.lastSeen) { gd.lastSeen = null; if (gd.probe) continue; }
            }
            gd.probe = null; gd.searchUntil = time + SEARCH; gd.lookAt = time;
          }
          // Looking round where it lost them.
          if (time >= gd.lookAt) { gd.facing = -gd.facing; gd.lookAt = time + 0.7; }
          if (time < gd.searchUntil) continue;
          gd.state = 'return'; gd.meter = 0; rejoin(gd);
        }
        const w = gd.route[gd.leg];
        const s = stepTo(gd, w, 0, false);
        if (typeof s === 'object') { go(gd, s, gd.state === 'return' ? RETURN_STEP : PATROL_STEP); continue; }
        if (s === 'stuck') continue;
        if (gd.state === 'return') { gd.state = 'patrol'; gd.waitUntil = time + w.wait; }
        if (gd.waitUntil === 0) gd.waitUntil = time + w.wait;
        if (time >= gd.waitUntil) { gd.leg = (gd.leg + 1) % gd.route.length; gd.waitUntil = 0; }
      }
      hiddenNow = live && world.isBush(p.x, p.y) && !guards.some(gd => gd.seer);

      // Drawing the guards, their wards, their marks and their sight.
      const head = (x: number, y: number) => ({ x: (x + 0.5) * B, y: (y - 0.55) * B });
      const meter = (m: Text, bar: Graphics, at: Point, gd: Guard, on: boolean) => {
        m.position.set(at.x, at.y);
        // The bar redrawn only when what it draws changes: a Graphics' clear() rebuilds the draw order even when empty.
        const fill = on && gd.state !== 'chase' && gd.state !== 'search' ? gd.meter : 0, last = barDrawn.get(bar);
        if (!last || last.fill !== fill || (fill > 0 && (last.x !== at.x || last.y !== at.y))) {
          bar.clear();
          if (fill > 0) {
            // The filling meter beside it.
            const bx = at.x + 16, by = at.y - 4, h = 34;
            bar.rect(bx, by - h, 8, h).fill({ color: 0x000000, alpha: 0.7 });
            bar.rect(bx + 1, by - 1 - (h - 2) * fill, 6, (h - 2) * fill).fill(0xffe070);
          }
          if (last) { last.fill = fill; last.x = at.x; last.y = at.y; } else barDrawn.set(bar, { fill, x: at.x, y: at.y });
        }
        if (!on) { m.alpha = 0; return; }
        if (gd.state === 'chase') { m.text = '!'; m.style.fill = 0xff3030; m.alpha = 1; }
        else if (gd.state === 'search') { m.text = '?'; m.style.fill = 0xffb040; m.alpha = 1; }
        else if (gd.meter > 0) {
          m.text = '!'; m.style.fill = 0xffe070; m.alpha = 0.35 + 0.65 * gd.meter;
        } else m.alpha = 0;
      };
      for (const gd of guards) {
        const e = gd.t, x = gd.from.x + (gd.tile.x - gd.from.x) * e, y = gd.from.y + (gd.tile.y - gd.from.y) * e;
        const hop = Math.sin(Math.PI * e) * B * 0.12 * (e < 1 ? 1 : 0);
        gd.sprite.position.set((x + 0.5) * B, (y + 0.72) * B - hop);
        gd.sprite.scale.x = gd.facing * (B / 40);
        gd.sprite.zIndex = (y + 0.72) * B;
        // The filling meter over whoever sees: the ward while only it does. A chase or a search shows over the guard.
        meter(gd.mark, gd.bar, head(x, y), gd, gd.seer !== 'ward' || gd.state === 'chase' || gd.state === 'search');
        const wd = gd.ward;
        if (wd) {
          wd.figure.rest(time, (wd.tile.x + 0.5) * B, (wd.tile.y + 0.72) * B, wd.phase);
          wd.figure.body.zIndex = (wd.tile.y + 0.72) * B;
          meter(wd.mark, wd.bar, head(wd.tile.x, wd.tile.y - 0.6), gd, gd.seer === 'ward');
        }
      }
      drawSight();
      drawHud();
    },
  };
  return scene;
}
