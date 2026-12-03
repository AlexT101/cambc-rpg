import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import { hash, mixColor } from '../noise';
import { edgeOf, Raster } from '../pixelart';
import { packTextures } from '../sheet';
import type { Entity } from '../world';
import { BLUE, GOLD } from './amphitheatre';
import { WOOD } from './chamber';
import { castShadow } from './mementos';
import { middle, placeX } from './props';

/**
 * The credits: an oak altar across the spawn from the signpost, of the signpost's wood, with a tome lying open on it
 * in our blue with gilt corners, on a crimson runner hanging down the altar's framed and panelled front to a tasselled
 * point, a gem embroidered on it, and a gilt ribbon from the tome's gutter. Now and then a breath of wind lifts the
 * right page's far corner and swings the ribbon; the runner, heavier, hangs still. At the characters' 40 art pixels a
 * tile, so its pixels match the sprites beside it.
 */
const P = 40;

/** The tome's leaves: cream, lit to shadowed, and the ink of their lines. */
const PAGE = [0xf6edd2, 0xe8dcba, 0xd2c39c, 0xb3a37e, 0x8c7c5d];
const INK = 0x7d6c52;
/** The runner's crimson, lit to its outline. */
const CLOTH = [0xc4483f, 0x9a2c33, 0x721f2a, 0x45131c];
/** The inlaid gem: the islands' pink gems, lit to shadowed. */
const GEM = [0xf7b6e0, 0xdc6bb8, 0xa63f8c];

const W = 51, H = 56;
/** Rows, top to bottom: the top's upper face, its front edge, the body under it, the plinth's top and front. */
const TOP = 8, EDGE = 21, BODY = 25, PLINTH = 51;
/** The body's sides; its posts; its rails' bottom and top rows. */
const BX0 = 3, BX1 = W - 4, POST = 6, RAIL0 = BODY + 3, RAIL1 = PLINTH - 4;
/** The runner's half width; the middle stile's half width; the tome's far corner (in the raster), width, and spine column. */
const RUNNER = 6, STILE = 4, BKX = 7, BW = 37, SPINE = 18;
/** The tome's rows: its cover's rim, its leaves, their edges seen from the front, its cover's front. */
const LEAVES = 10, BLOCK = 3, BOOK = LEAVES + BLOCK + 1;

/** How far a page column sags toward the gutter, rows: the open leaves bowing down to the spine. */
const sag = (c: number) => Math.round(3 * (1 - Math.min(1, Math.abs(c - SPINE) / 17)) ** 2);

/** Grain: broken streaks a run at a time, none shorter than 3, `along` the grain and `across` it. */
function grain(along: number, across: number, seed: number) {
  const run = (a: number) => hash(Math.floor((a + Math.floor(hash(across, 3, seed) * 9)) / 6), across, seed + 2) < 0.5;
  return hash(across, 7, seed + 4) < 0.5 && run(along) && (run(along - 1) || run(along + 1)) && (run(along + 1) || run(along - 2));
}

/**
 * One frame: `lift` (0 to 2) rows the right page's far corner rises by; `sway` (-1 to 1) the ribbon's hanging tail's
 * shift. The foot's middle is the bottom row's middle pixel.
 */
