import { Container, Sprite, Texture } from 'pixi.js';
import { Body, contentBounds } from '../breath';
import { DEV } from '../../dev';
import { Bout } from '../arena/bout';
import { Deck } from '../arena/data';
import { buildStage, type StageSet } from '../arena/stage';
import type { ArenaPanel, Moment, PanelArt, Side, Tally } from '../arena/types';
import { championSprite } from '../arena/bout';
import { B } from '../foliage';
import { bayer, FOOT_OFFSET, footSize, footTexture, glowTexture, pixelTexture, setPixel } from '../fx/pixel';
import { hash, rng, valueNoise } from '../noise';
import { canvasTexture, type Raster } from '../pixelart';
import { Tile, World, type Entity } from '../world';
import type { MinigameFrame, RoomContext, RoomScene } from './index';
import { fireTexture, FIRE_DEEP, FIRE_HOT, flicker, type FireLight, type LitBody, type Night } from './night';
import {
  AH, AW, barrel, chalkTally, crate, H, HATCH, hatchArt, lantern, lanternFlames, NEAR_TOP, P, paintPit, seats, slateBoard, spotHousing, W, walkway,
} from './pit';
import { middle, placeX } from './props';
import { packTextures } from '../sheet';
import { sheetUrl } from '../../visualiser';

/**
 * The fight pit under the mesa, where fights from our tournament games are staged for a crowd that bets on them: down a
 * cellar stair from a hatch in the ruined hall, a sunken pit fenced round under three spotlights with the crowd on tiers
 * stepping up round it, the map window a fight was fought in built on its floor, and a bookie by the east rail. At the bookie the player is shown the fight's card and
 * backs a side; the fight plays out on the set as it did in the game, then the result. Always dark, lit by its
 * lanterns and the spots on the set (`night.ts`); between fights the spots go down while the set is changed.
 */

/** World pixels an art pixel; a character pixel. */
const PX = B / P, CPX = B / 40;
/** The pit's ambient at full share: a dim, cool slate, so the lanterns and spots read warm and white over it. */
const AMBIENT = [0.25, 0.26, 0.33];
/**
 * The spots' light: their colour, and their pools on the set (art pixels), squarish, a little taller than wide, overlapping
 * in its middle; how far each beam runs on past its pool's middle, as a share of the pool's height.
 */
const SPOT = [1, 0.97, 0.9];
const POOLS = [{ x: 318, y: 392, toward: 1, hang: 205 }, { x: 400, y: 382, toward: 0, hang: 400 }, { x: 482, y: 392, toward: -1, hang: 595 }];
const POOL = { rx: 160, ry: 166, power: 0.49, past: 0.24 };
/** A lantern's light: its pool's radii in art pixels, strength, and its light on the floor and walls. */
const LANTERN = { rx: 52, ry: 38, alpha: 0.34, power: 0.75, half: 30, reach: 120 };
/** Seconds the spots take to go down or come up between fights; the beams' strength over the dark. */
const SPOT_FADE = 0.45, BEAM_ALPHA = 0.13;
/** Seconds after a fight's last blow before its result shows. */
const RESULT_AFTER = 1.1;
/** Champions in the crowd: the roster's people, as in the coliseum's stands. */
const FANS = ['cassi', 'issac', 'ryth', 'xayah', 'prism', 'stella', 'vendetta', 'marcella', 'willow', 'ren', 'tavi', 'varg'];
/** The bookie, behind the crate counter by the east rail; the counter's tiles; what she says the first time. */
const BOOKIE = { sprite: 'vendetta', label: 'Vendetta' }, COUNTER = { x: 27, y: 21, w: 2 };
const GREETING = 'So you found the Combat Arena, huh? Place your bets and enjoy the show.';
/** Where the crowd stands on the walkway, tiles: below the cut-off stands either side, and along the near rail with gaps. */
const STANDING: [number, number][] = [
  [1, 20], [3, 19], [2, 22], [4, 21], [1, 24],
  [26, 19], [29, 22], [26, 23],
  [9, 22], [12, 22], [13, 22], [17, 22], [20, 22], [21, 22],
];
/** Crates and barrels, tiles. */
const CRATES: [number, number, number][] = [[1, 19, 2], [29, 19, 2], [4, 23, 1]];
const BARRELS: [number, number][] = [[4, 19], [1, 23], [30, 23]];
/**
 * Lanterns on poles, art pixels on screen: the pole's foot (the first two on the side stands' top tier, the last six in
 * a row on the near wall's coping, either side of the stair and on to the bookie, lighting the walk without standing on it).
 */
const POSTS: [number, number][] = [
  [33, 280], [765, 280], [738, 470],
  ...[62, 164, 290, 410, 550, 680].map(x => [x, NEAR_TOP + 3] as [number, number]),
];
/** Lanterns hung on the back wall, art pixels: the hook. */
const HOOKS: [number, number][] = [[130, 34], [305, 30], [495, 30], [670, 34]];

