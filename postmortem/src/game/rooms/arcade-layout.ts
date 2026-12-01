import { Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, type World } from '../world';
import { CH, CW, H, NORTH, P, paintHall, SIDE, W } from './arcade-art';
import { bake, surfaces, type Light, type Placed } from './arcade-light';
import {
  backpack, bench, BENCH, bin, board, BOARD, cabinet, cocktail, counter, COUNTER, cup, DASH_BODY, DASH_MARQUEE, duck, HEDGE_BODY, HEDGE_MARQUEE, laptop,
  MINE_BODY, MINE_MARQUEE, MIRROR_BODY, MIRROR_MARQUEE, mopBucket, neon, SIGN, small, stool, type Cabinet,
} from './arcade-props';
import { paintCode, PAINTERS, Screen } from './arcade-screens';
import type { Point, RoomContext, RoomScene } from './index';
import { Night, type FireLight } from './night';
import { flatPiece, type Piece } from './studio-props';

/**
 * The arcade: a small hall after closing time, lit by its own machines. Along the north wall: the redemption counter
 * with the scoreboard over it and our temple in neon over that, at the head of the walk up from the door, a flyer taped
 * up west of it and a bin and the fire extinguisher east. Out on the floor our five machines stand in two rows with
 * room round each: the Deep Mine, the Hedge Garden and the Dash Gauntlet across the back, and in front, under the gaps
 * between them, the Mirror Hall's upright and the Tactics Table's cocktail cabinet, a stool kicked back from it. A bench
 * with a laptop left on it stands against the west wall, the mop left out in the east corner by the door. The overhead
 * lights are off. The neon is the key, warm gold from high on the north wall, so the cabinets' tops catch it and their
 * fronts turn away; each screen lights the floor in front of it in its own colour, and the corners and the door fall
 * to a cool dark. The screens play their games' attract modes (`arcade-screens.ts`), the scoreboard's bulbs chase
 * slowly round its frame, and the sign's middle column stutters now and then.
 *
 * Every cabinet and the scoreboard is read from the one tile in front of it (south), so no tile reaches two: the
 * prompt shows only on that tile. `arcade.ts` wires them; this file is where everything stands and how it looks.
 */
export const ARCADE = {
  w: W,
  h: H,
  /** Where `?room=arcade` and the door from outside land: just inside the door, facing in. */
  entry: { x: 8, y: 11 },
  /** The way out, through the door in the south wall. */
  exit: { x: 8, y: 12 },
  /** Each game's cabinet (by `MinigameInfo.id`); its player stands on the tile south of it. */
  cabinets: { mine: { x: 4, y: 7 }, hedge: { x: 8, y: 7 }, dash: { x: 12, y: 7 }, mirror: { x: 6, y: 10 }, tactics: { x: 10, y: 10 } } as Record<string, Point>,
  scoreboard: { x: 8, y: 5 },
};

/** The stool kicked back from the cocktail table; the bench along the west wall (its south end); the mop by the door. */
const KICKED = { x: 11, y: 10 }, BENCH_AT = { x: 2, y: 11 }, MOP = { x: 14, y: 11 };

/** The hall's tiles: the floor inside the walls, the door's tile, the wall row and what stands on the floor blocked. */
export function layArcade(w: World) {
  for (let y = 0; y < ARCADE.h; y++) for (let x = 0; x < ARCADE.w; x++) w.set(x, y, Tile.Wall);
  for (let y = 6; y < ARCADE.h - 1; y++) for (let x = 2; x <= ARCADE.w - 3; x++) w.set(x, y, Tile.Ground);
  w.set(ARCADE.exit.x, ARCADE.exit.y, Tile.Ground);
  const blocked: Point[] = [KICKED, BENCH_AT, { x: BENCH_AT.x, y: BENCH_AT.y - 1 }, MOP, ...Object.values(ARCADE.cabinets)];
  for (const t of blocked) w.set(t.x, t.y, Tile.Wall);
}