export function tome(lift = 0, sway = 0): Raster {
  const r = new Raster(W, H);

  // ---- the altar, as a shape first, so its outline is the shape's edge.
  const wood = (x: number, y: number) => {
    if (x < 0 || x >= W || y < TOP || y >= H) return false;
    if (y < EDGE) return x >= 1 && x < W - 1;
    if (y < BODY) return true;
    if (y < PLINTH) return x >= BX0 && x <= BX1;
    return x >= 1 && x < W - 1;
  };
  const half = (a: number, b: number) => mixColor(WOOD[a], WOOD[b], 0.5);
  const mid = (W - 1) / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!wood(x, y)) continue;
    let c: number;
    if (y < EDGE) {
      // The top seen from above: its back edge in shade, its front edge and west end catching the sun, planks along it.
      c = y === TOP + 1 ? WOOD[2] : y === EDGE - 1 ? WOOD[0] : x === 2 ? WOOD[0] : WOOD[1];
      if (y === TOP + 6) c = WOOD[2];
      else if (c === WOOD[1] && grain(x, y, 701)) c = half(1, 2);
    } else if (y < BODY) {
      // The top's thick front edge, its underside dark.
      c = [WOOD[1], WOOD[1], WOOD[2], WOOD[4]][y - EDGE];
      if (c === WOOD[1] && y === EDGE + 1 && grain(x, y, 709)) c = half(1, 2);
      if (x === 0 && y > EDGE) c = WOOD[2];
    } else if (y < PLINTH) {
      const bx = x - BX0, fromEnd = BX1 - x;
      const post = bx < POST || fromEnd < POST, stile = Math.abs(x - mid) <= STILE, rail = y < RAIL0 || y > RAIL1;
      if (y === BODY) c = WOOD[5];
      else if (post || stile || rail) {
        // The frame: posts lit on the west, the east post's far face turned away; grain along each piece.
        c = bx === 0 ? WOOD[1] : fromEnd <= 1 ? WOOD[4] : fromEnd < POST && fromEnd === POST - 1 ? WOOD[3] : WOOD[2];
        if (y === BODY + 1 && !(bx === 0)) c = WOOD[4];
        if (c === WOOD[2] && (post || stile ? grain(y, x, 719) : grain(x, y, 727))) c = half(2, 3);
      } else {
        // A sunk panel: its upper and west walls in shadow, its lower and east walls lit.
        const lip = (dx: number, dy: number) => {
          const xx = x + dx, yy = y + dy;
          return xx - BX0 < POST || BX1 - xx < POST || Math.abs(xx - mid) <= STILE || yy < RAIL0 || yy > RAIL1;
        };
        c = lip(0, -1) || lip(-1, 0) ? WOOD[5] : lip(0, 1) || lip(1, 0) ? WOOD[1] : WOOD[3];
        if (c === WOOD[3] && grain(y, x, 733)) c = half(3, 4);
      }
    } else {
      // The plinth: its top lit, its moulded front stepping darker to the ground.
      c = [WOOD[0], WOOD[1], WOOD[2], WOOD[3], WOOD[4]][Math.min(4, y - PLINTH)];
      if (y === PLINTH && x >= BX0 && x <= BX1) c = WOOD[3];
      if (x === 1 && y > PLINTH) c = WOOD[1];
    }
    r.set(x, y, edgeOf(wood, x, y) ? WOOD[6] : c);
  }

  // ---- the runner: crimson, edged in gilt, laid along the top under the tome and hanging down the front to a point,
  // a tassel at its tip. It hangs a little proud of the frame, which takes its shadow east of it.
  const HEM = BODY + 17, hem = (dx: number) => HEM - Math.ceil(Math.abs(dx) / 2);
  const cloth = (x: number, y: number) => Math.abs(x - mid) <= RUNNER && y >= TOP + 6 && y <= hem(x - mid);
  for (let y = TOP + 6; y <= HEM; y++) for (let x = mid - RUNNER; x <= mid + RUNNER; x++) {
    if (!cloth(x, y)) continue;
    const dx = x - mid, side = Math.abs(dx) === RUNNER;
    let c = y === EDGE - 1 || y === EDGE ? CLOTH[0] : CLOTH[1];
    if (side) c = CLOTH[3];
    else if (Math.abs(dx) === RUNNER - 1 || y === hem(dx)) c = dx < 0 && y !== hem(dx) ? GOLD[1] : GOLD[2];
    else if (y >= BODY && Math.abs(dx) === RUNNER - 2) c = CLOTH[2];
    r.set(x, y, c);
    if (y >= BODY && dx === RUNNER && r.get(x + 1, y) !== WOOD[6]) r.set(x + 1, y, WOOD[4]);
  }
  // Its tassel, on a cord from the point.
  const tx = mid;
  r.set(mid, HEM + 1, GOLD[3]);
  for (let y = HEM + 2; y <= HEM + 4; y++) for (let dx = -1; dx <= 1; dx++) {
    if (y === HEM + 4 && dx) continue;
    r.set(tx + dx, y, dx < 0 ? GOLD[1] : dx ? GOLD[3] : GOLD[2]);
  }
  // A gem embroidered on it, outlined in gilt: its west facets lit, its east in shade.
  const gx = mid, gy = BODY + 10, gem = (x: number, y: number) => Math.abs(x - gx) * 7 + Math.abs(y - gy) * 5 <= 21;
  for (let y = gy - 4; y <= gy + 4; y++) for (let x = gx - 3; x <= gx + 3; x++) {
    if (!gem(x, y)) continue;
    r.set(x, y, edgeOf(gem, x, y) ? (y < gy || (y === gy && x < gx) ? GOLD[1] : GOLD[3]) : x < gx ? GEM[0] : x === gx ? GEM[1] : GEM[2]);
  }

  // ---- the tome: cover, leaves, the leaves' edges, the cover's front.
  const y0 = TOP + 8 - BOOK;
  const top = (c: number) => sag(c) - (c > SPINE + 11 ? Math.round((lift * (c - SPINE - 11)) / 6) : 0);
  const book = (c: number, y: number) => c >= 0 && c < BW && y >= top(c) && y <= sag(c) + BOOK;
  // Its shadow on the top, cast east and a little north.
  for (let y = TOP; y < EDGE; y++) for (let x = 2; x < W - 1; x++) {
    const c = x - BKX, by = y - y0;
    if (book(c, by) || r.get(x, y) === WOOD[6]) continue;
    if (book(c - 1, by) || book(c - 2, by + 1) || book(c - 3, by + 2)) r.set(x, y, WOOD[3]);
    else if (book(c, by - 1)) r.set(x, y, WOOD[2]);
  }
  for (let c = 0; c < BW; c++) {
    const s = sag(c), right = c > SPINE;
    for (let y = top(c); y <= s + BOOK; y++) {
      let col: number;
      if (edgeOf(book, c, y) || c === 0 || c === BW - 1) col = BLUE[5];
      else if (y <= s + LEAVES) {
        // The leaves: the right faces the sun and is the brighter; the gutter falls into shadow, the left page's side the deeper.
        col = c === SPINE ? PAGE[3] : c === SPINE - 1 ? PAGE[2] : right ? (c === SPINE + 1 ? PAGE[1] : PAGE[0]) : PAGE[1];
        // Lines of text a row apart, broken into words, clear of the gutter and the edges.
        const line = y - s;
        if (c >= 3 && c <= BW - 4 && Math.abs(c - SPINE) >= 3 && line >= 2 && line <= LEAVES - 1 && line % 2 === 0 && y > top(c)) {
          const word = hash(Math.floor((c + line * 3) / 4), line + (right ? 9 : 0), 953) < 0.8 && (c + line * 2) % 5 !== 0;
          // The last line of each page stops short, as a paragraph's does.
          const short = line === LEAVES - 2 && (right ? c > SPINE + 11 : c > SPINE - 6);
          if (word && !short) col = INK;
        }
      } else if (y < s + BOOK) {
        // The leaves' edges seen from the front, lines between them.
        col = (y - s - LEAVES) % 2 ? PAGE[2] : PAGE[3];
        if (c === SPINE) col = PAGE[4];
      } else col = BLUE[4];
      r.set(BKX + c, y0 + y, col);
    }
  }
  // A red initial at the head of the left page, two lines deep.
  for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 2; dx++) r.set(BKX + 3 + dx, y0 + sag(3) + 2 + dy, CLOTH[1]);
  // Gilt corners on the cover's front, an L each.
  for (const [c, dir] of [[0, 1], [BW - 1, -1]] as const) {
    const y = y0 + sag(c) + BOOK;
    r.set(BKX + c, y, GOLD[2]); r.set(BKX + c + dir, y, GOLD[2]); r.set(BKX + c + 2 * dir, y, GOLD[2]); r.set(BKX + c, y - 1, GOLD[2]);
  }

  // ---- the ribbon, gilt: out of the gutter, over the leaves' edges and the runner, then hanging free over its front.
  const rx = BKX + SPINE, from = y0 + sag(SPINE) + LEAVES, end = BODY + 3;
  for (let y = from; y <= end; y++) {
    const x = rx + (y > BODY + 1 ? sway : 0), tail = y === end;
    r.set(x, y, GOLD[1]);
    if (!tail) r.set(x + 1, y, GOLD[3]);
    // Hanging free, it throws a pixel's shadow on the runner east of it.
    if (y > BODY && !tail && r.get(x + 2, y) === CLOTH[1]) r.set(x + 2, y, CLOTH[2]);
  }
  tidy(r);
  return r;
}

