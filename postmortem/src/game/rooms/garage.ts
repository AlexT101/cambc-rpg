import { hash, valueNoise } from '../noise';
import { despeckle, Raster } from '../pixelart';
import { BLUE, DARK, GOLD, TERRA } from './amphitheatre';
import { GEM, GREEN, IRON } from './apparatus';

/**
 * The garage painted at the ground's 25 art pixels a tile, as solids drawn from the front in the game's projection (a
 * height of z draws z higher), as the workshop and the lab are: a block-walled shop at night, its lower walls painted a
 * tired green to the waist and chipped, a steel beam along the top, a sealed concrete floor cut into slabs, stained with
 * oil under the engine and worn pale on the walks from the door. On the north wall, painted in: the pegboard over the
 * workbench with its tools hung on their outlines (two outlines empty: those tools are out on the engine), the radio's
 * QSL cards pinned in the corner over its desk with the coax up the wall, a shelf of manuals over the terminals, a
 * clock at five past three, a calendar, a breaker box and its conduit. Painted in full colour, flat-lit:
 * `garage-light.ts` lights it. The room records where each pixel's surface is (`groundY`, `z`, `normal`), and its share
 * of the ambient.
 */
export const P = 25;
/** Canvas, tiles. */
export const W = 17, H = 13;
export const CW = W * P, CH = H * P;

/** Concrete, palest first. */
export const CONCRETE = [0xd3cec4, 0xbfb9ae, 0xaaa499, 0x958f85, 0x807b72, 0x6b6760, 0x56534e, 0x423f3c, 0x2f2d2c];
/** The walls' block, a warmer grey. */
export const BLOCK = [0xddd5c6, 0xc8bfae, 0xb2a998, 0x9b9383, 0x847d6f, 0x6d675c, 0x56514a, 0x403c38];
/** The lower walls' old green paint. */
export const PAINT = [0xa9c2ae, 0x8eaa95, 0x75917d, 0x5d7766, 0x485e51, 0x35463d, 0x26322c];
/** The pegboard's hardboard. */
export const HARDBOARD = [0xd2a874, 0xbb915f, 0xa07a4c, 0x84613b, 0x684a2e, 0x4b3522];
/** Red enamel: the tool chest, the extinguisher, a drum. */
export const RED = [0xf4957a, 0xde5f44, 0xb83f2e, 0x8e2c24, 0x641f1d, 0x3f1617];
/** Safety yellow: the crane, a stripe. */
export const YELLOW = [0xffe69a, 0xf6c74c, 0xdb9f22, 0xab761c, 0x7c5419, 0x4e3515];
/** Chrome and polished alloy, palest first. */
export const CHROME = [0xffffff, 0xe3e9f0, 0xbdc7d3, 0x8f9cad, 0x67738a, 0x464f61, 0x2e3442];
/** Old PC plastic, yellowed. */
export const BEIGE = [0xf2e8cf, 0xdfd2b5, 0xc8b99b, 0xab9c80, 0x8a7d66, 0x665c4d, 0x463f36];
/** A CRT's green phosphor, darkest first (a screen's glass is dark; its text glows). */
export const PHOSPHOR = [0x07140d, 0x0d2418, 0x163d26, 0x25653b, 0x3f9c58, 0x79dc8b, 0xcfffd6];
/** Wood: the workbench's top, the desk, the shelf. */
export const BENCH = [0xe6c08c, 0xcfa46f, 0xb48957, 0x936c43, 0x725234, 0x523a27, 0x35261b];

/** The side walls' inner faces. */
export const SIDE = [40, 385] as const;
const THICK = 10;
/** The north wall's face row and height. */
export const NORTH = { face: 124, h: 112 };
/** The low south wall, cinder block cut low as the cutaway, and the door through it. */
export const SOUTH = { y0: 300, y1: 308, door: [175, 250] as const, h: 7 };
/** The painted band's top, the stripe over it. */
const WAINSCOT = 30;
/** The steel beam along the top of the north wall: its lowest row. */
export const BEAM = 101;
/** The pegboard over the workbench. */
export const PEG = { x0: 128, x1: 250, z0: 33, z1: 72 };
/** The manuals' shelf over the terminals: its board's top row and its span. */
export const MANUALS = { x0: 256, x1: 294, z: 66 };
/**
 * The cable tray over the terminals, its rails' rows and its span into the server cabinet's side; each terminal's
 * cable rising to it from behind its monitor, at these columns.
 */
