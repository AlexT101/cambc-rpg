import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { hash, valueNoise } from '../noise';
import { despeckle, Raster } from '../pixelart';
import type { Entity } from '../world';
import { GROUND_SHADOW } from './amphitheatre';

/**
 * The arcade's house outdoors, at the characters' 40 art pixels a tile, painted as solids in the islands' projection
 * and lit by their sun (west, south, above) with cast shadows, as the garage's house is: a squat hall of violet
 * stucco with a temple's front, two cream pilasters and a pediment over the door, outlined in neon tubes (the sign
 * over the scoreboard inside is this front); a gem in neon in the pediment that stutters now and then; a row of bulbs
 * along the frieze chasing; glass doors under a striped awning on a checkered apron, the room's violet and the
 * screens' glow behind them; a shop window to the west with two cabinets in it, their screens lit; a flyer by the
 * door, a chalkboard out front, a bin, an air conditioner on the roof.
 */
export const ARCADE_HOUSE = { P: 40, w: 160, d: 120, oy: 12, shadowW: 300, shadowOy: 220 };

const HALL = { x0: 8, x1: 150, y0: 42, y1: 100, h: 40 };
/** The glass doors: their middle (over the doorstep's tile), half-width and head. */
const DOOR = { x: 100, half: 9, top: 25 };
/** The pediment over the door: its middle, half-width, its foot and how far it rises. */
const PED = { x: 100, half: 32, z0: 40, rise: 20 };
/** The pilasters either side of the door: the inner edge's distance from the door's middle, and their width. */
/** The gem's girdle, up the pediment. */
const GEM_Z = PED.z0 + 8;
const PIL = { at: 14, w: 3 };
/** The awning over the door: half-width, how far out it reaches, its underside and top. */
const AWNING = { half: 12, out: 6, z0: 28, z1: 31 };
/** The shop window to the west: its edges, sill and head. */
const WINDOW = { x0: 20, x1: 66, z0: 7, z1: 28 };
/** The frieze's bulbs: their row, and the gap between them. */
const BULBS = { z: 34, gap: 4 };
/** A skylight over the room, and the roof's drain. */
const SKY = { x0: 88, x1: 113, y0: 58, y1: 72 };
const DRAIN = { x: 136, y: 52 };
const AC = { x0: 28, x1: 48, y0: 54, y1: 66, h: 9 };
const BIN = { x: 129, y: 107, r: 5, h: 13 };
/** The chalkboard out front: its west edge, width, ground row and height. */
const BOARD = { x0: 61, w: 11, y: 108, h: 15 };
const APRON = { half: 18, out: 13 };

/** Sun: toward it is west, south and up, as on the islands; the steps a face loses from full sun to none. */
const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
const AMBIENT = 0.2, TOP_LIGHT = AMBIENT + (1 - AMBIENT) * LIGHT[2], SHADE_SPAN = 3.8;

/** Palest first. */
const STUCCO = [0xb9a6d8, 0x9e8ac3, 0x8472a9, 0x6c5c8f, 0x564876, 0x41365c, 0x2f2744, 0x201b30];
const TRIM = [0xf4ecda, 0xdcd2bd, 0xbfb49e, 0x9f947f, 0x7f7563, 0x5e5649, 0x433d35];
const TAR = [0x77737a, 0x615e66, 0x4c4a52, 0x39373e, 0x28272c];
const GALV = [0xd2d9dc, 0xb3bdc2, 0x949fa6, 0x77818b, 0x5c6570, 0x444b56, 0x30353f];
const PINK = [0xffb8da, 0xf2679f, 0xcc4580, 0x9a3262, 0x6c2447];
const CREAM = [0xf6eccf, 0xe0d2ae, 0xc2b18a, 0x9c8c6a];
const BIN_TEAL = [0x5fb3ab, 0x46918b, 0x34706c, 0x25504e, 0x183634];
const CHECK = [0xe2dccd, 0xc8c1b1, 0xa59e90, 0x48434f, 0x37333d, 0x27242c];
const WOOD = [0xb07a4a, 0x8f5f38, 0x6e472b, 0x50331f];
/** The tubes, lit: core and edge (the pilasters' a core only, their amber in its glow). */
const NEON_PINK = [0xffe4f2, 0xff5fae];
const NEON_AMBER = 0xfff0c8;
const NEON_TEAL = [0xd8fff8, 0x4fe0c8];
/** The tubes unlit, when the gem stutters off. */
const NEON_DEAD = [0x6a4a5e, 0x4a3646];
const INSIDE = 0x1e1832;

