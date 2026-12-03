import { BufferImageSource, Texture } from 'pixi.js';
import { hash, valueNoise } from '../noise';

/**
 * The cabinets' screens in attract mode, each a little loop of its own game played by nobody: the Deep Mine's shaft
 * scrolling up past its ledges and ladders as a miner goes down, gems glinting in the rock; the Hedge Garden's guard
 * walking its round, its sight striped on the grass, a sneak slipping from hedge to hedge behind it; the Dash
 * Gauntlet's islands over the void, a dash streaking from one to the next and breaking each cluster it lands on; the
 * Mirror Hall's two bodies walking mirrored toward their pads; the Tactics Table's two sides taking turns on a
 * checkered board. Each is painted from the time alone, so it never drifts, and loops.
 */

/**
 * A texture repainted in place, a pixel at a time. Every pixel is set opaque (`set` writes alpha 255, and each painter
 * covers the screen), so its texels go to the GPU straight from a buffer, as a canvas's `putImageData` and upload
 * would have sent the same bytes; before the first paint it is clear, as a new canvas is. A flush whose picture is the
 * last one's isn't sent again.
 */
export class Screen {
  readonly texture: Texture;
  private readonly data: Uint8Array;
  /** The texels last sent to the GPU. */
  private readonly sent: Uint8Array;
  /** How bright the picture is now, 0 to 1: the light it gives the floor. */
  bright = 0;
  constructor(readonly w: number, readonly h: number) {
    this.data = new Uint8Array(w * h * 4);
    this.sent = new Uint8Array(w * h * 4);
    this.texture = new Texture({ source: new BufferImageSource({ resource: this.data, width: w, height: h, format: 'rgba8unorm', scaleMode: 'nearest' }) });
  }
  fill(c: number) { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.set(x, y, c); }
  set(x: number, y: number, c: number) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.data[i] = (c >> 16) & 255; this.data[i + 1] = (c >> 8) & 255; this.data[i + 2] = c & 255; this.data[i + 3] = 255;
  }
  flush() {
    // The scanlines: every other row a shade down, as the tube draws them.
    const d = this.data;
    let sum = 0;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const i = (y * this.w + x) * 4;
      sum += Math.max(d[i], d[i + 1], d[i + 2]);
      if (y % 2 === 1) for (let k = 0; k < 3; k++) d[i + k] = Math.round(d[i + k] * 0.82);
    }
    this.bright = sum / (this.w * this.h * 255);
    let i = d.length - 1;
    while (i >= 0 && d[i] === this.sent[i]) i--;
    if (i < 0) return;
    this.sent.set(d);
    this.texture.source.update();
  }
}

export type Painter = (s: Screen, time: number) => void;

/**
 * A painter whose picture is a fixed map, `w` by `h`, shown in the middle of a larger screen: the margin round it in
 * `edge`, as the game's own wall would run on past the view.
 */
function inset(p: Painter, w: number, h: number, edge: number): Painter {
  return (s, time) => {
    const ox = (s.w - w) >> 1, oy = (s.h - h) >> 1;
    const set = (x: number, y: number, c: number) => {
      x = Math.round(x); y = Math.round(y);
      if (x >= 0 && y >= 0 && x < w && y < h) s.set(ox + x, oy + y, c);
    };
    const view = { w, h, set, fill: (c: number) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, c); }, flush: () => s.flush() };
    s.fill(edge);
    p(view as unknown as Screen, time);
  };
}

// ---------------------------------------------------------------- the Deep Mine

