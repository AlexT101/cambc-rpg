import { DARK } from './amphitheatre';
import { Raster } from '../pixelart';
import type { Surfaces } from './arcade-light';

/**
 * The arcade's shell, painted at the ground's 25 art pixels a tile as solids drawn from the front in the game's
 * projection (a height of z draws z higher), as the garage is: a small hall open late, its walls a deep indigo over a
 * black skirting and a chrome rail, a soffit along the top, and two neon tubes, pink over cyan, running from the sign in
 * the west along the north wall to its east end, over the machines. The floor is new tile, a quiet checker of two
 * violets, each tile's north edge a step lighter where it catches the neon. The south wall is cut low as the cutaway,
 * a pink tube along its lip, with the door through it in the west, under the desk. Painted in full colour, flat-lit: `arcade-light.ts` lights it; the tubes light themselves.
 */
export const P = 25;
/** Canvas, tiles. */
export const W = 17, H = 9;
/** The door's tile, under the desk in the west of the south wall. */
export const DOOR_X = 4;
export const CW = W * P, CH = H * P;

/** The walls' paint, a deep indigo, palest first. */
export const WALL = [0x5d5290, 0x4c437c, 0x3d3668, 0x312b56, 0x262145, 0x1c1834, 0x131025];
/** Black: the skirting, the soffit, the cabinets' bezels. */
export const PANEL = [0x4e4a5c, 0x3e3a4b, 0x312e3d, 0x26232f, 0x1c1a23, 0x131118];
/** Chrome, palest first. */
export const CHROME = [0xffffff, 0xe3e9f0, 0xbdc7d3, 0x8f9cad, 0x67738a, 0x464f61, 0x2e3442];
/** The floor's two tiles, each palest first. */
export const LILAC = [0x4d467c, 0x433c6e, 0x312b55];
export const INDIGO = [0x443d72, 0x3a3464, 0x2e2851];
/** Neon: each tube's core and its halo, the pink and the cyan. */
export const PINK = { core: 0xffd2ee, tube: 0xff6cc4, halo: 0xb8307f };
export const CYAN = { core: 0xd8fbff, tube: 0x5ee6ff, halo: 0x1f86a8 };
/** Gem violet, enamel red, gold: the marquees and the scoreboard's marks. */
export const RED = [0xf4957a, 0xde5f44, 0xb83f2e, 0x8e2c24, 0x641f1d, 0x3f1617];
export const YELLOW = [0xfff0a8, 0xffd966, 0xd9ad3f, 0x9d7a2b, 0x6e5a2e];

/** The side walls' inner faces. */
export const SIDE = [40, W * P - 40] as const;
const THICK = 10;
/** The north wall's face row and height. */
export const NORTH = { face: 124, h: 116 };
/**
 * The low south wall, cut low as the cutaway, and the doorway through it: 41 pixels wide, centred under the desk over
 * the door's tile, between chrome posts `post` pixels high.
 */
export const SOUTH = { y0: (H - 1) * P, y1: (H - 1) * P + 8, door: [DOOR_X * P - 8, (DOOR_X + 1) * P + 8] as const, h: 7, post: 12 };
/** The posts' width, each side of the doorway. */
const POST = 3;
/** The rail along the top of the skirting; the soffit's lowest row. */
const RAIL = 28, SOFFIT = 110;
/** The tubes on the north wall: their heights, and their run, from east of the sign to the east wall over the machines. */
export const TUBES = { pink: 101, cyan: 96, x0: 151, x1: W * P - 43 };

const Part = { Void: 0, Floor: 1, Wall: 2, Low: 3, Post: 4 } as const;
type Part = (typeof Part)[keyof typeof Part];

const inDoor = (x: number) => x >= SOUTH.door[0] && x < SOUTH.door[1];

function solid(x: number, gy: number, z: number): Part {
  if (z < 0 || gy < 0 || gy >= CH || x < SIDE[0] - 9 || x >= SIDE[1] + 9) return Part.Void;
  if (gy >= SOUTH.y1) return inDoor(x) && z === 0 && gy < SOUTH.y1 + 6 ? Part.Floor : Part.Void;
  if (x < SIDE[0] || x >= SIDE[1]) return z < NORTH.h ? Part.Wall : Part.Void;
  if (gy <= NORTH.face) return gy > NORTH.face - THICK && z < NORTH.h ? Part.Wall : Part.Void;
  if (gy >= SOUTH.y0) {
    if (inDoor(x)) return z === 0 ? Part.Floor : Part.Void;
    if (x >= SOUTH.door[0] - POST && x < SOUTH.door[1] + POST) return z < SOUTH.post ? Part.Post : Part.Void;
    return z < SOUTH.h ? Part.Low : Part.Void;
  }
  return z === 0 ? Part.Floor : Part.Void;
}

