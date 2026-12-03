import { hash, valueNoise } from '../noise';
import { despeckle, Raster } from '../pixelart';
import { BLUE, BRONZE, DARK, GOLD, MARBLE, TERRA } from './amphitheatre';
import { GEM, GREEN, IRON } from './apparatus';
import { WOOD as OUTSIDE } from './chamber';

/**
 * The painter's workshop painted at the ground's 25 art pixels a tile, as solids drawn from the front in the game's
 * projection (a height of z draws z higher), as the lab and the war room are. A half-timbered room: oak posts and a
 * top plate frame warm plaster over sage beadboard; a deep-silled window of nine panes onto the glacier at sunset in
 * the west bay, a brick fireplace under an oak mantel in the east one. Honey boards laid in staggered lengths, worn
 * pale on the walk from the door; a kilim under the easel with one corner kicked over, and a braided rug before the
 * hearth lapping onto it. Painted in full daylight colours: `studio-light.ts` lights it. The room records where each
 * pixel's surface is (`groundY`, `z`, `normal`) and what glows (the window's glass).
 */
export const P = 25;
/** Canvas, tiles. */
export const W = 23, H = 14;
export const CW = W * P, CH = H * P;

/** Quiet surfaces for the easel and the lecterns, so the canvas and the books carry the colour. */
export const WOOD = [0xe8c79b, 0xcda779, 0xb48a60, 0x916947, 0x705139, 0x4c382b, 0x30251f];
/** The floorboards' honey. */
export const HONEY = [0xeccb93, 0xd9b077, 0xc0935d, 0xa2774a, 0x7f5a39, 0x5b3f2a];
/** Oak: the posts, the top plate, the mantel, dark furniture. */
export const OAK = [0xb38a5f, 0x936b46, 0x735035, 0x553a28, 0x3c291e, 0x271b15];
/** The beadboard's sage paint. */
export const SAGE = [0xd4d8ae, 0xb5be91, 0x96a277, 0x788660, 0x5b674c, 0x424b3a];
/** Warm plaster, palest first. */
export const PLASTER = [0xfdf4e3, 0xf4e5c9, 0xe8d4b2, 0xd6bd97, 0xbea27c, 0xa08661];
/** Brick, for the fireplace and where the plaster has fallen. */
export const BRICK = [0xd9946c, 0xbe7350, 0xa05a3f, 0x804432, 0x5f3126, 0x3e211b];
/** The sky through the window at sunset, deepest first, and the snow under it. */
export const SKY = [0x6f7592, 0x9c90a6, 0xc3a5a6, 0xe5b99a, 0xf7d6a4];
export const SNOW = [0xffe8c2, 0xeed2b6, 0xbdb0b6, 0x8c8ca2];
/** Cream paint, for the window. */
export const SASH = [0xfffaf0, 0xf0e8d8, 0xd8ccb8, 0xb3a58f];
/** The braided rug's undyed rope. */
const LINEN_RUG = [0xfbf1dc, 0xeedcbc, 0xdcc39c, 0xc2a57e, 0xa48863];
/** The greens palest first. */
export const LEAF = [...GREEN].reverse();

/** The side walls' inner faces; the north wall's depth. */
export const SIDE = [85, 490] as const;
const THICK = 10;
/** The north wall's face row and height. */
export const NORTH = { face: 149, h: 140 };
/** The low south wall, a band of light oak planks as the house's outside, and its door. */
export const SOUTH = { y0: 300, y1: 308, door: [250, 325] as const, h: 1 };
/** The beadboard's height. */
const WAINSCOT = 34;
/** The window's glass (ends exclusive), the frame round it, and its bars: two each way, each 2 wide. */
export const WINDOW = { x0: 104, x1: 192, z0: 42, z1: 114, frame: 3, bars: [28, 58], rails: [23, 47] };
/** The sill under it, standing `d` rows out from the wall. */
export const SILL = { x0: 96, x1: 200, d: 6, z0: 36, z1: 40 };
/** The two oak posts, west and east of the middle bay, and the top plate's lowest row. */
export const POSTS: readonly (readonly [number, number])[] = [[198, 206], [388, 396]];
export const BEAM = 127;
/**
 * The fireplace: its brick surround, the arched opening (where the fire burns) and its crown, the mantel's span,
 * height and depth, and the hearth stone before it on the floor (ground rows).
 */
export const HEARTH = { x0: 415, x1: 471, z: 38, open: [427, 459] as const, openZ: 28, mantel: [409, 477] as const, mantelZ: [38, 44] as const, mantelD: 6, slab: [150, 161] as const };
/** The kilim under the easel; the braided rug before the hearth, a stadium of `r` round a run of 2 `half` across. */
export const RUG = { x0: 204, x1: 410, y0: 190, y1: 256 };
export const OVAL = { cx: 400, cy: 212, half: 22, r: 22 };
/** The kicked-over corner of the kilim: its fold runs this far from the south-east corner. */
const FOLD = 13;
/** The sun's direction: east and south per pixel it falls, low in the west-north-west. */
export const SUN = { sx: 0.65, sy: 1 };

/** Whether the window's glass is at (x, z), between its bars: the light comes in there. */
export function pane(x: number, z: number): boolean {
  const { x0, x1, z0, z1, bars, rails } = WINDOW;
  if (x < x0 || x >= x1 || z < z0 || z >= z1) return false;
  const u = x - x0, v = z - z0;
  return !bars.some(b => u === b || u === b + 1) && !rails.some(b => v === b || v === b + 1);
}

const Part = { Void: 0, Floor: 1, Wall: 2, Low: 3, Sill: 4, Mantel: 5 } as const;
type Part = (typeof Part)[keyof typeof Part];

const inDoor = (x: number) => x >= SOUTH.door[0] && x < SOUTH.door[1];

