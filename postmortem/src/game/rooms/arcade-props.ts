import { hash } from '../noise';
import { Raster } from '../pixelart';
import { DARK } from './amphitheatre';
import { CHROME, PANEL, PINK, RED, TEAL, YELLOW } from './arcade-art';
import { EAST, LIP, render, shade, WEST, type Piece } from './studio-props';

/**
 * The arcade's machines and furniture. The cabinets are modelled as solids and drawn in the room's projection
 * (`render`), so each keeps where its pixels are for the light: the marquee box overhanging at the top, the screen
 * sunk in its bezel under it, the control panel jutting out at the waist with its stick and buttons, the coin door
 * below with its slots lit red, the side panels' T-moulding framing the whole silhouette. Each game's cabinet is its
 * own colour and marquee; the cocktail table for the Tactics Table is a low box with its screen in the top. Their
 * screens are left dark here: the room paints them (`arcade-screens.ts`).
 */

type Ramp = readonly number[];
const at = (ramp: Ramp, i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(i)))];

/** Cabinet paint, palest first, one per game. */
export const MINE_BODY = [0x9a8ab8, 0x7a6a9a, 0x5d4f7c, 0x45395f, 0x312846, 0x221b31];
export const HEDGE_BODY = [0xa9d48a, 0x7fb366, 0x5a8f4c, 0x3f6d3b, 0x2c4f2d, 0x1d3420];
export const DASH_BODY = [0xf49a8a, 0xdc5e52, 0xb23b3c, 0x87283a, 0x5e1d2f, 0x3c1522];
export const MIRROR_BODY = [0xd6e2f2, 0xaebfd8, 0x8698bb, 0x63759a, 0x46557a, 0x2f3a58];
/** Wood-grain laminate: the cocktail table's sides, the counter's top. */
export const LAMINATE = [0xe0b383, 0xc4925f, 0xa47447, 0x825836, 0x5f3f28, 0x3f2a1c];
/** A screen's glass when its picture is off: almost black, a hint of the tube's green. */
export const GLASS = 0x0c1412;
/** The gem's violet: the Deep Mine's marquee, the flyer. */
export const GEM = [0xffd9ff, 0xfc86ff, 0xc063c3, 0x9d4b9f, 0x6e3373, 0x4a2152];

/** A marked spot in a raster: a screen's glass, a coin slot. */
export interface Rect { x: number; y: number; w: number; h: number }

export interface Cabinet {
  piece: Piece;
  /** The screen's glass in the raster, to paint over; the marquee's face. */
  screen: Rect;
  marquee: Rect;
  /** The coin slots' lit pixels. */
  coins: { x: number; y: number }[];
}

export interface CabinetSpec {
  body: Ramp;
  /** The T-moulding round the side panels. */
  trim: Ramp;
  /** Height; the marquee's art, 19 by 7, painted on a backlit panel. */
  h: number;
  marquee: Raster;
  /** The stick's ball and the buttons' colours. */
  ball: number;
  buttons: number[];
}

/** Sentinels for the glass and the marquee while drawing, replaced once their rectangles are known. */
const GLASS_KEY = 0x010203, MARQUEE_KEY = 0x020304;

/**
 * An upright cabinet, 23 wide and 11 deep. In profile from the front: the marquee box to y 9 over the top ten rows,
 * the screen's bezel at y 6 under it with the glass a row behind, side panels hooding the screen out to y 9, the
 * control panel out to y 10 at the waist, the lower body at y 8 and the kick plate at y 7.
 */