/** World pixels an art pixel. */
const PX = B / P;

/** The night's ambient at full share: cool, its blue a little over its green, so the neon reads warm. */
const AMBIENT = [0.2, 0.21, 0.33];
/** The neon's gold, the bulbs' amber, the night through the door. */
const NEON = [1, 0.78, 0.46], BULB = [1, 0.7, 0.38], NIGHT_SKY = [0.55, 0.66, 1];

/** Each upright: its game, tile, height, paint, marquee, stick ball and buttons, how far forward it stands, its screen's light. */
export const UPRIGHTS = [
  { id: 'mine', h: 58, body: MINE_BODY, trim: [0xffd9ff, 0xc063c3, 0x9d4b9f, 0x6e3373], marquee: MINE_MARQUEE, ball: 0xffd35a, buttons: [0xfc86ff, 0xfc86ff, 0xffd35a], dy: 0, glow: [0.75, 0.5, 1] },
  { id: 'hedge', h: 55, body: HEDGE_BODY, trim: [0xe6f0c8, 0xa9c98f, 0x6f9a52, 0x4f7a35], marquee: HEDGE_MARQUEE, ball: 0xe04848, buttons: [0xf4efe4, 0x7fd36a, 0x7fd36a], dy: 1, glow: [0.45, 1, 0.5] },
  { id: 'dash', h: 57, body: DASH_BODY, trim: [0xfff0e0, 0xf4c0a0, 0xd88a6a, 0xa85a4a], marquee: DASH_MARQUEE, ball: 0x1a1a21, buttons: [0xfff4e6, 0xff5a4a, 0xff5a4a], dy: 0, glow: [1, 0.45, 0.4] },
  { id: 'mirror', h: 58, body: MIRROR_BODY, trim: [0xffffff, 0xe3e9f0, 0xbdc7d3, 0x8f9cad], marquee: MIRROR_MARQUEE, ball: 0x6fc3ff, buttons: [0x6fc3ff, 0xffb35a, 0xf4efe4], dy: 1, glow: [0.5, 0.75, 1] },
];

/** The scoreboard's face: each game's little mark, in its own colours, 5 by 5. */
const MARKS: Record<string, [string[], Record<string, number>]> = {
  mine: [['.aab.', 'abbcc', '.bcd.', '..d..', '.....'], { a: 0xffd9ff, b: 0xfc86ff, c: 0xc063c3, d: 0x6e3373 }],
  hedge: [['.ggg.', 'ggggg', 'gwowg', 'ggggg', '.h.h.'], { g: 0x5fae4e, w: 0xf4efe4, o: 0x16301f, h: 0x3f6d3b }],
  dash: [['...#.', '=..##', '=####', '=..##', '...#.'], { '#': 0xff5a4a, '=': 0xffb0a0 }],
  mirror: [['b.|.a', 'bb|aa', 'b.|.a', 'bb|aa', 'b.|.a'], { b: 0x6fc3ff, a: 0xffb35a, '|': 0x8a90a8 }],
  tactics: [['b.r.b', '.....', 'r.b.r', '.....', 'b.r.b'], { b: 0x6fc3ff, r: 0xff6a5a }],
};

/** A sprite of art pixels at art pixel (x, y), its anchor its top-left. */
function art(t: Texture, x: number, y: number): Sprite {
  const s = new Sprite(t);
  s.scale.set(PX);
  s.position.set(x * PX, y * PX);
  return s;
}

/** What the arcade's look adds to its scene: its camera, light, and what it does each frame. */
export type ArcadeLook = Pick<RoomScene, 'camera' | 'update' | 'view' | 'effectLayer' | 'fighterFilter' | 'darkness'>;