/** What solid is at a point, if any. */
function solid(x: number, gy: number, z: number): Part {
  if (z < 0 || gy < 0 || gy >= CH || x < SIDE[0] - 9 || x >= SIDE[1] + 9) return Part.Void;
  if (gy >= SOUTH.y1) return inDoor(x) && z === 0 ? Part.Floor : Part.Void;
  if (x < SIDE[0] || x >= SIDE[1]) return z < NORTH.h ? Part.Wall : Part.Void;
  if (gy <= NORTH.face) return gy > NORTH.face - THICK && z < NORTH.h ? Part.Wall : Part.Void;
  if (gy >= SOUTH.y0) {
    if (inDoor(x)) return z === 0 ? Part.Floor : Part.Void;
    return z < SOUTH.h ? Part.Low : Part.Void;
  }
  const out = gy - NORTH.face;
  if (out <= SILL.d && x >= SILL.x0 && x < SILL.x1 && z >= SILL.z0 && z <= SILL.z1) return Part.Sill;
  if (out <= HEARTH.mantelD && x >= HEARTH.mantel[0] && x < HEARTH.mantel[1] && z >= HEARTH.mantelZ[0] && z <= HEARTH.mantelZ[1]) return Part.Mantel;
  return z === 0 ? Part.Floor : Part.Void;
}

/** A solid lifted out of the painting to sort with the sprites: its pixels, where they go, and its north edge. */
export interface Occluder { canvas: HTMLCanvasElement; x0: number; y0: number; north: number }

export interface StudioArt {
  base: HTMLCanvasElement;
  occluders: Occluder[];
  /** Where each pixel's surface is: its ground row (-1 for none), height, and facing (x east, y south, z up). */
  groundY: Int16Array; z: Int16Array; normal: Float32Array;
  /** Pixels that give their own light: the window's glass. */
  glow: { x: number; y: number }[];
  /** Each pixel's share of the ambient, 0 to 1: less in the corners, under the top plate and in the fireplace. */
  share: Float32Array;
}

/** A tone `d` steps along a ramp from index `i`, held to it. */
const step = (ramp: readonly number[], i: number, d = 0) => ramp[Math.max(0, Math.min(ramp.length - 1, i + d))];