export const TRAY = { x0: 258, x1: 356, z: 54 };
export const DROPS = [269, 294, 319, 344];
/** The clock's middle and radius; the calendar's box. */
export const CLOCK = { x: 300, z: 90, r: 6 };
const CALENDAR = { x0: 316, x1: 331, z0: 78, z1: 96 };
/** The breaker box. */
const BREAKER = { x0: 336, x1: 350, z0: 72, z1: 92 };
/** The QSL cards over the radio desk. */
export const QSL = { x0: 46, x1: 122, z0: 44, z1: 92 };
/** The coax from the radio, up the corner to the beam. */
export const COAX = { x: 115, z0: 30 };

const Part = { Void: 0, Floor: 1, Wall: 2, Low: 3 } as const;
type Part = (typeof Part)[keyof typeof Part];

const inDoor = (x: number) => x >= SOUTH.door[0] && x < SOUTH.door[1];

function solid(x: number, gy: number, z: number): Part {
  if (z < 0 || gy < 0 || gy >= CH || x < SIDE[0] - 9 || x >= SIDE[1] + 9) return Part.Void;
  if (gy >= SOUTH.y1) return inDoor(x) && z === 0 ? Part.Floor : Part.Void;
  if (x < SIDE[0] || x >= SIDE[1]) return z < NORTH.h ? Part.Wall : Part.Void;
  if (gy <= NORTH.face) return gy > NORTH.face - THICK && z < NORTH.h ? Part.Wall : Part.Void;
  if (gy >= SOUTH.y0) {
    if (inDoor(x)) return z === 0 ? Part.Floor : Part.Void;
    return z < SOUTH.h ? Part.Low : Part.Void;
  }
  return z === 0 ? Part.Floor : Part.Void;
}

export interface Occluder { canvas: HTMLCanvasElement; x0: number; y0: number; north: number }

export interface GarageArt {
  base: HTMLCanvasElement;
  occluders: Occluder[];
  /** Where each pixel's surface is: its ground row (-1 for none), height, and facing (x east, y south, z up). */
  groundY: Int16Array; z: Int16Array; normal: Float32Array;
  /** Pixels that give their own light. */
  glow: { x: number; y: number }[];
  /** Each pixel's share of the ambient, 0 to 1. */
  share: Float32Array;
}

const step = (ramp: readonly number[], i: number, d = 0) => ramp[Math.max(0, Math.min(ramp.length - 1, i + d))];

/** The tools on the pegboard: each a kind, its middle column, the top of its hook, and whether it's out (its outline empty). */
const TOOLS: { kind: 'wrench' | 'hammer' | 'driver' | 'pliers' | 'saw' | 'square' | 'mallet'; x: number; z: number; size: number; out?: boolean; ramp?: readonly number[] }[] = [
  { kind: 'saw', x: 146, z: 68, size: 0 },
  { kind: 'hammer', x: 168, z: 68, size: 0 },
  { kind: 'mallet', x: 180, z: 68, size: 0, out: true },
  // Spanners in a row, graded, one out.
  { kind: 'wrench', x: 192, z: 68, size: 22 },
  { kind: 'wrench', x: 197, z: 68, size: 20 },
  { kind: 'wrench', x: 202, z: 68, size: 18, out: true },
  { kind: 'wrench', x: 207, z: 68, size: 16 },
  { kind: 'wrench', x: 212, z: 68, size: 14 },
  { kind: 'wrench', x: 216, z: 68, size: 12 },
  { kind: 'driver', x: 225, z: 66, size: 15, ramp: RED },
  { kind: 'driver', x: 229, z: 66, size: 13, ramp: YELLOW },
  { kind: 'driver', x: 233, z: 66, size: 11, ramp: BLUE },
  { kind: 'pliers', x: 242, z: 67, size: 0 },
  { kind: 'square', x: 140, z: 50, size: 0 },
];

