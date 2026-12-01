import { Raster } from '../pixelart';
import { DARK } from './amphitheatre';
import { CHROME, CYAN, PANEL, YELLOW } from './arcade-art';
import { EAST, LIP, render, shade, WEST, type Piece } from './studio-props';

/**
 * The arcade's machines and its desk. The cabinets are modelled as solids and drawn in the room's projection
 * (`render`), so each keeps where its pixels are for the light: the marquee box overhanging at the top, the screen
 * sunk in its bezel under it, the control panel jutting out at the waist with its stick and buttons, the coin door
 * below with its slot lit red, the side panels' T-moulding framing the whole silhouette. Each game's cabinet is its
 * own colour and marquee, all five the same make. Their screens are left dark here: the room paints them
 * (`arcade-screens.ts`). The desk is the attendant's: a black top with a chrome edge, a cyan tube under its lip, and a
 * lit case of gems in its front.
 */

type Ramp = readonly number[];
const at = (ramp: Ramp, i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(i)))];

/** Cabinet paint, palest first, one per game. */
export const MINE_BODY = [0x9a8ab8, 0x7a6a9a, 0x5d4f7c, 0x45395f, 0x312846, 0x221b31];
export const HEDGE_BODY = [0xa9d48a, 0x7fb366, 0x5a8f4c, 0x3f6d3b, 0x2c4f2d, 0x1d3420];
export const DASH_BODY = [0xf49a8a, 0xdc5e52, 0xb23b3c, 0x87283a, 0x5e1d2f, 0x3c1522];
export const MIRROR_BODY = [0xd6e2f2, 0xaebfd8, 0x8698bb, 0x63759a, 0x46557a, 0x2f3a58];
export const TACTICS_BODY = [0xffd590, 0xf2ad55, 0xcc8236, 0x9c5d27, 0x6d3f1f, 0x462816];
/** A screen's glass when its picture is off: almost black, a hint of the tube's green. */
export const GLASS = 0x0c1412;
/** The gem's violet: the Deep Mine's marquee, the desk's case. */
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
  /** Height; the marquee's art, 19 by 7, painted on a backlit panel and centred on it. */
  h: number;
  marquee: Raster;
  /** The stick's ball and the buttons' colours. */
  ball: number;
  buttons: number[];
}

/** Sentinels for the glass and the marquee while drawing, replaced once their rectangles are known. */
const GLASS_KEY = 0x010203, MARQUEE_KEY = 0x020304;

/**
 * An upright cabinet, 29 wide (odd, so it centres on a pixel) and 11 deep. In profile from the front: the marquee box
 * to y 9 over the top ten rows, the screen's bezel at y 6 under it with the glass a row behind, side panels hooding
 * the screen out to y 9, the control panel out to y 10 at the waist, the lower body at y 8 and the kick plate at y 7.
 */