/** The workshop painted. `flat`: no wear, splashes or noise, for the audit's checks. */
export function paintStudio(flat = false): StudioArt {
  const out = new Raster(CW, CH);
  const groundY = new Int16Array(CW * CH).fill(-1), zs = new Int16Array(CW * CH), normal = new Float32Array(CW * CH * 3);
  const glow: StudioArt['glow'] = [];

  // ------------------------------------------------ the floor
  // Boards ten rows wide, east to west, in lengths staggered row by row; a knot here and there, grain in streaks.
  const ROWS = Math.ceil(CH / 10), board = new Int32Array(ROWS * CW), seam = new Uint8Array(ROWS * CW), start = new Int32Array(ROWS * CW);
  for (let row = 0; row < ROWS; row++) {
    let x = -Math.floor(hash(row, 0, 60) * 120), id = 0;
    while (x < CW) {
      const len = 46 + Math.floor(hash(row, id, 61) * 96);
      for (let k = 0; k < len; k++) if (x + k >= 0 && x + k < CW) { board[row * CW + x + k] = row * 64 + id; seam[row * CW + x + k] = k === 0 ? 1 : 0; start[row * CW + x + k] = x; }
      x += len; id++;
    }
  }
  /** How worn the boards are: along the walk from the door to the easel's front and the books. */
  const wear = (x: number, gy: number) => {
    const seg = (ax: number, ay: number, bx: number, by: number, r: number) => {
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (gy - ay) * dy) / (dx * dx + dy * dy)));
      return Math.max(0, 1 - Math.hypot(x - ax - t * dx, gy - ay - t * dy) / r);
    };
    return Math.max(seg(287, 300, 287, 262, 30), seg(287, 268, 175, 268, 22), seg(287, 268, 395, 250, 22));
  };
  const boards = (x: number, gy: number): number => {
    const row = Math.floor(gy / 10), v = gy % 10, b = board[row * CW + x], h1 = hash(b, 7, 62);
    if (v === 9 || seam[row * CW + x]) return HONEY[4];
    let tone = h1 < 0.2 ? 1 : h1 > 0.84 ? 3 : 2;
    if (flat) return HONEY[tone];
    // Worn pale where feet go.
    const worn = wear(x, gy) > 0.15 && valueNoise(x / 7, gy / 4, 66) < wear(x, gy) * 0.9;
    if (worn) return HONEY[Math.max(0, tone - 1)];
    if (v === 0) return HONEY[Math.max(0, tone - 1)];
    // A knot: an eye two rows tall, ringed.
    if (hash(b, 9, 62) < 0.35 && (v === 4 || v === 5)) {
      const kx = start[row * CW + x] + 10 + Math.floor(hash(b, 8, 62) * 30), d = x - kx;
      if (d >= -2 && d < 2) return HONEY[d === -1 || d === 0 ? 4 : 3];
    }
    // Grain: darker streaks along the board.
    if (v >= 2 && v <= 7 && valueNoise(x / 11, b * 5.3 + v * 0.55, 67) > 0.74) tone++;
    return HONEY[Math.min(4, tone)];
  };
  /** The kilim: fringed ends, a border of small diamonds between gilt rules, three stepped medallions on madder. */
  const kilim = (x: number, gy: number): number => {
    const w = RUG.x1 - RUG.x0, h = RUG.y1 - RUG.y0, u = x - RUG.x0, v = gy - RUG.y0;
    if (u < 3 || u >= w - 3) return v % 2 ? MARBLE[1] : MARBLE[3];
    const e = Math.min(u - 3, v, w - 4 - u, h - 1 - v);
    if (e === 0) return TERRA[4];
    if (e === 1 || e === 5) return GOLD[3];
    if (e < 5) {
      const along = (e === Math.min(v, h - 1 - v) ? u : v) % 8, d = Math.abs(along - 4) + Math.abs(e - 3);
      return d <= 1 ? GOLD[1] : TERRA[3];
    }
    if (e === 6) return TERRA[4];
    // Stepped medallions down the field's middle, small crosses between them.
    const cv = Math.abs(v - (h - 1) / 2);
    for (const cu of [w / 2 - 66, w / 2, w / 2 + 66]) {
      const d = Math.abs(u + 0.5 - cu) + cv;
      if (d < 4) return GOLD[1];
      if (d < 9) return BLUE[3];
      if (d < 10) return MARBLE[1];
      if (d < 14) return BLUE[4];
      if (d < 18) return d < 15 ? GOLD[2] : TERRA[3];
    }
    const mu = (u - w / 2 + 64 + 660) % 66, mv = Math.abs(v - (h - 1) / 2);
    if (mv > 12 && mv < 18 && ((mu >= 30 && mu <= 32 && Math.abs(mv - 15) <= 1) || (mu === 31 && Math.abs(mv - 15) <= 2) || (Math.abs(mu - 31) <= 2 && mv > 14 && mv < 16))) return MARBLE[1];
    return TERRA[2];
  };
  /** The braided rug: rings of rope three pixels wide, each a colour, twilled. */
  const RING = [TERRA, GOLD, LINEN_RUG, SAGE, TERRA, OAK, GOLD];
  const RING_TONE = [3, 3, 2, 3, 2, 2, 2];
  const braided = (x: number, gy: number): number => {
    const dx = x + 0.5 - OVAL.cx, dy = gy + 0.5 - OVAL.cy, run = Math.max(0, Math.abs(dx) - OVAL.half), d = Math.hypot(run, dy);
    const ring = Math.floor((OVAL.r - d) / 3), across = Math.floor(OVAL.r - d) % 3;
    if (ring <= 0) return ring === 0 && across === 0 ? TERRA[4] : TERRA[3];
    const k = (ring - 1) % RING.length, s = Math.abs(dx) <= OVAL.half ? dx : Math.sign(dx) * OVAL.half + Math.atan2(dy, run) * d * Math.sign(dx);
    const tick = (Math.floor(s + (dy < 0 ? 0 : 50)) + across) % 3 === 0;
    return step(RING[k], RING_TONE[k], tick ? 1 : 0);
  };
  const inOval = (x: number, gy: number) => Math.hypot(Math.max(0, Math.abs(x + 0.5 - OVAL.cx) - OVAL.half), gy + 0.5 - OVAL.cy) < OVAL.r;
  const floor = (x: number, gy: number): number => {
    if (inOval(x, gy)) return braided(x, gy);
    if (x >= RUG.x0 && x < RUG.x1 && gy >= RUG.y0 && gy < RUG.y1) {
      // The south-east corner kicked over: boards where it lay, its back folded onto the rug beside.
      const a = RUG.x1 - 1 - x, b = RUG.y1 - 1 - gy;
      if (!flat && a + b < FOLD) return boards(x, gy);
      if (!flat && a + b <= 2 * FOLD && a <= FOLD && b <= FOLD) {
        if (a === FOLD || b === FOLD) return MARBLE[4];
        if (a + b === FOLD) return MARBLE[0];
        // The back: undyed weave, the pattern ghosting through.
        return (x + gy) % 4 === 0 ? MARBLE[3] : MARBLE[2];
      }
      if (!flat && a + b <= 2 * FOLD + 1 && (a === FOLD + 1 || b === FOLD + 1) && Math.max(a, b) <= FOLD + 1) return TERRA[4];
      return kilim(x, gy);
    }
    return boards(x, gy);
  };

  // ------------------------------------------------ the north wall
  const post = (u: number, w: number, x: number, z: number): number => {
    if (z < 3) return OAK[4];
    if (u === 0) return OAK[3];
    if (u === 1) return OAK[1];
    if (u >= w - 2) return u === w - 1 ? OAK[4] : OAK[3];
    // A peg where it meets the top plate.
    if (z >= BEAM - 6 && z < BEAM - 3 && u >= 3 && u <= 4) return OAK[4];
    return !flat && valueNoise(x * 1.7, z / 9, 68) > 0.72 ? OAK[3] : OAK[2];
  };
  const beam = (x: number, z: number): number => {
    const v = z - BEAM, top = NORTH.h - 1 - BEAM;
    if (v === 0) return OAK[4];
    if (v === 1) return OAK[3];
    if (v === top) return OAK[2];
    if (v === top - 1) return OAK[1];
    return !flat && valueNoise(x / 14, v * 1.3, 69) > 0.7 ? OAK[3] : OAK[2];
  };
  const beadboard = (x: number, z: number): number => {
    if (z < 4) return z === 3 ? SAGE[3] : SAGE[4];
    if (z === WAINSCOT) return SAGE[0];
    if (z === WAINSCOT - 1) return SAGE[1];
    if (z === WAINSCOT - 2) return SAGE[4];
    const u = (x - SIDE[0]) % 7;
    return u === 0 ? SAGE[4] : u === 1 ? SAGE[1] : SAGE[2];
  };
  /** Where the plaster has fallen low in the middle bay, by the east post: bricks behind a broken edge. */
  const BARE = { x: 372, z: 50, rx: 13, rz: 7 };
  const bare = (x: number, z: number) => !flat && Math.hypot((x - BARE.x) / BARE.rx, (z - BARE.z) / BARE.rz) + (valueNoise(x / 4, z / 3, 70) - 0.5) * 0.5 < 1;
  const bricks = (x: number, z: number, off = 0): number => {
    const course = Math.floor(z / 4), cz = z % 4, cu = (x + off + (course % 2) * 4) % 8;
    if (cz === 3 || cu === 7) return 0x9c8b7a;
    const id = Math.floor((x + off + (course % 2) * 4) / 8);
    return step(BRICK, 2, (hash(id, course, 71) < 0.3 ? 1 : hash(id, course, 72) < 0.2 ? -1 : 0) + (cz === 0 ? -1 : 0));
  };
  /** Hairline cracks in the plaster: short wandering runs from a few starts. */
  const cracks = new Set<number>();
  if (!flat) for (const [sx, sz, len, seed] of [[214, 118, 16, 1], [470, 112, 12, 2], [300, 46, 10, 3], [96, 122, 9, 4]]) {
    let x = sx, z = sz;
    for (let k = 0; k < len; k++) {
      cracks.add(x * 1000 + z);
      z--;
      if (hash(k, seed, 73) < 0.45) x += hash(k, seed, 74) < 0.5 ? -1 : 1;
    }
  }
  const plaster = (x: number, z: number): number => {
    if (z === BEAM - 1) return PLASTER[3];
    if (z === BEAM - 2) return PLASTER[2];
    if (z === WAINSCOT + 1) return PLASTER[3];
    if (flat) return PLASTER[1];
    if (bare(x, z)) {
      const inner = Math.hypot((x - BARE.x) / (BARE.rx - 2), (z - BARE.z) / (BARE.rz - 2)) + (valueNoise(x / 4, z / 3, 70) - 0.5) * 0.5 < 1;
      return inner ? bricks(x, z) : z > BARE.z ? PLASTER[0] : PLASTER[4];
    }
    if (cracks.has(x * 1000 + z)) return PLASTER[4];
    // Soot over the fireplace, thinning as it rises.
    const soot = HEARTH.mantelZ[1] < z && Math.abs(x - (HEARTH.x0 + HEARTH.x1) / 2) < 24 - (z - 44) * 0.2 && valueNoise(x / 6, z / 5, 75) < 0.55 - (z - 44) / 60;
    if (soot) return PLASTER[3];
    // Grime gathering under the top plate.
    if (z > BEAM - 16 && valueNoise(x / 8, z / 4, 76) < ((z - (BEAM - 16)) / 16) * 0.5) return PLASTER[2];
    const n = valueNoise(x / 26, z / 17, 62);
    return n > 0.68 ? PLASTER[2] : n < 0.22 ? PLASTER[0] : PLASTER[1];
  };
  /** The view through the glass at the window's (u, v): sunset over the glacier, the sun low over far peaks. */
  const SUN_AT = { u: 17, v: 28 };
  const view = (u: number, v: number): number => {
    const ground = 9 + Math.round(2 * Math.sin(u / 11 + 0.6));
    // Firs dark along the snow's edge.
    for (const [cu, th] of [[41, 7], [45, 10], [49, 6], [71, 8], [75, 11], [80, 6]]) {
      const dv = v - ground;
      if (dv >= -1 && dv < th && Math.abs(u - cu) <= Math.floor((th - dv) / 2.4)) return dv < 0 ? DARK[1] : BLUE[5];
    }
    if (v < ground) return v === ground - 1 ? SNOW[0] : v < 3 ? SNOW[2] : SNOW[1];
    const ridge = 17 + Math.round(6 * Math.abs(Math.sin(u / 13 + 0.4)) + 4 * Math.sin(u / 5.3 + 1.2));
    if (v < ridge) {
      const rising = 6 * Math.cos(u / 13 + 0.4) * Math.sign(Math.sin(u / 13 + 0.4)) / 13 + 4 * Math.cos(u / 5.3 + 1.2) / 5.3;
      if (v >= ridge - 2) return SNOW[rising > 0 ? 0 : 2];
      return rising > 0 ? BLUE[1] : BLUE[2];
    }
    const sd = Math.hypot(u - SUN_AT.u, (v - SUN_AT.v) * 1.1);
    if (sd < 4.6) return 0xfff6dc;
    if (sd < 6.4) return 0xffe3a8;
    // Streaks of cloud lit pink from under.
    if (!flat && v > 42 && v < 64 && valueNoise(u / 15, v / 2.3, 77) > 0.71) return v < 52 ? SKY[4] : SKY[3];
    const k = (v - 20) / 11 - Math.max(0, 1 - sd / 26) * 1.3;
    return SKY[4 - Math.max(0, Math.min(4, Math.floor(k + (flat ? 0.5 : (((u & 1) ^ (v & 1)) ? 0.25 : 0.75)))))];
  };
  const windowColour = (x: number, z: number): number => {
    const { x0, x1, z0, z1, frame, bars, rails } = WINDOW;
    if (x < x0 - frame || x >= x1 + frame || z < z0 - frame || z >= z1 + frame) return -1;
    if (x < x0 || x >= x1 || z < z0 || z >= z1) {
      const e = Math.min(x - (x0 - frame), x1 + frame - 1 - x, z - (z0 - frame), z1 + frame - 1 - z);
      return e === 0 ? SASH[3] : e === 1 ? SASH[0] : SASH[2];
    }
    const u = x - x0, v = z - z0;
    const bar = bars.findIndex(b => u === b || u === b + 1), rail = rails.findIndex(b => v === b || v === b + 1);
    if (bar >= 0) return u === bars[bar] ? SASH[0] : SASH[2];
    if (rail >= 0) return v === rails[rail] + 1 ? SASH[0] : SASH[2];
    // Frost in each pane's lower corners.
    const pu0 = [0, ...bars.map(b => b + 2)], pu1 = [...bars, x1 - x0], pv0 = [0, ...rails.map(b => b + 2)];
    const pi = pu0.findIndex((a, i) => u >= a && u < pu1[i]), pj = pv0.findLastIndex(a => v >= a);
    const du = Math.min(u - pu0[pi], pu1[pi] - 1 - u), dv = v - pv0[pj];
    if (!flat && dv + du < 3 + Math.floor(hash(pi, pj, 78) * 3)) return dv + du < 2 ? SNOW[0] : SASH[1];
    return view(u, v);
  };
  /** The fireplace's brick surround, its arched opening and the sooty firebox inside. */
  const archTop = (x: number) => {
    const { open, openZ } = HEARTH, half = (open[1] - open[0]) / 2, d = (x + 0.5 - (open[0] + half)) / half;
    return Math.abs(d) >= 1 ? -1 : openZ - 7 + 7 * Math.sqrt(1 - d * d);
  };
  const hearth = (x: number, z: number): number => {
    const { x0, x1, z: hz, open } = HEARTH;
    if (x < x0 || x >= x1 || z >= hz) return -1;
    const top = archTop(x);
    if (x >= open[0] && x < open[1] && z < top) {
      // The firebox: soot under the arch, firebrick below, the back's courses showing through.
      const below = top - z;
      if (below < 5) return DARK[2];
      return z % 4 === 3 ? DARK[1] : below < 9 ? BRICK[5] : BRICK[4];
    }
    // The arch's crown: a ring of headers, three bricks deep.
    if (x >= open[0] - 3 && x < open[1] + 3) {
      const cx = (open[0] + open[1]) / 2, a = Math.atan2(z - (HEARTH.openZ - 7), x + 0.5 - cx), r = Math.hypot(x + 0.5 - cx, (z - (HEARTH.openZ - 7)) * ((open[1] - open[0]) / 14));
      const half = (open[1] - open[0]) / 2;
      if (z >= HEARTH.openZ - 7 && r >= half && r < half + 4) return Math.floor(a * 7) % 2 ? BRICK[2] : BRICK[1];
    }
    if (x === x0 || x === x1 - 1) return BRICK[3];
    return bricks(x, z, 3);
  };
  const northFace = (x: number, z: number): number => {
    const w = windowColour(x, z);
    if (w >= 0) return w;
    for (const [a, b] of POSTS) if (x >= a && x < b) return post(x - a, b - a, x, z);
    if (z >= BEAM) return beam(x, z);
    const f = hearth(x, z);
    if (f >= 0) return f;
    if (z <= WAINSCOT) return beadboard(x, z);
    return plaster(x, z);
  };
  const isGlass = (x: number, z: number) => x >= WINDOW.x0 && x < WINDOW.x1 && z >= WINDOW.z0 && z < WINDOW.z1;

  const colour = (part: Part, x: number, gy: number, z: number, top: boolean): number => {
    switch (part) {
      case Part.Floor: return floor(x, gy);
      case Part.Wall: {
        if (top) return gy === NORTH.face || x === SIDE[0] - 1 || x === SIDE[1] ? OAK[3] : OAK[5];
        if (x >= SIDE[0] && x < SIDE[1]) return northFace(x, z);
        return z < 4 ? OAK[5] : OAK[4];
      }
      case Part.Low: {
        // Planks laid along it, butted every so often, the edge to the room catching the light, a grain here and there.
        if (x === SOUTH.door[0] - 1 || x === SOUTH.door[1]) return OUTSIDE[3];
        const v = gy - SOUTH.y0, row = v < 4 ? 0 : 1, joint = (x + row * 23) % 47 === 0;
        if (!top || v === SOUTH.y1 - SOUTH.y0 - 1) return OUTSIDE[2];
        if (v === 0) return OUTSIDE[0];
        if (joint || v === 4) return OUTSIDE[2];
        return valueNoise(x / 16, gy * 1.9, 71) > 0.7 ? OUTSIDE[2] : OUTSIDE[1];
      }
      case Part.Sill:
        if (top) return gy === NORTH.face + 1 ? SASH[2] : gy === NORTH.face + SILL.d ? SASH[0] : SASH[1];
        return z === SILL.z1 ? SASH[1] : z === SILL.z0 ? SASH[3] : SASH[2];
      case Part.Mantel:
        if (top) return gy === NORTH.face + HEARTH.mantelD ? OAK[0] : OAK[1];
        return z === HEARTH.mantelZ[1] ? OAK[1] : z === HEARTH.mantelZ[0] ? OAK[4] : (x - HEARTH.mantel[0]) % 23 === 11 && z > HEARTH.mantelZ[0] + 1 ? OAK[3] : OAK[2];
      default: return DARK[4];
    }
  };

  const owner = new Uint8Array(CW * CH);
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    let painted = false;
    for (let gy = Math.min(CH - 1, sy + NORTH.h); gy >= sy; gy--) {
      const z = gy - sy, part = solid(x, gy, z);
      if (!part) continue;
      const top = !solid(x, gy, z + 1), i = sy * CW + x, c = colour(part, x, gy, z, top);
      out.set(x, sy, c);
      owner[i] = part;
      groundY[i] = gy; zs[i] = z;
      normal.set(top ? [0, 0, 1] : [0, 1, 0], i * 3);
      if (part === Part.Wall && !top && gy === NORTH.face && isGlass(x, z)) glow.push({ x, y: sy });
      painted = true;
      break;
    }
    if (!painted) out.set(x, sy, DARK[4]);
  }

  if (!flat) {
    const floorAt = (x: number, sy: number) => x >= 0 && x < CW && sy >= 0 && sy < CH && owner[sy * CW + x] === Part.Floor;
    // ------------------------------------------------ the hearth stone: flags before the fire, a scorch at its lip
    for (let gy = HEARTH.slab[0]; gy < HEARTH.slab[1]; gy++) for (let x = HEARTH.mantel[0] - 2; x < HEARTH.mantel[1] + 2; x++) {
      if (!floorAt(x, gy)) continue;
      const u = x - (HEARTH.mantel[0] - 2), w = HEARTH.mantel[1] - HEARTH.mantel[0] + 4, flag = Math.floor(u / 18);
      const edge = gy === HEARTH.slab[1] - 1 || u === 0 || u === w - 1;
      out.set(x, gy, edge ? 0x6a6056 : u % 18 === 0 ? 0x7f7362 : hash(flag, 1, 80) < 0.5 ? 0xaa9c85 : 0x958871);
    }
    // ------------------------------------------------ paint on the floor: drips round the easel, a few on the rug
    const SPLASH = [TERRA[1], BLUE[2], GOLD[1], LEAF[3], GEM[3], MARBLE[0]];
    for (let k = 0; k < 46; k++) {
      const a = hash(k, 1, 65) * Math.PI * 2, r = 22 + hash(k, 2, 65) ** 1.3 * 70;
      const cx = Math.round(287 + Math.cos(a) * r), cy = Math.round(240 + Math.sin(a) * r * 0.45);
      const c = SPLASH[Math.floor(hash(k, 3, 65) * SPLASH.length)], big = hash(k, 4, 65) < 0.3;
      const blob = big ? [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [2, 1]] : [[0, 0], [1, 0]];
      for (const [dx, dy] of blob) if (floorAt(cx + dx, cy + dy)) out.set(cx + dx, cy + dy, c);
    }
    // Despeckle what the noise left alone, on the boards.
    const labels = new Int32Array(CW * CH).fill(-1);
    for (let i = 0; i < CW * CH; i++) if (owner[i] === Part.Floor && HONEY.includes(out.rgb[i])) labels[i] = out.rgb[i];
    despeckle(labels, CW, CH, 3, l => l === HONEY[4]);
    for (let i = 0; i < CW * CH; i++) if (labels[i] >= 0) out.rgb[i] = labels[i];
    // And on the plaster.
    labels.fill(-1);
    for (let i = 0; i < CW * CH; i++) if (owner[i] === Part.Wall && PLASTER.includes(out.rgb[i])) labels[i] = out.rgb[i];
    despeckle(labels, CW, CH, 3, l => l === PLASTER[4] || l === PLASTER[3]);
    for (let i = 0; i < CW * CH; i++) if (labels[i] >= 0) out.rgb[i] = labels[i];
  }

  const lift = (part: Part, r: { x0: number; x1: number; y0: number; y1: number; h: number }): Occluder => {
    const y0 = Math.max(0, r.y0 - r.h - 2), w = r.x1 - r.x0, h = r.y1 - y0, o = new Raster(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y0 + y) * CW + r.x0 + x;
      if (owner[i] === part && groundY[i] >= r.y0 && groundY[i] < r.y1) o.set(x, y, out.rgb[i]);
    }
    return { canvas: o.canvas(), x0: r.x0, y0, north: r.y0 };
  };
  // The ambient's share: the corners and the floor along the walls take less, the walls less as they rise into the
  // top plate's shade, the fireplace's mouth hardly any.
  const share = new Float32Array(CW * CH);
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    const i = sy * CW + x, gy = groundY[i];
    if (gy < 0) continue;
    const z = zs[i];
    let k = 1;
    if (owner[i] === Part.Low) k = 1;
    if (owner[i] === Part.Wall) k = x < SIDE[0] || x >= SIDE[1] ? 0.55 : 1 - 0.4 * Math.min(1, z / NORTH.h) ** 1.2;
    else if (owner[i] === Part.Floor) {
      const near = Math.min(gy - NORTH.face, x - SIDE[0], SIDE[1] - 1 - x, SOUTH.y0 - gy);
      k = near < 22 ? 0.62 + 0.38 * (near / 22) : 1;
      // Under the sill and the mantel.
      if (gy - NORTH.face <= SILL.d + 2 && x >= SILL.x0 && x < SILL.x1) k *= 0.8;
    }
    if (owner[i] === Part.Wall && x >= HEARTH.open[0] && x < HEARTH.open[1] && z < archTop(x)) k = 0.3;
    share[i] = k;
  }
  return {
    base: out.canvas(),
    // The low wall along the south: whoever walks behind it is hidden.
    occluders: [lift(Part.Low, { x0: 0, x1: CW, y0: SOUTH.y0, y1: SOUTH.y1, h: SOUTH.h })],
    groundY, z: zs, normal, glow, share,
  };
}