const FRAME: MinigameFrame = {
  /** The pit and its rim, 450 rows: all a 900-pixel screen shows at two a pixel. */
  show: { x0: 110 * PX, y0: 135 * PX, x1: 690 * PX, y1: 585 * PX },
  fill: { x0: 0, y0: 0, x1: AW * PX, y1: AH * PX },
};

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export function arenaWorld(): World {
  const w = new World(W, H);
  const floor = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.set(x, y, Tile.Ground); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, Tile.Wall);
  // The walkway round the pit's rim and under the cut-off stands, wherever its top shows; the stair to the door.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (walkway(x, y)) w.set(x, y, Tile.Ground);
  floor(3, 6, 25, 28);
  for (const [x, y] of STANDING) w.set(x, y, Tile.Wall);
  for (const [x, y, n] of CRATES) for (let i = 0; i < n; i++) w.set(x + i, y, Tile.Wall);
  for (const [x, y] of BARRELS) w.set(x, y, Tile.Wall);
  for (const [x, y] of POSTS) w.set(Math.floor(x / P), Math.floor((y - 1) / P), Tile.Wall);
  // The bookie's corner: the counter (the entity), the bookie behind it, the slate beside.
  for (const [x, y] of [[27, 20], [28, 20], [29, 20], [30, 20], [29, 21], [30, 21]]) w.set(x, y, Tile.Wall);
  w.add({ sprite: 'book', x: COUNTER.x, y: COUNTER.y, w: COUNTER.w, h: 1, label: BOOKIE.label, lines: [GREETING] });
  w.exits.push({ x0: 3, y0: 27, width: 3, height: 1 });
  return w;
}

/** The light the lanterns throw, baked once over the art: dithered steps of each lantern's falloff, warm. */
function bakeWash(facing: Uint8Array, lights: { x: number; y: number; z: number; power: number }[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = AW; c.height = AH;
  const g = c.getContext('2d')!, img = g.createImageData(AW, AH), d = img.data, steps = 18, color = FIRE_DEEP.map((v, k) => (v + FIRE_HOT[k]) / 2);
  // A lantern reaches no pixel further from it across than its reach, as a distance is no less than that.
  const near = Array.from({ length: AW }, (_, x) => lights.filter(l => Math.abs(x - l.x) <= LANTERN.reach));
  for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
    const j = (y * AW + x) * 4;
    d[j + 3] = 255;
    let v = 0;
    for (const l of near[x]) {
      // On a face the light falls off up and down it; on the floor, foreshortened north to south.
      const dy = facing[y * AW + x] ? (y - l.y) * 0.9 : (y - l.y - l.z) * 1.3, dist = Math.hypot(x - l.x, dy);
      if (dist > LANTERN.reach) continue;
      v += l.power * (1 / (1 + (dist / LANTERN.half) ** 2)) * smooth((LANTERN.reach - dist) / (LANTERN.reach * 0.4));
    }
    if (v <= 0) continue;
    const q = Math.max(0, Math.floor(Math.min(1, v) * steps + bayer(x, y) - 0.5)) / steps;
    d[j] = Math.round(255 * color[0] * q); d[j + 1] = Math.round(255 * color[1] * q); d[j + 2] = Math.round(255 * color[2] * q);
  }
  g.putImageData(img, 0, 0);
  return c;
}

/**
 * The spots' pools on the set, one texel per art pixel: three squarish pools, overlapping toward the middle, each cut
 * hard at its edge with a thin dithered rim, and a faint spill past it onto the sand and the rail.
 */
function poolTexture(): { texture: Texture; x0: number; y0: number } {
  const x0 = 100, y0 = 190, w = 600, h = 400;
  const texture = pixelTexture(w, h, img => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // The brightest pool's light, and a little more where others overlap it, so the spill round them doesn't pile up.
      let v = 0, sum = 0;
      for (const p of POOLS) {
        const u = Math.abs(x + x0 - p.x) / POOL.rx, t = Math.abs(y + y0 - p.y) / POOL.ry, k = u ** 4 + t ** 4 + (bayer(x, y) - 0.5) * 0.06;
        // Hard inside its edge; past it, a faint spill dying away smoothly, so it leaves no shape of its own.
        const l = k < 0.82 ? 1 : k < 1 ? 0.78 : 0.16 * smooth((2.4 - k) / 1.4);
        v = Math.max(v, l); sum += l;
      }
      v = (v + 0.3 * (sum - v)) * POOL.power;
      if (v <= 0) continue;
      const q = Math.min(1, Math.floor(v * 24 + bayer(x, y) - 0.5) / 24);
      if (q <= 0) continue;
      setPixel(img, x, y, (Math.round(255 * SPOT[0]) << 16) | (Math.round(255 * SPOT[1]) << 8) | Math.round(255 * SPOT[2]), Math.round(q * 255));
    }
  });
  return { texture, x0, y0 };
}