const UPRIGHT = { w: 23, d: 11, panelTop: 29 };
/** An upright's parts at a point (its front to the south), -1 for air. */
function upright(h: number) {
  const { w, panelTop } = UPRIGHT, top = h - 1, mq = h - 10;
  const front = (x: number, z: number): number => {
    const side = x === 0 || x === w - 1;
    if (z >= mq) return 9;
    if (z > panelTop) return side ? 9 : x >= 3 && x <= 19 && z >= 32 && z <= mq - 3 ? 5 : 6;
    if (z >= 24) return 10;
    if (z >= 3) return 8;
    return side ? 8 : 7;
  };
  return (x: number, y: number, z: number): number => {
    // The stick: a shaft and a ball over the panel's west side.
    if (x === 6 && y === 9 && z > panelTop && z <= panelTop + 2) return 9;
    if (x >= 5 && x <= 7 && y >= 8 && y <= 9 && z === panelTop + 3) return 10;
    if (y > front(x, z)) return -1;
    const side = x === 0 || x === w - 1;
    if (side) return 0;
    if (z >= mq) return z === top ? 8 : 4;
    if (z > panelTop) return x >= 3 && x <= 19 && z >= 32 && z <= mq - 3 ? 3 : 2;
    if (z >= 24) return 5;
    if (z >= 3) return x >= 7 && x <= 15 && z >= 6 && z <= 19 ? 6 : 1;
    return 7;
  };
}

export function cabinet(spec: CabinetSpec): Cabinet {
  const { w, d, panelTop } = UPRIGHT, h = spec.h, mq = h - 10;
  const piece = render({
    w, d, h,
    at: upright(h),
    colour: (m, x, y, z, isTop, e) => {
      const { body, trim } = spec;
      if (m === 9) return CHROME[3];
      if (m === 10) return isTop ? at([spec.ball], 0) : DARK[1];
      if (m === 0) {
        // The side panel: its T-moulding along the front edge and the top, the panel's own paint behind.
        if (isTop) return y === 0 ? body[4] : trim[1];
        return x === 0 ? trim[1] : trim[3];
      }
      if (m === 8) return isTop ? (e & LIP ? spec.body[2] : spec.body[4]) : PANEL[3];
      if (m === 4) return isTop ? PANEL[2] : MARQUEE_KEY;
      if (m === 3) return isTop ? PANEL[4] : GLASS_KEY;
      if (m === 2) {
        // The bezel: black, a line of the game's colour round the glass, the hood's shadow down its sides.
        if (isTop) return PANEL[3];
        const ring = (x === 2 || x === 20) && z >= 31 && z <= mq - 2 || (z === 31 || z === mq - 2) && x >= 2 && x <= 20;
        if (ring) return body[1];
        return x <= 1 || x >= 21 ? PANEL[5] : PANEL[4];
      }
      if (m === 5) {
        if (isTop) {
          // The panel's top: the game's colour, the buttons in a row east of the stick, the stick's base plate.
          const bx = [11, 14, 17].indexOf(x);
          if (bx >= 0 && y === 8) return spec.buttons[bx];
          if (bx >= 0 && y === 9) return DARK[1];
          if (x >= 5 && x <= 7 && y >= 8 && y <= 9) return PANEL[2];
          return e & LIP ? body[0] : body[1];
        }
        return z === panelTop - 1 ? trim[1] : shade(body, 2, false, e);
      }
      if (m === 6) {
        // The coin door: steel, a slot over each return, a lock.
        const u = x - 7, v = z - 6;
        if (u === 0 || v === 13) return CHROME[2];
        if (u === 8 || v === 0) return CHROME[5];
        if (u === 3 && v >= 9 && v <= 11) return 0xff3a2a;
        if (v === 5 && u >= 2 && u <= 4) return PANEL[4];
        if (v === 3 && u === 4) return CHROME[1];
        return CHROME[4];
      }
      if (m === 7) return PANEL[4];
      // The lower body: the game's colour, a stripe of its trim along the top.
      if (z === 23) return body[0];
      if (z === 22) return trim[2];
      return e & EAST ? body[3] : e & WEST ? body[1] : body[2];
    },
    glow: m => m === 3 || m === 4,
  });
  const r = piece.r, find = (key: number): Rect => {
    let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.get(x, y) === key) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  };
  const screen = find(GLASS_KEY), marquee = find(MARQUEE_KEY);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    if (r.get(x, y) === GLASS_KEY) r.set(x, y, GLASS);
    if (r.get(x, y) === MARQUEE_KEY) {
      // The marquee: a chrome frame round the backlit art.
      const u = x - marquee.x, v = y - marquee.y, edge = u === 0 || v === 0 || u === marquee.w - 1 || v === marquee.h - 1;
      r.set(x, y, edge ? (v === 0 ? CHROME[1] : CHROME[4]) : spec.marquee.get(u - 1, v - 1) >= 0 ? spec.marquee.get(u - 1, v - 1) : 0xf4efe4);
    }
  }
  // The marquee's frame isn't lit from inside: only its art.
  piece.glow = piece.glow.filter(g => {
    const c = r.get(g.x, g.y);
    return c !== CHROME[1] && c !== CHROME[4];
  });
  const coins: Cabinet['coins'] = [];
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.get(x, y) === 0xff3a2a) coins.push({ x, y });
  return { piece, screen, marquee, coins };
}