/** A ramp step darker, on whichever ramp the colour is from. */
const RAMPS = [WOOD, HONEY, OAK, SAGE, PLASTER, SASH, BRICK, MARBLE, GOLD, BRONZE, TERRA, BLUE, IRON, LEAF];
export function darker(c: number, steps = 1): number {
  for (const r of RAMPS) { const i = r.indexOf(c); if (i >= 0) return r[Math.min(r.length - 1, i + steps)]; }
  return c;
}

// ---------------------------------------------------------------- props


/** A plaque for a wall: a brass plate with a bevel and four pins, 15 by 9. */
export function plaque(): Raster {
  const w = 15, h = 9, r = new Raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const e = Math.min(x, y, w - 1 - x, h - 1 - y);
    r.set(x, y, e === 0 ? (x === 0 || y === 0 ? GOLD[1] : BRONZE[3]) : (x === 1 && y === 1) || (x === w - 2 && y === 1) || (x === 1 && y === h - 2) || (x === w - 2 && y === h - 2) ? BRONZE[3] : y === 3 || y === 5 ? GOLD[3] : GOLD[2]);
  }
  return r;
}

/** A gilt frame round a picture `w` by `h`, 3 wide, lit at its top and west. */
export function giltFrame(w: number, h: number): Raster {
  const r = new Raster(w + 6, h + 6);
  for (let y = 0; y < h + 6; y++) for (let x = 0; x < w + 6; x++) {
    const e = Math.min(x, y, w + 5 - x, h + 5 - y);
    if (e >= 3) continue;
    const litSide = y < 3 && x >= e && x < w + 6 - e || x < 3 && y >= e && y < h + 6 - e;
    r.set(x, y, e === 0 ? BRONZE[3] : e === 1 ? (litSide ? GOLD[0] : GOLD[3]) : litSide ? GOLD[1] : GOLD[2]);
  }
  return r;
}

