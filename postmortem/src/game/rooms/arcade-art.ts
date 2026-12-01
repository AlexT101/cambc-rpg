import { hash, valueNoise } from '../noise';
import { despeckle, Raster } from '../pixelart';
import { DARK } from './amphitheatre';
import type { Surfaces } from './arcade-light';

/**
 * The arcade's shell, painted at the ground's 25 art pixels a tile as solids drawn from the front in the game's
 * projection (a height of z draws z higher), as the garage is: a small hall after closing time, its walls a deep
 * violet over black panelling under a chrome rail, a soffit along the top, and on the floor the old cosmic carpet,
 * navy with confetti in teal, pink and yellow, its nap crushed flat and the confetti faded along the walks: up the
 * middle from the door to the counter, and out to each machine. On the north wall, painted in: a flyer taped up
 * crooked west of the counter, a fire extinguisher east of it. The south wall is cut low as the
 * cutaway, with the door through its middle. Painted in full colour, flat-lit: `arcade-light.ts` lights it.
 */
export const P = 25;
/** Canvas, tiles. */
export const W = 17, H = 13;
export const CW = W * P, CH = H * P;

/** The upper walls' paint, a deep violet, palest first. */
export const WALL = [0x8a7bb0, 0x786a9e, 0x67598b, 0x574b78, 0x483e65, 0x3a3253, 0x2d2741, 0x211d31];
/** The panelling under the rail: black-painted board. */
export const PANEL = [0x4e4a5c, 0x3e3a4b, 0x312e3d, 0x26232f, 0x1c1a23, 0x131118];
/** Chrome, palest first. */
export const CHROME = [0xffffff, 0xe3e9f0, 0xbdc7d3, 0x8f9cad, 0x67738a, 0x464f61, 0x2e3442];
/** The carpet's navy, palest first. */
export const CARPET = [0x6a6294, 0x5a5385, 0x4b4575, 0x3e3965, 0x332f56, 0x292647, 0x201d39];
/** The confetti: teal, pink and yellow, each palest first. */
export const TEAL = [0x9ff2e2, 0x6fd8c6, 0x48b0a2, 0x34857c, 0x2a6766];
export const PINK = [0xffb0dc, 0xff7fbf, 0xd8579a, 0x9e3f73, 0x713063];
export const YELLOW = [0xfff0a8, 0xffd966, 0xd9ad3f, 0x9d7a2b, 0x6e5a2e];
/** Enamel red: the extinguisher, the flyer's band. */
export const RED = [0xf4957a, 0xde5f44, 0xb83f2e, 0x8e2c24, 0x641f1d, 0x3f1617];

/** The side walls' inner faces. */
export const SIDE = [40, W * P - 40] as const;
const THICK = 10;
/** The north wall's face row and height. */
export const NORTH = { face: 124, h: 112 };
/** The low south wall, cut low as the cutaway, and the door through it (a tile wide, in line with the scoreboard). */
export const SOUTH = { y0: (H - 1) * P, y1: (H - 1) * P + 8, door: [((W - 1) / 2) * P, ((W + 1) / 2) * P] as const, h: 7 };
/** The rail along the top of the panelling, and the soffit's lowest row. */
const RAIL = 32, SOFFIT = 102;
/** The flyer taped up west of the counter, and the extinguisher east of it past the bin. */
const FLYER = { x0: 140, x1: 159, z0: 46, z1: 72 };
const EXTINGUISHER = { x: 292, z0: 10, z1: 30 };

const Part = { Void: 0, Floor: 1, Wall: 2, Low: 3 } as const;
type Part = (typeof Part)[keyof typeof Part];

const inDoor = (x: number) => x >= SOUTH.door[0] && x < SOUTH.door[1];

function solid(x: number, gy: number, z: number): Part {
  if (z < 0 || gy < 0 || gy >= CH || x < SIDE[0] - 9 || x >= SIDE[1] + 9) return Part.Void;
  if (gy >= SOUTH.y1) return inDoor(x) && z === 0 && gy < SOUTH.y1 + 6 ? Part.Floor : Part.Void;
  if (x < SIDE[0] || x >= SIDE[1]) return z < NORTH.h ? Part.Wall : Part.Void;
  if (gy <= NORTH.face) return gy > NORTH.face - THICK && z < NORTH.h ? Part.Wall : Part.Void;
  if (gy >= SOUTH.y0) {
    if (inDoor(x)) return z === 0 ? Part.Floor : Part.Void;
    return z < SOUTH.h ? Part.Low : Part.Void;
  }
  return z === 0 ? Part.Floor : Part.Void;
}