// ---------------------------------------------------------------- marquees, 19 by 7

/** A marquee's art from rows of characters, each mapped to a colour; '.' the backlit panel. */
function art(rows: string[], ink: Record<string, number>, ground: number): Raster {
  const r = new Raster(19, 7);
  rows.forEach((row, y) => [...row].forEach((ch, x) => r.set(x, y, ch === '.' ? ground : ink[ch])));
  return r;
}

/** The Deep Mine: a cut gem between two chevrons pointing down, on the cave's dark. */
export const MINE_MARQUEE = () => art([
  '...................',
  '...................',
  '.#...#..abc..#...#.',
  '..#.#..abbcd..#.#..',
  '...#....bcd....#...',
  '.........d.........',
  '...................',
], { '#': YELLOW[1], a: GEM[0], b: GEM[1], c: GEM[2], d: GEM[4] }, 0x241a33);

/** The Hedge Garden: a hedge's crown along the bottom, a watching eye over it. */
export const HEDGE_MARQUEE = () => art([
  '.......aaaaa.......',
  '.....aa#####aa.....',
  '.....a##ooo##a.....',
  '.....aa#####aa.....',
  '.g.g...aaaaa...g.g.',
  'ggggg.g.g.g.g.ggggg',
  'hhhhhhhhhhhhhhhhhhh',
], { a: 0xf4efe4, '#': 0x2c6b4a, o: 0x0f1d17, g: 0x7fd36a, h: 0x3f8f45 }, 0x16301f);

/** The Dash Gauntlet: speed streaks into an arrow, on red. */
export const DASH_MARQUEE = () => art([
  '...........##......',
  '...........###.....',
  '.=====..#########..',
  '...=====##########.',
  '.=====..#########..',
  '...........###.....',
  '...........##......',
], { '#': 0xfff4e6, '=': 0xffc2a8 }, 0x9e2a35);

/** The Mirror Hall: two figures facing across a line, one blue, one amber. */
export const MIRROR_MARQUEE = () => art([
  '.........|.........',
  '...bb....|....aa...',
  '..bbbb...|...aaaa..',
  '...bb.>..|..<.aa...',
  '..bbbb...|...aaaa..',
  '..b..b...|...a..a..',
  '.........|.........',
], { b: 0x6fc3ff, a: 0xffb35a, '>': 0x6fc3ff, '<': 0xffb35a, '|': 0xf4efe4 }, 0x1c2540);

// ---------------------------------------------------------------- the cocktail table

export interface Cocktail { piece: Piece; screen: Rect; coins: { x: number; y: number }[] }

/**
 * The Tactics Table's cocktail cabinet: a low box 21 wide and 25 deep you sit at, the screen in its glass top facing
 * up, a stick and two buttons at the end toward the player, laminate sides, a coin slot in its front.
 */