/**
 * A sheet pinned to the wall: paper with a bar chart in ink, no words, `bars` its values (negative ones hang under a
 * base line), in pairs of colours when `pairs`.
 */
export function chartSheet(bars: number[], scale: number, pairs: boolean): Raster {
  const bw = pairs ? 3 : 2, gap = pairs ? 1 : 1, group = pairs ? 2 * bw + 3 : bw + gap;
  const n = pairs ? bars.length / 2 : bars.length, w = n * group + 8, top = Math.max(...bars) * scale, bottom = Math.max(0, -Math.min(...bars) * scale);
  const h = Math.ceil(top + bottom) + 12, base = 5 + Math.ceil(top), r = new Raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) r.set(x, y, x === w - 1 || y === h - 1 ? PLASTER[3] : PLASTER[0]);
  for (let x = 3; x < w - 3; x++) r.set(x, base, DARK[1]);
  for (let k = 0; k < n; k++) for (let j = 0; j < (pairs ? 2 : 1); j++) {
    const v = bars[pairs ? 2 * k + j : k] * scale, x0 = 5 + k * group + j * (bw + 1), len = Math.round(Math.abs(v));
    const col = pairs ? (j === 0 ? BLUE[3] : TERRA[2]) : BLUE[3];
    for (let s = 0; s < len; s++) for (let x = x0; x < x0 + bw; x++) r.set(x, v >= 0 ? base - 1 - s : base + 1 + s, col);
  }
  // A pin at its top.
  r.set(Math.floor(w / 2), 1, TERRA[2]);
  return r;
}