/**
 * Merges each lone pixel of a texture's tones (ink, grain, shade: no 8-neighbour of its own colour) into the colour
 * most of its four neighbours have, so words, streaks and shadows cut short by what lies over them leave no specks.
 * Gilt, the gem and the cloth are drawn on purpose and kept.
 */
function tidy(r: Raster) {
  const tones = new Set([INK, ...PAGE, WOOD[0], WOOD[1], WOOD[2], WOOD[3], WOOD[4], ...[[1, 2], [2, 3], [3, 4]].map(([a, b]) => mixColor(WOOD[a], WOOD[b], 0.5))]);
  const fix: [number, number, number][] = [];
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const c = r.get(x, y);
    if (!tones.has(c)) continue;
    let alone = true;
    for (let dy = -1; dy <= 1 && alone; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && r.get(x + dx, y + dy) === c) { alone = false; break; }
    if (!alone) continue;
    const votes = new Map<number, number>();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = r.get(x + dx, y + dy);
      if (tones.has(n)) votes.set(n, (votes.get(n) ?? 0) + 1);
    }
    let best = -1, most = 0;
    for (const [n, v] of votes) if (v > most) { best = n; most = v; }
    if (best >= 0) fix.push([x, y, best]);
  }
  for (const [x, y, c] of fix) r.set(x, y, c);
}