export function cocktail(): Cocktail {
  const w = 21, d = 25, h = 22, top = h - 1;
  const piece = render({
    w, d, h,
    at: (x, y, z) => {
      if (x === 5 && y === 21 && z > top && z <= top + 2) return 9;
      if (x >= 4 && x <= 6 && y >= 20 && y <= 21 && z === top + 3) return 10;
      if (z > top) return -1;
      // The base set in under the box.
      if (z < 3) return x >= 2 && x < w - 2 && y >= 2 && y < d - 2 ? 7 : -1;
      return z === top ? (x >= 4 && x <= 16 && y >= 5 && y <= 17 ? 3 : 8) : 1;
    },
    colour: (m, x, y, z, isTop, e) => {
      if (m === 9) return CHROME[3];
      if (m === 10) return isTop ? 0x4fa8ff : DARK[1];
      if (m === 7) return PANEL[5];
      if (m === 3) return GLASS_KEY;
      if (m === 8) {
        // The top's frame: black, the end panel's buttons, its edge lit.
        if (y >= 20 && y <= 22 && (x === 10 || x === 13)) return y === 21 ? [0xff5a4a, 0xffd35a][x === 10 ? 0 : 1] : PANEL[4];
        if (y >= 20 && y <= 22 && x >= 4 && x <= 6) return PANEL[2];
        return e & LIP ? PANEL[0] : e & (EAST | WEST) ? PANEL[2] : PANEL[3];
      }
      // The sides: laminate, a black band at the top, the coin slot in the front.
      if (z >= top - 2) return z === top - 1 ? CHROME[3] : PANEL[4];
      if (y === d - 1 && z >= 9 && z <= 10 && x >= 9 && x <= 11) return z === 10 ? 0xff3a2a : PANEL[5];
      if (y === d - 1 && z >= 7 && z <= 12 && x >= 7 && x <= 13) return x === 7 || z === 12 ? CHROME[2] : CHROME[4];
      return shade(LAMINATE, 2, false, e);
    },
    glow: m => m === 3,
  });
  const r = piece.r;
  let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.get(x, y) === GLASS_KEY) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); r.set(x, y, GLASS); }
  const coins: Cocktail['coins'] = [];
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.get(x, y) === 0xff3a2a) coins.push({ x, y });
  return { piece, screen: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, coins };
}

// ---------------------------------------------------------------- furniture

/** A bar stool: a round red vinyl seat on a chrome post and a ring foot, 13 wide, its post on the middle pixel. */
export function stool(): Raster {
  const w = 13, h = 21, r = new Raster(w, h), cx = 6;
  // The seat: an ellipse's top over a short padded side.
  for (let y = 0; y < 6; y++) for (let x = 0; x < w; x++) {
    const top = Math.hypot((x - cx) / 6.4, (y - 2) / 2.4) <= 1, side = y >= 2 && y <= 5 && Math.abs(x - cx) <= 6 - (y === 5 ? 1 : 0);
    if (top && y <= 3) r.set(x, y, y === 0 || x < 4 ? RED[0] : RED[1]);
    else if (side) r.set(x, y, y === 5 ? RED[4] : x > cx + 3 ? RED[3] : RED[2]);
  }
  // The post, the foot ring.
  for (let y = 6; y < h - 3; y++) r.set(cx, y, CHROME[1]);
  for (let x = 2; x <= 10; x++) r.set(x, h - 8, x < 4 || x > 8 ? CHROME[4] : CHROME[2]);
  for (let x = 1; x < w - 1; x++) { r.set(x, h - 2, x < 5 ? CHROME[2] : CHROME[3]); r.set(x, h - 1, CHROME[5]); }
  r.set(1, h - 3, CHROME[3]); r.set(w - 2, h - 3, CHROME[4]);
  return r;
}

/** The redemption counter under the scoreboard: a laminate top with a chrome edge over a black front, 75 by 16 by 26. */
export const COUNTER = { w: 75, d: 16, h: 26 };
export function counter(): Piece {
  const { w, d, h } = COUNTER;
  return render({
    w, d, h,
    at: (x, y, z) => (z >= h - 3 ? 0 : y < d - 2 && x >= 1 && x < w - 1 ? 1 : -1),
    colour: (m, x, y, z, isTop, e) => {
      if (m === 0) {
        if (isTop) return e & LIP ? LAMINATE[2] : (y + Math.floor(x / 11)) % 5 === 0 ? LAMINATE[4] : LAMINATE[3];
        return z === h - 3 ? CHROME[4] : CHROME[2];
      }
      // The front: black board between chrome ends, a stripe of the carpet's confetti inks along it, a kick at its foot.
      if (x <= 2 || x >= w - 3) return x === 1 ? CHROME[2] : CHROME[4];
      if (z < 3) return PANEL[5];
      if (z === 15 || z === 16) return [TEAL[1], PINK[1], YELLOW[1]][Math.floor((x - 3) / 23) % 3];
      if (z === 17) return PANEL[1];
      return x % 9 === 0 ? PANEL[4] : PANEL[2];
    },
  });
}