/** A prize rosette for an accepted canvas: a gold disc round a red heart, two red tails under it. 9 by 13. */
export function rosette(): Raster {
  const r = new Raster(9, 13);
  for (let y = 7; y < 13; y++) for (const [x0, s] of [[2, -1], [5, 1]] as const) {
    const x = x0 + Math.round(((y - 7) * s) / 3);
    if (y === 12 && (x + y) % 2) continue;
    r.set(x, y, TERRA[1]); r.set(x + 1, y, TERRA[2]);
  }
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    const d = Math.hypot(x - 4, y - 4);
    if (d > 4.3) continue;
    // Pleated gold round the rim, lit at its upper west; a red heart with a pale spot.
    const rim = d > 2.4, lit = x + y < 7;
    r.set(x, y, rim ? ((Math.round(Math.atan2(y - 4, x - 4) * 2.5) % 2) ? (lit ? GOLD[0] : GOLD[2]) : lit ? GOLD[1] : GOLD[3]) : x === 3 && y === 3 ? TERRA[0] : TERRA[1]);
  }
  return r;
}

/**
 * The fire in the fireplace, `frames` of it in a loop: three tongues of flame over a bed of embers, each tongue's
 * height swaying on its own beat, white-yellow at its root and orange at its tip. The opening's width, 16 high.
 */