/**
 * A spot's beam over the dark, from its lens down to its pool: widening from the lens, three flat bands across it,
 * fading in from the lens and out over the pool, so it ends in its light rather than in a cut.
 */
function beamTexture(from: { x: number; y: number }, to: { x: number; y: number }): { texture: Texture; x: number; y: number } {
  const spread = POOL.rx * 0.78;
  const ax = to.x - from.x, ay = to.y - from.y, len = Math.hypot(ax, ay), ux = ax / len, uy = ay / len, end = 1 + (POOL.past * POOL.ry) / len;
  const x0 = Math.floor(Math.min(from.x, to.x) - spread - 4), x1 = Math.ceil(Math.max(from.x, to.x) + spread + 4), y0 = Math.floor(from.y), y1 = Math.ceil(to.y + (end - 1) * len + 4);
  const texture = pixelTexture(x1 - x0, y1 - y0, img => {
    for (let y = 0; y < y1 - y0; y++) for (let x = 0; x < x1 - x0; x++) {
      const dx = x + x0 + 0.5 - from.x, dy = y + y0 + 0.5 - from.y, along = (dx * ux + dy * uy) / len;
      if (along <= 0 || along > end) continue;
      const across = Math.abs(dx * uy - dy * ux) / (3 + spread * along) + (bayer(x, y) - 0.5) * 0.1;
      const level = across < 0.4 ? 3 : across < 0.72 ? 2 : across < 0.96 ? 1 : 0;
      if (!level) continue;
      const fade = Math.ceil(Math.min(1, along * 3.2) * 5) / 5 * Math.ceil(Math.min(1, ((end - along) / (end - 1)) * 0.32) * 4) / 4;
      if (fade > 0) setPixel(img, x, y, 0xffffff, Math.round(fade * [0, 70, 150, 255][level]));
    }
  });
  return { texture, x: x0, y: y0 };
}

type State = 'idle' | 'card' | 'fight' | 'reveal';