/** A paper cup with a lid and straw, left on the counter: 5 by 9. */
export function cup(): Raster {
  const r = new Raster(5, 9);
  r.set(3, 0, RED[1]); r.set(3, 1, RED[1]);
  for (let x = 0; x < 5; x++) r.set(x, 2, x === 0 ? 0xffffff : 0xdcd6e6);
  for (let y = 3; y < 9; y++) for (let x = 0; x < 5; x++) {
    if ((y === 8 && (x === 0 || x === 4))) continue;
    r.set(x, y, y === 5 || y === 6 ? (x < 2 ? RED[1] : RED[2]) : x < 2 ? 0xf4efe4 : x === 4 ? 0xb9b2c4 : 0xdcd6e6);
  }
  return r;
}

/** A metal bin, a cup and a crumpled flyer over its rim; 12 by 17. */
export function bin(): Piece {
  const w = 12, d = 10, h = 16, cx = (w - 1) / 2, cy = (d - 1) / 2;
  return render({
    w, d, h,
    at: (x, y, z) => (Math.hypot((x - cx) / (w / 2), (y - cy) / (d / 2)) <= 1 - (1 - z / h) * 0.12 ? (z === h - 1 ? 1 : 0) : -1),
    colour: (m, x, y, _z, isTop, e) => {
      if (m === 1 || isTop) {
        if (x >= 6 && x <= 7 && y >= 2 && y <= 3) return y === 2 ? RED[1] : RED[3];
        return hash(x, y, 97) < 0.35 ? 0x8f899c : (x + y) % 3 ? 0xb9b3c4 : 0xa29cae;
      }
      return x % 3 === 0 ? CHROME[6] : e & EAST ? CHROME[6] : x < cx ? CHROME[4] : CHROME[5];
    },
  });
}

// ---------------------------------------------------------------- the wall's lights

/**
 * The neon sign: our temple, as on our site's icon, in tubes: a gold pediment over its architrave, four pale columns
 * each with a capital and a base, a gold step under them. Each tube a pixel wide with a pixel of its own colour's halo
 * round it, deeper. Part 0 is gold, 1 the columns, 2 the column that stutters.
 */
export const SIGN = { w: 45, h: 29 };
export function neon(): { on: Raster; off: Raster; tubes: { x: number; y: number; part: number; halo: boolean }[] } {
  const { w, h } = SIGN, tubes: { x: number; y: number; part: number; halo: boolean }[] = [];
  const has = new Set<number>(), key = (x: number, y: number) => y * w + x;
  const add = (x: number, y: number, part: number) => { if (!has.has(key(x, y))) { has.add(key(x, y)); tubes.push({ x, y, part, halo: false }); } };
  const cx = (w - 1) / 2;
  // The pediment: its two slopes, one pixel per column, closed by the architrave.
  for (let x = 2; x <= w - 3; x++) add(x, Math.round(9 - (cx - Math.abs(x - cx)) * (9 / (cx - 2))), 0);
  for (let x = 2; x <= w - 3; x++) add(x, 9, 0);
  for (let x = 4; x <= w - 5; x++) add(x, 11, 0);
  // Four columns, symmetric about the middle.
  for (const [k, x] of [[1, 8], [1, 17], [2, 27], [1, 36]] as const) {
    for (let y = 14; y <= 24; y++) add(x, y, k);
    for (let u = -1; u <= 1; u++) { add(x + u, 13, k); add(x + u, 25, k); }
  }
  for (let x = 2; x <= w - 3; x++) add(x, h - 2, 0);
  // The halo: a pixel round each tube, in its own colour, deeper.
  for (const t of [...tubes]) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = t.x + dx, y = t.y + dy;
    if (x < 0 || y < 0 || x >= w || y >= h || has.has(key(x, y))) continue;
    has.add(key(x, y));
    tubes.push({ x, y, part: t.part, halo: true });
  }
  const on = new Raster(w, h), off = new Raster(w, h);
  for (const t of tubes) {
    const gold = t.part === 0;
    on.set(t.x, t.y, t.halo ? (gold ? 0xb8682a : 0x9a7f8a) : gold ? 0xffd27a : 0xfff4e8);
    off.set(t.x, t.y, t.halo ? 0x3a3446 : gold ? 0x7a6646 : 0x6d6a78);
  }
  return { on, off, tubes };
}

