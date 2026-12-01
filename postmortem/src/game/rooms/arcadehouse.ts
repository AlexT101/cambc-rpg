import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { valueNoise } from '../noise';
import { Raster } from '../pixelart';
import type { Entity } from '../world';
import { GROUND_SHADOW } from './amphitheatre';
import { CHROME, CYAN, INDIGO, LILAC, PANEL, PINK, WALL, YELLOW } from './arcade-art';
import { DASH_BODY, GEM, HEDGE_BODY, MINE_BODY, neon, SIGN } from './arcade-props';

/**
 * The arcade's house outdoors, at the characters' 40 art pixels a tile, painted as solids in the islands' projection
 * and lit by their sun (west, south, above) with cast shadows, as the garage's house is. It is the room inside turned
 * out: a storefront in the hall's deep indigo panels under a black sign band, the hall's two tubes, pink over cyan,
 * running the whole front under a chrome cap, and the hall's neon temple, the same sign, on a chrome-framed board on
 * the roof with bulbs chasing round it. "ARCADE" in pink neon on the band over a wide window, three of our cabinets
 * lit inside it in their games' colours, the hall's tubes on the wall behind them; cyan tubes up two chrome
 * pilasters framing the entrance; glass doors under a marquee canopy of bulbs, Ryth's desk and a machine glimpsed
 * through them; a lit poster of the gem to the east under a cyan neon gem; a pink tube low along the plinth; a step and
 * a tiled apron in the floor's two tiles; skylights glowing violet in the roof, an air conditioner, a vent and a bin.
 */
export const ARCADE_HOUSE = { P: 40, w: 160, d: 120, oy: 8, shadowW: 240, shadowOy: 120 };

/** The hall: its walls' edges, its front's row (y1 - 1) and its height; the parapet rises PARAPET over the roof. */
const HALL = { x0: 6, x1: 154, y0: 52, y1: 100, h: 56 };
const PARAPET = 2;
/** The front's axis: the door, the canopy, the pilasters and the board are all symmetric about this column. */
const AX = 100;
/** The glass doors: their half-width (frame included) and head. */
const DOOR = { half: 11, top: 33 };
/** The pilasters either side of the door: the columns from the axis their outer edges stand at, 5 wide. */
const PIL = { in: 18, out: 22, top: 32 };
/** The canopy over the door: half-width, how far out it reaches, its underside and top. */
const CANOPY = { half: 17, out: 7, z0: 34, z1: 40 };
/** The window to the west, frame included, and its three cabinets' west edges (each 13 wide). */
const WINDOW = { x0: 16, x1: 70, z0: 8, z1: 32 };
const CABINETS = [21, 37, 53];
/** The sign band over the openings, its tubes' cores, and the letters' foot and the gem's foot on it. */
const BAND = { z0: 33, cyan: 48, pink: 53 };
const LETTERS = { cx: 43, z0: 35 };
/** The poster to the east, frame included, and the neon gem over it. */
const POSTER = { x0: 128, x1: 146, z0: 9, z1: 30 };
const GEM_X = 137;
/** The board on the roof: half-width (57 wide), its rows (front last), its foot and its top (a face 41 high). */
const BOARD = { half: 28, gy0: 94, gy1: 96, z0: HALL.h, z1: HALL.h + 42 };
/** The board's legs, from its west edge, mirrored. */
const LEGS = [8, 11];
const SKYLIGHTS = [14, 31, 48].map(x0 => ({ x0, x1: x0 + 13, y0: 63, y1: 70 }));
const AC = { x0: 132, x1: 150, y0: 58, y1: 69, h: 10 };
const VENT = { x: 140, y: 84, r: 2.2, h: 6 };
const BIN = { x: 149, y: 107, r: 4.5, h: 12 };
const APRON = { half: 16, out: 12 };
const STEP = { half: 12, out: 3 };

/** Sun: toward it is west, south and up, as on the islands; the steps a face loses from full sun to none. */
const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
const AMBIENT = 0.2, TOP_LIGHT = AMBIENT + (1 - AMBIENT) * LIGHT[2], SHADE_SPAN = 3.8;

/** The band and the roof: the hall's indigo gone almost black, and a dark violet slate. Palest first. */
const BAND_INK = [0x2e2851, 0x262145, 0x1c1834, 0x151229, 0x0e0b1c];
const ROOF = [0x6e6490, 0x5d547c, 0x4d456a, 0x403a5a, 0x332e4a, 0x272339, 0x1c1929];
/** The apron's two tiles, the floor's inside, palest first. */
const TILE_A = [0x5d5290, ...LILAC, 0x262145];
const TILE_B = [0x4e4884, ...INDIGO, 0x221d3e];
/** The glass from outside: the room's dark, and its sheen. */
const INSIDE = 0x1c1834, INSIDE_LOW = 0x262145, SHEEN = 0x4f4686;
/** The bulbs, unlit and lit. */
const BULB_OFF = 0x8a7a5a, BULB_ON = 0xffe7a0;
/** Neon gone dark: a tube's glass, unlit. */
const DEAD = { core: 0x5e4458, halo: 0x2a1f36 };