/** Down a shaft: its walls scrolling up, ledges with a ladder through each, a miner always going down. */
const mine: Painter = (s, time) => {
  const { w, h } = s, rate = 5, scroll = time * rate, top = Math.floor(scroll);
  s.fill(0x140d20);
  const LEDGE = 9;
  /** A ledge's ladder column. */
  const ladder = (n: number) => 4 + Math.floor(hash(n, 0, 31) * (w - 8));
  for (let y = 0; y < h; y++) {
    const R = top + y;
    const l = 1 + Math.round(valueNoise(R / 3, 1, 32) * 3), r = w - 2 - Math.round(valueNoise(R / 3, 2, 32) * 3);
    for (let x = 0; x < w; x++) {
      if (x < l || x > r) {
        const edge = x === l - 1 || x === r + 1;
        // A gem now and then in the rock, glinting.
        const gem = hash(x, R, 33) > 0.93 && !edge;
        s.set(x, y, gem ? (Math.floor(time * 3 + x) % 4 === 0 ? 0xffd9ff : 0xc063c3) : edge ? 0x6b5a85 : 0x3a2f4e);
      }
    }
    if (R % LEDGE === 0) {
      const n = R / LEDGE, lc = ladder(n);
      for (let x = l; x <= r; x++) if (Math.abs(x - lc) > 1) s.set(x, y, 0x8a7aa8);
    }
    // The ladder down from each ledge's gap to the next.
    const n = Math.floor(R / LEDGE), lc = ladder(n);
    if (R % LEDGE !== 0 && R % LEDGE < 5) { s.set(lc - 1, y, 0xb5813a); s.set(lc + 1, y, 0xb5813a); if (R % 2 === 0) s.set(lc, y, 0x8a5f2a); }
  }
  // The miner: three rows down, climbing at the ladder, walking to the next one between.
  const my = 3, R = top + my, n = Math.floor(R / LEDGE), k = R % LEDGE;
  const from = ladder(n), to = ladder(n + 1), x = k < 5 ? from : Math.round(from + (to - from) * ((k - 5 + (scroll % 1)) / (LEDGE - 5)));
  s.set(x, my - 1, 0xffd35a);
  s.set(x, my, 0x6fc3ff);
  // Eyes in the dark at the edge: a monster watching, now and then.
  if (valueNoise(time * 0.7, 3, 34) > 0.62) { const ey = 7 + Math.round(valueNoise(time * 0.3, 4, 34) * 3); s.set(2, ey, 0xff4a4a); s.set(4, ey, 0xff4a4a); }
  s.flush();
};

// ---------------------------------------------------------------- the Hedge Garden

const GARDEN = [
  '.................',
  '.##....###....##.',
  '.##...........##.',
  '.....##...##.....',
  '.....##...##.....',
  '.................',
  '..###.......###..',
  '.................',
  '.....##...##.....',
  '.##..##...##..##.',
  '.##...........##.',
  '.................',
];
/** The guard's round and the sneak's way through, as points walked in turn, a step a beat. */
const ROUND = [[8, 0], [16, 0], [16, 5], [12, 7], [8, 5], [4, 7], [0, 5], [0, 0]];
const SNEAK = [[0, 11], [4, 11], [4, 8], [8, 8], [8, 11], [12, 11], [12, 8], [16, 8], [16, 11], [8, 11]];

function walk(path: number[][], t: number): { x: number; y: number; dx: number; dy: number } {
  const legs = path.map((p, i) => { const q = path[(i + 1) % path.length]; return Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); });
  const total = legs.reduce((a, b) => a + b, 0);
  let u = ((t % total) + total) % total;
  for (let i = 0; i < path.length; i++) {
    if (u < legs[i]) {
      const p = path[i], q = path[(i + 1) % path.length], f = u / legs[i];
      return { x: Math.round(p[0] + (q[0] - p[0]) * f), y: Math.round(p[1] + (q[1] - p[1]) * f), dx: Math.sign(q[0] - p[0]), dy: Math.sign(q[1] - p[1]) };
    }
    u -= legs[i];
  }
  return { x: path[0][0], y: path[0][1], dx: 1, dy: 0 };
}

const hedge: Painter = (s, time) => {
  const { w, h } = s, beat = Math.floor(time * 4);
  const wall = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h || GARDEN[y][x] === '#';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) s.set(x, y, wall(x, y) ? ((x + y) % 3 ? 0x2f6b3a : 0x24552f) : (x * 7 + y * 3) % 11 === 0 ? 0x5fae4e : 0x4f9a43);
  const g = walk(ROUND, beat * 0.5), n = walk(SNEAK, beat * 0.5 + 3);
  // The guard's sight: a short cone ahead, stopped by hedges, striped where it falls.
  let seen = false;
  for (let d = 1; d <= 4; d++) for (let a = -d + 1; a <= d - 1; a++) {
    const x = g.x + g.dx * d + (g.dx ? 0 : a), y = g.y + g.dy * d + (g.dy ? 0 : a);
    if (wall(x, y)) continue;
    // Blocked if the step before it along the ray was a hedge.
    const bx = g.x + g.dx * (d - 1) + (g.dx ? 0 : Math.sign(a) * Math.max(0, Math.abs(a) - 1)), by = g.y + g.dy * (d - 1) + (g.dy ? 0 : Math.sign(a) * Math.max(0, Math.abs(a) - 1));
    if (d > 1 && wall(bx, by)) continue;
    s.set(x, y, (x + y + beat) % 2 ? 0xd8c25a : 0x9fbf4e);
    if (x === n.x && y === n.y) seen = true;
  }
  s.set(g.x, g.y, 0xe04848);
  if (seen && beat % 2 === 0) s.set(g.x, g.y - 1, 0xffffff);
  s.set(n.x, n.y, seen ? (beat % 2 ? 0xffffff : 0x6fc3ff) : 0x6fc3ff);
  s.flush();
};