/** Seconds between breaths of wind over the tome, at the least, and how long one lasts. */
const CALM = 5, GUST = 2.4;

let art: { frames: Texture[][]; shadow: Texture; sw: number; sh: number; oy: number } | undefined;

/** The altar on its tile, its shadow cast by the islands' sun, and the wind now and then lifting a page. */
export function tomeBuilding(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!art) {
    const frames = [0, 1, 2].map(lift => [-1, 0, 1].map(sway => tome(lift, sway).texture()));
    const cast = castShadow(tome(), H - 1);
    art = { frames: packTextures(frames), shadow: cast.raster.texture(), sw: cast.raster.w, sh: cast.raster.h, oy: cast.oy };
  }
  const a = art;
  const K = B / P, at = { x: placeX((e.x + 0.5) * P, W) * K, y: Math.round((e.y + 0.78) * P) * K };
  const body = new Container(), shadow = new Container();
  const s = new Sprite(a.frames[0][1]), sh = new Sprite(a.shadow);
  s.anchor.set(middle(W) / W, (H - 1) / H);
  sh.anchor.set(middle(W) / a.sw, a.oy / a.sh);
  s.scale.set(K); sh.scale.set(K);
  body.addChild(s); shadow.addChild(sh);
  body.position.set(at.x, at.y);
  shadow.position.set(at.x, at.y);
  body.zIndex = (e.y + 1) * B - 1;
  let next = 2 + Math.random() * CALM, current = a.frames[0][1];
  return {
    body, shadow,
    update(time) {
      if (time > next + GUST) next = time + CALM + Math.random() * 6;
      const p = Math.max(0, Math.min(1, (time - next) / GUST));
      // The gust swells and dies away smoothly; the page rises with it and the ribbon swings east, then back past rest.
      const swell = Math.sin(Math.PI * p) ** 2, back = p > 0.62 && p < 0.86;
      const lift = swell > 0.7 ? 2 : swell > 0.25 ? 1 : 0, sway = swell > 0.4 ? 1 : back ? -1 : 0;
      const t = a.frames[lift][sway + 1];
      if (t !== current) { s.texture = t; current = t; }
    },
  };
}