const Part = { None: 0, Base: 1, Wall: 2, Parapet: 3, Pilaster: 4, Canopy: 5, Board: 6, Sky: 7, Ac: 8, Vent: 9, Bin: 10, Step: 11, Apron: 12 } as const;

/** A 7-by-9 face for the band, one pixel per stroke: the letters of ARCADE. */
const FACE: Record<string, string[]> = {
  A: ['.#####.', '#.....#', '#.....#', '#.....#', '#######', '#.....#', '#.....#', '#.....#', '#.....#'],
  R: ['######.', '#.....#', '#.....#', '#.....#', '######.', '#...#..', '#....#.', '#.....#', '#.....#'],
  C: ['.######', '#......', '#......', '#......', '#......', '#......', '#......', '#......', '.######'],
  D: ['#####..', '#....#.', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#....#.', '#####..'],
  E: ['#######', '#......', '#......', '#......', '#####..', '#......', '#......', '#......', '#######'],
};
/** The gem in neon, 11 by 7: a flat crown over its girdle, the pavilion down to a point. */
const GEM_TUBE = ['...#####...', '..#.....#..', '.#########.', '..#.....#..', '...#...#...', '....#.#....', '.....#.....'];

/**
 * A word or mark in neon tubes on the band: each stroke pixel a core, the pixels round it (8-connected) the tube's
 * colour, so a stroke reads as lit glass. `group` per stroke pixel, for the letter that flickers.
 */
function tubeArt(rows: string[][], gap: number): { at: Map<number, { core: boolean; group: number }>; w: number; h: number } {
  const at = new Map<number, { core: boolean; group: number }>(), h = rows[0].length;
  const key = (u: number, v: number) => (v + 1) * 1024 + u + 1;
  let x = 0;
  rows.forEach((g, k) => {
    g.forEach((row, v) => [...row].forEach((b, u) => { if (b === '#') at.set(key(x + u, v), { core: true, group: k }); }));
    x += g[0].length + gap;
  });
  const w = x - gap;
  for (const [k, p] of [...at]) {
    if (!p.core) continue;
    const u = (k % 1024) - 1, v = Math.floor(k / 1024) - 1;
    for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) {
      const n = key(u + du, v + dv);
      if (!at.has(n)) at.set(n, { core: false, group: p.group });
    }
  }
  return { at, w, h };
}
const WORD = tubeArt([...'ARCADE'].map(c => FACE[c]), 3);
const GEM_ART = tubeArt([GEM_TUBE], 0);
/** The letter that flickers: the D. */
const FLICKER = 3;
const lookup = (a: typeof WORD, u: number, v: number) => a.at.get((v + 1) * 1024 + u + 1);

/**
 * A tube along a run of pixels, as the hall's: `t` across it, 0 at its core, `u` along it. Its ends round off: the
 * halo stops a pixel short of the core's last pixel, so a tube reads as a tube, not a bar. -1 off it.
 */
function tube(t: number, u: number, len: number, ink: typeof PINK): number {
  if (u < 0 || u >= len) return -1;
  const end = u === 0 || u === len - 1;
  if (t === 0) return end ? ink.tube : ink.core;
  if (Math.abs(t) === 1 && !end) return ink.tube;
  if (Math.abs(t) === 2 && u > 1 && u < len - 2) return ink.halo;
  return -1;
}

/** An animated pixel: lit in `group` (the bulbs' phase, the sign's stuttering column, the flickering letter). */
interface Mark { group: 'bulbA' | 'bulbB' | 'sign' | 'letter'; on: number; off: number }

interface HouseArt {
  body: Raster; shadow: Raster;
  /** The bulbs lit, by phase; the sign's stuttering column and the flickering letter, dark. */
  bulbs: Raster[]; signOff: Raster; letterOff: Raster;
  /** The light from the doors and the window on the ground before them: middle and colour, in the body's pixels. */
  spill: { x: number; y: number; colour: number; rx: number; ry: number; alpha: number }[];
  /** The neon's glows, in the body's pixels: what each one is, so the stuttering ones can follow it. */
  neon: { x: number; y: number; colour: number; rx: number; ry: number; alpha: number; kind: 'steady' | 'sign' | 'letter' }[];
}

