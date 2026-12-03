import { Container, Sprite, type Texture } from 'pixi.js';
import { printsAsUS } from '../../keys';
import { B } from '../foliage';
import { hash, mixColor } from '../noise';
import { edgeOf, Raster } from '../pixelart';
import type { Entity } from '../world';
import { WOOD } from './chamber';
import { castShadow, SOFT_SHADOW } from './mementos';
import { middle, placeX } from './props';

/**
 * The signpost beside the spawn: planks on one post naming the keys nothing else on screen names. At the
 * characters' 40 art pixels a tile, so its pixels match the sprites beside it. On a keyboard whose keys in those places
 * print other letters (AZERTY's Z and Q for W and A, Dvorak, a Cyrillic layout), the sign would name keys that aren't
 * there: it points to the Escape menu's Controls page instead, which names them as the keyboard prints them.
 */
const P = 40;
export const LINES = ['KEYS', 'WASD to move', 'T to teleport', 'C for champs', 'E to interact'];
export const OTHER_LINES = ['KEYS', 'Esc for controls'];

/** Letters a pixel wide: caps 7 rows tall, lowercase 5 with ascenders from row 0 and descenders to row 8. [top row, rows] */
const GLYPHS: Record<string, [number, string[]]> = {
  // Capitals the war room's labels and sign need as well.
  F: [0, ['#####', '#....', '#....', '####.', '#....', '#....', '#....']],
  G: [0, ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.']],
  H: [0, ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#']],
  I: [0, ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###']],
  L: [0, ['#....', '#....', '#....', '#....', '#....', '#....', '#####']],
  M: [0, ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#']],
  N: [0, ['#...#', '##..#', '#.#.#', '#.#.#', '#..##', '#...#', '#...#']],
  O: [0, ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.']],
  P: [0, ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....']],
  R: [0, ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#']],
  U: [0, ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.']],
  A: [0, ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#']],
  C: [0, ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.']],
  D: [0, ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.']],
  E: [0, ['#####', '#....', '#....', '####.', '#....', '#....', '#####']],
  K: [0, ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#']],
  S: [0, ['.###.', '#...#', '#....', '.###.', '....#', '#...#', '.###.']],
  T: [0, ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..']],
  W: [0, ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.']],
  Y: [0, ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..']],
  a: [2, ['.##.', '...#', '.###', '#..#', '.###']],
  c: [2, ['.###', '#...', '#...', '#...', '.###']],
  e: [2, ['.##.', '#..#', '####', '#...', '.###']],
  f: [0, ['..##', '.#..', '###.', '.#..', '.#..', '.#..', '.#..']],
  h: [0, ['#...', '#...', '###.', '#..#', '#..#', '#..#', '#..#']],
  i: [0, ['#.', '..', '#.', '#.', '#.', '#.', '.#']],
  l: [0, ['#.', '#.', '#.', '#.', '#.', '#.', '.#']],
  m: [2, ['##.#.', '#.#.#', '#.#.#', '#.#.#', '#.#.#']],
  n: [2, ['###.', '#..#', '#..#', '#..#', '#..#']],
  o: [2, ['.##.', '#..#', '#..#', '#..#', '.##.']],
  p: [2, ['###.', '#..#', '#..#', '#..#', '###.', '#...', '#...']],
  r: [2, ['#.##', '##..', '#...', '#...', '#...']],
  s: [2, ['.###', '#...', '.##.', '...#', '###.']],
  t: [1, ['.#.', '###', '.#.', '.#.', '.#.', '..#']],
  v: [2, ['#...#', '#...#', '#...#', '.#.#.', '..#..']],
  ' ': [0, ['..']],
};

/** A line's letter pixels (a pixel between letters), its width, and the rows its ink spans. */
export function letters(text: string): { px: [number, number][]; w: number; top: number; bottom: number } {
  const px: [number, number][] = [];
  let x = 0;
  for (const ch of text) {
    const [top, rows] = GLYPHS[ch];
    rows.forEach((row, y) => [...row].forEach((bit, dx) => { if (bit === '#') px.push([x + dx, top + y]); }));
    x += rows[0].length + 1;
  }
  const ys = px.map(p => p[1]);
  return { px, w: x - 1, top: Math.min(...ys), bottom: Math.max(...ys) };
}

/** A plank's rows round its text: outline, lit top, a row clear, the text, a row clear, its shaded underside, outline. */
const plankHeight = (rows: number) => rows + 6;

/** The signpost, its post's foot's middle at the bottom row's middle (even width: between the middle two pixels). */
export function signpost(lines: readonly string[] = LINES): Raster {
  const text = lines.map(letters);
  // The key planks hold any letter, descenders included; the heading only its caps.
  const rows = lines.map((_, i) => (i ? 9 : 7));
  const margin = 6, GAP = 2, CAP = 4, LEG = 12, POST = 6;
  // The key planks share a width; the heading is shorter, of the same parity so both centre on the post.
  const wide = Math.max(...text.slice(1).map(t => t.w)) + 2 * margin + 2, W = wide + (wide & 1);
  const short = text[0].w + 2 * margin + 2, headW = short + ((short ^ W) & 1);
  const tops: number[] = [];
  let y = CAP;
  for (const r of rows) { tops.push(y); y += plankHeight(r) + GAP; }
  const H = y - GAP + LEG, out = new Raster(W, H), px0 = W / 2 - POST / 2;

  // The post, behind the planks: lit on its west side, a chamfered top lit as tops are.
  const post = (x: number, y: number) => x >= px0 && x < px0 + POST && y >= 0 && y < H && !(y === 0 && (x === px0 || x === px0 + POST - 1));
  const covered = (y: number) => lines.some((_, i) => y >= tops[i] && y < tops[i] + plankHeight(rows[i]));
  for (let y = 0; y < H; y++) for (let x = px0; x < px0 + POST; x++) {
    if (!post(x, y)) continue;
    const c = x - px0;
    let tone = y <= 1 && c > 0 && c < POST - 1 ? 1 : c <= 2 ? 2 : c === 3 ? 3 : 4;
    // Each plank shades the post a row under it.
    if (covered(y - 1) && !covered(y)) tone += 1;
    out.set(x, y, edgeOf(post, x, y) ? WOOD[6] : WOOD[Math.min(5, tone)]);
  }

  lines.forEach((_, i) => {
    const w = i ? W : headW, x0 = (W - w) / 2, y0 = tops[i], h = plankHeight(rows[i]), t = text[i];
    // Corners cut a pixel, so the plank reads as sawn timber rather than a box.
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !((x === 0 || x === w - 1) && (y === 0 || y === h - 1));
    // The ink centred in the plank's clear rows, so a line without descenders doesn't ride high.
    const tx = Math.floor((w - t.w) / 2), ty = 3 + Math.floor((rows[i] - 1 - t.bottom - t.top) / 2);
    const ink = new Set(t.px.map(([x, y]) => tx + x + (ty + y) * w));
    const nearInk = (x: number, y: number) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (ink.has(x + dx + (y + dy) * w)) return true;
      return false;
    };
    // Half a step, not a whole one: a whole step's streak between words reads as an underscore.
    const soft = mixColor(WOOD[1], WOOD[2], 0.5);
    const face = (x: number, y: number) => inside(x, y) && !edgeOf(inside, x, y) && y > 1 && y < h - 2;
    // Grain: broken streaks half a step darker along the face's rows, kept a pixel off the letters so they stay crisp; a streak
    // shorter than 3 is a speck, not grain.
    const grain = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      if (hash(i, y, 607) >= 0.5) continue;
      const shift = Math.floor(hash(i, y, 601) * 9);
      for (let x = 0; x < w; x++) grain[y * w + x] = +(face(x, y) && !nearInk(x, y) && hash(Math.floor((x + shift) / 7), y + i * 31, 613) < 0.55);
      for (let x = 0; x < w;) {
        let end = x;
        while (end < w && grain[y * w + end]) end++;
        if (end - x < 3) for (let k = x; k < end; k++) grain[y * w + k] = 0;
        x = end + 1;
      }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!inside(x, y)) continue;
      const c = edgeOf(inside, x, y) || ink.has(x + y * w) ? WOOD[6] : y === 1 ? WOOD[0] : y === h - 2 ? WOOD[3] : grain[y * w + x] ? soft : WOOD[1];
      out.set(x0 + x, y0 + y, c);
    }
  });
  return out;
}

let art: { body: Texture; shadow: Texture; w: number; h: number; sw: number; sh: number; oy: number } | undefined;

/** The signpost on its tile, and its shadow cast by the islands' sun. */
export function signpostBuilding(e: Entity): { body: Container; shadow: Container } {
  if (!art) {
    // Drawn once the keyboard's layout is read (Game.start awaits `layoutReady` before building the world).
    const r = signpost(printsAsUS('wasdtce') ? LINES : OTHER_LINES), cast = castShadow(r, r.h - 1, SOFT_SHADOW);
    art = { body: r.texture(), shadow: cast.raster.texture(), w: r.w, h: r.h, sw: cast.raster.w, sh: cast.raster.h, oy: cast.oy };
  }
  const K = B / P, at = { x: placeX((e.x + 0.5) * P, art.w) * K, y: Math.round((e.y + 0.78) * P) * K };
  const body = new Container(), shadow = new Container();
  const s = new Sprite(art.body), sh = new Sprite(art.shadow);
  s.anchor.set(middle(art.w) / art.w, (art.h - 1) / art.h);
  sh.anchor.set(middle(art.w) / art.sw, art.oy / art.sh);
  s.scale.set(K); sh.scale.set(K);
  body.addChild(s); shadow.addChild(sh);
  body.position.set(at.x, at.y);
  shadow.position.set(at.x, at.y);
  body.zIndex = (e.y + 1) * B - 1;
  return { body, shadow };
}