/** A 3-by-5 face for the scoreboard: figures and the few letters it shows. */
const SMALL: Record<string, string[]> = {
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '.##', '..#', '###'], 4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '###', '..#', '###'],
  6: ['###', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '###'], H: ['#.#', '#.#', '###', '#.#', '#.#'], I: ['###', '.#.', '.#.', '.#.', '###'],
  G: ['###', '#..', '#.#', '#.#', '###'], S: ['###', '#..', '###', '..#', '###'], C: ['###', '#..', '#..', '#..', '###'],
  O: ['###', '#.#', '#.#', '#.#', '###'], R: ['##.', '#.#', '##.', '#.#', '#.#'], E: ['###', '#..', '##.', '#..', '###'],
  ' ': ['.', '.', '.', '.', '.'],
};
/** A line in the small face: its inked pixels from its top left, a pixel between glyphs, and its width. */
export function small(text: string): { px: [number, number][]; w: number } {
  const px: [number, number][] = [];
  let x = 0;
  for (const ch of text) {
    const g = SMALL[ch] ?? SMALL[' '];
    g.forEach((row, y) => [...row].forEach((b, u) => { if (b === '#') px.push([x + u, y]); }));
    x += g[0].length + 1;
  }
  return { px, w: Math.max(0, x - 1) };
}

/**
 * The scoreboard's case on the wall: a black glass face in a chrome frame, bulbs set round it every four pixels. The
 * room paints the face's words and figures and lights the bulbs.
 */
export const BOARD = { w: 69, h: 47 };
export function board(): { r: Raster; bulbs: { x: number; y: number }[]; face: Rect } {
  const { w, h } = BOARD, r = new Raster(w, h), bulbs: { x: number; y: number }[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const e = Math.min(x, y, w - 1 - x, h - 1 - y);
    if (e === 0) r.set(x, y, y === 0 || x === 0 ? CHROME[2] : CHROME[5]);
    else if (e <= 3) r.set(x, y, e === 2 ? PANEL[3] : y < 3 || x < 3 ? CHROME[3] : CHROME[4]);
    else if (e === 4) r.set(x, y, PANEL[5]);
    else r.set(x, y, 0x0b0a12);
  }
  // Bulbs in the frame's middle, every four pixels, the corners included.
  for (let x = 2; x <= w - 3; x += 4) { bulbs.push({ x, y: 2 }); bulbs.push({ x, y: h - 3 }); }
  for (let y = 6; y <= h - 7; y += 4) { bulbs.push({ x: 2, y }); bulbs.push({ x: w - 3, y }); }
  for (const b of bulbs) r.set(b.x, b.y, 0x8a7a5a);
  return { r, bulbs, face: { x: 5, y: 5, w: w - 10, h: h - 10 } };
}

/** A duck, plush, on the counter: a prize nobody has won, 9 by 9. */
export function duck(): Raster {
  const rows = ['..yyy....', '.yyyyy...', '.yyeyyoo.', '.yyyyyoo.', '..yyy....', '.yyyyyyy.', 'yyyyyyyyw', 'yyyyyyyy.', '.ddddddd.'];
  const r = new Raster(9, 9), ink: Record<string, number> = { y: 0xffd85a, e: 0x1a1a21, o: 0xff8a3a, w: 0xfff2b0, d: 0xd8a83a };
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') r.set(x, y, x >= 5 && c === 'y' && y > 4 ? 0xf2c648 : ink[c]); }));
  return r;
}