export function buildArena(ctx: RoomContext): RoomScene {
  const { atlases, ground, sorted, shadows, over } = ctx;
  const t0 = performance.now();
  const art = paintPit();
  const base = new Sprite(canvasTexture(art.base));
  base.scale.set(PX);
  const setLayer = new Container();
  ground.addChild(base, setLayer);
  const rand = rng(29);

  /** A raster standing with its foot's middle at art pixel (x, foot), sorted by its foot. */
  const stand = (r: Raster | Texture, x: number, foot: number, z = foot * PX) => {
    const t = r instanceof Texture ? r : r.texture(), s = new Sprite(t);
    s.anchor.set(middle(t.width) / t.width, (t.height - 1) / t.height);
    s.scale.set(PX);
    s.position.set(placeX(x, t.width) * PX, foot * PX);
    s.zIndex = z;
    sorted.addChild(s);
    return s;
  };
  const footShadow = (x: number, y: number, rx: number, ry: number, alpha: number) => {
    const s = new Sprite(glowTexture(rx, ry, 3, 1.1));
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.tint = 0x050407;
    s.alpha = alpha;
    s.position.set((x + 0.5) * PX, (y + 0.5) * PX);
    shadows.addChild(s);
  };

  // ------------------------------------------------ fences and props
  for (const u of art.uprights) {
    const s = new Sprite(u.raster.texture());
    s.scale.set(PX);
    s.position.set(u.x * PX, u.y * PX);
    s.zIndex = u.foot * PX;
    sorted.addChild(s);
  }
  for (const [x, y, n] of CRATES) {
    const w = n * P - 4, foot = (y + 1) * P - 3, cx = (x + n / 2) * P;
    stand(crate(w, 9, 15, x * 7 + y), cx, foot);
    footShadow(cx + 3, foot - 2, Math.round(w * 0.55), 4, 0.5);
    // A second crate on top of the big stacks.
    if (n > 1) stand(crate(Math.round(w * 0.55), 8, 12, x + 3), cx - 6, foot - 15, foot * PX + 1);
  }
  for (const [x, y] of BARRELS) {
    const foot = (y + 1) * P - 4, cx = (x + 0.5) * P;
    stand(barrel(15, 20), cx, foot);
    footShadow(cx + 2, foot - 1, 9, 3, 0.5);
  }

  // ------------------------------------------------ lanterns
  const lights: { x: number; y: number; z: number; power: number }[] = [];
  const fires: { flame: Sprite; frames: Texture[]; seed: number; gx: number; gy: number; lamp: ReturnType<Night['lamp']> | null; at: { x: number; y: number }; flick: number }[] = [];
  const addLantern = (x: number, top: number, floorY: number, z: number, seed: number) => {
    const cage = lantern(top >= 0 ? 0 : 0), frames = packTextures(lanternFlames(seed).map(r => r.texture()));
    const s = new Sprite(cage.texture());
    s.anchor.set(middle(cage.w) / cage.w, 0);
    s.scale.set(PX);
    s.position.set(placeX(x, cage.w) * PX, top * PX);
    s.zIndex = z;
    sorted.addChild(s);
    const flame = new Sprite(frames[0]);
    flame.anchor.set(middle(5) / 5, 0);
    flame.scale.set(PX);
    flame.position.set(placeX(x, 5) * PX, (top + 2) * PX);
    flame.zIndex = z + 0.1;
    sorted.addChild(flame);
    fires.push({ flame, frames, seed, gx: x * PX, gy: floorY * PX, lamp: null, at: { x: placeX(x, 5), y: top + 2 }, flick: 1 });
    lights.push({ x, y: top + 6, z: floorY - top - 6, power: LANTERN.power });
  };
  POSTS.forEach(([x, foot], n) => {
    // A pole with an arm, the lantern hung off its end.
    const pole = pixelTexture(10, 48, img => {
      for (let y = 2; y < 48; y++) { setPixel(img, 1, y, 0x6e4a2c); setPixel(img, 2, y, 0x3e2a1c); }
      for (let x = 0; x < 10; x++) { setPixel(img, x, 1, 0x7c5733); setPixel(img, x, 2, 0x3e2a1c); }
      setPixel(img, 8, 3, 0x2a2c33); setPixel(img, 8, 4, 0x2a2c33);
    });
    const s = stand(pole, x + 3, foot - 1);
    s.anchor.set(1 / 10, 47 / 48);
    s.position.set(x * PX, (foot - 1) * PX);
    footShadow(x + 2, foot - 2, 4, 2, 0.5);
    addLantern(x + 8, foot - 44, foot, foot * PX, 40 + n);
  });
  HOOKS.forEach(([x, y], n) => addLantern(x, y, y + 41, (y + 1) * PX, 50 + n));

  // ------------------------------------------------ the bookie's corner
  let bookieBody: Body, bookieArrow: { dismiss(): void } | null = null;
  /** Whether she has greeted the player: once, kept across visits (`save.ts`). */
  let greeted = ctx.saved.flag('greeted');
  {
    const foot = (COUNTER.y + 1) * P - 3, cx = (COUNTER.x + COUNTER.w / 2) * P;
    const frame = atlases.sprite('characters', BOOKIE.sprite, 0), bookie = new Body(BOOKIE.sprite, frame);
    bookie.scale.set(-CPX, CPX);
    // Feet on the counter's top face, so the crate hides her legs and she stands behind it.
    bookie.position.set(Math.round(cx / 1) * PX, (foot - 15) * PX);
    bookie.zIndex = bookie.position.y;
    sorted.addChild(bookie);
    bookieBody = bookie;
    // An arrow over her head until the book is first opened, as over Tavi outdoors.
    const c = contentBounds(frame);
    bookieArrow = ctx.marker({ x: bookie.x - (c.left + c.width / 2 - frame.anchorX) * CPX, y: bookie.y - (frame.anchorY - c.top) * CPX }, 'down', 'bookie');
    // The counter: two crates end to end, the book open on it.
    stand(crate(COUNTER.w * P - 2, 10, 13, 77), cx, foot);
    footShadow(cx + 3, foot - 2, 26, 4, 0.55);
    const book = pixelTexture(12, 5, img => {
      for (let x = 0; x < 12; x++) for (let y = 0; y < 5; y++) setPixel(img, x, y, y === 4 ? 0x5a4636 : x === 5 || x === 6 ? 0xb9ad94 : y === 0 ? 0xf0e6cc : 0xddd2b6);
      for (let x = 1; x < 5; x++) setPixel(img, x, 2, 0x8a7f6a);
      for (let x = 7; x < 11; x++) setPixel(img, x, 2, 0x8a7f6a);
    });
    stand(book, cx - 4, foot - 20, foot * PX + 1);
    // A lantern on each end of the counter: her corner has its own light, to draw the eye from the stair.
    // Their light centred on the counter's top rather than the floor before it, so it falls back on her.
    [-19, 17].forEach((dx, n) => addLantern(cx + dx, foot - 28, foot - 18, foot * PX + 2, 60 + n));
  }
  // The slate, with the tally chalked on it: every bet settled, across visits.
  const board = { w: 40, h: 26, legs: 9, x: 30 * P - 2, foot: (COUNTER.y + 1) * P - 4 };
  stand(slateBoard(board.w, board.h, board.legs), board.x, board.foot);
  footShadow(board.x + 3, board.foot - 1, 16, 3, 0.45);
  const chalk = new Sprite(Texture.EMPTY);
  chalk.scale.set(PX);
  chalk.position.set((placeX(board.x, board.w) - middle(board.w) + 4) * PX, (board.foot - board.legs - board.h + 4) * PX);
  chalk.zIndex = board.foot * PX + 1;
  sorted.addChild(chalk);
  const drawTally = (t: Tally) => {
    const marks = chalkTally(t.won, t.placed - t.won, board.w - 8), was = chalk.texture;
    chalk.texture = pixelTexture(board.w - 8, board.h - 8, img => { for (const m of marks) if (m.x >= 0 && m.y >= 0 && m.x < board.w - 8 && m.y < board.h - 8) setPixel(img, m.x, m.y, m.c); });
    if (was !== Texture.EMPTY) was.destroy(true);
  };

  // ------------------------------------------------ the crowd
  interface Fan { body: Body; x: number; y: number; phase: number; period: number; hop: number; hopAt: number; hopFor: number; d: number }
  const fans: Fan[] = [];
  const seat = (sprite: string, x: number, footY: number, z: number) => {
    const frame = atlases.sprite('characters', sprite, 0), body = new Body(sprite, frame);
    body.scale.set((x < 400 ? 1 : -1) * CPX, CPX);
    const wx = Math.round(x) * PX, wy = Math.round(footY) * PX;
    body.position.set(wx, wy);
    body.zIndex = z;
    sorted.addChild(body);
    const ft = footSize(frame.width), foot = new Sprite(footTexture(ft.rx, ft.ry, 1));
    foot.anchor.set(0.5);
    foot.scale.set(PX);
    foot.tint = 0x0a0b10;
    foot.alpha = 0.35;
    foot.position.set((Math.floor((wx + B * FOOT_OFFSET.x) / PX) + 0.5) * PX, (Math.floor((wy + B * FOOT_OFFSET.y) / PX) + 0.5) * PX);
    shadows.addChild(foot);
    fans.push({ body, x: wx, y: wy, phase: rand(), period: 2.6 + rand() * 1.2, hop: 0, hopAt: -1, hopFor: 0.4, d: Math.hypot(x - 400, footY - 380) });
  };
  let last = '';
  const pickFan = () => { const pick = FANS.filter(f => f !== last), s = pick[Math.floor(rand() * pick.length)]; last = s; return s; };
  // On the tiers round three sides, packed but for a few gaps.
  for (const s of seats(rand)) seat(pickFan(), s.x, s.foot, s.foot * PX);
  for (const [x, y] of STANDING) seat(pickFan(), (x + 0.5) * P + (hash(x, y, 3) - 0.5) * 8, (y + 0.72) * P, (y + 0.72) * B);

  // ------------------------------------------------ the spots
  const spotParts: { lamp: ReturnType<Night['lamp']>; lens: { x: number; y: number } }[] = [];
  const beams: Sprite[] = [];
  const beamLayer = new Container(), housings = new Container();
  const lensTex: { tex: Texture; x: number; y: number; lens: { x: number; y: number } }[] = [];
  POOLS.forEach((p, n) => {
    const chain = n === 1 ? 16 : 26, h = spotHousing(chain, p.toward), x0 = p.hang - 8;
    const s = new Sprite(h.raster.texture());
    s.scale.set(PX);
    s.position.set(x0 * PX, 0);
    // Hung high over the pit, in front of everything, and lit by their own spill rather than by the dark.
    housings.addChild(s);
    const lens = { x: x0 + 8 + p.toward * 2, y: chain + 14 };
    lensTex.push({ tex: h.lens.texture(), x: x0, y: 0, lens });
    const b = beamTexture({ x: lens.x + 0.5, y: lens.y + 2 }, { x: p.x, y: p.y });
    const bs = new Sprite(b.texture);
    bs.scale.set(PX);
    bs.position.set(b.x * PX, b.y * PX);
    bs.tint = 0xfff3dc;
    bs.blendMode = 'add';
    beamLayer.addChild(bs);
    beams.push(bs);
  });
  // Dust turning in the beams.
  const motes = Array.from({ length: 36 }, (_, i) => {
    const s = new Sprite(Texture.WHITE);
    s.setSize(PX, PX);
    s.tint = 0xfff6dc;
    s.blendMode = 'add';
    beamLayer.addChild(s);
    return { s, beam: i % 3, u: Math.random(), v: Math.random(), phase: Math.random() * 6.3, speed: 0.015 + Math.random() * 0.02 };
  });

  // ------------------------------------------------ light
  const wash = bakeWash(art.facing, lights);
  /** The light's bodies this frame: the room's fighters, then the bout's. */
  const litBodies: LitBody[] = [];
  /** How far up the spots are this frame, for the light falling from them. */
  let spotsLit = 0;
  // The fighters' shadows run from the lanterns and the spots' pools, as `update` leaves them each frame, and gather in
  // under them in a pool, where the spot falls from overhead.
  const lightFrame = {
    bodies: litBodies, fires: [] as FireLight[],
    overhead: (x: number, y: number) => {
      const u = (x / PX - 400) / (POOL.rx + 52), v = (y / PX - 388) / (POOL.ry + 18);
      return u * u + v * v < 1 ? 1.4 * spotsLit : 0;
    },
  };
  const night = ctx.light({
    ambient: art.ambient, wash, px: PX, color: AMBIENT,
    // Painted as a heightfield, the fights out on the open set: the fighters take the light map under each of their
    // pixels, as the floor round them does.
    fighters: 'map',
    frame: () => lightFrame,
  });
  const lampTex = fireTexture(LANTERN.rx, LANTERN.ry);
  for (const f of fires) {
    f.lamp = night.lamp(lampTex, f.frames[0]);
    f.lamp.core!.anchor.copyFrom(f.flame.anchor);
    f.lamp.core!.position.set(f.at.x, f.at.y);
  }
  const pool = poolTexture(), poolLamp = night.lamp(pool.texture);
  poolLamp.pool.anchor.set(0);
  poolLamp.pool.position.set(pool.x0, pool.y0);
  for (const l of lensTex) {
    const lamp = night.lamp(glowTexture(9, 5, 3, 1.3), l.tex);
    lamp.pool.tint = 0xfff0d0;
    lamp.pool.position.set(l.lens.x, l.lens.y);
    lamp.core!.position.set(l.x, l.y);
    spotParts.push({ lamp, lens: l.lens });
  }
  // The health bars, redrawn as each fighter's health moves: a render group of their own, so a redraw rebuilds their
  // few sprites' draw order rather than the room's (27 times a second in a fight).
  const bars = new Container({ isRenderGroup: true });
  over.addChild(housings, beamLayer, bars);

  // ------------------------------------------------ the fights
  const deck = new Deck(DEV ? new URLSearchParams(location.search).get('fight') : null);
  const kept = ctx.saved.get<Tally>('tally');
  const tally: Tally = kept && Number.isInteger(kept.won) && Number.isInteger(kept.placed) && kept.won >= 0 && kept.placed >= kept.won
    ? { won: kept.won, placed: kept.placed } : { won: 0, placed: 0 };
  drawTally(tally);
  let state: State = 'idle', engaged = false, bet: Side | null = null, won = false, overAt = -1;
  type Fight = { moment: Moment; stage: StageSet | null; bout: Bout | null; struck?: boolean; failed?: boolean };
  /**
   * The fight on the set now; the one going up next, once the spots are down and it is built; and one built ahead
   * while a result shows.
   */
  let current: Fight | null = null, swap: Fight | null = null, upcoming: Fight | null = null, startWhenUp = false;
  /** The spots: how far up (0 to 1), and where they head. */
  let spots = 0, spotsTo = 0;
  let cheerAt = -1, roarAt = -1;
  const host = {
    atlases, sorted, bars, fx: { atlases, layer: night.effects, visible: () => true }, lift: night.lift,
    shake: (a: number) => ctx.shake(a), cheer: () => scene.cheer!(), roar: () => scene.roar!(),
  };

  /** Sets that failed to build in a row: the book passes over each to the next fight, a few times at most. */
  let failures = 0;
  const prepare = (moment: Moment) => {
    const f: Fight = { moment, stage: null, bout: null };
    // A fight struck before its set is built gives the set back as it arrives.
    buildStage(moment, atlases).then(s => { failures = 0; if (f.struck) s.destroy(); else f.stage = s; }).catch(e => {
      console.error('fight pit: set failed', moment.id, e);
      failures++;
      f.failed = true;
    });
    return f;
  };
  /** Puts a fight's set on the floor and its fighters on their marks, once built; the spots come up on it. */
  const install = (f: Fight) => {
    const s = f.stage!;
    setLayer.addChild(s.ground);
    shadows.addChild(s.shadows);
    for (const c of s.sorted) sorted.addChild(c);
    f.bout = new Bout(host, f.moment, s);
    spotsTo = 1;
  };
  const strike = (f: Fight) => { f.bout?.destroy(); f.stage?.destroy(); f.bout = null; f.stage = null; f.struck = true; };
  swap = prepare(deck.next());
  /** The fight the book is on: the one going up, if one is. */
  const booked = () => (swap ?? current)!;

  const panelArt = (m: Moment): PanelArt => {
    const boxes: PanelArt['boxes'] = {};
    let sheet = '', size: [number, number] = [1, 1];
    for (const f of m.fighters) {
      const name = championSprite(f.type);
      let frame;
      try { frame = atlases.sprite('characters', name, 0); } catch { continue; }
      const c = contentBounds(frame), r = frame.texture.frame;
      sheet = sheetUrl(atlases.data.sprites.characters[name].atlas);
      size = [frame.texture.source.width, frame.texture.source.height];
      boxes[f.id] = [r.x + c.left, r.y + c.top, c.width, frame.anchorY - c.top];
    }
    return { sheet, size, boxes };
  };
  const show = () => {
    const m = booked().moment, art = panelArt(m);
    const p: ArenaPanel | null = !engaged ? null
      : state === 'card' ? { kind: 'card', moment: m, tally: { ...tally }, art }
      : state === 'fight' ? { kind: 'fight', moment: m, bet: bet!, tally: { ...tally }, art }
      : state === 'reveal' ? { kind: 'reveal', moment: m, bet: bet!, won, tally: { ...tally }, art }
      : null;
    ctx.panel(p);
  };
  /** The bet's fight has played out: its result is counted and the next set is built while it shows. */
  const settle = () => {
    overAt = -1;
    won = bet === current!.moment.winner;
    if (won) tally.won++;
    ctx.saved.set('tally', { ...tally });
    drawTally(tally);
    state = 'reveal';
    upcoming = prepare(deck.next());
  };
  /** The next fight: the spots go down, the set is struck and the next put up. */
  const nextFight = () => {
    swap = upcoming ?? prepare(deck.next());
    upcoming = null;
    spotsTo = 0;
  };

  const scene: RoomScene = {
    entry: { x: 4, y: 26, facing: 1 },
    camera: {
      hold: { x0: 16 * B, y0: 11 * B, x1: 16 * B, y1: 19 * B },
      margin: 3 * B,
      bounds: { x0: 0, y0: 0, x1: W * B, y1: H * B },
    },
    use(e: Entity) {
      if (e.sprite !== 'book') return false;
      bookieArrow?.dismiss();
      bookieArrow = null;
      // The first time, she greets the player (the game shows her `lines`), and the book opens once that is closed.
      if (!greeted) { greeted = true; ctx.saved.mark('greeted'); return false; }
      engaged = true;
      ctx.engage(true);
      if (state === 'idle') state = 'card';
      show();
      return true;
    },
    talked(e: Entity) { if (e.sprite === 'book') scene.use!(e); },
    act(action: string) {
      if (!engaged) return;
      if (action === 'leave') { scene.leave!(); return; }
      if (state === 'card' && (action === 'blue' || action === 'red')) {
        bet = action;
        state = 'fight';
        tally.placed++;
        scene.cheer!();
        startWhenUp = true;
        show();
        return;
      }
      if (state === 'reveal' && action === 'next') {
        state = 'card';
        nextFight();
        show();
      }
    },
    leave() {
      if (!engaged) return;
      engaged = false;
      // A fight walked away from is called off, the stake handed back; a result seen moves the book on. Once the
      // fight has played out, its result stands, walked away from or not.
      if (state === 'fight' && overAt >= 0) settle();
      if (state === 'fight') {
        tally.placed--;
        startWhenUp = false;
        // The same fight goes up again, fresh (one still going up is struck unseen).
        const again = prepare(booked().moment);
        if (swap) strike(swap);
        swap = again;
        spotsTo = 0;
      } else if (state === 'reveal') nextFight();
      state = 'idle';
      bet = null;
      ctx.panel(null);
      ctx.engage(false);
    },
    leaveLabel: 'Exit Combat Arena',
    frame: () => (engaged ? FRAME : null),
    cheer() { if (cheerAt < 0) cheerAt = ctx.time(); },
    roar() { roarAt = ctx.time(); cheerAt = roarAt; ctx.shake(0.05); },
    update({ dt, time, view }) {
      // ------------------------------------------------ the show
      // A set that failed to build is passed over: the next fight goes up in its place, rather than the pit staying dark.
      if (failures <= 5) {
        if (swap?.failed) {
          swap = prepare(deck.next());
          // A bet on the fight that failed is refunded, and the card shows the fight put up in its place.
          if (state === 'fight') { tally.placed--; bet = null; startWhenUp = false; state = engaged ? 'card' : 'idle'; }
          if (engaged) show();
        }
        if (upcoming?.failed) upcoming = prepare(deck.next());
      }
      // A set is struck in the dark, and the next put up once it is built.
      if (swap && swap.stage && spots <= 0.02) {
        if (current) strike(current);
        current = swap;
        swap = null;
        install(current);
      }
      const b = current?.bout;
      if (b && !swap && startWhenUp && spots > 0.9 && !b.started) { b.start(); startWhenUp = false; }
      if (b) b.update(dt, time);
      // The bet's fight: once it is up (not the last one still standing while the spots are down) and has played out.
      if (b && !swap && b.started && state === 'fight' && b.over >= 0 && overAt < 0) overAt = time;
      if (state === 'fight' && overAt >= 0 && time - overAt > RESULT_AFTER) {
        settle();
        scene.roar!();
        show();
      }
      spots = spotsTo > spots ? Math.min(spotsTo, spots + dt / SPOT_FADE) : Math.max(spotsTo, spots - dt / SPOT_FADE);
      const lit = smooth(spots);
      current?.stage?.foliage.update(time, dt, { x: -1e9, y: -1e9 }, view);

      // ------------------------------------------------ light
      const bodies = litBodies;
      bodies.length = 0;
      for (const x of ctx.fighters()) bodies.push(x);
      b?.bodies(bodies);
      const sources = lightFrame.fires;
      sources.length = 0;
      for (const f of fires) {
        f.flick = flicker(time, f.seed);
        sources.push({ gx: f.gx, gy: f.gy, power: f.flick * 0.5, flick: f.flick });
      }
      for (const p of POOLS) sources.push({ gx: p.x * PX, gy: p.y * PX, power: 0.7 * lit, flick: 1 });
      spotsLit = lit;
      for (const f of fires) {
        f.flame.texture = f.frames[Math.floor(time * 9 + f.seed * 3) % f.frames.length];
        if (!f.lamp) continue;
        f.lamp.pool.alpha = LANTERN.alpha * f.flick;
        f.lamp.pool.scale.set(1 + 0.3 * (f.flick - 1));
        const jx = Math.round((valueNoise(time * 2.7, f.seed, 47) - 0.5) * 2), jy = Math.round((valueNoise(time * 2.3, f.seed, 53) - 0.5) * 1.4);
        f.lamp.pool.position.set(Math.round(f.gx / PX) + jx, Math.round(f.gy / PX) - 6 + jy);
        f.lamp.core!.texture = f.flame.texture;
      }
      // The spots hum: a faint, slow waver in their light.
      const hum = 0.96 + 0.04 * valueNoise(time * 1.7, 3, 61);
      poolLamp.pool.alpha = lit * hum;
      for (const s of spotParts) { s.lamp.pool.alpha = 0.5 * lit; s.lamp.core!.alpha = 0.15 + 0.85 * lit; }
      beams.forEach((bm, n) => { bm.alpha = BEAM_ALPHA * lit * (0.9 + 0.1 * valueNoise(time * 0.4, n, 63)); });
      for (const m of motes) {
        m.v = (m.v + dt * m.speed) % 1;
        const p = POOLS[m.beam], l = spotParts[m.beam].lens, along = 0.15 + m.v * 0.8;
        const across = (m.u - 0.5) * 2 * (3 + POOL.rx * 0.7 * along) * 0.8 + Math.sin(time * 0.6 + m.phase) * 4;
        const x = l.x + (p.x - l.x) * along + across, y = l.y + (p.y - l.y) * along;
        m.s.position.set(Math.round(x) * PX, Math.round(y) * PX);
        m.s.alpha = 0.35 * lit * Math.sin(Math.PI * m.v) * (0.6 + 0.4 * Math.sin(time * 2.1 + m.phase * 3));
      }

      // ------------------------------------------------ the crowd
      for (const f of fans) {
        if (f.x < view.x0 - B || f.x > view.x1 + B || f.y < view.y0 - B || f.y > view.y1 + 3 * B) continue;
        if (f.hopAt < 0 && Math.random() < dt * 0.04) { f.hopAt = time; f.hopFor = 0.32 + Math.random() * 0.12; f.hop = 0.1; }
        // A roar runs out from the pit through the crowd; a cheer is scattered.
        if (roarAt >= 0 && f.hopAt < 0 && time >= roarAt + f.d / 900 && time < roarAt + f.d / 900 + 0.1) { f.hopAt = time; f.hopFor = 0.42; f.hop = 0.22; }
        if (cheerAt >= 0 && f.hopAt < 0 && time >= cheerAt + f.phase * 0.5 && time < cheerAt + 0.6 && Math.random() < 0.5) { f.hopAt = time; f.hopFor = 0.36; f.hop = 0.15; }
        let lift = 0;
        if (f.hopAt >= 0) {
          const t = (time - f.hopAt) / f.hopFor;
          if (t >= 1) f.hopAt = -1;
          else lift = Math.sin(Math.PI * t) * f.hop * B;
        }
        f.body.position.y = f.y - Math.round(lift / CPX) * CPX;
        f.body.breathe(time / f.period + f.phase);
      }
      if (cheerAt >= 0 && time > cheerAt + 0.6) cheerAt = -1;
      if (roarAt >= 0 && time > roarAt + 1) roarAt = -1;
      bookieBody.breathe(time / 3.4 + 0.3);
    },
  };
  console.debug(`fight pit painted in ${Math.round(performance.now() - t0)} ms`);
  return scene;
}

// ---------------------------------------------------------------- the hatch outside

let hatch: { body: Texture; glow: Texture; shadow: Texture } | null = null;

/** The cellar's hatch in the mesa's ruined hall: flat on the ground, but for the light from the stair. */
export function arenaHatch(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!hatch) { const a = hatchArt(); hatch = { body: a.body.texture(), glow: a.glow.texture(), shadow: a.shadow.texture() }; }
  const k = B / HATCH.P, body = new Container(), shadow = new Container();
  const s = new Sprite(hatch.body), glow = new Sprite(hatch.glow), cast = new Sprite(hatch.shadow);
  s.scale.set(k);
  glow.scale.set(k);
  cast.scale.set(k);
  glow.blendMode = 'add';
  body.addChild(s, glow);
  shadow.addChild(cast);
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  // Flat: under anything standing round it.
  body.zIndex = e.y * B;
  return { body, shadow, update(time) { glow.alpha = 0.55 + 0.2 * valueNoise(time * 1.3, 7, 3) + 0.1 * Math.sin(time * 5.1); } };
}