/** The hall painted, the machines stood in it and lit. */
export function paintArcade(ctx: RoomContext): ArcadeLook {
  const { ground, sorted, shadows, over, atlases, world } = ctx;
  const hall = paintHall();
  ground.addChild(art(canvasTexture(hall.base), 0, 0));
  for (const o of hall.occluders) {
    const s = art(canvasTexture(o.canvas), o.x0, o.y0);
    s.zIndex = (o.north + 0.5) * PX;
    sorted.addChild(s);
  }
  const placed: Placed[] = [];
  /**
   * The machines stand taller than a tile is deep: while the player stands on the tile behind one (tiles x0..x1, y0..y1)
   * it thins to let them be seen. What is stood while one is `collecting` joins it.
   */
  const fades: { x0: number; x1: number; y0: number; y1: number; sprites: Sprite[]; k: number }[] = [];
  let collecting: (typeof fades)[number] | null = null;
  const fading = (x0: number, x1: number, y0: number, y1: number, stand: () => void) => {
    collecting = { x0, x1, y0, y1, sprites: [], k: 1 };
    fades.push(collecting);
    stand();
    collecting = null;
  };
  /** A piece standing on ground row `gy`, its last row at screen row `foot`, left edge `x0`; sorted there and lit as a solid. */
  const put = (piece: Piece, x0: number, foot: number, gy: number, o: { shade?: [number, number, number]; unlit?: boolean } = {}) => {
    const y0 = foot - (piece.r.h - 1), s = art(piece.r.texture(), x0, y0);
    s.zIndex = (gy + 0.01) * PX;
    sorted.addChild(s);
    collecting?.sprites.push(s);
    if (!o.unlit) placed.push({ piece, x0, y0, gy, rise: gy - foot });
    if (o.shade) {
      const [rx, ry, a] = o.shade, sh = new Sprite(glowTexture(rx, ry, 3, 1.1));
      sh.anchor.set(0.5); sh.scale.set(PX); sh.tint = 0x07070c; sh.alpha = a;
      sh.position.set((x0 + piece.r.w / 2) * PX, (gy - 1) * PX);
      shadows.addChild(sh);
    }
    return { s, y0 };
  };
  /** Something set on a top: sorted just after its base, lit standing `back` rows behind its front at its height. */
  const onTop = (base: { piece: Piece; x0: number; y0: number; h: number; gy: number }, r: Raster, x: number, back: number) => {
    const lip = base.y0 + base.piece.r.h - 1 - base.h, piece = flatPiece(r, false), foot = lip - back, x0 = base.x0 + x, y0 = foot - (r.h - 1);
    const s = art(r.texture(), x0, y0);
    s.zIndex = (base.gy + 0.02) * PX;
    sorted.addChild(s);
    placed.push({ piece, x0, y0, gy: base.gy - back, rise: base.h, order: base.gy + 0.02 });
    return { s, x0, y0 };
  };
  const back = NORTH.face + 1;
  /** A wall piece's front row, from how deep it is. */
  const frontOf = (d: number, dy = 0) => back + d - 1 + dy;

  // ------------------------------------------------ the uprights, out on the floor
  const screens: { paint: (time: number) => void; s: Screen; x: number; y: number; light: number[]; cx: number; gy: number; fade: (typeof fades)[number] | null }[] = [];
  const marquees: { core: Texture; x: number; y: number; cx: number; gy: number; light: number[]; h: number }[] = [];
  const coinSlots: { x: number; y: number; fade?: (typeof fades)[number] | null }[] = [];
  for (const u of UPRIGHTS) {
    const tile = ARCADE.cabinets[u.id], x0 = tile.x * P + 1, gy = tile.y * P + 21 + u.dy;
    // It hides the tile behind it: it thins while the player stands there.
    fading(tile.x, tile.x, tile.y - 1, tile.y - 1, () => {
      const cab: Cabinet = cabinet({ body: u.body, trim: u.trim, h: u.h, marquee: u.marquee(), ball: u.ball, buttons: u.buttons });
      const at = put(cab.piece, x0, gy, gy, { shade: [13, 4, 0.45] }), scr = new Screen(cab.screen.w, cab.screen.h);
      screens.push({ paint: t => PAINTERS[u.id]?.(scr, t), s: scr, x: x0 + cab.screen.x, y: at.y0 + cab.screen.y, light: u.glow, cx: x0 + 11, gy, fade: collecting });
      // The marquee's backlit art, humming over the dark on its own.
      const m = new Raster(cab.marquee.w, cab.marquee.h);
      for (const g of cab.piece.glow) {
        const mx = g.x - cab.marquee.x, my = g.y - cab.marquee.y;
        if (mx >= 0 && my >= 0 && mx < m.w && my < m.h) m.set(mx, my, cab.piece.r.get(g.x, g.y));
      }
      marquees.push({ core: m.texture(), x: x0 + cab.marquee.x, y: at.y0 + cab.marquee.y, cx: x0 + 11, gy: gy - 1, light: u.glow, h: u.h });
      for (const c of cab.coins) coinSlots.push({ x: x0 + c.x, y: at.y0 + c.y, fade: collecting });
    });
  }

  // ------------------------------------------------ the counter, the scoreboard over it, the sign over that
  const C = { x0: 7 * P, gy: frontOf(COUNTER.d) };
  const counterPiece = counter(), counterAt = put(counterPiece, C.x0, C.gy, C.gy, { shade: [40, 5, 0.35] });
  const cBase = { piece: counterPiece, x0: C.x0, y0: counterAt.y0, h: COUNTER.h, gy: C.gy };
  onTop(cBase, duck(), 8, 9);
  onTop(cBase, cup(), 58, 6);
  const mid = Math.floor(CW / 2);
  const bd = board(), BOARD_Z = 29, boardY0 = NORTH.face - BOARD_Z - (BOARD.h - 1), boardX0 = mid - (BOARD.w >> 1);
  const boardSprite = art(bd.r.texture(), boardX0, boardY0);
  boardSprite.zIndex = (NORTH.face + 1) * PX;
  sorted.addChild(boardSprite);
  // Its case is lit as the wall it hangs on; its glass lights itself.
  placed.push({ piece: wallPiece(bd.r, BOARD_Z, bd.face), x0: boardX0, y0: boardY0, gy: NORTH.face, rise: BOARD_Z });
  const sign = neon(), SIGN_Z = 80, signY0 = NORTH.face - SIGN_Z - (SIGN.h - 1), signX0 = mid - (SIGN.w >> 1);
  /** The sign's tubes of some parts, lit or dark. */
  const tubes = (parts: number[], lit: boolean) => {
    const r = new Raster(SIGN.w, SIGN.h);
    for (const t of sign.tubes) if (parts.includes(t.part)) r.set(t.x, t.y, (lit ? sign.on : sign.off).get(t.x, t.y));
    return r.texture();
  };
  // The steady tubes lit; the stuttering column dark under a lit copy that comes and goes.
  const signDark = art(tubes([0, 1], true), signX0, signY0), signOff = art(tubes([2], false), signX0, signY0), signOn = art(tubes([2], true), signX0, signY0);
  for (const s of [signDark, signOff, signOn]) { s.zIndex = (NORTH.face + 1) * PX; sorted.addChild(s); }

  // ------------------------------------------------ the bin by the counter; the cocktail table, the stool kicked back from it
  put(bin(), 10 * P + 8, frontOf(10, 2), frontOf(10, 2), { shade: [7, 3, 0.35] });
  const T = ARCADE.cabinets.tactics, tab = cocktail(), tabX0 = T.x * P + 2, tabGy = T.y * P + 24;
  const tabAt = put(tab.piece, tabX0, tabGy, tabGy, { shade: [13, 5, 0.45] });
  put(flatPiece(stool()), KICKED.x * P + 7, KICKED.y * P + 14, KICKED.y * P + 14, { shade: [6, 2, 0.4] });
  const tabScreen = { s: new Screen(tab.screen.w, tab.screen.h), x: tabX0 + tab.screen.x, y: tabAt.y0 + tab.screen.y };
  for (const c of tab.coins) coinSlots.push({ x: tabX0 + c.x, y: tabAt.y0 + c.y });

  // ------------------------------------------------ the bench by the west wall, a laptop left open on it; the mop left out
  const benchGy = BENCH_AT.y * P + 22, benchPiece = bench(), benchAt = put(benchPiece, SIDE[0] + 1, benchGy, benchGy, { shade: [9, 24, 0.4] });
  const benchBase = { piece: benchPiece, x0: SIDE[0] + 1, y0: benchAt.y0, h: BENCH.h, gy: benchGy };
  const lap = laptop(), lapAt = onTop(benchBase, lap.r, 0, 14);
  onTop(benchBase, backpack(), 1, 30);
  const lapScreen = { s: new Screen(lap.screen.w, lap.screen.h), x: lapAt.x0 + lap.screen.x, y: lapAt.y0 + lap.screen.y };
  put(flatPiece(mopBucket(), false), MOP.x * P + 6, MOP.y * P + 20, MOP.y * P + 20, { shade: [9, 3, 0.4] });

  // ------------------------------------------------ light
  const lights: Light[] = [
    // The sign: the key, warm, high on the north wall.
    { x: mid, gy: NORTH.face + 6, z: SIGN_Z + 12, power: 1.9, half: 100, reach: 440, color: NEON },
    // The scoreboard's bulbs.
    { x: mid, gy: NORTH.face + 6, z: BOARD_Z + 22, power: 0.34, half: 26, reach: 110, color: BULB },
    // Each screen in its game's colour; ours' marquees; the cocktail table's screen up from its top.
    ...screens.map(s => ({ x: s.cx, gy: s.gy + 3, z: 36, power: 0.3, half: 15, reach: 70, color: s.light })),
    ...marquees.map(m => ({ x: m.cx, gy: m.gy, z: m.h - 4, power: 0.12, half: 10, reach: 44, color: m.light })),
    { x: tabX0 + 10, gy: tabGy - 12, z: 32, power: 0.3, half: 13, reach: 64, color: [0.5, 0.7, 1] },
    // The laptop, cool and faint, in the dark by the door.
    { x: SIDE[0] + 8, gy: benchGy - 14, z: 18, power: 0.2, half: 10, reach: 46, color: [0.55, 0.75, 1] },
    // Night through the door: faint and cool on the mat.
    { x: mid, gy: CH - 6, z: 300, power: 0.3, half: 34, reach: 90, color: NIGHT_SKY },
  ];
  const baked = bake(surfaces(hall.surfaces, placed), lights);
  const night = new Night(
    ctx.renderer, baked.ambient, baked.wash, PX,
    { always: atlases.sprite('characters', 'prism', 0).texture.source, grey: atlases.sprite('effects', 'smoke', 0).texture.source }, AMBIENT,
  );
  night.set(true, true);
  over.addChild(night.overlay, night.effects);

  /** The pools' glows, one texture a size. */
  const pools = new Map<string, Texture>();
  /** A self-lit texture over the dark at art pixel (x, y), with a pool of its colour on the floor before it. */
  const glowing = (core: Texture | null, x: number, y: number, pool: [number, number, number, number, number]) => {
    const [rx, ry, gx, gy, tint] = pool, key = `${rx},${ry}`;
    if (!pools.has(key)) pools.set(key, glowTexture(rx, ry, 4, 1.4));
    const l = night.lamp(pools.get(key)!, core ?? undefined);
    if (l.core) { l.core.anchor.set(0); l.core.position.set(x, y); }
    l.pool.tint = tint;
    l.pool.position.set(gx, gy);
    return l;
  };
  const tint = (c: readonly number[]) => (Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255);

  // The sign: its tubes over the dark, the middle column apart so it can stutter.
  const signParts = [[0, 1], [2]].map(parts => glowing(tubes(parts, true), signX0, signY0, [44, 26, mid, NORTH.face + 18, 0xffc870]));
  signParts[1].pool.alpha = 0;
  // The screens: each its own picture, lit over the dark, its pool on the floor in front of it.
  const screenLights = screens.map(s => {
    const spr = art(s.s.texture, s.x, s.y);
    spr.zIndex = (s.gy + 0.03) * PX;
    sorted.addChild(spr);
    const l = glowing(s.s.texture, s.x, s.y, [20, 9, s.cx, s.gy + 10, tint(s.light)]);
    s.fade?.sprites.push(spr, l.core!);
    return l;
  });
  const tabSprite = art(tabScreen.s.texture, tabScreen.x, tabScreen.y);
  tabSprite.zIndex = (tabGy + 0.03) * PX;
  sorted.addChild(tabSprite);
  const tabLight = glowing(tabScreen.s.texture, tabScreen.x, tabScreen.y, [16, 9, tabX0 + 10, tabGy + 6, 0x80b0ff]);
  const lapSprite = art(lapScreen.s.texture, lapScreen.x, lapScreen.y);
  lapSprite.zIndex = (benchGy + 0.03) * PX;
  sorted.addChild(lapSprite);
  const lapLight = glowing(lapScreen.s.texture, lapScreen.x, lapScreen.y, [10, 6, SIDE[0] + 10, benchGy - 10, 0x8ab8ff]);
  const marqueeLights = marquees.map(m => glowing(m.core, m.x, m.y, [12, 5, m.cx, m.gy + 4, tint(m.light)]));
  for (const l of marqueeLights) l.pool.alpha = 0.12;
  // The coin slots, red.
  const dotTex = (c: number) => { const r = new Raster(1, 1); r.set(0, 0, c); return r.texture(); };
  const red = dotTex(0xff3a2a);
  for (const c of coinSlots) { const l = glowing(red, c.x, c.y, [3, 2, c.x, c.y + 2, 0xff5a3a]); l.pool.alpha = 0.25; c.fade?.sprites.push(l.core!); }
  // The scoreboard's face and bulbs, repainted as the scores and the chase change.
  const face = new Screen(BOARD.w, BOARD.h);
  const faceSprite = art(face.texture, boardX0, boardY0);
  faceSprite.zIndex = (NORTH.face + 2) * PX;
  sorted.addChild(faceSprite);
  const boardLight = glowing(face.texture, boardX0, boardY0, [34, 14, mid, NORTH.face + 14, 0xffb870]);

  const paintBoard = (time: number) => {
    // The Screen's scanlines dim odd rows; the face draws on a clear canvas, so start from transparent black.
    face.fill(0x000000);
    const set = (x: number, y: number, c: number) => face.set(x, y, c);
    const { face: f } = bd, cx = f.x + Math.floor(f.w / 2);
    const head = small('HIGH SCORES'), hx = cx - Math.floor(head.w / 2);
    for (const [x, y] of head.px) set(hx + x, f.y + 1 + y, 0xffc24a);
    const rows = ctx.arcade.scores();
    rows.forEach(({ info, levels }, k) => {
      const y = f.y + 9 + k * 6, mark = MARKS[info.id];
      if (mark) mark[0].forEach((row, v) => [...row].forEach((ch, u) => { if (ch !== '.') set(f.x + 2 + u, y + v, mark[1][ch]); }));
      const num = small(String(Math.min(999, levels))), nx = f.x + f.w - 3 - num.w;
      for (let x = f.x + 9; x < nx - 2; x += 2) set(x, y + 4, 0x5a4a30);
      for (const [x, v] of num.px) set(nx + x, y + v, levels > 0 ? 0xfff0c0 : 0xc89a4a);
    });
    // The bulbs: three in four lit, the dark one walking slowly round.
    const walk = Math.floor(time * 3);
    bd.bulbs.forEach((b, k) => { if ((k + walk) % 4 !== 0) set(b.x, b.y, 0xffe2a0); });
    face.flush();
  };
  // The face's own canvas has no clear pixels yet: black is drawn as nothing over the glass by its blend.
  faceSprite.blendMode = 'add';

  // ------------------------------------------------ reading each from its own tile
  const readable = world.entities.filter(e => e.sprite.startsWith('arcade-'));
  const names = new Map(readable.map(e => [e, e.label]));
  let standing = '';
  const reread = () => {
    const t = ctx.playerTile(), key = `${t.x},${t.y}`;
    if (key === standing) return;
    standing = key;
    for (const e of readable) e.label = t.x === e.x && t.y === e.y + 1 ? names.get(e) : undefined;
    ctx.refresh();
  };

  let lastScreen = -1, lastBoard = -1, signK = 1;
  return {
    // The whole hall in view, from the sign to the door.
    view: () => ({ x: (W / 2) * B, y: 6.75 * B, zoom: 0.84 }),
    camera: { hold: { x0: (W / 2) * B, y0: 6.75 * B, x1: (W / 2) * B, y1: 6.75 * B }, margin: 2 * B, bounds: { x0: 0, y0: 0, x1: W * B, y1: H * B } },
    effectLayer: () => night.effects,
    fighterFilter: () => night.lift,
    darkness: () => night.level,
    update({ dt, time }) {
      reread();
      // What stands in front of the player thins, easing.
      const at = ctx.playerTile();
      for (const f of fades) {
        const target = at.x >= f.x0 && at.x <= f.x1 && at.y >= f.y0 && at.y <= f.y1 ? 0.3 : 1;
        if (f.k === target) continue;
        f.k = Math.abs(target - f.k) < 0.01 ? target : f.k + (target - f.k) * Math.min(1, dt * 10);
        for (const sp of f.sprites) sp.alpha = f.k;
      }
      // Screens at a tenth of a second; their pools follow how bright each picture is.
      const tick = Math.floor(time * 10);
      if (tick !== lastScreen) {
        lastScreen = tick;
        screens.forEach(s => s.paint(time));
        PAINTERS.tactics?.(tabScreen.s, time);
        paintCode(lapScreen.s, time);
      }
      screens.forEach((s, k) => { screenLights[k].pool.alpha = 0.3 + 0.9 * s.s.bright; });
      tabLight.pool.alpha = 0.14 + 0.4 * tabScreen.s.bright;
      lapLight.pool.alpha = 0.25;
      const bt = Math.floor(time * 3);
      if (bt !== lastBoard) { lastBoard = bt; paintBoard(time); }
      boardLight.pool.alpha = 0.22;
      // The sign hums; its middle column stutters now and then, a few seconds apart.
      const stutter = valueNoise(time * 0.45, 5, 77) > 0.8 ? (Math.sin(time * 41) > 0.1 ? 1 : 0.15) : 1;
      signK += (0.97 + 0.03 * valueNoise(time * 17, 6, 78) - signK) * Math.min(1, dt * 20);
      signParts[0].core!.alpha = signK;
      signParts[0].pool.alpha = 0.3 * signK;
      signParts[1].core!.alpha = signOn.alpha = stutter * signK;
      for (const [k, l] of marqueeLights.entries()) l.core!.alpha = 0.9 + 0.1 * valueNoise(time * 2, k, 79);
      const sources: FireLight[] = [{ gx: mid * PX, gy: (NORTH.face + 4) * PX, power: 1.9 * signK, flick: signK }];
      night.update(dt, ctx.bodies().filter(b => b.fighter), sources, 1);
    },
  };
}

/** A flat thing hung on the north wall: every pixel on the wall's face at its height; `glass` lights itself. */
function wallPiece(r: Raster, z0: number, glass: { x: number; y: number; w: number; h: number }): Piece {
  const p = flatPiece(r, false);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) p.z[y * r.w + x] = z0 + r.h - 1 - y;
  for (let y = glass.y; y < glass.y + glass.h; y++) for (let x = glass.x; x < glass.x + glass.w; x++) p.glow.push({ x, y });
  return p;
}