export function hearthFire(frames: number): Raster[] {
  const w = HEARTH.open[1] - HEARTH.open[0], h = 16;
  return Array.from({ length: frames }, (_, f) => {
    const r = new Raster(w, h), t = (f / frames) * Math.PI * 2;
    // Logs: two across, lit at their tops.
    for (let x = 3; x < w - 3; x++) { r.set(x, h - 2, x % 7 === 0 ? DARK[1] : WOOD[4]); r.set(x, h - 1, WOOD[5]); }
    for (const [cx, phase, tall] of [[8, 0, 9], [16, 2.1, 12], [24, 4.2, 8]] as const) {
      const top = tall + Math.round(2.2 * Math.sin(t + phase) + Math.sin(2 * t + phase * 1.7));
      for (let k = 0; k < top; k++) {
        const y = h - 3 - k, half = Math.max(0, Math.round((1 - k / top) * 3.4 - 0.2)), sway = Math.round(Math.sin(t * 2 + phase + k * 0.4) * (k / top) * 1.4);
        for (let d = -half; d <= half; d++) {
          const hot = k < top * 0.45 && Math.abs(d) < half;
          r.set(cx + d + sway, y, hot ? (k < 2 ? 0xfff3c4 : 0xffe08a) : k > top * 0.75 ? 0xff7a2a : 0xffb53d);
        }
      }
    }
    // Embers glowing between the logs.
    for (let x = 4; x < w - 4; x += 3) if (Math.sin(t * 3 + x) > 0) r.set(x, h - 3, 0xff9d3a);
    return r;
  });
}

/** A stretched canvas leaning with its back to us: raw linen over a frame of stretcher bars and a cross bar. */
export function canvasBack(w: number, h: number): Raster {
  const r = new Raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const bar = x < 3 || x >= w - 3 || y < 3 || y >= h - 3 || Math.abs(x + 0.5 - w / 2) < 1.5;
    // Linen between the bars, its weft showing in faint rows.
    r.set(x, y, bar ? (y === 0 || x === 0 ? WOOD[1] : x >= w - 1 || y >= h - 1 ? WOOD[3] : WOOD[2]) : y % 4 === 1 ? MARBLE[3] : MARBLE[2]);
  }
  return r;
}


/**
 * The studio easel, behind its canvas: two front legs splayed from a mast, the mast running up behind the canvas to
 * hold the sign, and the back leg's foot. `mast` its height over the feet, `spread` the legs' half-spread at the feet,
 * `feet` the ground row it stands on in the room. Anchored at its feet's middle, (`w` / 2 floored, h - 1).
 */
export const EASEL = { w: 63, mast: 200, spread: 30, ledge: 32, feet: 245 };
export function easelBack(): Raster {
  const { w, mast, spread } = EASEL, h = mast + 1, c = (w - 1) / 2, r = new Raster(w, h);
  // The mast: 4 wide, lit on its west, a slot down its middle where the clamp runs.
  for (let y = 0; y < h - 6; y++) for (let dx = -2; dx <= 2; dx++) r.set(c + dx, y, dx === -2 ? WOOD[1] : dx === -1 ? WOOD[2] : dx === 0 ? (y % 9 === 4 ? WOOD[4] : WOOD[3]) : dx === 1 ? WOOD[3] : WOOD[4]);
  // Its cap.
  for (let dx = -3; dx <= 3; dx++) { r.set(c + dx, 0, WOOD[1]); r.set(c + dx, 1, dx < 0 ? WOOD[2] : WOOD[3]); }
  // The legs: from beside the mast high up, out to the feet, one pixel a row across (3 wide), lit on the west.
  const top = 40;
  for (let y = top; y < h; y++) {
    const t = (y - top) / (h - 1 - top), off = Math.round(3 + t * (spread - 3));
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
      const x = s < 0 ? c - off - 1 + k : c + off - 1 + k;
      r.set(x, y, k === 0 ? WOOD[s < 0 ? 1 : 2] : k === 1 ? WOOD[s < 0 ? 2 : 3] : WOOD[4]);
    }
  }
  // A cross brace low between the legs, and the back leg's foot behind the mast.
  for (let x = c - spread + 6; x <= c + spread - 6; x++) { r.set(x, h - 30, WOOD[2]); r.set(x, h - 29, WOOD[4]); }
  for (let y = h - 6; y < h; y++) for (let dx = -1; dx <= 1; dx++) r.set(c + dx, y, dx < 0 ? WOOD[3] : WOOD[4]);
  return r;
}