export interface Occluder { canvas: HTMLCanvasElement; x0: number; y0: number; north: number; glow: { x: number; y: number }[] }

/** `halo`: the tubes' halo pixels, lit by the room (not glass) but a light's all the same, so no shadow falls on them. */
export interface HallArt { base: HTMLCanvasElement; occluders: Occluder[]; surfaces: Surfaces; halo: Uint8Array }

/**
 * A tube along a run of pixels: `t` across it, 0 at its core. Its ends round off: the halo stops a pixel short of
 * the core's last pixel, so a tube reads as a tube, not a bar. -1 off it.
 */
function tube(t: number, u: number, len: number, ink: typeof PINK): number {
  if (u < 0 || u >= len) return -1;
  const end = u === 0 || u === len - 1;
  if (t === 0) return end ? ink.tube : ink.core;
  if (Math.abs(t) === 1 && !end) return ink.tube;
  if (Math.abs(t) === 2 && u > 0 && u < len - 1 && !(u === 1 || u === len - 2)) return ink.halo;
  return -1;
}

/** The floor's tiles: two to a game tile each way, 13 and 12 pixels, so a game tile's edge is always a tile's. */
const cell = (v: number) => Math.floor((v * 2) / P + 1e-6);
const cellStart = (k: number) => Math.ceil((k * P) / 2 - 1e-6);