export interface Occluder { canvas: HTMLCanvasElement; x0: number; y0: number; north: number }

export interface HallArt { base: HTMLCanvasElement; occluders: Occluder[]; surfaces: Surfaces }

const step = (ramp: readonly number[], i: number, d = 0) => ramp[Math.max(0, Math.min(ramp.length - 1, i + d))];

/** The walks worn into the carpet: up the middle from the door to the counter, and to each machine's front. */
const MID = (W / 2) * P;
export const WALKS: [number, number, number, number, number][] = [
  [MID, SOUTH.y0 - 4, MID, 160, 20], [MID, 222, 112, 222, 14], [MID, 222, 312, 222, 14], [MID, 288, 162, 288, 13], [MID, 288, 262, 288, 13],
];

/** The shell painted. `flat`: no wear or noise, for the audit. */
export function paintHall(flat = false): HallArt {
  const out = new Raster(CW, CH);
  const groundY = new Int16Array(CW * CH).fill(-1), zs = new Int16Array(CW * CH), normal = new Float32Array(CW * CH * 3);

  // ------------------------------------------------ the carpet
  const wear = (x: number, gy: number) => {
    let m = 0;
    for (const [ax, ay, bx, by, r] of WALKS) {
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (gy - ay) * dy) / (dx * dx + dy * dy)));
      m = Math.max(m, 1 - Math.hypot(x - ax - t * dx, gy - ay - t * dy) / r);
    }
    return m;
  };
  /**
   * The confetti, one mark to a cell of a jittered grid: a ring, a squiggle, a little triangle, a cross or a pair of
   * dots, each in one of the three inks. Marks keep a pixel clear of each other, so none touch.
   */
  const marks = new Map<number, [number, number]>();
  const key = (x: number, y: number) => y * CW + x;
  if (!flat) {
    const CELL = { w: 15, h: 12 };
    for (let cy = 0; cy * CELL.h < CH; cy++) for (let cx = 0; cx * CELL.w < CW; cx++) {
      const k = hash(cx, cy, 81);
      if (k < 0.45) continue;
      const ox = cx * CELL.w + 3 + Math.floor(hash(cx, cy, 82) * (CELL.w - 9)), oy = cy * CELL.h + 3 + Math.floor(hash(cx, cy, 83) * (CELL.h - 8));
      const ink = Math.floor(hash(cx, cy, 84) * 3), kind = Math.floor(hash(cx, cy, 85) * 5), flip = hash(cx, cy, 86) < 0.5;
      const pts: [number, number][] = [];
      if (kind === 0) for (const [u, v] of [[1, 0], [2, 0], [3, 1], [3, 2], [2, 3], [1, 3], [0, 2], [0, 1]]) pts.push([u, v]);
      else if (kind === 1) for (let u = 0; u < 7; u++) pts.push([u, [1, 0, 0, 1, 2, 2, 1][u]]);
      else if (kind === 2) for (const [u, v] of [[2, 0], [1, 1], [3, 1], [0, 2], [1, 2], [2, 2], [3, 2], [4, 2]]) pts.push([u, v]);
      else if (kind === 3) for (const [u, v] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]]) pts.push([u, v]);
      else for (const [u, v] of [[0, 0], [1, 0], [3, 2], [4, 2]]) pts.push([u, v]);
      for (const [u, v] of pts) marks.set(key(ox + (flip ? 6 - u : u), oy + v), [ink, u + v]);
    }
  }
  const INKS = [TEAL, PINK, YELLOW];
  const carpet = (x: number, gy: number): number => {
    // The door's mat, a tile of ribbed rubber inside the threshold.
    if (inDoor(x) && gy >= SOUTH.y0 - 12 && gy < SOUTH.y1) return gy % 3 === 0 ? PANEL[2] : PANEL[1];
    if (flat) return CARPET[3];
    const worn = wear(x, gy);
    const m = marks.get(key(x, gy));
    if (m) {
      // Faded where the walks crushed the nap: a step down, and here and there gone.
      if (worn > 0.25 && hash(x, gy, 87) < worn * 0.6) return CARPET[2];
      return step(INKS[m[0]], 3, worn > 0.25 ? 1 : m[1] === 0 ? -1 : 0);
    }
    const n = valueNoise(x / 23, gy / 17, 88) * 0.8 + valueNoise(x / 7, gy / 5, 89) * 0.2;
    let tone = n > 0.74 ? 2 : n < 0.22 ? 4 : 3;
    if (worn > 0.15 && valueNoise(x / 6, gy / 4, 90) < worn) tone--;
    // Grime toward the walls and in under the machines.
    const near = Math.min(x - SIDE[0], SIDE[1] - 1 - x, gy - NORTH.face, SOUTH.y0 - gy);
    if (near < 12 && valueNoise(x / 5, gy / 5, 91) > near / 12) tone++;
    return CARPET[Math.min(6, tone)];
  };

  // ------------------------------------------------ the north wall
  /** Panelling: boards 9 wide, a groove between, a board here and there a step off. */
  const panel = (x: number, z: number) => {
    if (x % 9 === 0) return PANEL[4];
    if (x % 9 === 1) return PANEL[2];
    if (flat) return PANEL[3];
    const k = hash(Math.floor(x / 9), 0, 92);
    // The top of each board a step lighter, under the rail's lip.
    return step(PANEL, 3, (k < 0.2 ? -1 : k > 0.85 ? 1 : 0) - (z === RAIL - 1 ? 1 : 0));
  };
  const paint = (x: number, z: number) => {
    if (flat) return WALL[3];
    // Old paint, patchy; scuffed at the height the machines' backs rub.
    const n = valueNoise(x / 19, z / 13, 93) * 0.75 + valueNoise(x / 5, z / 4, 94) * 0.25;
    let tone = n > 0.72 ? 2 : n < 0.2 ? 4 : 3;
    if (z > SOFFIT - 16 && valueNoise(x / 7, z / 4, 95) < (z - (SOFFIT - 16)) / 26) tone++;
    return WALL[tone];
  };
  const soffit = (x: number, z: number) => {
    const v = z - SOFFIT;
    if (v === 0) return PANEL[0];
    if (v === 1) return PANEL[2];
    return (x + 3) % 50 === 0 ? PANEL[3] : PANEL[4];
  };
  /** The flyer: a sheet taped up crooked, the competition's gem on it, lines of print under, a red band. */
  const flyer = (x: number, z: number): number => {
    const { x0, x1, z0, z1 } = FLYER;
    // A pixel's lean over its height.
    const lean = z > (z0 + z1) / 2 ? 1 : 0, u = x - x0 - lean, v = z1 - z;
    if (u < 0 || u >= x1 - x0 || v < 0 || v > z1 - z0) return -1;
    if ((u === 0 || u === x1 - x0 - 1) && (v === 0 || v === z1 - z0)) return 0xe8e0c8;
    if (u === x1 - x0 - 1 || v === z1 - z0) return 0x9c97a8;
    if (v >= 2 && v <= 4) return RED[v === 2 ? 1 : 2];
    // The gem: a cut diamond, lit on its west facets.
    const cx = (x1 - x0) / 2 - 0.5, du = Math.abs(u - cx), dv = v - 11;
    if (dv >= -4 && dv <= 5 && du <= (dv < 0 ? 5 + dv : 5 - dv * 1)) {
      if (dv === -4 || du >= (dv < 0 ? 5 + dv : 5 - dv) - 0.5) return 0x6e3373;
      return u < cx ? (dv < 0 ? 0xffd9ff : 0xc063c3) : dv < 0 ? 0xfc86ff : 0x9d4b9f;
    }
    if ((v === 19 || v === 21 || v === 23) && u >= 3 && u < x1 - x0 - 3 - (v === 23 ? 5 : 0) && hash(u, v, 96) > 0.2) return 0x55506a;
    return 0xf4efe4;
  };
  const extinguisher = (x: number, z: number): number => {
    const { x: cx, z0, z1 } = EXTINGUISHER, u = x - cx;
    if (z < z0 || z > z1 + 4 || u < -3 || u > 3) return -1;
    if (z > z1) return u >= -1 && u <= 1 ? (z === z1 + 4 ? DARK[1] : u === -1 ? 0x2a2a30 : 0x1a1a21) : u === 2 && z < z1 + 3 ? 0x1a1a21 : -1;
    // A hose down its east side.
    if (u === 3) return z > z0 + 6 && z < z1 - 2 ? DARK[2] : -1;
    if (u === -3) return -1;
    if (z === z1) return u === -2 || u === 2 ? -1 : RED[2];
    if (z <= z0 + 1) return u === -2 || u === 2 ? -1 : RED[4];
    if (z >= z1 - 8 && z <= z1 - 5) return u === 0 ? 0xf4efe4 : 0xe9e4d8;
    return u <= -1 ? RED[1] : u === 0 ? RED[2] : RED[3];
  };

  const northFace = (x: number, z: number): number => {
    if (z >= SOFFIT) return soffit(x, z);
    for (const f of [flyer, extinguisher]) { const c = f(x, z); if (c >= 0) return c; }
    if (z < 3) return z === 2 ? PANEL[1] : PANEL[4];
    if (z >= RAIL && z < RAIL + 4) return [CHROME[5], CHROME[3], CHROME[1], CHROME[2]][z - RAIL];
    if (z < RAIL) return panel(x, z);
    return paint(x, z);
  };

  const colour = (part: Part, x: number, gy: number, z: number, top: boolean): number => {
    switch (part) {
      case Part.Floor: return carpet(x, gy);
      case Part.Wall: {
        if (top) return gy === NORTH.face || x === SIDE[0] - 1 || x === SIDE[1] ? PANEL[3] : PANEL[5];
        if (x >= SIDE[0] && x < SIDE[1]) return northFace(x, z);
        return PANEL[5];
      }
      case Part.Low: {
        // The low wall's cap, its lit lip to the room, black board down its front.
        if (x === SOUTH.door[0] - 1 || x === SOUTH.door[1]) return PANEL[3];
        const v = gy - SOUTH.y0;
        if (top) return v === 0 ? PANEL[0] : v === 1 ? PANEL[1] : PANEL[2];
        return x % 9 === 0 ? PANEL[5] : PANEL[3];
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
    // Despeckle the carpet's base and the wall's paint, keeping the confetti and the cords.
    const labels = new Int32Array(CW * CH).fill(-1);
    for (let i = 0; i < CW * CH; i++) if (owner[i] === Part.Floor && CARPET.includes(out.rgb[i]) && !marks.has(i)) labels[i] = out.rgb[i];
    despeckle(labels, CW, CH, 4);
    for (let i = 0; i < CW * CH; i++) if (labels[i] >= 0) out.rgb[i] = labels[i];
    labels.fill(-1);
    for (let i = 0; i < CW * CH; i++) if (owner[i] === Part.Wall && WALL.includes(out.rgb[i])) labels[i] = out.rgb[i];
    despeckle(labels, CW, CH, 4);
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
  // The ambient's share: less in the corners and along the walls, the wall less as it rises under the soffit.
  const share = new Float32Array(CW * CH);
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    const i = sy * CW + x, gy = groundY[i];
    if (gy < 0) continue;
    const z = zs[i];
    let k = 1;
    if (owner[i] === Part.Wall) k = x < SIDE[0] || x >= SIDE[1] ? 0.45 : 0.9 - 0.5 * Math.min(1, z / NORTH.h) ** 1.1;
    else if (owner[i] === Part.Floor) {
      const near = Math.min(gy - NORTH.face, x - SIDE[0], SIDE[1] - 1 - x, SOUTH.y0 - gy);
      k = near < 30 ? 0.5 + 0.5 * (Math.max(0, near) / 30) : 1;
      const cx = Math.min(x - SIDE[0], SIDE[1] - 1 - x), cy = Math.min(gy - NORTH.face, SOUTH.y0 - gy);
      if (cx < 60 && cy < 60) k *= 0.7 + 0.3 * Math.min(1, Math.hypot(cx, cy) / 60);
      if (gy >= SOUTH.y0) k = 0.35;
    }
    share[i] = k;
  }
  return {
    base: out.canvas(),
    occluders: [lift(Part.Low, { x0: 0, x1: CW, y0: SOUTH.y0, y1: SOUTH.y1, h: SOUTH.h })],
    surfaces: { w: CW, h: CH, gy: groundY, z: zs, n: normal, share, glass: new Uint8Array(CW * CH) },
  };
}