export function paintArcadeHouse(flat = false): HouseArt {
  const { w: FW, d: FD, oy: OY } = ARCADE_HOUSE, FRONT = HALL.y1 - 1, ROOF_Z = HALL.h + PARAPET;
  const sign = neon();
  const inDisc = (x: number, gy: number, c: { x: number; y: number; r: number }) => (x + 0.5 - c.x) ** 2 + (gy + 0.5 - c.y) ** 2 < c.r * c.r;
  const inRect = (x: number, gy: number, r: { x0: number; x1: number; y0: number; y1: number }) => x >= r.x0 && x < r.x1 && gy >= r.y0 && gy < r.y1;
  const pil = (x: number) => { const d = Math.abs(x - AX); return d >= PIL.in && d <= PIL.out; };
  const onBoard = (x: number) => Math.abs(x - AX) <= BOARD.half;
  const solid = (x: number, gy: number, z: number): number => {
    if (x < 0 || x >= FW || gy < 0 || gy >= FD || z < 0) return Part.None;
    if (inDisc(x, gy, BIN) && z < BIN.h) return Part.Bin;
    const dx = x - AX;
    if (Math.abs(dx) <= CANOPY.half && gy >= HALL.y1 && gy < HALL.y1 + CANOPY.out && z >= CANOPY.z0 && z <= CANOPY.z1) return Part.Canopy;
    // The pilasters stand a pixel proud of the front, up to the band.
    if (pil(x) && gy === HALL.y1 && z <= PIL.top) return Part.Pilaster;
    if (x >= HALL.x0 && x < HALL.x1 && gy >= HALL.y0 && gy < HALL.y1 && z < HALL.h) return Part.Wall;
    // The parapet: a rim two wide round the flat roof.
    if (x >= HALL.x0 && x < HALL.x1 && gy >= HALL.y0 && gy < HALL.y1 && z >= HALL.h && z < ROOF_Z
      && (x < HALL.x0 + 2 || x >= HALL.x1 - 2 || gy < HALL.y0 + 2 || gy >= HALL.y1 - 2)) return Part.Parapet;
    // The board on the roof: its face over a dark ledge on two pairs of legs.
    if (onBoard(x) && gy >= BOARD.gy0 && gy <= BOARD.gy1 && z >= BOARD.z0 && z <= BOARD.z1) {
      const u = Math.min(dx + BOARD.half, BOARD.half - dx);
      if (z < BOARD.z0 + 2 && !(u >= LEGS[0] && u <= LEGS[1])) return Part.None;
      return Part.Board;
    }
    if (z === HALL.h && SKYLIGHTS.some(s => inRect(x, gy, s))) return Part.Sky;
    if (inRect(x, gy, AC) && z >= HALL.h && z < HALL.h + AC.h) return Part.Ac;
    if (inDisc(x, gy, VENT) && z >= HALL.h && z < HALL.h + VENT.h) return Part.Vent;
    if (z < 2 && x >= HALL.x0 - 1 && x < HALL.x1 + 1 && gy >= HALL.y0 - 1 && gy < HALL.y1 + 1) return Part.Base;
    if (z < 2 && Math.abs(dx) <= STEP.half && gy >= HALL.y1 && gy < HALL.y1 + STEP.out) return Part.Step;
    if (z < 1 && Math.abs(dx) <= APRON.half && gy >= HALL.y1 && gy < HALL.y1 + APRON.out) return Part.Apron;
    return Part.None;
  };
  const TOP = BOARD.z1 + 2;
  const shadowed = (x: number, gy: number, z: number, ray = { length: 1, east: 1 }) => {
    if (flat) return false;
    for (let t = 1; z + t / ray.length < TOP; t += 0.5)
      if (solid(Math.floor(x + 0.5 - ray.east * t), Math.floor(gy + 0.5 + 0.8 * t), Math.floor(z + 0.5 + t / ray.length))) return true;
    return false;
  };
  const shade = (n: number[], dark: boolean) => {
    if (flat) return 0;
    const lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return Math.round((1 - (AMBIENT + (1 - AMBIENT) * (dark ? 0 : lam)) / TOP_LIGHT) * SHADE_SPAN);
  };
  const step = (ramp: readonly number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))];
  /** A round thing's facing, shaded in pairs of columns so its sides don't break into single pixels. */
  const round = (x: number, c: { x: number; r: number }) => {
    const px = (Math.floor((x - Math.floor(c.x - c.r)) / 2) * 2 + 1 + Math.floor(c.x - c.r) - c.x) / c.r, nx = Math.max(-1, Math.min(1, px));
    return [nx, Math.sqrt(1 - nx * nx), 0];
  };
  /** Set by `colour` when the pixel it returns is animated. */
  let mark: Mark | null = null;

  /** A cabinet seen through the window, 13 by 17 from its foot at `z` 9: marquee, screen, panel, coin door. */
  const cabinet = (u: number, v: number, body: readonly number[], screen: number, glint: number): number => {
    const edge = u === 0 || u === 12;
    if (v <= 1) return edge ? body[3] : v === 0 ? body[0] : body[1];
    if (v === 2) return body[4];
    if (v <= 7) {
      if (edge) return body[3];
      if (u === 1 || u === 11) return PANEL[4];
      // The screen: its game's colour, a scanline darker, a glint of what it plays.
      if (v === 3 && u >= 3 && u <= 4) return 0xffffff;
      if ((u === 7 || u === 8) && v === 5) return glint;
      return screen;
    }
    if (v === 8) return PANEL[4];
    if (v === 9) return u === 3 ? 0xffd35a : u === 8 || u === 10 ? 0xf4efe4 : body[1];
    if (v === 10) return body[4];
    if (v === 16) return PANEL[5];
    if (u === 6 && v === 13) return 0xff3a2a;
    return edge ? body[4] : body[3];
  };

  /** The front wall, `z` up it, where nothing stands before it. */
  const facade = (x: number, z: number, s: number): number => {
    const dx = x - AX, adx = Math.abs(dx);
    // The cap: the parapet's front, a lit chrome lip.
    // The band: the tubes, pink over cyan, the whole front; ARCADE over the window, the gem over the poster.
    if (z >= BAND.z0) {
      if (z === BAND.z0) return step(CHROME, 4 + Math.min(1, s - 1));
      const run = HALL.x1 - HALL.x0 - 4, u = x - HALL.x0 - 2;
      const cyan = tube(z - BAND.cyan, u, run, CYAN), pink = tube(z - BAND.pink, u, run, PINK);
      if (pink >= 0) return pink;
      if (cyan >= 0) return cyan;
      const lv = LETTERS.z0 + WORD.h - 1 - z, lu = x - (LETTERS.cx - (WORD.w >> 1));
      const l = lookup(WORD, lu, lv);
      if (l) {
        const on = l.core ? PINK.core : PINK.tube;
        if (l.group === FLICKER) mark = { group: 'letter', on, off: l.core ? DEAD.core : step(BAND_INK, 1 + s) };
        return on;
      }
      const g = lookup(GEM_ART, x - (GEM_X - (GEM_ART.w >> 1)), LETTERS.z0 + 1 + GEM_ART.h - 1 - z);
      if (g) return g.core ? CYAN.core : CYAN.tube;
      return step(BAND_INK, 1 + s);
    }
    if (adx <= DOOR.half && z <= DOOR.top) {
      // Two glass doors in chrome, the room through them: Ryth's desk behind the west leaf, a cabinet behind the
      // east, the hall's pink tube along the back wall, the floor's tiles.
      if (adx >= DOOR.half - 1 || z >= DOOR.top - 1 || adx === 0) return step(CHROME, adx === 0 ? 3 : dx < 0 ? 2 : 4);
      if (z === 0) return CHROME[5];
      if (z === 14 && adx >= 2 && adx <= 7) return CHROME[1];
      if (z === 15 && adx >= 2 && adx <= 7) return CHROME[4];
      const sheen = !flat && ((dx - z + 64) % 19 + 19) % 19 < 2 && z > 6;
      if (dx > 0) {
        // The Mirror Hall's machine, side by side with the door: its marquee, its screen, its dark body.
        if (dx >= 3 && dx <= 8 && z <= 23) {
          if (z >= 21) return dx === 3 || dx === 8 ? 0x46557a : z === 22 ? 0xd6e2f2 : 0xaebfd8;
          if (z >= 15 && z <= 19 && dx >= 4 && dx <= 7) return sheen ? 0xd8f4ff : z === 19 ? 0xb8e4ff : 0x6fc3ff;
          if (z === 13 && dx === 5) return 0xff3a2a;
          return z === 14 ? 0x46557a : dx === 3 || dx === 8 ? 0x232b45 : 0x2f3a58;
        }
      } else if (adx >= 2 && adx <= 9 && z <= 11) {
        if (z === 11) return CHROME[2];
        if (z === 10) return CYAN.tube;
        if (z === 6 && adx % 3 === 0) return GEM[1];
        if (z === 5 && adx % 3 === 0) return GEM[3];
        return z >= 8 ? 0x2a2140 : 0x1e1832;
      }
      if (sheen) return SHEEN;
      if (z === 27) return PINK.tube;
      if (z === 26 || z === 28) return PINK.halo;
      if (z <= 5) return (Math.floor((dx + 20) / 4) + Math.floor(z / 3)) % 2 ? INDIGO[1] : LILAC[1];
      return z < 8 ? INSIDE_LOW : INSIDE;
    }
    if (x >= WINDOW.x0 && x <= WINDOW.x1 && z >= WINDOW.z0 && z <= WINDOW.z1) {
      if (z === WINDOW.z0) return CHROME[1];
      if (z === WINDOW.z1 || x === WINDOW.x0) return CHROME[3];
      if (x === WINDOW.x1) return CHROME[4];
      if (z === WINDOW.z1 - 1 || x === WINDOW.x0 + 1) return PANEL[5];
      // Three of our cabinets in their games' colours, the hall's tubes on the wall behind them.
      const bodies = [MINE_BODY, HEDGE_BODY, DASH_BODY], screens = [0xc77dff, 0x7fdc6a, 0xff7a5a], glints = [0xffd35a, 0xe04848, 0xffffff];
      for (const [k, c0] of CABINETS.entries()) {
        const v = 25 - z;
        if (x >= c0 && x < c0 + 13 && v >= 0 && v <= 16) return cabinet(x - c0, v, bodies[k], screens[k], glints[k]);
      }
      const sheen = !flat && ((x - z) % 23 + 23) % 23 < 2;
      if (sheen) return SHEEN;
      if (z === 29) return PINK.tube;
      if (z === 28 || z === 30) return PINK.halo;
      if (z === 27) return CYAN.halo;
      if (z === 26) return CYAN.tube;
      if (z === 25) return CYAN.halo;
      if (z === 9) return LILAC[2];
      return z < 13 ? INSIDE_LOW : INSIDE;
    }
    if (x >= POSTER.x0 && x <= POSTER.x1 && z >= POSTER.z0 && z <= POSTER.z1) {
      // A poster lit from behind: the gem on violet, three coins under it.
      if (z === POSTER.z0 || x === POSTER.x1) return CHROME[4];
      if (z === POSTER.z1 || x === POSTER.x0) return CHROME[2];
      if (z === POSTER.z0 + 1 || z === POSTER.z1 - 1 || x === POSTER.x0 + 1 || x === POSTER.x1 - 1) return PINK.tube;
      const gx = Math.abs(x - GEM_X), gz = z - 21;
      // The gem, faceted: a crown of three rows over its girdle, the pavilion down to a point, lit from the west.
      if (gz >= 0 && gz <= 3 && gx <= 6 - (gz === 3 ? 2 : gz === 2 ? 1 : 0)) return gz === 3 ? GEM[0] : gz === 0 ? GEM[1] : x < GEM_X ? GEM[1] : GEM[2];
      if (gz < 0 && gz >= -6 && gx <= 6 + gz) return x < GEM_X - 1 ? GEM[2] : x <= GEM_X ? GEM[3] : GEM[4];
      if (z >= 11 && z <= 12 && [-4, 0, 4].some(c => Math.abs(x - GEM_X - c) <= 1)) return z === 12 ? YELLOW[1] : YELLOW[3];
      return z > 25 ? 0x3e2766 : z > 17 ? 0x33205a : 0x291a4a;
    }
    // The plinth: the pink tube low along it, where there's no door.
    if (z <= 6) {
      const run = (x >= HALL.x0 + 2 && x <= AX - PIL.out - 2) ? [HALL.x0 + 2, AX - PIL.out - 2] : (x >= AX + PIL.out + 2 && x <= HALL.x1 - 3) ? [AX + PIL.out + 2, HALL.x1 - 3] : null;
      if (run) {
        // A slimmer tube than the band's: its core and glass, no halo, so the foot stays dark.
        const c = Math.abs(z - 4) <= 1 ? tube(z - 4, x - run[0], run[1] - run[0] + 1, PINK) : -1;
        if (c >= 0) return c;
      }
      return step(BAND_INK, 1 + s);
    }
    if (z === 7) return step(CHROME, 4 + Math.min(1, s - 1));
    // The hall's indigo in panels: each lit along its west edge, a seam at its east, a shadow under the band.
    const col = (x - HALL.x0) % 9;
    return step(WALL, (col === 0 ? 1 : col === 8 ? 3 : 2) + (z === BAND.z0 - 1 ? 1 : 0) + s - 1);
  };

  /**
   * The flat roof: dark violet felt laid in strips east to west, each lapped over the next with a lit edge and a dark
   * seam.
   */
  const roof = (gy: number, s: number): number => {
    const v = (gy - HALL.y0) % 8;
    // In the parapet's shadow the seams are lost.
    if (v === 0 && s < 3) return step(ROOF, 4 + s);
    if (v === 1) return step(ROOF, 1 + s);
    return step(ROOF, 2 + s);
  };

  const colour = (part: number, x: number, gy: number, z: number, top: boolean): number => {
    const dx = x - AX;
    switch (part) {
      case Part.Base: return top ? PANEL[2] : step(PANEL, 3 + shade([0, 1, 0], shadowed(x, gy, z)) - 1);
      case Part.Step: {
        if (top) return gy === HALL.y1 + STEP.out - 1 ? CHROME[2] : step(PANEL, 1 + shade([0, 0, 1], shadowed(x, gy, z + 1)));
        return step(CHROME, 4 + shade([0, 1, 0], shadowed(x, gy, z)) - 1);
      }
      case Part.Apron: {
        // The floor's tiles carried out: four to a side, the two inks in a check, a chrome edge round it.
        const s = shade([0, 0, 1], shadowed(x, gy, z + 1));
        if (gy === HALL.y1 + APRON.out - 1 || Math.abs(dx) === APRON.half) return step(CHROME, 3 + s);
        const dark = (Math.floor((dx + 64) / 4) + Math.floor((gy - HALL.y1) / 4)) % 2 !== 0;
        return step(dark ? TILE_B : TILE_A, 1 + s);
      }
      case Part.Wall: {
        if (top) return roof(gy, shade([0, 0, 1], shadowed(x, gy, z + 1)));
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        if (gy !== FRONT) return step(WALL, 3 + s);
        return facade(x, z, s);
      }
      case Part.Parapet: {
        if (top) return step(CHROME, gy >= HALL.y1 - 2 ? 2 : 4);
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        if (gy === FRONT) return z === ROOF_Z - 1 ? CHROME[1] : step(CHROME, 3 + Math.min(1, s - 1));
        return step(CHROME, 4 + s);
      }
      case Part.Pilaster: {
        // Chrome, a cyan tube up its middle, a capital and a base.
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        if (top) return CHROME[1];
        const a = Math.abs(dx) - PIL.in;
        if (z <= 2 || z >= PIL.top - 1) return step(CHROME, (z === PIL.top || z === 2 ? 1 : 3) + Math.min(1, s - 1));
        if (a === 0 || a === 4) return step(CHROME, (a === 0 ? 2 : 4) + Math.min(1, s - 1));
        const end = z === 3 || z === PIL.top - 2;
        return a === 2 && !end ? CYAN.core : CYAN.tube;
      }
      case Part.Canopy: {
        // A marquee over the door: a chrome lip and foot, a row of bulbs between; its top lit violet.
        if (top) return gy === HALL.y1 + CANOPY.out - 1 ? CHROME[2] : gy === HALL.y1 ? PANEL[3] : step(TILE_A, 1 + shade([0, 0, 1], shadowed(x, gy, z + 1)));
        if (gy !== HALL.y1 + CANOPY.out - 1) return PANEL[4];
        if (z === CANOPY.z1) return CHROME[1];
        if (z === CANOPY.z0) return CHROME[4];
        if (Math.abs(dx) === CANOPY.half) return CHROME[3];
        if (z === CANOPY.z0 + 3 && Math.abs(dx) % 3 === 0 && Math.abs(dx) < CANOPY.half - 1) {
          mark = { group: Math.abs(dx) % 6 === 0 ? 'bulbA' : 'bulbB', on: BULB_ON, off: BULB_OFF };
          return BULB_OFF;
        }
        return z === CANOPY.z0 + 1 ? PINK.halo : PANEL[4];
      }
      case Part.Board: {
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        if (top) return gy === BOARD.gy1 ? CHROME[1] : CHROME[3];
        if (gy !== BOARD.gy1) return step(PANEL, 3 + s);
        if (z < BOARD.z0 + 2) return step(CHROME, (z === BOARD.z0 + 1 ? 4 : 5) + Math.min(1, s - 1));
        // The face, as the scoreboard's case: a chrome frame, bulbs set in its groove every four pixels, black glass
        // in it with the hall's temple in neon.
        const u = dx + BOARD.half, v = BOARD.z1 - z, w = 2 * BOARD.half + 1, h = BOARD.z1 - BOARD.z0 - 1;
        const e = Math.min(u, v, w - 1 - u, h - 1 - v);
        if (e === 2) {
          // Numbered clockwise from the top-left corner, so the two phases alternate all the way round.
          const across = (w - 5) / 4, down = (h - 5) / 4;
          const k = v === 2 && (u - 2) % 4 === 0 ? (u - 2) / 4
            : u === w - 3 && (v - 2) % 4 === 0 ? across + (v - 2) / 4
            : v === h - 3 && (u - 2) % 4 === 0 ? across + down + (w - 3 - u) / 4
            : u === 2 && (v - 2) % 4 === 0 ? 2 * across + down + (h - 3 - v) / 4 : -1;
          if (k >= 0) {
            mark = { group: k % 2 === 0 ? 'bulbA' : 'bulbB', on: BULB_ON, off: BULB_OFF };
            return BULB_OFF;
          }
          return PANEL[3];
        }
        if (e === 0) return v === 0 || u === 0 ? CHROME[2] : CHROME[5];
        if (e <= 3) return v < 3 || u < 3 ? CHROME[3] : CHROME[4];
        if (e === 4) return PANEL[5];
        const sx = u - ((w - SIGN.w) >> 1), sv = v - ((h - SIGN.h) >> 1), c = sign.on.get(sx, sv);
        if (c >= 0) {
          const t = sign.tubes.find(p => p.x === sx && p.y === sv);
          if (t?.part === 2) mark = { group: 'sign', on: c, off: sign.off.get(sx, sv) };
          return c;
        }
        return 0x0b0a12;
      }
      case Part.Sky: {
        // A skylight: a chrome frame, its glass lit violet from the room, the hall's pink and cyan crossing it.
        const sk = SKYLIGHTS.find(q => inRect(x, gy, q))!;
        const e = Math.min(x - sk.x0, sk.x1 - 1 - x, gy - sk.y0, sk.y1 - 1 - gy);
        if (e === 0) return gy === sk.y1 - 1 ? CHROME[4] : CHROME[2];
        if ((x - sk.x0) === 6) return CHROME[4];
        if (gy === sk.y0 + 2) return PINK.tube;
        if (gy === sk.y0 + 4) return CYAN.halo;
        return gy < sk.y0 + 2 ? 0x9a72d8 : 0x7a55b8;
      }
      case Part.Ac: {
        const s = shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, z + (top ? 1 : 0)));
        if (top) {
          // A fan under a round grille in the top.
          const d = Math.hypot(x + 0.5 - (AC.x0 + 7), gy + 0.5 - (AC.y0 + 6));
          if (d < 5) return d < 1.5 ? CHROME[4] : step(CHROME, (Math.floor(d) % 2 ? 4 : 3) + s);
          return step(CHROME, 2 + s);
        }
        // Its louvres down the front.
        if (x > AC.x1 - 9 && x < AC.x1 - 2 && z > HALL.h + 2 && z < HALL.h + AC.h - 2) return step(CHROME, (z % 2 ? 3 : 5) + s);
        return step(CHROME, 3 + s);
      }
      case Part.Vent: {
        if (top) return inDisc(x, gy, { ...VENT, r: VENT.r - 1 }) ? PANEL[5] : CHROME[2];
        return step(CHROME, 3 + shade(round(x, VENT), shadowed(x, gy, z)));
      }
      case Part.Bin: {
        if (top) return inDisc(x, gy, { ...BIN, r: BIN.r - 1.4 }) ? 0x0b0a12 : CHROME[2];
        // Chrome, ribbed, a pink band round it.
        const s = shade(round(x, BIN), shadowed(x, gy, z));
        if (z === BIN.h - 1) return step(CHROME, 1 + s);
        if (z === 3 || z === 4) return z === 4 ? PINK.tube : PINK.halo;
        return step(CHROME, (z % 3 === 0 ? 3 : 2) + s);
      }
    }
    return -1;
  };

  const H = OY + FD;
  const body = new Raster(FW, H), marks = new Map<number, Mark>();
  for (let sy = 0; sy < H; sy++) for (let x = 0; x < FW; x++) {
    const y = sy - OY;
    for (let gy = FD - 1; gy >= 0; gy--) {
      const z = gy - y;
      if (z < 0) break;
      const part = solid(x, gy, z);
      if (!part) continue;
      mark = null;
      const c = colour(part, x, gy, z, !solid(x, gy, z + 1));
      if (c < 0) continue;
      body.set(x, sy, c);
      if (mark) marks.set(sy * FW + x, mark);
      break;
    }
  }
  const layer = (group: Mark['group'], lit: boolean) => {
    const r = new Raster(FW, H);
    for (const [i, m] of marks) if (m.group === group) r.set(i % FW, Math.floor(i / FW), lit ? m.on : m.off);
    return r;
  };

  const shadow = new Raster(ARCADE_HOUSE.shadowW, ARCADE_HOUSE.shadowOy + FD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < shadow.w; x++) {
    const gy = sy - ARCADE_HOUSE.shadowOy;
    if (solid(x, gy, 0)) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => solid(x + dx, gy + dy, 0))) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  /** Where a pixel of the front wall lands in the body, `z` up it; and of the board's face. */
  const faceY = (z: number) => OY + FRONT - z, boardY = (z: number) => OY + BOARD.gy1 - z;
  return {
    body, shadow,
    bulbs: [layer('bulbA', true), layer('bulbB', true)], signOff: layer('sign', false), letterOff: layer('letter', false),
    spill: [
      { x: AX, y: OY + HALL.y1 + 10, colour: 0xd070ff, rx: 24, ry: 9, alpha: 0.32 },
      { x: (WINDOW.x0 + WINDOW.x1) / 2, y: OY + HALL.y1 + 5, colour: 0x8a7aff, rx: 30, ry: 7, alpha: 0.22 },
      { x: (HALL.x0 + HALL.x1) / 2, y: OY + HALL.y1 + 2, colour: 0xff6cc4, rx: 76, ry: 4, alpha: 0.16 },
    ],
    neon: [
      { x: AX, y: boardY((BOARD.z0 + BOARD.z1) / 2 + 2), colour: 0xffb04a, rx: 28, ry: 18, alpha: 0.16, kind: 'sign' },
      { x: LETTERS.cx, y: faceY(LETTERS.z0 + 4), colour: 0xff5fae, rx: 34, ry: 9, alpha: 0.3, kind: 'letter' },
      { x: GEM_X, y: faceY(LETTERS.z0 + 4), colour: 0x5ee6ff, rx: 10, ry: 7, alpha: 0.3, kind: 'steady' },
      { x: (HALL.x0 + HALL.x1) / 2, y: faceY(BAND.cyan), colour: 0x5ee6ff, rx: 78, ry: 4, alpha: 0.24, kind: 'steady' },
      { x: (HALL.x0 + HALL.x1) / 2, y: faceY(BAND.pink), colour: 0xff6cc4, rx: 78, ry: 4, alpha: 0.24, kind: 'steady' },
      ...[-1, 1].map(sx => ({ x: AX + sx * (PIL.in + 2), y: faceY(17), colour: 0x5ee6ff, rx: 5, ry: 17, alpha: 0.26, kind: 'steady' as const })),
      { x: AX, y: OY + HALL.y1 + CANOPY.out - 1 - (CANOPY.z0 + 3), colour: 0xffd27a, rx: 20, ry: 5, alpha: 0.22, kind: 'steady' },
      { x: GEM_X, y: faceY(20), colour: 0xc063c3, rx: 12, ry: 13, alpha: 0.2, kind: 'steady' },
      ...SKYLIGHTS.map(q => ({ x: (q.x0 + q.x1) / 2, y: OY + (q.y0 + q.y1) / 2 - HALL.h, colour: 0xb070ff, rx: 9, ry: 6, alpha: 0.18, kind: 'steady' as const })),
    ],
  };
}