/** The shell painted. `flat`: the same; kept for the audit's call. */
export function paintHall(_flat = false): HallArt {
  const out = new Raster(CW, CH);
  const groundY = new Int16Array(CW * CH).fill(-1), zs = new Int16Array(CW * CH), normal = new Float32Array(CW * CH * 3);
  const glass = new Uint8Array(CW * CH), halo = new Uint8Array(CW * CH);

  // ------------------------------------------------ the floor
  const floor = (x: number, gy: number): number => {
    if (inDoor(x)) {
      // Outside, the night's pavement; across the doorway, a ribbed chrome plate.
      if (gy >= SOUTH.y1) return gy >= SOUTH.y1 + 3 ? 0x12152a : 0x191d36;
      if (gy >= SOUTH.y0) return gy === SOUTH.y0 ? CHROME[2] : gy % 2 ? CHROME[4] : CHROME[5];
    }
    const cx = cell(x), cy = cell(gy), ramp = (cx + cy) % 2 ? LILAC : INDIGO;
    // A tile's north row a step lighter, its west column too on the lilac, as the polish catches the light.
    if (gy === cellStart(cy)) return ramp[0];
    if (x === cellStart(cx) && ramp === LILAC) return ramp[0];
    // The joint along each tile's south row, a step down.
    if (gy === cellStart(cy + 1) - 1) return ramp[2];
    return ramp[1];
  };

  // ------------------------------------------------ the north wall
  const northFace = (x: number, z: number): { c: number; lit?: boolean; halo?: boolean } => {
    if (z >= SOFFIT) return { c: z === SOFFIT ? PANEL[1] : z === SOFFIT + 1 ? PANEL[3] : PANEL[4] };
    // The tubes: west of the sign and east of it, each from the wall's corner to the gap.
    for (const [zt, ink] of [[TUBES.pink, PINK], [TUBES.cyan, CYAN]] as const) {
      const t = z - zt;
      if (Math.abs(t) > 2) continue;
      const c = tube(t, x - TUBES.x0, TUBES.x1 - TUBES.x0, ink);
      if (c >= 0) return { c, lit: c !== ink.halo, halo: c === ink.halo };
    }
    if (z < 3) return { c: z === 2 ? PANEL[1] : PANEL[4] };
    if (z < RAIL) return { c: PANEL[3] };
    if (z < RAIL + 3) return { c: [CHROME[5], CHROME[3], CHROME[1]][z - RAIL] };
    // The paint: flat, a seam where the sheets meet, a tile apart.
    return { c: x % P === 0 ? WALL[5] : WALL[4] };
  };

  const colour = (part: Part, x: number, gy: number, z: number, top: boolean): { c: number; lit?: boolean; halo?: boolean } => {
    switch (part) {
      case Part.Floor: return { c: floor(x, gy) };
      case Part.Wall: {
        if (top) return { c: gy === NORTH.face || x === SIDE[0] - 1 || x === SIDE[1] ? PANEL[3] : PANEL[5] };
        if (x >= SIDE[0] && x < SIDE[1]) return northFace(x, z);
        return { c: PANEL[5] };
      }
      case Part.Low: {
        // The low wall: a pink tube along its lip toward the room, black board down its front.
        const v = gy - SOUTH.y0;
        if (top) {
          const runs = [[SIDE[0] + 3, SOUTH.door[0] - POST - 2], [SOUTH.door[1] + POST + 2, SIDE[1] - 3]];
          for (const [a, b] of runs) {
            const c = tube(v - 1, x - a, b - a, PINK);
            if (c >= 0 && v <= 3) return { c, lit: c !== PINK.halo, halo: c === PINK.halo };
          }
          return { c: v === 0 ? PANEL[1] : PANEL[3] };
        }
        return { c: x % P === 0 ? PANEL[5] : PANEL[4] };
      }
      case Part.Post: {
        // A chrome post: its cap lit, its face pale on the west, dark on the east where it turns.
        const u = x < SOUTH.door[0] ? x - (SOUTH.door[0] - POST) : x - SOUTH.door[1];
        if (top) return { c: CHROME[1] };
        return { c: z === SOUTH.post - 1 ? CHROME[2] : [CHROME[2], CHROME[3], CHROME[5]][u] };
      }
      default: return { c: DARK[4] };
    }
  };

  const owner = new Uint8Array(CW * CH);
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    let painted = false;
    for (let gy = Math.min(CH - 1, sy + NORTH.h); gy >= sy; gy--) {
      const z = gy - sy, part = solid(x, gy, z);
      if (!part) continue;
      const top = !solid(x, gy, z + 1), i = sy * CW + x, { c, lit, halo: h } = colour(part, x, gy, z, top);
      out.set(x, sy, c);
      owner[i] = part;
      groundY[i] = gy; zs[i] = z;
      if (lit) glass[i] = 1;
      halo[i] = h ? 1 : 0;
      normal.set(top ? [0, 0, 1] : [0, 1, 0], i * 3);
      painted = true;
      break;
    }
    if (!painted) out.set(x, sy, DARK[4]);
  }

  const lift = (parts: Part[], r: { x0: number; x1: number; y0: number; y1: number; h: number }): Occluder => {
    const y0 = Math.max(0, r.y0 - r.h - 2), w = r.x1 - r.x0, h = r.y1 - y0, o = new Raster(w, h), lit: Occluder['glow'] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y0 + y) * CW + r.x0 + x;
      if (parts.includes(owner[i] as Part) && groundY[i] >= r.y0 && groundY[i] < r.y1) {
        o.set(x, y, out.rgb[i]);
        if (glass[i]) lit.push({ x, y });
      }
    }
    return { canvas: o.canvas(), x0: r.x0, y0, north: r.y0, glow: lit };
  };
  // The ambient's share: a little less into the corners and up the wall under the soffit.
  const share = new Float32Array(CW * CH);
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    const i = sy * CW + x, gy = groundY[i];
    if (gy < 0) continue;
    const z = zs[i];
    let k = 1;
    if (owner[i] === Part.Wall) k = x < SIDE[0] || x >= SIDE[1] ? 0.5 : 0.95 - 0.35 * Math.min(1, z / NORTH.h);
    else if (owner[i] === Part.Floor) {
      const cx = Math.min(x - SIDE[0], SIDE[1] - 1 - x), cy = Math.min(gy - NORTH.face, SOUTH.y0 - gy);
      k = 0.82 + 0.18 * Math.min(1, Math.hypot(Math.min(cx, 70), Math.min(cy, 70)) / 70);
      if (gy >= SOUTH.y0) k = 0.5;
    } else if (owner[i] === Part.Low || owner[i] === Part.Post) k = 0.7;
    share[i] = k;
  }
  return {
    base: out.canvas(),
    occluders: [lift([Part.Low, Part.Post], { x0: 0, x1: CW, y0: SOUTH.y0, y1: SOUTH.y1, h: SOUTH.post })],
    surfaces: { w: CW, h: CH, gy: groundY, z: zs, n: normal, share, glass },
    halo,
  };
}