/** The garage painted. `flat`: no wear, stains or noise, for the audit. */
export function paintGarage(flat = false): GarageArt {
  const out = new Raster(CW, CH);
  const groundY = new Int16Array(CW * CH).fill(-1), zs = new Int16Array(CW * CH), normal = new Float32Array(CW * CH * 3);
  const glow: GarageArt['glow'] = [];

  // ------------------------------------------------ the floor
  /** How worn the concrete is: along the walks from the door to the benches and round the engine. */
  const wear = (x: number, gy: number) => {
    const seg = (ax: number, ay: number, bx: number, by: number, r: number) => {
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (gy - ay) * dy) / (dx * dx + dy * dy)));
      return Math.max(0, 1 - Math.hypot(x - ax - t * dx, gy - ay - t * dy) / r);
    };
    return Math.max(seg(218, 300, 222, 185, 26), seg(222, 175, 150, 165, 20), seg(222, 175, 330, 165, 20), seg(222, 200, 222, 262, 22) * 0.7);
  };
  /** An oil stain's strength at a point: blobs warped by noise, darkest at their cores. */
  const STAINS = [
    { x: 165, y: 232, rx: 30, ry: 12, k: 1 }, { x: 196, y: 246, rx: 10, ry: 5, k: 0.8 }, { x: 214, y: 282, rx: 20, ry: 8, k: 0.7 },
    { x: 70, y: 274, rx: 14, ry: 7, k: 0.9 }, { x: 318, y: 214, rx: 8, ry: 4, k: 0.6 }, { x: 108, y: 230, rx: 7, ry: 4, k: 0.6 },
  ];
  const stain = (x: number, gy: number) => {
    let s = 0;
    for (const o of STAINS) {
      const d = Math.hypot((x - o.x) / o.rx, (gy - o.y) / o.ry) + (valueNoise(x / 5, gy / 3, 60 + o.x) - 0.5) * 0.7;
      s = Math.max(s, (1 - d) * o.k);
    }
    return s;
  };
  /** The slab's saw cuts: lines down the room every three tiles, symmetric about its middle, and one across. */
  const cutX = (x: number) => x === 137 || x === 287;
  const cutY = (gy: number) => gy === 212;
  /** The rubber mat before the workbench, the carpet offcut before the terminals. */
  const MAT = { x0: 154, x1: 214, y0: 151, y1: 170 };
  const RUG = { x0: 255, x1: 345, y0: 150, y1: 178 };
  const RUBBER = [0x6c6a74, 0x5c5a64, 0x4c4a54, 0x393841];
  const RUG_RAMP = [0xa87d68, 0x8e6352, 0x764f44, 0x5e3f38, 0x46302c];
  const floor = (x: number, gy: number): number => {
    // The mat: ribbed black rubber, its edge bevelled.
    if (x >= MAT.x0 && x < MAT.x1 && gy >= MAT.y0 && gy < MAT.y1) {
      const e = Math.min(x - MAT.x0, MAT.x1 - 1 - x, gy - MAT.y0, MAT.y1 - 1 - gy);
      if (e === 0) return gy === MAT.y0 ? RUBBER[0] : RUBBER[3];
      return (gy - MAT.y0) % 3 === 1 ? RUBBER[1] : RUBBER[2];
    }
    // The carpet offcut: a worn red with a cream border, a corner curled under and a coffee ring.
    if (x >= RUG.x0 && x < RUG.x1 && gy >= RUG.y0 && gy < RUG.y1) {
      const u = x - RUG.x0, v = gy - RUG.y0, w = RUG.x1 - RUG.x0, h = RUG.y1 - RUG.y0, e = Math.min(u, w - 1 - u, v, h - 1 - v);
      if (!flat && u + (h - 1 - v) < 6) return concrete(x, gy);
      if (e === 0) return RUG_RAMP[4];
      if (e === 2 || e === 3) return BEIGE[2];
      if (!flat && Math.abs(Math.hypot(u - 70, (v - 12) * 1.6) - 4) < 0.7) return RUG_RAMP[3];
      const worn = !flat && valueNoise(u / 9, v / 4, 62) > 0.66;
      return RUG_RAMP[worn ? 0 : (u + v) % 4 === 0 ? 2 : 1];
    }
    return concrete(x, gy);
  };
  const concrete = (x: number, gy: number): number => {
    if (cutX(x) || cutY(gy)) return CONCRETE[6];
    // The cut's far lip catches the light.
    if (cutY(gy - 1)) return CONCRETE[2];
    if (flat) return CONCRETE[3];
    const n = valueNoise(x / 31, gy / 19, 63) * 0.85 + valueNoise(x / 9, gy / 6, 64) * 0.15;
    let tone = n > 0.78 ? 2 : n < 0.17 ? 4 : 3;
    if (wear(x, gy) > 0.2 && valueNoise(x / 6, gy / 4, 65) < wear(x, gy)) tone--;
    // Grime toward the walls.
    const near = Math.min(x - SIDE[0], SIDE[1] - 1 - x, gy - NORTH.face, SOUTH.y0 - gy);
    if (near < 14 && valueNoise(x / 5, gy / 5, 66) > near / 14) tone++;
    const s = stain(x, gy);
    if (s > 0.5) tone = 7;
    else if (s > 0.25) tone = Math.max(tone + 2, 5);
    else if (s > 0.08) tone++;
    return CONCRETE[Math.min(7, tone)];
  };

  // ------------------------------------------------ the north wall
  /** Block, 16 by 8 in stretcher bond; the mortar a step dark; a block here and there a step off. */
  const block = (x: number, z: number, ramp: readonly number[], base: number) => {
    const course = Math.floor(z / 8), u = x + (course % 2 ? 8 : 0);
    if (z % 8 === 7 || u % 16 === 0) return step(ramp, base, 2);
    if (flat) return ramp[base];
    const k = hash(Math.floor(u / 16), course, 67);
    return step(ramp, base, k < 0.18 ? 1 : k > 0.9 ? -1 : 0);
  };
  const beam = (x: number, z: number) => {
    const v = z - BEAM, top = NORTH.h - 1 - BEAM;
    // An I-beam: its lower flange lit along its lip, the web in shade, bolts through its splice plates.
    if (v === 0) return IRON[4];
    if (v === 1) return IRON[2];
    if (v === 2) return IRON[3];
    if (v === top) return IRON[2];
    if (v === top - 1) return IRON[3];
    const splice = (x - 30) % 100;
    if (splice >= 0 && splice < 12) return (v === 4 || v === 5 || v === top - 3 || v === top - 4) && (splice === 3 || splice === 8) ? IRON[1] : IRON[3];
    return IRON[5];
  };
  const wallPaint = (x: number, z: number) => {
    if (z < 3) return z === 2 ? CONCRETE[5] : CONCRETE[6];
    if (z === WAINSCOT || z === WAINSCOT + 1) return z === WAINSCOT + 1 ? YELLOW[2] : YELLOW[3];
    if (z < WAINSCOT) {
      // Chips through to the block, the paint's edge lit; the joints stay painted, so a chip never breaks one.
      const painted = block(x, z, PAINT, 3);
      if (painted === step(PAINT, 3, 2)) return painted;
      if (!flat && valueNoise(x / 4, z / 3, 68) > 0.79) return block(x, z, BLOCK, 4);
      if (!flat && z < 12 && valueNoise(x / 9, z / 4, 69) > 0.6) return block(x, z, PAINT, 4);
      return block(x, z, PAINT, 3);
    }
    // Above the stripe, bare block, grimier as it rises into the beam's shade.
    const grime = !flat && z > BEAM - 18 && valueNoise(x / 7, z / 4, 70) < (z - (BEAM - 18)) / 30 ? 1 : 0;
    return block(x, z, BLOCK, 3 + grime);
  };

  /** The pegboard: hardboard with holes in a grid, a frame of batten, the tools' outlines and the tools. */
  const pegboard = (x: number, z: number): number => {
    const { x0, x1, z0, z1 } = PEG;
    if (x < x0 || x >= x1 || z < z0 || z > z1) return -1;
    if (x === x0 || x === x1 - 1 || z === z0 || z === z1) return x === x0 || z === z1 ? BENCH[2] : BENCH[4];
    // Its holes, each with the shadow under its rim: two pixels down.
    return (x - x0) % 4 === 2 && ((z - z0) % 4 === 2 || (z - z0) % 4 === 1) ? HARDBOARD[5] : HARDBOARD[2];
  };
  /** Tools on their hooks, each painted as a shape on the board, an outline round it in marker. */
  const toolArt = new Map<number, number>();
  const toolLine = new Set<number>();
  const key = (x: number, z: number) => x * 1000 + z;
  {
    const put = (x: number, z: number, c: number) => toolArt.set(key(x, z), c);
    for (const t of TOOLS) {
      const pts: [number, number, number][] = [];
      const add = (x: number, z: number, c: number) => pts.push([x, z, c]);
      if (t.kind === 'wrench') {
        // A combination spanner hung by its ring: the ring on top, the shank, the open jaw at its foot.
        const len = t.size;
        for (const [dx, dz] of [[-1, 0], [0, 0], [1, 0], [-2, -1], [2, -1], [-2, -2], [2, -2], [-1, -3], [1, -3], [0, -3]]) add(t.x + dx, t.z + dz, CHROME[dx < 0 ? 1 : 3]);
        for (let k = 4; k < len - 3; k++) { add(t.x, t.z - k, CHROME[2]); add(t.x + 1, t.z - k, CHROME[4]); }
        for (const [dx, dz] of [[-1, 0], [2, 0], [-2, 1], [3, 1], [-2, 2], [3, 2]]) add(t.x + dx, t.z - len + 3 - dz + 3, CHROME[dx < 0 ? 2 : 4]);
      } else if (t.kind === 'driver') {
        for (let k = 0; k < 6; k++) { add(t.x - 1, t.z - k, step(t.ramp!, 1)); add(t.x, t.z - k, step(t.ramp!, 2)); add(t.x + 1, t.z - k, step(t.ramp!, 3)); }
        for (let k = 6; k < t.size; k++) add(t.x, t.z - k, CHROME[k === t.size - 1 ? 4 : 2]);
      } else if (t.kind === 'hammer') {
        for (let dx = -4; dx <= 4; dx++) { add(t.x + dx, t.z, IRON[dx < 0 ? 1 : 3]); add(t.x + dx, t.z - 1, IRON[dx < 0 ? 2 : 4]); }
        add(t.x - 5, t.z - 1, IRON[3]);
        for (let k = 2; k < 18; k++) { add(t.x, t.z - k, BENCH[1]); add(t.x + 1, t.z - k, BENCH[3]); }
      } else if (t.kind === 'mallet') {
        for (let dx = -3; dx <= 3; dx++) for (let k = 0; k < 4; k++) add(t.x + dx, t.z - k, DARK[1]);
        for (let k = 4; k < 16; k++) add(t.x, t.z - k, BENCH[2]);
      } else if (t.kind === 'saw') {
        // A hacksaw: its frame a bow, the blade along its foot.
        for (let dx = -8; dx <= 8; dx++) add(t.x + dx, t.z - 9, CHROME[3]);
        for (let k = 0; k < 9; k++) { add(t.x - 8, t.z - k, IRON[1]); add(t.x + 8, t.z - k, IRON[2]); }
        for (let dx = -8; dx <= 8; dx++) add(t.x + dx, t.z, IRON[2]);
        for (let k = 1; k < 6; k++) { add(t.x + 9, t.z - k - 1, RED[2]); add(t.x + 10, t.z - k - 1, RED[3]); }
      } else if (t.kind === 'pliers') {
        for (let k = 0; k < 5; k++) { add(t.x - 1, t.z - k, IRON[2]); add(t.x + 1, t.z - k, IRON[3]); }
        add(t.x, t.z - 5, IRON[1]);
        for (let k = 6; k < 16; k++) { const s = Math.floor((k - 6) / 4); add(t.x - 1 - s, t.z - k, RED[1]); add(t.x + 1 + s, t.z - k, RED[3]); }
      } else if (t.kind === 'square') {
        for (let k = 0; k < 16; k++) { add(t.x, t.z - k, CHROME[2]); add(t.x + 1, t.z - k, CHROME[3]); }
        for (let dx = 0; dx < 10; dx++) { add(t.x + dx, t.z - 15, CHROME[2]); add(t.x + dx, t.z - 16, CHROME[1]); }
      }
      // Its outline in marker, a pixel out all round; the tool over it unless it's out on the engine.
      const set = new Set(pts.map(([x, z]) => key(x, z)));
      for (const [x, z] of pts) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!set.has(key(x + dx, z + dz))) toolLine.add(key(x + dx, z + dz));
      if (!t.out) for (const [x, z, c] of pts) put(x, z, c);
      // Its hook.
      put(t.x, t.z + 2, IRON[3]);
    }
  }

  /** The QSL cards: each a card pinned on the block, its colour, a band or a star, the call in dots. */
  const cards = new Map<number, number>();
  {
    const COLS = [[0xf6efe0, TERRA[2]], [0xe3eefb, BLUE[3]], [0xfff2c8, GOLD[3]], [0xf2e1ef, GEM[2]], [0xe2f1dc, GREEN[2]], [0xf6efe0, BLUE[3]], [0xfde2cf, TERRA[3]], [0xe9e9f2, DARK[1]]];
    let n = 0;
    for (let row = 0; row < 4; row++) for (let col = 0; col < 6; col++) {
      if (flat) continue;
      const k = hash(row, col, 71);
      // Gaps, fewer near the middle: the wall filled from where the operator sits.
      if (k < 0.18 + Math.abs(col - 2.5) * 0.06) continue;
      const x0 = QSL.x0 + 2 + col * 12 + Math.round((hash(row, col, 72) - 0.5) * 3), z1 = QSL.z1 - 2 - row * 12 - Math.round(hash(row, col, 73) * 3);
      const [paper, ink] = COLS[n++ % COLS.length], tilt = hash(row, col, 74) < 0.2 ? 1 : 0;
      for (let v = 0; v < 7; v++) for (let u = 0; u < 10; u++) {
        const x = x0 + u + (tilt && v > 3 ? 1 : 0), z = z1 - v;
        const edge = u === 9 || v === 6;
        const band = v === 1 || v === 2;
        const call = v === 4 && u >= 2 && u <= 7 && hash(u, n, 75) < 0.7;
        cards.set(key(x, z), edge ? BLOCK[5] : band ? ink : call ? DARK[1] : paper);
      }
      // A pin.
      cards.set(key(x0 + 4, z1 + 1), RED[1]);
      cards.set(key(x0 + 4, z1), RED[1]);
    }
  }

  /** The clock: a white face in a black rim, its hour marks; the hands are the room's own (they move). */
  const clock = (x: number, z: number) => {
    const d = Math.hypot(x + 0.5 - CLOCK.x, z + 0.5 - CLOCK.z);
    if (d > CLOCK.r + 1) return -1;
    if (d > CLOCK.r) return DARK[2];
    const a = Math.atan2(z + 0.5 - CLOCK.z, x + 0.5 - CLOCK.x), mark = d > CLOCK.r - 1.6 && Math.abs(((a / (Math.PI / 2)) % 1 + 1) % 1 - 0.5) > 0.42;
    return mark ? DARK[1] : d < 1 ? DARK[2] : x + 0.5 < CLOCK.x && z > CLOCK.z ? 0xffffff : BEIGE[0];
  };
  /** The calendar: November's page, the days crossed off to the last, the finals ringed in red. */
  const calendar = (x: number, z: number) => {
    const { x0, x1, z0, z1 } = CALENDAR;
    if (x < x0 || x >= x1 || z < z0 || z > z1) return -1;
    if (z >= z1 - 5) return z === z1 ? RED[3] : x === x1 - 1 ? RED[3] : RED[2];
    const u = x - x0 - 1, v = z1 - 6 - z;
    if (x === x1 - 1 || z === z0) return BLOCK[4];
    if (u < 0 || v < 1) return 0xf8f3ea;
    // Days in a grid of 2 by 2 cells; past ones crossed through.
    const col = Math.floor(u / 2), row = Math.floor((v - 1) / 2), day = row * 7 + col - 6;
    if (col > 6 || row > 4 || day < 1 || day > 30) return 0xf8f3ea;
    const cell = (u % 2) + ((v - 1) % 2) * 2;
    if (day === 29) return cell !== 3 ? RED[1] : 0xf8f3ea;
    if (day < 29 && cell === 0) return DARK[1];
    return cell === 0 ? BLOCK[4] : 0xf8f3ea;
  };
  const breaker = (x: number, z: number) => {
    const { x0, x1, z0, z1 } = BREAKER;
    if (x < x0 || x >= x1 || z < z0 || z > z1) return -1;
    const e = Math.min(x - x0, x1 - 1 - x, z - z0, z1 - z);
    if (e === 0) return x === x0 || z === z1 ? IRON[1] : IRON[4];
    // The door's hinge on its west; a handle; a warning label.
    if (x === x1 - 3 && z > z0 + 7 && z < z0 + 12) return IRON[5];
    if (z >= z1 - 6 && z <= z1 - 3 && x >= x0 + 3 && x <= x0 + 8) return z === z1 - 3 ? YELLOW[3] : YELLOW[1];
    return x < x0 + 4 ? IRON[1] : IRON[2];
  };
  /**
   * The manuals: binders and paperbacks standing on a board, a few leaning, one lying flat; the board on two brackets.
   * The cable tray: a ladder of two rails and rungs, the cables in it, each terminal's cable rising to it from behind
   * its monitor, all of them on into the server's side.
   */
  const SPINES = [BLUE[3], 0xe9e2d0, RED[2], 0x34495e, YELLOW[2], 0xe9e2d0, GREEN[3], BLUE[2], 0x6b5444, RED[3], 0x2f3b33];
  const manuals = (x: number, z: number) => {
    const { x0, x1, z: top } = MANUALS;
    if (x < x0 || x >= x1 || z > top + 13 || z < top - 5) return -1;
    if (z === top || z === top - 1) return z === top ? IRON[1] : IRON[4];
    if (z < top - 1) return (x === x0 + 4 || x === x1 - 5) && z >= top - 4 ? IRON[3] : (x === x0 + 5 || x === x1 - 4) && z === top - 2 ? IRON[3] : -1;
    let u = x - x0 - 1, k = 0;
    while (k < SPINES.length) {
      const bw = 3 + Math.floor(hash(k, 0, 74) * 3), bh = 7 + Math.floor(hash(k, 1, 74) * 6);
      if (k === 7) {
        // One lying flat on the end, two thin ones on it.
        if (u < 10) return z <= top + 2 ? (z === top + 2 ? 0xf0ead8 : SPINES[k]) : z <= top + 4 && u > 1 && u < 8 ? (z === top + 4 ? 0xe0d8c4 : RED[2]) : -1;
        u -= 10;
      } else {
        if (u < bw) return z <= top + bh ? (u === 0 ? DARK[1] : z === top + bh ? DARK[1] : z === top + bh - 3 && bw > 3 ? 0xf0ead8 : SPINES[k]) : -1;
        u -= bw;
      }
      k++;
    }
    return -1;
  };
  const dropAt = new Map<number, number>();
  DROPS.forEach((dx, k) => {
    const col = [BEIGE[3], BLUE[3], DARK[1], BEIGE[4]][k];
    for (let z = 30; z < TRAY.z - 1; z++) dropAt.set(key(dx + Math.round(Math.sin((z + k * 5) / 6) * 0.6), z), col);
  });
  const tray = (x: number, z: number) => {
    if (x < TRAY.x0 || x >= TRAY.x1 || z < TRAY.z - 2 || z > TRAY.z + 1) return dropAt.get(key(x, z)) ?? -1;
    if (z === TRAY.z + 1) return IRON[2];
    if (z === TRAY.z - 2) return IRON[4];
    if ((x - TRAY.x0) % 6 === 0) return IRON[3];
    // The cables in it, a second row once three have joined.
    const n = DROPS.filter(d => d <= x).length;
    if (z === TRAY.z) return n > 0 ? BLUE[3] : -1;
    return n > 2 ? BEIGE[4] : -1;
  };
  /** Conduit: from the breaker box up to the beam, and the coax up the corner from the radio. */
  const conduit = (x: number, z: number) => {
    if (z > BREAKER.z1 && z < BEAM && x >= 341 && x <= 343) return [IRON[1], IRON[2], IRON[4]][x - 341];
    if (z > COAX.z0 && z < BEAM && x >= COAX.x && x <= COAX.x + 1) {
      // Clipped to the wall every course or so.
      if (z % 14 === 3) return IRON[3];
      return x === COAX.x ? DARK[0] : DARK[2];
    }
    return -1;
  };

  const northFace = (x: number, z: number): number => {
    if (z >= BEAM) return beam(x, z);
    const p = cards.get(key(x, z));
    if (p !== undefined) return p;
    for (const f of [clock, calendar, breaker, conduit, manuals, tray]) { const c = f(x, z); if (c >= 0) return c; }
    if (x >= PEG.x0 && x < PEG.x1 && z >= PEG.z0 && z <= PEG.z1) {
      const t = toolArt.get(key(x, z));
      if (t !== undefined) return t;
      if (toolLine.has(key(x, z))) return HARDBOARD[4];
      return pegboard(x, z);
    }
    return wallPaint(x, z);
  };

  const colour = (part: Part, x: number, gy: number, z: number, top: boolean): number => {
    switch (part) {
      case Part.Floor: return floor(x, gy);
      case Part.Wall: {
        if (top) return gy === NORTH.face || x === SIDE[0] - 1 || x === SIDE[1] ? CONCRETE[5] : CONCRETE[7];
        if (x >= SIDE[0] && x < SIDE[1]) return northFace(x, z);
        return CONCRETE[7];
      }
      case Part.Low: {
        // Capped block: the cap's lit edge to the room, the block's courses down its front.
        if (x === SOUTH.door[0] - 1 || x === SOUTH.door[1]) return BLOCK[5];
        const v = gy - SOUTH.y0;
        if (top) return v === 0 ? BLOCK[1] : (x + Math.floor(v / 4) * 8) % 16 === 0 ? BLOCK[4] : BLOCK[2];
        return block(x, z + 3, BLOCK, 4);
      }
      default: return DARK[4];
    }
  };

  const owner = new Uint8Array(CW * CH);
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    let painted = false;
    for (let gy = Math.min(CH - 1, sy + NORTH.h); gy >= sy; gy--) {
      const z = gy - sy, part = solid(x, gy, z);
      if (!part) continue;
      const top = !solid(x, gy, z + 1), i = sy * CW + x;
      out.set(x, sy, colour(part, x, gy, z, top));
      owner[i] = part;
      groundY[i] = gy; zs[i] = z;
      normal.set(top ? [0, 0, 1] : [0, 1, 0], i * 3);
      painted = true;
      break;
    }
    if (!painted) out.set(x, sy, DARK[4]);
  }

  if (!flat) {
    // Despeckle the floor's noise, keeping the cuts.
    const labels = new Int32Array(CW * CH).fill(-1);
    for (let i = 0; i < CW * CH; i++) if (owner[i] === Part.Floor && CONCRETE.includes(out.rgb[i])) labels[i] = out.rgb[i];
    despeckle(labels, CW, CH, 4, l => l === CONCRETE[6] || l === CONCRETE[2]);
    for (let i = 0; i < CW * CH; i++) if (labels[i] >= 0) out.rgb[i] = labels[i];
    // And the wall's chips.
    labels.fill(-1);
    for (let i = 0; i < CW * CH; i++) if (owner[i] === Part.Wall && (PAINT.includes(out.rgb[i]) || BLOCK.includes(out.rgb[i])) && zs[i] < WAINSCOT) labels[i] = out.rgb[i];
    despeckle(labels, CW, CH, 3, l => l === PAINT[5] || l === BLOCK[6]);
    for (let i = 0; i < CW * CH; i++) if (labels[i] >= 0) out.rgb[i] = labels[i];
    // A floor drain east of the engine: a round grate in a dished collar.
    {
      const cx = 238, cy = 236;
      for (let gy = cy - 5; gy <= cy + 5; gy++) for (let x = cx - 7; x <= cx + 7; x++) {
        const d = Math.hypot((x + 0.5 - cx) / 7, (gy + 0.5 - cy) / 4.4);
        if (d > 1.15) continue;
        const i = gy * CW + x;
        out.rgb[i] = d > 0.95 ? CONCRETE[gy < cy ? 6 : 2] : d > 0.8 ? IRON[3] : x % 2 ? DARK[3] : IRON[4];
      }
    }
  }

  const lift = (part: Part, r: { x0: number; x1: number; y0: number; y1: number; h: number }): Occluder => {
    const y0 = Math.max(0, r.y0 - r.h - 2), w = r.x1 - r.x0, h = r.y1 - y0, o = new Raster(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y0 + y) * CW + r.x0 + x;
      if (owner[i] === part && groundY[i] >= r.y0 && groundY[i] < r.y1) o.set(x, y, out.rgb[i]);
    }
    return { canvas: o.canvas(), x0: r.x0, y0, north: r.y0 };
  };
  // The ambient's share: less in the corners and along the walls, the wall less as it rises into the beam's shade.
  const share = new Float32Array(CW * CH);
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    const i = sy * CW + x, gy = groundY[i];
    if (gy < 0) continue;
    const z = zs[i];
    let k = 1;
    if (owner[i] === Part.Wall) k = x < SIDE[0] || x >= SIDE[1] ? 0.5 : 0.95 - 0.45 * Math.min(1, z / NORTH.h) ** 1.1;
    else if (owner[i] === Part.Floor) {
      const near = Math.min(gy - NORTH.face, x - SIDE[0], SIDE[1] - 1 - x, SOUTH.y0 - gy);
      k = near < 28 ? 0.55 + 0.45 * (near / 28) : 1;
      // The corners, deeper.
      const cx = Math.min(x - SIDE[0], SIDE[1] - 1 - x), cy = Math.min(gy - NORTH.face, SOUTH.y0 - gy);
      if (cx < 50 && cy < 50) k *= 0.75 + 0.25 * Math.min(1, Math.hypot(cx, cy) / 50);
    }
    share[i] = k;
  }
  return {
    base: out.canvas(),
    occluders: [lift(Part.Low, { x0: 0, x1: CW, y0: SOUTH.y0, y1: SOUTH.y1, h: SOUTH.h })],
    groundY, z: zs, normal, glow, share,
  };
}