// ---------------------------------------------------------------- the Dash Gauntlet

const dash: Painter = (s, time) => {
  const { w, h } = s, HOP = 0.7, DASH = 0.14, n = Math.floor(time / HOP), f = (time % HOP) / HOP;
  s.fill(0x08070e);
  // The void's few stars, drifting slower than the islands.
  for (let k = 0; k < 6; k++) s.set(Math.floor(((hash(k, 0, 41) * 40 - time * 2) % w + w) % w), Math.floor(hash(k, 1, 41) * h), 0x2a2840);
  const island = (i: number) => ({ x: i * 7, y: 3 + Math.floor(hash(i, 0, 42) * (h - 6)), w: 3 + Math.floor(hash(i, 1, 42) * 2) });
  // The view keeps the dasher a third of the way in, easing on as each dash lands.
  const at = n + Math.min(1, f / (DASH / HOP)), cam = at * 7 - 5;
  for (let i = n - 1; i <= n + 3; i++) {
    const I = island(i);
    for (let u = 0; u < I.w; u++) { s.set(I.x + u - cam, I.y, 0x8a8090); s.set(I.x + u - cam, I.y + 1, 0x4e4658); }
    // A cluster on each island ahead; broken on the one landed on, a flash as it goes.
    if (i > n || (i === n && f < DASH / HOP)) { s.set(I.x + I.w - 2 - cam, I.y - 1, 0xc063c3); s.set(I.x + I.w - 1 - cam, I.y - 1, 0xfc86ff); }
    else if (i === n && f < DASH / HOP + 0.15) { s.set(I.x + I.w - 2 - cam, I.y - 1, 0xffffff); s.set(I.x + I.w - 1 - cam, I.y - 2, 0xffd9ff); }
  }
  const A = island(n - 1), Bi = island(n), t = Math.min(1, f / (DASH / HOP));
  const ax = A.x + A.w - 2, bx = Bi.x + 1, x = ax + (bx - ax) * t, y = A.y - 1 + (Bi.y - A.y) * t;
  // The streak behind a dash in flight.
  if (t < 1) for (let k = 1; k < 6; k++) { const u = t - k * 0.12; if (u > 0) s.set(ax + (bx - ax) * u - cam, A.y - 1 + (Bi.y - A.y) * u, k < 3 ? 0xff7a6a : 0x8a2a35); }
  s.set(x - cam, y, 0xff5a4a);
  s.set(x - cam, y - 1, 0xffe0d0);
  s.flush();
};

// ---------------------------------------------------------------- the Mirror Hall

/** The west half's walls (the east half is its mirror) and the walk: each step taken by both bodies, mirrored. */
const HALL = ['........', '.##.....', '.#...#..', '....##..', '.#......', '.#..#...', '.#..#...', '....#...', '..#.....', '........', '.##.....', '........'];
const STEPS = [[2, 11], [3, 11], [3, 10], [3, 9], [4, 9], [5, 9], [5, 8], [6, 8], [6, 7], [6, 6], [6, 5], [6, 4], [6, 3], [7, 3], [7, 2], [7, 1], [6, 1], [5, 1], [4, 1], [3, 0]];
const mirror: Painter = (s, time) => {
  const { w, h } = s, mid = (w - 1) / 2, k = Math.floor(time * 3) % (STEPS.length + 6);
  const wall = (x: number, y: number) => { const u = x <= mid ? x : w - 1 - x; return u < HALL[0].length && HALL[y][u] === '#'; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) s.set(x, y, x === mid ? 0x2a3560 : wall(x, y) ? 0x8aa0d0 : (x + y) % 2 ? 0x161c36 : 0x1a2140);
  const [px, py] = STEPS[STEPS.length - 1], done = k >= STEPS.length;
  // The pads, lit once both stand on them.
  const pad = done && k % 2 === 0 ? 0xffffff : 0x5cff8a;
  s.set(px, py, pad); s.set(w - 1 - px, py, pad);
  const [x, y] = STEPS[Math.min(k, STEPS.length - 1)];
  s.set(x, y, 0x6fc3ff);
  s.set(w - 1 - x, y, 0xffb35a);
  s.flush();
};