/** The easel's ledge, the canvas's foot resting on it: a tray 4 deep with a lip, its top lit. */
export function easelLedge(w: number): Raster {
  const r = new Raster(w, 7);
  for (let y = 0; y < 7; y++) for (let x = 0; x < w; x++) {
    const end = x === 0 || x === w - 1;
    r.set(x, y, y === 0 ? WOOD[1] : y < 3 ? (end ? WOOD[2] : WOOD[2]) : y === 3 ? WOOD[1] : y < 6 ? WOOD[3] : WOOD[5]);
  }
  // Brushes and a tube lying in the tray.
  for (let x = 8; x < 30; x++) r.set(x, 1, x < 12 ? TERRA[1] : WOOD[0]);
  for (let x = w - 26; x < w - 10; x++) r.set(x, 2, x < w - 22 ? BLUE[2] : MARBLE[2]);
  return r;
}

/** The clamp that holds the canvas's top and the sign over it: a block on the mast with a knob. */
export function easelClamp(): Raster {
  const r = new Raster(13, 5);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 13; x++) r.set(x, y, y === 0 ? WOOD[1] : y === 4 ? WOOD[5] : x < 2 ? WOOD[2] : WOOD[3]);
  r.set(6, 2, BRONZE[1]); r.set(7, 2, BRONZE[3]);
  return r;
}

export type BookFamily = 'ladder' | 'paradigms' | 'designed';
const COVER: Record<BookFamily, number[]> = { ladder: BLUE, paradigms: TERRA, designed: [...GREEN].reverse() };

/**
 * A lectern holding a pattern book open: a sloped desk on a turned post and a cross foot, the book's two pages each
 * with a small picture of its family (a mirrored map for the ladder's, a ring road for the paradigms', an island in
 * a sea of holes for the designed). 21 wide, its foot's middle at (10, h - 1).
 */
export function lectern(book: BookFamily): Raster {
  const w = 21, h = 30, c = 10, r = new Raster(w, h);
  // The foot: a cross of two feet seen from the front, and the post.
  for (let x = 2; x <= 18; x++) { r.set(x, h - 2, x < c ? WOOD[2] : WOOD[3]); r.set(x, h - 1, WOOD[4]); }
  for (let y = 12; y < h - 2; y++) { r.set(c - 1, y, WOOD[2]); r.set(c, y, WOOD[3]); r.set(c + 1, y, WOOD[4]); }
  for (const y of [14, 22]) for (let x = c - 2; x <= c + 2; x++) r.set(x, y, x < c ? WOOD[1] : WOOD[3]);
  // The desk: a sloped board, its top lit, its front edge a lip.
  for (let y = 2; y < 12; y++) for (let x = 0; x < w; x++) r.set(x, y, y === 2 ? WOOD[1] : y >= 10 ? (y === 10 ? WOOD[2] : WOOD[4]) : WOOD[3]);
  // The book open on it: its cover's edge, two pages split by the gutter, each with its picture.
  const cover = COVER[book];
  for (let y = 0; y < 10; y++) for (let x = 1; x < w - 1; x++) {
    const page = y >= 1 && y <= 8 && x >= 2 && x <= w - 3;
    r.set(x, y, page ? (x === c ? MARBLE[4] : y === 8 ? MARBLE[3] : MARBLE[1]) : cover[y === 9 ? 3 : 2]);
  }
  const ink = (x: number, y: number, col: number) => r.set(x, y, col);
  const [L, R] = [4, 12];
  if (book === 'ladder') {
    // A map turned half round: walls, a hole, the two spawns.
    for (const [x, y] of [[0, 1], [1, 1], [4, 4], [4, 5]]) { ink(L + x, 1 + y, IRON[3]); ink(R + 5 - x, 1 + 6 - y, IRON[3]); }
    ink(L + 1, 5, BLUE[2]); ink(R + 4, 2, TERRA[1]);
    ink(L + 3, 2, DARK[2]); ink(R + 2, 5, DARK[2]);
  } else if (book === 'paradigms') {
    // A ring road round a lake, on both pages.
    for (const o of [L, R]) for (const [x, y] of [[1, 2], [2, 1], [3, 1], [4, 2], [4, 3], [4, 4], [3, 5], [2, 5], [1, 4], [1, 3]]) ink(o + x, 1 + y, IRON[3]);
    for (const o of [L, R]) for (const [x, y] of [[2, 2], [3, 2], [2, 3], [3, 3], [2, 4], [3, 4]]) ink(o + x, 1 + y, BLUE[2]);
  } else {
    // An island in a sea of holes, and the dash stones to it.
    for (const o of [L, R]) {
      for (let y = 1; y <= 6; y++) for (let x = 0; x <= 5; x++) ink(o + x, 1 + y, DARK[2]);
      for (const [x, y] of [[2, 3], [3, 3], [2, 4], [3, 4]]) ink(o + x, 1 + y, GREEN[3]);
      ink(o + 0, 6, MARBLE[1]); ink(o + 5, 1, MARBLE[1]);
    }
  }
  return r;
}

/** The easel's middle column (art pixels) and the north wall's face row. */
export const AX = 287.5;
export const NORTH_FACE = NORTH.face;