/** A mop bucket on casters, its wringer, the mop standing in it leaning on the wall; left out at closing time. */
export function mopBucket(): Raster {
  const w = 16, h = 40, r = new Raster(w, h);
  // The handle, up from the bucket to the wall, a pixel over every few rows.
  for (let y = 0; y < 30; y++) r.set(10 - Math.floor(y / 8), y, y < 2 ? 0x2a2a30 : 0xb9a58a);
  // The bucket: yellow, its rim lit, the wringer's grey box on its back half.
  for (let y = 26; y < h - 2; y++) for (let x = 1; x < w - 1; x++) {
    const v = y - 26, rim = v === 0, wring = v < 5 && x >= 6 && x <= 12;
    if (wring) r.set(x, y - 4, v === 0 ? CHROME[2] : CHROME[4]);
    r.set(x, y, rim ? 0xfff0a8 : v === 1 ? 0x6e5a2e : x === 1 ? 0xffd966 : x === w - 2 ? 0x9d7a2b : 0xd9ad3f);
  }
  // Grey water at the top, the mop's head in it.
  for (let x = 2; x < 6; x++) r.set(x, 27, 0x7d8a8f);
  for (const x of [3, 5, 12]) { r.set(x, h - 2, PANEL[4]); r.set(x, h - 1, PANEL[5]); }
  return r;
}

/** The bench against the west wall: a plank seat on two legs, a backrest along the wall, 14 deep by 46 long by 13. */
export const BENCH = { w: 14, d: 46, h: 13, back: 26 };
export function bench(): Piece {
  const { w, d, h, back } = BENCH;
  return render({
    w, d, h: back,
    at: (x, y, z) => {
      if (x <= 2) return z < back && (z >= 10 || y < 3 || y > d - 4) ? 1 : -1;
      if (z >= h - 3 && z < h) return 0;
      return z < h - 3 && (y < 3 || y > d - 4) && x >= 4 && x <= w - 2 ? 2 : -1;
    },
    colour: (m, x, _y, z, isTop, e) => {
      if (m === 2) return PANEL[3];
      if (m === 1) return isTop ? LAMINATE[2] : shade(LAMINATE, 3, false, e);
      // The seat's planks run along it, a dark seam between each.
      if (isTop) return x === 7 || x === 11 ? LAMINATE[4] : e & LIP ? LAMINATE[1] : LAMINATE[2];
      return z === h - 1 ? LAMINATE[2] : LAMINATE[3];
    },
  });
}

/** A laptop left open on the bench, its screen toward the room and lit: our code on it. 15 by 11. */
export function laptop(): { r: Raster; screen: Rect } {
  const r = new Raster(15, 11);
  for (let y = 0; y < 8; y++) for (let x = 1; x < 14; x++) r.set(x, y, x === 1 || x === 13 || y === 0 || y === 7 ? 0x3a3a46 : 0x0d1622);
  for (let y = 8; y < 11; y++) for (let x = 0; x < 15; x++) r.set(x, y, y === 8 ? 0xb9b3c4 : y === 10 ? 0x5a5664 : x % 2 ? 0x8f899c : 0x77718a);
  return { r, screen: { x: 2, y: 1, w: 11, h: 6 } };
}

/** A backpack slumped on the bench, its strap over the side. 12 by 13. */
export function backpack(): Raster {
  const rows = ['...aaaaa....', '..abbbbba...', '.abbbbbbba..', '.abbcccbba..', 'abbbcccbbba.', 'abbbbbbbbba.', 'abbddddbbba.', 'abbddddbbbaa', 'abbbbbbbbba.', '.abbbbbbbae.', '.aaaaaaaaa.e', '..........e.', '...........e'];
  const ink: Record<string, number> = { a: 0x1f3a40, b: 0x2f6066, c: 0x4f8f8a, d: 0x24474d, e: 0x1a1a21 };
  const r = new Raster(12, 13);
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') r.set(x, y, ink[c]); }));
  return r;
}