export const UPRIGHT = { w: 29, d: 11, panelTop: 29 };
/** The stick's column; the buttons' columns east of it; the coin door's west edge (it is 9 wide). */
const STICK = 8, BUTTONS = [UPRIGHT.w - 12, UPRIGHT.w - 9, UPRIGHT.w - 6], DOOR = (UPRIGHT.w - 9) / 2;
/** An upright's parts at a point (its front to the south), -1 for air. */
function upright(h: number) {
  const { w, panelTop } = UPRIGHT, top = h - 1, mq = h - 10;
  const glassAt = (x: number, z: number) => x >= 3 && x <= w - 4 && z >= 32 && z <= mq - 3;
  const front = (x: number, z: number): number => {
    const side = x === 0 || x === w - 1;
    if (z >= mq) return 9;
    if (z > panelTop) return side ? 9 : glassAt(x, z) ? 5 : 6;
    if (z >= 24) return 10;
    if (z >= 3) return 8;
    return side ? 8 : 7;
  };
  return (x: number, y: number, z: number): number => {
    // The stick: a shaft and a ball over the panel's west side.
    if (x === STICK && y === 9 && z > panelTop && z <= panelTop + 2) return 9;
    if (x >= STICK - 1 && x <= STICK + 1 && y >= 8 && y <= 9 && z === panelTop + 3) return 10;
    if (y > front(x, z)) return -1;
    const side = x === 0 || x === w - 1;
    if (side) return 0;
    if (z >= mq) return z === top ? 8 : 4;
    if (z > panelTop) return glassAt(x, z) ? 3 : 2;
    if (z >= 24) return 5;
    if (z >= 3) return x >= DOOR && x <= DOOR + 8 && z >= 6 && z <= 19 ? 6 : 1;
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
        const ring = (x === 2 || x === w - 3) && z >= 31 && z <= mq - 2 || (z === 31 || z === mq - 2) && x >= 2 && x <= w - 3;
        if (ring) return body[1];
        return x <= 1 || x >= w - 2 ? PANEL[5] : PANEL[4];
      }
      if (m === 5) {
        if (isTop) {
          // The panel's top: the game's colour, the buttons in a row east of the stick, the stick's base plate.
          const bx = BUTTONS.indexOf(x);
          if (bx >= 0 && y === 8) return spec.buttons[bx];
          if (bx >= 0 && y === 9) return DARK[1];
          if (x >= STICK - 1 && x <= STICK + 1 && y >= 8 && y <= 9) return PANEL[2];
          return e & LIP ? body[0] : body[1];
        }
        return z === panelTop - 1 ? trim[1] : shade(body, 2, false, e);
      }
      if (m === 6) {
        // The coin door: steel, a slot over the return, a lock.
        const u = x - DOOR, v = z - 6;
        if (u === 0 || v === 13) return CHROME[2];
        if (u === 8 || v === 0) return CHROME[5];
        if (u === 4 && v >= 9 && v <= 11) return 0xff3a2a;
        if (v === 5 && u >= 3 && u <= 5) return PANEL[4];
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
  // The art centred in the frame, its panel's colour out to the frame's edges.
  const art = spec.marquee, off = Math.floor((marquee.w - 2 - art.w) / 2), ground = art.get(0, 0);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    if (r.get(x, y) === GLASS_KEY) r.set(x, y, GLASS);
    if (r.get(x, y) === MARQUEE_KEY) {
      // The marquee: a chrome frame round the backlit art.
      const u = x - marquee.x, v = y - marquee.y, edge = u === 0 || v === 0 || u === marquee.w - 1 || v === marquee.h - 1;
      const a = art.get(u - 1 - off, v - 1);
      r.set(x, y, edge ? (v === 0 ? CHROME[1] : CHROME[4]) : a >= 0 ? a : ground);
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

/** The Tactics Table: a blue piece and a red one either side of a strip of checkered board, on gold's dark. */
export const TACTICS_MARQUEE = () => art([
  '...................',
  '..bb...........rr..',
  '.bbbb..#.#.#..rrrr.',
  '..bb..#.#.#.#..rr..',
  '.bbbb..#.#.#..rrrr.',
  '.b..b.#.#.#.#.r..r.',
  '...................',
], { b: 0x6fc3ff, r: 0xff6a5a, '#': YELLOW[1] }, 0x3a2414);

// ---------------------------------------------------------------- the desk

/** The attendant's desk: 71 wide, 8 deep, 17 high. */
export const DESK = { w: 71, d: 8, h: 17 };
/** Its lacquer, a deep violet, palest first. */
const LACQUER = [0x8a68b4, 0x71549c, 0x5c4384, 0x48346b, 0x372853, 0x271c3c];
/** The case's glass, lit from inside: a cool white at its top going to blue at its foot. */
const CASE = [0xeef4ff, 0xd2e0fa, 0xb3c6ee, 0x97abe0];

/**
 * The desk, a prize counter: a glossy black top in a chrome edge, a cyan tube along its front under the lip, and below
 * it a case of glass lit from inside, in three panes between chrome posts, five of the game's gems on its shelf (two, one, two); violet
 * lacquer at either end, rounded where they turn, and a black kick set back at the foot.
 */
export function desk(): Piece {
  const { w, d, h } = DESK, top = h - 1, mid = (w - 1) / 2;
  /** The case's columns and rows on the front; its posts. */
  const cx0 = 6, cx1 = w - 7, cz0 = 3, cz1 = 12, posts = [cx0, mid - 6, mid + 6, cx1];
  const gemAt = (x: number, z: number): number => {
    // Five cut gems on the shelf, each 7 wide by 6 high: a table, crown and pavilion, lit on their west facets.
    for (const gx of [mid - 24, mid - 12, mid, mid + 12, mid + 24]) {
      const u = x - gx, v = z - (cz0 + 2);
      if (v < 0 || v > 5 || Math.abs(u) > 3) continue;
      const reach = v === 5 ? 2 : v === 4 ? 3 : v;
      if (Math.abs(u) > reach) continue;
      if (v === 5) return u < 0 ? GEM[0] : GEM[1];
      if (v === 4) return u < 0 ? GEM[1] : u === 0 ? GEM[2] : GEM[3];
      return u < 0 ? GEM[2] : u === 0 ? GEM[3] : GEM[4];
    }
    return -1;
  };
  return render({
    w, d, h,
    at: (x, y, z) => {
      if (z >= top - 2) return 0;
      if (z < 2) return x >= 2 && x < w - 2 && y < d - 2 ? 7 : -1;
      // The ends round off where the front turns: a pixel cut from each lower corner.
      if (x < 1 || x > w - 2 || ((x === 1 || x === w - 2) && z < 4)) return -1;
      // The tube under the top's front edge, the front a row back from it with the case let in.
      if (y === d - 1) return z === top - 3 ? 2 : -1;
      if (y === d - 2 && x >= cx0 && x <= cx1 && z >= cz0 && z <= cz1) return 3;
      return 1;
    },
    colour: (m, x, y, z, isTop, e) => {
      if (m === 0) {
        // The top: the lacquer, deeper, lit along its back where the sign's light catches it, its front edge chrome.
        if (isTop) return e & LIP ? CHROME[1] : y === 0 ? LACQUER[2] : y === 1 ? LACQUER[3] : LACQUER[4];
        return z === top ? CHROME[2] : z === top - 1 ? CHROME[4] : CHROME[5];
      }
      if (m === 7) return PANEL[5];
      if (m === 2) return x <= 2 || x >= w - 3 ? CYAN.halo : CYAN.tube;
      if (m === 3) {
        // The case: its chrome posts and frame, the shelf, the glass lit from inside, the gems on the shelf.
        if (posts.includes(x)) return x === cx0 ? CHROME[2] : CHROME[3];
        if (z === cz1) return CHROME[3];
        if (z === cz0) return CHROME[4];
        if (z === cz0 + 1) return CHROME[2];
        const g = gemAt(x, z);
        if (g >= 0) return g;
        return CASE[z >= cz1 - 2 ? 0 : z >= cz1 - 5 ? 1 : z >= cz0 + 3 ? 2 : 3];
      }
      if (isTop) return LACQUER[2];
      // The lacquer: lit at its west end, turned away at its east, a line of the tube's glow under it.
      if (z === top - 4) return CYAN.halo;
      if (x <= 2) return LACQUER[x === 1 ? 1 : 2];
      if (x >= w - 3) return LACQUER[x === w - 2 ? 5 : 4];
      return z === cz0 - 1 ? LACQUER[4] : LACQUER[3];
    },
    glow: m => m === 2 || m === 3,
  });
}

/** A service bell on the desk: a chrome dome on a black base, its button on top, 7 by 5. */
export function bell(): Raster {
  const rows = ['...b...', '..aac..', '.aaccd.', 'aacccdd', 'eeeeeee'];
  const ink: Record<string, number> = { a: CHROME[0], b: CHROME[3], c: CHROME[2], d: CHROME[4], e: PANEL[4] };
  const r = new Raster(7, 5);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') r.set(x, y, ink[ch]); }));
  return r;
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