let houseArt: { body: Texture; shadow: Texture; bulbs: Texture[]; signOff: Texture; letterOff: Texture; glow: Texture; art: HouseArt } | undefined;

function sprite(t: Texture, ax: number, ay: number): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / ARCADE_HOUSE.P);
  return s;
}

/**
 * The arcade's house on its footprint, its cast shadow, and its motion: the bulbs chasing round the board and along
 * the canopy, the temple's middle column stuttering as it does inside, the D of ARCADE dropping out now and then, the
 * neon humming and the doors' light on the ground.
 */
export function arcadeHouse(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!houseArt) {
    const h = paintArcadeHouse();
    houseArt = {
      body: h.body.texture(), shadow: h.shadow.texture(), bulbs: h.bulbs.map(b => b.texture()),
      signOff: h.signOff.texture(), letterOff: h.letterOff.texture(), glow: glowTexture(12, 12, 3, 1.8), art: h,
    };
  }
  const a = houseArt, h = a.art, K = B / ARCADE_HOUSE.P, body = new Container(), shadow = new Container();
  body.addChild(sprite(a.body, 0, ARCADE_HOUSE.oy));
  const signOff = body.addChild(sprite(a.signOff, 0, ARCADE_HOUSE.oy));
  const letterOff = body.addChild(sprite(a.letterOff, 0, ARCADE_HOUSE.oy));
  const bulbs = a.bulbs.map(t => body.addChild(sprite(t, 0, ARCADE_HOUSE.oy)));
  shadow.addChild(sprite(a.shadow, 0, ARCADE_HOUSE.shadowOy));
  const glow = (n: { x: number; y: number; colour: number; rx: number; ry: number }, into: Container) => {
    const g = new Sprite(a.glow);
    g.anchor.set(0.5);
    g.scale.set((K * n.rx) / 12, (K * n.ry) / 12);
    g.tint = n.colour;
    g.blendMode = 'add';
    g.position.set(n.x * K, (n.y - ARCADE_HOUSE.oy) * K);
    into.addChild(g);
    return g;
  };
  const spills = h.spill.map(sp => ({ g: glow(sp, shadow), sp }));
  const glows = h.neon.map(n => ({ g: glow(n, body), n }));
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  return {
    body, shadow,
    update(time) {
      // The temple's middle column stutters as inside, a few seconds apart; the D drops out more rarely.
      const stutter = valueNoise(time * 0.45, 5, 77) > 0.8 && Math.sin(time * 41) <= 0.1;
      const flicker = valueNoise(time * 0.3, 9, 81) > 0.82 && Math.floor(time * 13) % 3 !== 0;
      signOff.visible = stutter;
      letterOff.visible = flicker;
      const hum = 0.03 * valueNoise(time * 19, 4, 65);
      for (const { g, n } of glows) g.alpha = n.alpha * (n.kind === 'letter' && flicker ? 0.75 : n.kind === 'sign' && stutter ? 0.85 : 1) + hum;
      // The bulbs chase, a step every third of a second.
      const k = Math.floor(time * 3) % 2;
      bulbs.forEach((b, i) => { b.visible = i === k; });
      for (const { g, sp } of spills) g.alpha = sp.alpha + hum;
    },
  };
}