// ---------------------------------------------------------------- the Tactics Table

/** Turns on a six-by-six board, two pixels a tile: who moves, from, to, and whether it strikes after. */
const TURNS: [number, number, number, number, number, boolean][] = [
  [0, 1, 4, 1, 3, false], [1, 1, 1, 1, 2, false], [0, 3, 5, 3, 3, true], [1, 3, 0, 3, 2, false],
  [0, 4, 4, 4, 2, true], [1, 4, 1, 4, 1, false], [0, 1, 3, 2, 2, true], [1, 1, 2, 2, 1, false],
];
const tactics: Painter = (s, time) => {
  const { w, h } = s, ox = Math.floor((w - 12) / 2), oy = Math.floor((h - 12) / 2), BEAT = 0.9;
  const k = Math.floor(time / BEAT) % (TURNS.length + 2), f = (time % BEAT) / BEAT;
  s.fill(0x0a0d18);
  for (let ty = 0; ty < 6; ty++) for (let tx = 0; tx < 6; tx++) {
    const c = (tx + ty) % 2 ? 0x1f2a4a : 0x283660;
    for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) s.set(ox + tx * 2 + u, oy + ty * 2 + v, c);
  }
  // Each side's pieces where the turns so far have left them.
  const pieces = [[[1, 4], [3, 5], [4, 4]], [[1, 1], [3, 0], [4, 1]]];
  const turns = k >= TURNS.length ? TURNS.length : k;
  for (let i = 0; i < turns; i++) {
    const [side, fx, fy, tx, ty] = TURNS[i], p = pieces[side].find(q => q[0] === fx && q[1] === fy);
    if (p) { p[0] = tx; p[1] = ty; }
  }
  const now = k < TURNS.length ? TURNS[k] : null;
  if (now) {
    // The piece to move: its reach lit, then its step, then a strike flashing on the foe ahead.
    const [side, fx, fy, tx, ty, strike] = now;
    if (f < 0.45) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = fx + dx, y = fy + dy;
      if (x >= 0 && y >= 0 && x < 6 && y < 6) for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) if ((u + v) % 2 === 0) s.set(ox + x * 2 + u, oy + y * 2 + v, 0x3f9c58);
    }
    const p = pieces[side].find(q => q[0] === fx && q[1] === fy);
    if (p && f >= 0.45) { p[0] = tx; p[1] = ty; }
    if (strike && f > 0.7) {
      const fy2 = ty + (side === 0 ? -1 : 1);
      for (let u = 0; u < 2; u++) s.set(ox + tx * 2 + u, oy + fy2 * 2 + (side === 0 ? 1 : 0), f > 0.85 ? 0xffffff : 0xffd35a);
    }
  }
  pieces.forEach((side, i) => side.forEach(([x, y]) => {
    const c = i === 0 ? [0x9fd2ff, 0x4f8fe0] : [0xffb0a0, 0xd84a48];
    s.set(ox + x * 2, oy + y * 2, c[0]); s.set(ox + x * 2 + 1, oy + y * 2, c[1]);
    s.set(ox + x * 2, oy + y * 2 + 1, c[1]); s.set(ox + x * 2 + 1, oy + y * 2 + 1, c[1]);
  }));
  s.flush();
};

/** Each game's attract mode, by `MinigameInfo.id`. */
export const PAINTERS: Record<string, Painter> = {
  mine, dash, tactics,
  hedge: inset(hedge, GARDEN[0].length, GARDEN.length, 0x24552f),
  mirror: inset(mirror, HALL[0].length * 2 + 1, HALL.length, 0x10142a),
};