const Part = { None: 0, Base: 1, Wall: 2, Roof: 3, Trim: 4, Ped: 5, Awning: 6, Ac: 7, Bin: 8, Board: 9, Apron: 10 } as const;

interface HouseArt {
  body: Raster; shadow: Raster;
  /** The gem, unlit, laid over it while it stutters off; the bulbs lit, a third at a time. */
  gemOff: Raster; bulbs: Raster[];
  /** The light from the doors and the window on the ground before them: middle and colour, in the body's pixels. */
  spill: { x: number; y: number; colour: number; door: boolean }[];
  /** The neon's middles, for their glow: the pediment's peak, the gem, the pilasters. */
  neon: { x: number; y: number; colour: number; rx: number; ry: number }[];
}

export function paintArcadeHouse(flat = false): HouseArt {
  const { w: FW, d: FD, oy: OY } = ARCADE_HOUSE, FRONT = HALL.y1 - 1;
  const inDisc = (x: number, gy: number, c: { x: number; y: number; r: number }) => (x + 0.5 - c.x) ** 2 + (gy + 0.5 - c.y) ** 2 < c.r * c.r;
  const pedTop = (x: number) => PED.z0 + PED.rise * (1 - Math.abs(x + 0.5 - PED.x) / PED.half);
  const pilaster = (x: number) => { const d = Math.abs(x + 0.5 - DOOR.x); return d > PIL.at && d < PIL.at + PIL.w; };
  const solid = (x: number, gy: number, z: number): number => {
    if (x < 0 || x >= FW || gy < 0 || gy >= FD || z < 0) return Part.None;
    if (inDisc(x, gy, BIN) && z < BIN.h) return Part.Bin;
    if (x >= BOARD.x0 && x < BOARD.x0 + BOARD.w && gy >= BOARD.y - 1 && gy <= BOARD.y && z < BOARD.h) {
      // Its feet, and the board on them a pixel up.
      if (z < 2 && x !== BOARD.x0 && x !== BOARD.x0 + BOARD.w - 1) return Part.None;
      return Part.Board;
    }
    // The pilasters stand out from the wall by two, up to the cornice; the cornice runs the front at the top.
    if (pilaster(x) && gy >= HALL.y1 && gy < HALL.y1 + 2 && z < HALL.h - 3) return Part.Trim;
    if (x >= HALL.x0 - 1 && x < HALL.x1 + 1 && gy >= HALL.y1 && gy < HALL.y1 + 2 && z >= HALL.h - 3 && z < HALL.h) return Part.Trim;
    // The awning: striped canvas on a frame, its valance hanging at the front.
    if (Math.abs(x + 0.5 - DOOR.x) <= AWNING.half && gy >= HALL.y1 && gy < HALL.y1 + AWNING.out) {
      const front = gy === HALL.y1 + AWNING.out - 1;
      if (z >= AWNING.z0 + (front ? -2 : 0) && z <= AWNING.z1 - Math.floor((gy - HALL.y1) / 3)) return Part.Awning;
    }
    if (x >= HALL.x0 && x < HALL.x1 && gy >= HALL.y0 && gy < HALL.y1 && z < HALL.h) return Part.Wall;
    // The pediment: a false front three deep over the door, its raking cornice up to a peak.
    if (Math.abs(x + 0.5 - PED.x) < PED.half && gy >= HALL.y1 - 3 && gy < HALL.y1 && z >= HALL.h && z < pedTop(x)) return Part.Ped;
    // The parapet: a rim two wide round the flat roof.
    if (x >= HALL.x0 && x < HALL.x1 && gy >= HALL.y0 && gy < HALL.y1 && z >= HALL.h && z < HALL.h + 3
      && (x < HALL.x0 + 2 || x >= HALL.x1 - 2 || gy < HALL.y0 + 2 || gy >= HALL.y1 - 2)) return Part.Roof;
    if (x >= AC.x0 && x < AC.x1 && gy >= AC.y0 && gy < AC.y1 && z >= HALL.h && z < HALL.h + AC.h) return Part.Ac;
    if (z < 2 && x >= HALL.x0 - 1 && x < HALL.x1 + 1 && gy >= HALL.y0 - 1 && gy < HALL.y1 + 1) return Part.Base;
    if (z < 1 && Math.abs(x + 0.5 - DOOR.x) <= APRON.half && gy >= HALL.y1 && gy < HALL.y1 + APRON.out) return Part.Apron;
    return Part.None;
  };
  const shadowed = (x: number, gy: number, z: number, ray = { length: 1, east: 1 }) => {
    if (flat) return false;
    for (let t = 1; z + t / ray.length < PED.z0 + PED.rise + 2; t += 0.5)
      if (solid(Math.floor(x + 0.5 - ray.east * t), Math.floor(gy + 0.5 + 0.8 * t), Math.floor(z + 0.5 + t / ray.length))) return true;
    return false;
  };
  const shade = (n: number[], dark: boolean) => {
    if (flat) return 0;
    const lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return Math.round((1 - (AMBIENT + (1 - AMBIENT) * (dark ? 0 : lam)) / TOP_LIGHT) * SHADE_SPAN);
  };
  const step = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))];
  /** A round thing's facing, shaded in pairs of columns so its sides don't break into single pixels. */
  const round = (x: number, c: { x: number; r: number }) => {
    const px = (Math.floor((x - Math.floor(c.x - c.r)) / 2) * 2 + 1 + Math.floor(c.x - c.r) - c.x) / c.r, nx = Math.max(-1, Math.min(1, px));
    return [nx, Math.sqrt(1 - nx * nx), 0];
  };
  const bulbAt = (x: number) => x >= HALL.x0 + 4 && x < HALL.x1 - 4 && (x - HALL.x0) % BULBS.gap === 0 && !pilaster(x) && !pilaster(x - 1) && !pilaster(x + 1);

  /** The front wall, `z` up it, where nothing stands before it: the doors, the window, the flyer, the bulbs. */
  const facade = (x: number, z: number, s: number): number => {
    const dx = x + 0.5 - DOOR.x;
    if (Math.abs(dx) < DOOR.half + 1 && z <= DOOR.top) {
      // Two glass doors in chrome: the room's violet through them, a screen's glow low in the left, the push bars.
      if (Math.abs(dx) >= DOOR.half || z === DOOR.top || Math.abs(dx) < 1) return step(GALV, Math.abs(dx) >= DOOR.half && dx < 0 ? 1 : 3);
      if (z === 12 && Math.abs(dx) > 2 && Math.abs(dx) < DOOR.half - 1) return GALV[0];
      if (z === 0) return GALV[5];
      const sheen = !flat && ((Math.floor(dx + 20) - z) % 17 + 17) % 17 < 2 && z > 4;
      if (sheen) return 0x6d62a0;
      if (dx < -3 && dx > -8 && z > 6 && z < 13) return z > 10 ? 0x4fb8a8 : 0x2e6e78;
      if (dx > 3 && dx < 8 && z > 14 && z < 19) return 0x8a3a72;
      return z < 4 ? 0x2a2140 : INSIDE;
    }
    if (x >= WINDOW.x0 - 1 && x <= WINDOW.x1 && z >= WINDOW.z0 - 1 && z <= WINDOW.z1) {
      if (z === WINDOW.z0 - 1) return step(TRIM, 1 + s);
      if (z === WINDOW.z1 || x === WINDOW.x0 - 1 || x === WINDOW.x1) return GALV[4];
      // The glass, and in it two cabinets seen side-on from the street, their screens lit: green, then pink.
      const sheen = !flat && ((x - z) % 23 + 23) % 23 < 2;
      for (const [c0, screen] of [[26, 0x5fd08a], [46, 0xf06aa8]] as const) {
        if (x >= c0 && x < c0 + 11 && z < 24) {
          if (x >= c0 + 2 && x < c0 + 9 && z >= 14 && z < 21) return sheen ? 0xd8f0e8 : z === 20 ? 0xffffff : screen;
          if (z >= 21) return x < c0 + 2 || x >= c0 + 9 ? 0x3a2e58 : z === 22 ? 0xffe7a0 : 0x5a4a80;
          return x === c0 || x === c0 + 10 ? 0x150f22 : z === 9 && x >= c0 + 4 && x < c0 + 7 ? 0xff3a2a : 0x3a2e58;
        }
      }
      if (sheen) return 0x5a5088;
      return z > WINDOW.z1 - 4 ? 0x2a2148 : INSIDE;
    }
    // The flyer, as inside: the gem on cream, a line of print.
    if (x >= 74 && x < 83 && z >= 9 && z < 21) {
      if (x === 74 || x === 82 || z === 9 || z === 20) return CREAM[2];
      const g = Math.abs(x - 78) + Math.abs(z - 16);
      if (g < 3) return g === 0 ? PINK[0] : z > 16 ? PINK[3] : PINK[1];
      if (z === 11 && x > 75 && x < 81) return 0x6a5a4a;
      return CREAM[0];
    }
    if (z === BULBS.z && bulbAt(x)) return 0x8a6a3a;
    if (z === BULBS.z + 1 && bulbAt(x)) return step(STUCCO, 4 + s);
    // Violet stucco: mottled a step, a darker plinth, a shadow line under the frieze, grime up from the ground.
    if (z < 3) return step(STUCCO, 4 + s);
    if (z === BULBS.z - 2) return step(STUCCO, 3 + s);
    const mottle = !flat && valueNoise(x / 6, z / 4, 61) > 0.62 ? 1 : 0, grime = !flat && z < 3 + 4 * valueNoise(x / 5, 0, 62) ? 1 : 0;
    return step(STUCCO, 1 + s + mottle + grime);
  };

  /**
   * The flat roof: felt laid in strips east to west, each lapped over the next with a lit edge and a dark seam, a few
   * patched; a skylight over the room, its glass lit violet from inside; a drain, the felt stained round it.
   */
  const roof = (x: number, gy: number, s: number): number => {
    if (x >= SKY.x0 && x < SKY.x1 && gy >= SKY.y0 && gy < SKY.y1) {
      const e = Math.min(x - SKY.x0, SKY.x1 - 1 - x, gy - SKY.y0, SKY.y1 - 1 - gy);
      if (e === 0) return step(GALV, gy === SKY.y0 ? 1 : 4);
      if ((x - SKY.x0) % 6 === 0) return GALV[5];
      return gy < SKY.y0 + 3 ? 0xc59ae8 : (x + gy) % 5 === 0 ? 0x8a62c0 : 0xa77ad8;
    }
    const strip = Math.floor((gy - HALL.y0) / 9), v = (gy - HALL.y0) % 9;
    if (v === 0) return step(TAR, 3 + s);
    if (v === 1) return step(TAR, 0 + s);
    const d = Math.hypot(x + 0.5 - DRAIN.x, (gy + 0.5 - DRAIN.y) * 1.4);
    if (d < 1.5) return TAR[4];
    const stain = !flat && d < 7 + 3 * valueNoise(x / 3, gy / 3, 67);
    const patch = !flat && hash(Math.floor(x / 14), strip, 68) < 0.18;
    return step(TAR, 1 + s + (stain ? 1 : 0) + (patch ? 1 : 0));
  };

  const colour = (part: number, x: number, gy: number, z: number, top: boolean): number => {
    switch (part) {
      case Part.Base: return step(TRIM, top ? 3 : 4 + shade([0, 1, 0], shadowed(x, gy, z)));
      case Part.Apron: {
        // Checkered tiles, black and white, four to a side; scuffed in the doorway.
        const s = shade([0, 0, 1], shadowed(x, gy, z + 1)), dark = (Math.floor((x - DOOR.x) / 4) + Math.floor((gy - HALL.y1) / 4)) % 2 !== 0;
        const scuff = !flat && Math.abs(x + 0.5 - DOOR.x) < 7 && gy < HALL.y1 + 5 && hash(x, gy, 63) < 0.25 ? 1 : 0;
        const edge = gy === HALL.y1 + APRON.out - 1 || Math.abs(x + 0.5 - DOOR.x) > APRON.half - 1 ? 1 : 0;
        return step(CHECK, (dark ? 3 : 0) + Math.min(2, s + scuff + edge));
      }
      case Part.Wall: {
        if (top) return roof(x, gy, shade([0, 0, 1], shadowed(x, gy, z + 1)));
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        if (gy !== FRONT) return step(STUCCO, 3 + s);
        return facade(x, z, s);
      }
      case Part.Roof: return top ? step(TRIM, 2 + (gy < HALL.y0 + 2 ? 1 : 0)) : step(TRIM, 3 + shade([0, 1, 0], shadowed(x, gy, z)));
      case Part.Trim: {
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        if (top) return step(TRIM, 1);
        // The pilasters: fluted down their middle, a neon tube in the flute, amber; a base and a capital.
        if (pilaster(x) && z < HALL.h - 3) {
          const mid = Math.abs(x + 0.5 - DOOR.x) === PIL.at + 1.5;
          if (z < 3 || z === HALL.h - 4) return step(TRIM, 2 + s);
          if (mid && z > 4 && z < HALL.h - 6) return NEON_AMBER;
          return step(TRIM, 1 + s + (mid ? 1 : 0));
        }
        // The cornice: a lit lip, a shadowed underside.
        return step(TRIM, (z === HALL.h - 1 ? 0 : z === HALL.h - 3 ? 3 : 1) + s);
      }
      case Part.Ped: {
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        if (top) return step(TRIM, 1);
        if (gy !== FRONT) return step(TRIM, 3 + s);
        const below = pedTop(x) - z;
        // The raking cornice's edge, then the neon tube along under it, pink; the tympanum's stucco inside.
        if (below <= 1.5) return step(TRIM, 1 + s);
        if (below <= 2.5) return NEON_PINK[1];
        if (below <= 3.5) return NEON_PINK[0];
        if (z === HALL.h) return step(TRIM, 2 + s);
        // The gem, teal, in the middle: a diamond outline, its facets' lines.
        const gx = Math.abs(x + 0.5 - PED.x), gz = z - GEM_Z;
        // Its crown flat-topped over a girdle, its pavilion down to a point, as the flyer's is.
        const crown = gz >= 1 && gz <= 3 && gx < 7 - gz, pav = gz <= 0 && gz > -6 && gx < 6.5 + gz;
        const edge = (crown || pav) && !((gz >= 1 && gz <= 2 && gx < 6 - gz) || (gz <= 0 && gz > -5 && gx < 5.5 + gz && gz !== 1));
        if (edge || (gz === 1 && gx < 6)) return gz === 1 || gx < 1 ? NEON_TEAL[0] : NEON_TEAL[1];
        return step(STUCCO, 2 + s);
      }
      case Part.Awning: {
        const stripe = Math.floor((x + 0.5 - DOOR.x + AWNING.half) / 3) % 2 === 0;
        const front = gy === HALL.y1 + AWNING.out - 1 && !top, s = shade(top ? [0, 0.45, 0.9] : [0, 1, 0], shadowed(x, gy, z + (top ? 1 : 0)));
        // The valance scalloped: its middle a pixel lower than its ends.
        if (front && z === AWNING.z0 - 2 && (x - DOOR.x + 64) % 3 !== 1) return -1;
        return stripe ? step(PINK, 1 + s + (front ? 1 : 0)) : step(CREAM, s + (front ? 1 : 0));
      }
      case Part.Ac: {
        if (top) {
          // A fan under a round grille in the top.
          const d = Math.hypot(x + 0.5 - (AC.x0 + 7), gy + 0.5 - (AC.y0 + 6));
          if (d < 5) return d < 1.5 ? GALV[3] : step(GALV, (Math.floor(d) % 2 ? 4 : 2) + shade([0, 0, 1], shadowed(x, gy, z + 1)));
          return step(GALV, 1 + shade([0, 0, 1], shadowed(x, gy, z + 1)));
        }
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        // Its louvres down the front, a rust stain under them.
        if (x > AC.x1 - 9 && x < AC.x1 - 2 && z > 2 && z < AC.h - 2) return step(GALV, (z % 2 ? 3 : 5) + s);
        return step(GALV, 2 + s + (z < 2 ? 1 : 0));
      }
      case Part.Bin: {
        if (top) return inDisc(x, gy, { ...BIN, r: BIN.r - 1.4 }) ? (x === BIN.x && gy === BIN.y - 1 ? PINK[1] : 0x1a1a21) : step(BIN_TEAL, 1 + shade([0, 0, 1], shadowed(x, gy, z + 1)));
        const s = shade(round(x, BIN), shadowed(x, gy, z));
        return step(BIN_TEAL, (z === 2 || z === BIN.h - 2 ? 2 : 1) + s);
      }
      case Part.Board: {
        if (top) return WOOD[1];
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        if (gy !== BOARD.y) return step(WOOD, 2 + s);
        // A chalkboard in a wooden frame: a joystick drawn on it in chalk, a coin, a chalk line under.
        const u = x - BOARD.x0, v = BOARD.h - 1 - z;
        if (u === 0 || u === BOARD.w - 1 || v === 0 || z <= 2) return step(WOOD, 1 + s);
        const chalk = (u === 4 && v >= 3 && v <= 7) || (v === 2 && u >= 3 && u <= 5) || (v === 8 && u >= 2 && u <= 6)
          || (u === 7 && v === 5) || (u === 8 && v === 4) || (u === 8 && v === 6) || (u === 9 && v === 5)
          || (v === 10 && u >= 2 && u <= 8 && u % 2 === 0);
        return chalk ? 0xe8e4dc : step([0x3c4a44, 0x2e3a35, 0x222b27], s);
      }
    }
    return -1;
  };

  const body = new Raster(FW, OY + FD), parts = new Uint8Array(FW * (OY + FD));
  for (let sy = 0; sy < OY + FD; sy++) for (let x = 0; x < FW; x++) {
    const y = sy - OY;
    for (let gy = FD - 1; gy >= 0; gy--) {
      const z = gy - y;
      if (z < 0) break;
      const part = solid(x, gy, z);
      if (!part) continue;
      const c = colour(part, x, gy, z, !solid(x, gy, z + 1));
      if (c < 0) continue;
      body.set(x, sy, c);
      parts[sy * FW + x] = part;
      break;
    }
  }
  // Merge the specks the stucco's mottle leaves into their neighbours.
  if (!flat) {
    const labels = new Int32Array(FW * (OY + FD)).fill(-1), keep = new Set(STUCCO);
    for (let i = 0; i < labels.length; i++) if (parts[i] === Part.Wall && keep.has(body.rgb[i])) labels[i] = body.rgb[i];
    despeckle(labels, FW, OY + FD, 3);
    for (let i = 0; i < labels.length; i++) if (labels[i] >= 0) body.rgb[i] = labels[i];
  }
  /** Where a pixel of the front wall lands in the body, `z` up it. */
  const faceY = (z: number) => OY + FRONT - z;
  // The gem, unlit: its tubes' pixels in the dead glass's colours, laid over it while it stutters.
  const gemOff = new Raster(FW, OY + FD);
  for (let sy = 0; sy < body.h; sy++) for (let x = 0; x < FW; x++) {
    const i = sy * FW + x, c = body.rgb[i];
    if (body.alpha[i] && (c === NEON_TEAL[0] || c === NEON_TEAL[1])) gemOff.set(x, sy, c === NEON_TEAL[0] ? NEON_DEAD[0] : NEON_DEAD[1]);
  }
  // The bulbs lit, every third in each.
  const bulbs = [0, 1, 2].map(k => {
    const r = new Raster(FW, OY + FD);
    let n = 0;
    for (let x = 0; x < FW; x++) if (bulbAt(x) && body.rgb[faceY(BULBS.z) * FW + x] === 0x8a6a3a && n++ % 3 === k) r.set(x, faceY(BULBS.z), 0xffe7a0);
    return r;
  });

  const shadow = new Raster(ARCADE_HOUSE.shadowW, ARCADE_HOUSE.shadowOy + FD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < shadow.w; x++) {
    const gy = sy - ARCADE_HOUSE.shadowOy;
    if (solid(x, gy, 0)) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => solid(x + dx, gy + dy, 0))) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  return {
    body, shadow, gemOff, bulbs,
    spill: [
      { x: DOOR.x, y: OY + HALL.y1 + 6, colour: 0xd070ff, door: true },
      { x: (WINDOW.x0 + WINDOW.x1) / 2, y: OY + HALL.y1 + 4, colour: 0x7ad8ff, door: false },
    ],
    neon: [
      { x: PED.x, y: faceY(PED.z0 + PED.rise - 6), colour: 0xff5fae, rx: 34, ry: 12 },
      { x: PED.x, y: faceY(GEM_Z), colour: 0x4fe0c8, rx: 12, ry: 8 },
      ...[-1, 1].map(sx => ({ x: DOOR.x + sx * (PIL.at + 1.5), y: OY + HALL.y1 + 1 - 18, colour: 0xffb04a, rx: 5, ry: 18 })),
    ],
  };
}

let houseArt: { body: Texture; shadow: Texture; gemOff: Texture; bulbs: Texture[]; spill: Texture; glow: Texture; art: HouseArt } | undefined;

function sprite(t: Texture, ax: number, ay: number): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / ARCADE_HOUSE.P);
  return s;
}

/**
 * The arcade's house on its footprint, its cast shadow, and its motion: the bulbs chasing along the frieze, the gem
 * stuttering off for a moment now and then, the neon and the doors' light humming.
 */
export function arcadeHouse(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!houseArt) {
    const h = paintArcadeHouse();
    houseArt = {
      body: h.body.texture(), shadow: h.shadow.texture(), gemOff: h.gemOff.texture(), bulbs: h.bulbs.map(b => b.texture()),
      spill: glowTexture(22, 9, 3, 1.4), glow: glowTexture(12, 12, 3, 1.8), art: h,
    };
  }
  const a = houseArt, h = a.art, K = B / ARCADE_HOUSE.P, body = new Container(), shadow = new Container();
  body.addChild(sprite(a.body, 0, ARCADE_HOUSE.oy));
  const gemOff = body.addChild(sprite(a.gemOff, 0, ARCADE_HOUSE.oy));
  const bulbs = a.bulbs.map(t => body.addChild(sprite(t, 0, ARCADE_HOUSE.oy)));
  shadow.addChild(sprite(a.shadow, 0, ARCADE_HOUSE.shadowOy));
  const spills = h.spill.map(sp => {
    const g = new Sprite(a.spill);
    g.anchor.set(0.5);
    g.scale.set(K * (sp.door ? 1 : 1.1), K * (sp.door ? 1 : 0.8));
    g.tint = sp.colour;
    g.blendMode = 'add';
    g.position.set(sp.x * K, (sp.y - ARCADE_HOUSE.oy) * K);
    shadow.addChild(g);
    return { g, sp };
  });
  const glows = h.neon.map((n, i) => {
    const g = new Sprite(a.glow);
    g.anchor.set(0.5);
    g.scale.set((K * n.rx) / 12, (K * n.ry) / 12);
    g.tint = n.colour;
    g.blendMode = 'add';
    g.position.set(n.x * K, (n.y - ARCADE_HOUSE.oy) * K);
    body.addChild(g);
    return { g, gem: i === 1 };
  });
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  return {
    body, shadow,
    update(time) {
      // The gem's transformer is going: now and then it drops out for a few frames, then catches.
      const off = valueNoise(time * 0.6, 3, 64) > 0.78 && Math.floor(time * 14) % 3 !== 0;
      gemOff.visible = off;
      const hum = 0.03 * valueNoise(time * 19, 4, 65);
      for (const { g, gem } of glows) g.alpha = gem ? (off ? 0 : 0.32 + hum) : 0.24 + hum;
      // The bulbs chase west to east, a step every quarter second.
      const k = Math.floor(time * 4) % 3;
      bulbs.forEach((b, i) => { b.visible = i === k; });
      for (const { g, sp } of spills) g.alpha = sp.door ? 0.3 + hum : 0.2 + 0.03 * valueNoise(time * 3, 5, 66);
    },
  };
}
