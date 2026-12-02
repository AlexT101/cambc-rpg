import { Sprite, type Texture } from 'pixi.js';
import { Body, contentBounds } from '../breath';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, type World } from '../world';
import { CH, DOOR_X, H, NORTH, P, paintHall, SIDE, SOUTH, TUBES, W } from './arcade-art';
import { bake, surfaces, type Light, type Placed } from './arcade-light';
import {
  bell, board, BOARD, cabinet, DASH_BODY, DASH_MARQUEE, desk, DESK, HEDGE_BODY, HEDGE_MARQUEE, MINE_BODY, MINE_MARQUEE, MIRROR_BODY, MIRROR_MARQUEE,
  neon, SIGN, small, TACTICS_BODY, TACTICS_MARQUEE, UPRIGHT, type Cabinet,
} from './arcade-props';
import { PAINTERS, Screen } from './arcade-screens';
import type { Point, RoomContext, RoomScene } from './index';
import { Night, type FireLight } from './night';
import { flatPiece, type Piece } from './studio-props';

/**
 * The arcade: a small hall open late, its lights on. Everything stands against the north wall, so the floor is clear
 * from the door. In the west, over the door, the attendant's desk with Ryth behind it, the high-score board over
 * them and our temple in neon over that. To the east our five machines stand in a row, a gap between each, all one
 * make and one height in their games' colours: the Deep Mine, the Hedge Garden, the Dash Gauntlet, the Mirror Hall
 * and the Tactics Table. Two tubes, pink over cyan, run along the wall over them, and a pink one along the low south
 * wall. The neon is the key: the sign warm gold from high in the west, the tubes pink and cyan from the wall's top, so
 * the cabinets' tops catch the colour and their fronts turn away; each screen lights the floor in front of it in its
 * own colour, and the new tile floor shows each machine again, faintly, as polished tile does. The screens play their
 * games' attract modes (`arcade-screens.ts`), the board's bulbs chase slowly round its frame, the sign's middle column
 * stutters now and then, and Ryth breathes.
 *
 * Every cabinet, the board and Ryth is read from the floor's first row, in front of it, so no tile reaches two: the
 * prompt shows only there. That row is the one the machines and the desk stand on, so the player walks right up to
 * them, feet just in front of their bases (art rows 135 and 137 against the feet's 143); what is read stands on the
 * wall's row behind, which blocks. `arcade.ts` wires them; this file is where everything stands and how it looks.
 */
export const ARCADE = {
  w: W,
  h: H,
  /** Where `?room=arcade` and the door from outside land: just inside the door, facing in. */
  entry: { x: DOOR_X, y: H - 2 },
  /** The way out, through the door in the south wall. */
  exit: { x: DOOR_X, y: H - 1 },
  /**
   * Each game's cabinet (by `MinigameInfo.id`) against the north wall: the wall's tile behind it (the west one of two
   * for a machine over a tile's edge), the player on the tile south of that, the one it stands on; `w`, the tiles it is
   * read from.
   */
  cabinets: {
    mine: { x: 7, y: 4 }, hedge: { x: 8, y: 4, w: 2 }, dash: { x: 10, y: 4 }, mirror: { x: 11, y: 4, w: 2 }, tactics: { x: 13, y: 4 },
  } as Record<string, Point & { w?: number }>,
  /** The desk's middle, where the attendant is read; its ends, where the board over it is: on the wall's row, as the cabinets. */
  attendant: { x: DOOR_X, y: 4 },
  scoreboard: [{ x: DOOR_X - 1, y: 4 }, { x: DOOR_X + 1, y: 4 }],
};

/** The attendant: which champion, and what they say. */
export const ATTENDANT = {
  sprite: 'ryth',
  label: 'Ryth',
  // The scoreboard counts each game's levels won (the Deep Mine its floors), kept across visits (MINIGAMES.md, Results).
  lines: [
    'Ready to test your skills?',
    'There are 5 different minigames here for you to choose from.',
    "They're only loosely based on Battlecode, no complaining!",
  ],
};

/** The hall's tiles: the floor inside the walls, the machines' and the desk's row included, and the door's tile. */
export function layArcade(w: World) {
  for (let y = 0; y < ARCADE.h; y++) for (let x = 0; x < ARCADE.w; x++) w.set(x, y, Tile.Wall);
  for (let y = 5; y < ARCADE.h - 1; y++) for (let x = 2; x <= ARCADE.w - 3; x++) w.set(x, y, Tile.Ground);
  w.set(ARCADE.exit.x, ARCADE.exit.y, Tile.Ground);
}

/** World pixels an art pixel; a character pixel. */
const PX = B / P, CPX = B / 40;

/** The ambient at full share: a cool violet, bright enough that the room reads as lit, the neon over it. */
const AMBIENT = [0.5, 0.47, 0.64];
/** The neon's gold, the tubes' pink and cyan, the board's bulbs, the night through the door. */
const NEON = [1, 0.8, 0.5], PINK_LIGHT = [1, 0.42, 0.78], CYAN_LIGHT = [0.38, 0.88, 1], BULB = [1, 0.72, 0.4], NIGHT_SKY = [0.55, 0.66, 1];

/** Each upright: its game, height (all one make, so all one height), paint, marquee, stick ball and buttons, how far forward it stands, its screen's light. */
export const UPRIGHTS = [
  { id: 'mine', h: 61, body: MINE_BODY, trim: [0xffd9ff, 0xc063c3, 0x9d4b9f, 0x6e3373], marquee: MINE_MARQUEE, ball: 0xffd35a, buttons: [0xfc86ff, 0xfc86ff, 0xffd35a], dy: 0, glow: [0.75, 0.5, 1] },
  { id: 'hedge', h: 61, body: HEDGE_BODY, trim: [0xe6f0c8, 0xa9c98f, 0x6f9a52, 0x4f7a35], marquee: HEDGE_MARQUEE, ball: 0xe04848, buttons: [0xf4efe4, 0x7fd36a, 0x7fd36a], dy: 0, glow: [0.45, 1, 0.5] },
  { id: 'dash', h: 61, body: DASH_BODY, trim: [0xfff0e0, 0xf4c0a0, 0xd88a6a, 0xa85a4a], marquee: DASH_MARQUEE, ball: 0x1a1a21, buttons: [0xfff4e6, 0xff5a4a, 0xff5a4a], dy: 0, glow: [1, 0.45, 0.4] },
  { id: 'mirror', h: 61, body: MIRROR_BODY, trim: [0xffffff, 0xe3e9f0, 0xbdc7d3, 0x8f9cad], marquee: MIRROR_MARQUEE, ball: 0x6fc3ff, buttons: [0x6fc3ff, 0xffb35a, 0xf4efe4], dy: 0, glow: [0.5, 0.75, 1] },
  { id: 'tactics', h: 61, body: TACTICS_BODY, trim: [0xfff2d6, 0xf7cf8c, 0xd99a4a, 0xa8682e], marquee: TACTICS_MARQUEE, ball: 0x6fc3ff, buttons: [0x6fc3ff, 0xff6a5a, 0xf4efe4], dy: 0, glow: [1, 0.78, 0.45] },
];
/**
 * Each cabinet's middle pixel: a tile and a half apart, so every other one stands over a tile's middle and the ones
 * between over a tile's edge, read from both tiles; 8 or 9 pixels of wall between each.
 */
const MIDDLES: Record<string, number> = { mine: 187, hedge: 224, dash: 262, mirror: 299, tactics: 337 };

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

/**
 * A piece's reflection in the polished floor: each of its pixels that faces us mirrored about the floor, as far under
 * the piece's foot as it stands above the floor (less how far back it is), the nearer surface winning, fading out in
 * a few flat bands with the distance, as a glossy tile's reflection does. Row v of it is v + 1 rows under the foot.
 */
/** A reflection's strength, near the foot to far. */
const BANDS = [0.3, 0.25, 0.2, 0.15, 0.1, 0.05];
function reflection(p: Piece, reach: number): Raster {
  const { r } = p, out = new Raster(r.w, reach), near = new Int16Array(r.w * reach).fill(-999);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const k = y * r.w + x;
    if (!r.alpha[k] || p.facing[k] === 1) continue;
    const v = p.z[k] + p.dy[k];
    if (v < 0 || v >= reach || near[v * r.w + x] > p.dy[k]) continue;
    near[v * r.w + x] = p.dy[k];
    out.set(x, v, r.rgb[k], Math.round(255 * BANDS[Math.min(BANDS.length - 1, Math.floor((v / reach) * BANDS.length))]));
  }
  return out;
}

/** What the arcade's look adds to its scene: its camera, light, and what it does each frame. */
export type ArcadeLook = Pick<RoomScene, 'camera' | 'update' | 'view' | 'effectLayer' | 'fighterFilter' | 'darkness'> & {
  /** The attendant was spoken to: the arrow over them goes. */
  greeted(): void;
};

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
  /** A piece standing on ground row `gy`, its last row at screen row `foot`, left edge `x0`; sorted there, lit as a solid, reflected. */
  const put = (piece: Piece, x0: number, gy: number, o: { shade?: [number, number, number]; mirror?: number } = {}) => {
    const y0 = gy - (piece.r.h - 1), s = art(piece.r.texture(), x0, y0);
    s.zIndex = (gy + 0.01) * PX;
    sorted.addChild(s);
    placed.push({ piece, x0, y0, gy, rise: 0 });
    if (o.mirror) {
      ground.addChild(art(reflection(piece, o.mirror).texture(), x0, gy + 1));
    }
    if (o.shade) {
      const [rx, ry, a] = o.shade, sh = new Sprite(glowTexture(rx, ry, 3, 1.1));
      sh.anchor.set(0.5); sh.scale.set(PX); sh.tint = 0x07070c; sh.alpha = a;
      sh.position.set((x0 + piece.r.w / 2) * PX, (gy - 1) * PX);
      shadows.addChild(sh);
    }
    return { s, y0 };
  };
  /** The wall's floor row: the back of whatever stands against it. */
  const back = NORTH.face + 1;
  /** The desk's middle pixel, over the door: the board and the sign are centred on it. */
  const mid = DOOR_X * P + (P >> 1);

  // ------------------------------------------------ the uprights, in two banks against the wall
  const screens: { paint: (time: number) => void; s: Screen; x: number; y: number; light: number[]; cx: number; gy: number }[] = [];
  const marquees: { core: Texture; x: number; y: number; cx: number; gy: number; light: number[]; h: number }[] = [];
  const coinSlots: { x: number; y: number }[] = [];
  const half = (UPRIGHT.w - 1) / 2;
  for (const u of UPRIGHTS) {
    const cx = MIDDLES[u.id], x0 = cx - half, gy = back + UPRIGHT.d - 1 + u.dy;
    const cab: Cabinet = cabinet({ body: u.body, trim: u.trim, h: u.h, marquee: u.marquee(), ball: u.ball, buttons: u.buttons });
    const at = put(cab.piece, x0, gy, { shade: [16, 4, 0.45], mirror: 30 }), scr = new Screen(cab.screen.w, cab.screen.h);
    screens.push({ paint: t => PAINTERS[u.id]?.(scr, t), s: scr, x: x0 + cab.screen.x, y: at.y0 + cab.screen.y, light: u.glow, cx, gy });
    // The marquee's backlit art, humming over the dark on its own.
    const m = new Raster(cab.marquee.w, cab.marquee.h);
    for (const g of cab.piece.glow) {
      const mx = g.x - cab.marquee.x, my = g.y - cab.marquee.y;
      if (mx >= 0 && my >= 0 && mx < m.w && my < m.h) m.set(mx, my, cab.piece.r.get(g.x, g.y));
    }
    marquees.push({ core: m.texture(), x: x0 + cab.marquee.x, y: at.y0 + cab.marquee.y, cx, gy: gy - 1, light: u.glow, h: u.h });
    for (const c of cab.coins) coinSlots.push({ x: x0 + c.x, y: at.y0 + c.y });
  }

  // ------------------------------------------------ the desk, the attendant behind it, the board over them, the sign over that
  const deskPiece = desk(), deskX0 = mid - (DESK.w - 1) / 2, deskGy = back + 5 + DESK.d - 1;
  put(deskPiece, deskX0, deskGy, { shade: [38, 5, 0.4], mirror: 22 });
  {
    // The bell on the top, toward its east end, standing four rows back from the front edge.
    const r = bell(), gy = deskGy - 4, x0 = deskX0 + DESK.w - 15, y0 = gy - (DESK.h - 1) - (r.h - 1), s = art(r.texture(), x0, y0);
    s.zIndex = (deskGy + 0.02) * PX;
    sorted.addChild(s);
    placed.push({ piece: flatPiece(r), x0, y0, gy, rise: DESK.h, order: deskGy + 0.02 });
  }
  const frame = atlases.sprite('characters', ATTENDANT.sprite, 0), attendant = new Body(ATTENDANT.sprite, frame);
  attendant.scale.set(CPX, CPX);
  // Feet a few rows behind the desk's back, so the desk hides the attendant to the waist.
  const attendantFoot = back + 3;
  attendant.position.set((mid + 0.5) * PX, attendantFoot * PX);
  attendant.zIndex = attendantFoot * PX;
  sorted.addChild(attendant);
  const c = contentBounds(frame);
  let arrow: { dismiss(): void } | null = ctx.marker({ x: attendant.x - (c.left + c.width / 2 - frame.anchorX) * CPX, y: attendant.y - (frame.anchorY - c.top) * CPX }, 'down', 'attendant');

  const bd = board(), BOARD_Z = 37, boardY0 = NORTH.face - BOARD_Z - (BOARD.h - 1), boardX0 = mid - (BOARD.w >> 1);
  const boardSprite = art(bd.r.texture(), boardX0, boardY0);
  boardSprite.zIndex = (NORTH.face + 1) * PX;
  sorted.addChild(boardSprite);
  // Its case is lit as the wall it hangs on; its glass lights itself.
  placed.push({ piece: wallPiece(bd.r, BOARD_Z, bd.face), x0: boardX0, y0: boardY0, gy: NORTH.face, rise: BOARD_Z });
  const sign = neon(), SIGN_Z = 82, signY0 = NORTH.face - SIGN_Z - (SIGN.h - 1), signX0 = mid - (SIGN.w >> 1);
  /** The sign's tubes of some parts, lit or dark. */
  const tubes = (parts: number[], lit: boolean) => {
    const r = new Raster(SIGN.w, SIGN.h);
    for (const t of sign.tubes) if (parts.includes(t.part)) r.set(t.x, t.y, (lit ? sign.on : sign.off).get(t.x, t.y));
    return r.texture();
  };
  // The steady tubes lit; the stuttering column dark under a lit copy that comes and goes.
  const signDark = art(tubes([0, 1], true), signX0, signY0), signOff = art(tubes([2], false), signX0, signY0), signOn = art(tubes([2], true), signX0, signY0);
  for (const s of [signDark, signOff, signOn]) { s.zIndex = (NORTH.face + 1) * PX; sorted.addChild(s); }

  // ------------------------------------------------ light
  /** A tube as a row of lights along it, every `step` pixels. */
  const along = (x0: number, x1: number, gy: number, z: number, power: number, color: number[], step = 22): Light[] => {
    const n = Math.max(1, Math.round((x1 - x0) / step)), out: Light[] = [];
    for (let k = 0; k <= n; k++) out.push({ x: x0 + ((x1 - x0) * k) / n, gy, z, power, half: 34, reach: 130, color });
    return out;
  };
  const lights: Light[] = [
    // The sign: the key, warm, high in the middle of the north wall.
    { x: mid, gy: NORTH.face + 8, z: SIGN_Z + 14, power: 1.5, half: 105, reach: 430, color: NEON },
    // The tubes on the wall, pink over cyan, and the pink one along the low wall.
    ...along(TUBES.x0 + 4, TUBES.x1 - 4, NORTH.face + 3, TUBES.pink, 0.24, PINK_LIGHT),
    ...along(TUBES.x0 + 4, TUBES.x1 - 4, NORTH.face + 3, TUBES.cyan, 0.22, CYAN_LIGHT),
    ...along(SIDE[0] + 6, SOUTH.door[0] - 6, SOUTH.y0 + 1, 7, 0.12, PINK_LIGHT, 30).map(l => ({ ...l, half: 16, reach: 60 })),
    ...along(SOUTH.door[1] + 6, SIDE[1] - 6, SOUTH.y0 + 1, 7, 0.12, PINK_LIGHT, 30).map(l => ({ ...l, half: 16, reach: 60 })),
    // The scoreboard's bulbs; the desk's tube and its case.
    { x: mid, gy: NORTH.face + 6, z: BOARD_Z + 24, power: 0.3, half: 26, reach: 110, color: BULB },
    { x: mid, gy: deskGy + 2, z: DESK.h - 4, power: 0.34, half: 22, reach: 90, color: CYAN_LIGHT },
    // Each screen in its game's colour; their marquees.
    ...screens.map(s => ({ x: s.cx, gy: s.gy + 3, z: 40, power: 0.32, half: 16, reach: 80, color: s.light })),
    ...marquees.map(m => ({ x: m.cx, gy: m.gy, z: m.h - 4, power: 0.12, half: 10, reach: 44, color: m.light })),
    // Night through the door: faint and cool inside it.
    { x: mid, gy: CH - 6, z: 300, power: 0.3, half: 34, reach: 90, color: NIGHT_SKY },
  ];
  const surf = surfaces(hall.surfaces, placed), baked = bake(surf, lights);
  // Every light throws the fighters' shadows, as it lights the room: the sign (the first, its power following its hum),
  // the tubes, the board, the desk, the screens and marquees and the night through the door, not the sign alone.
  const shadowLights: FireLight[] = lights.map(l => ({ gx: l.x * PX, gy: l.gy * PX, power: l.power, flick: 1 }));
  const night = new Night(
    ctx.renderer, baked.ambient, baked.wash, PX,
    { always: atlases.sprite('characters', 'prism', 0).texture.source, grey: atlases.sprite('effects', 'smoke', 0).texture.source }, AMBIENT,
  );
  night.set(true, true);
  // The player walks right up to the machines and the desk: lit as the floor it stands on, not as their faces behind it.
  night.lightFightersAtFeet();
  {
    // The glass (the tubes, the screens, the marquees, the board) over the shadows, and the tubes' halos in the light
    // they already have (the ambient and the wash): a body's shadow never dims a light.
    const c = document.createElement('canvas');
    c.width = surf.w; c.height = surf.h;
    const g = c.getContext('2d')!, img = g.createImageData(surf.w, surf.h), d = img.data;
    for (let i = 0; i < surf.glass.length; i++) {
      if (surf.glass[i]) { d.fill(255, i * 4, i * 4 + 4); continue; }
      if (!hall.halo[i]) continue;
      const l = night.lightAt((i % surf.w) * PX, Math.floor(i / surf.w) * PX);
      d[i * 4] = (l >> 16) & 255; d[i * 4 + 1] = (l >> 8) & 255; d[i * 4 + 2] = l & 255; d[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    night.selfLit(c);
  }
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
    return glowing(s.s.texture, s.x, s.y, [20, 9, s.cx, s.gy + 12, tint(s.light)]);
  });
  const marqueeLights = marquees.map(m => glowing(m.core, m.x, m.y, [12, 5, m.cx, m.gy + 4, tint(m.light)]));
  for (const l of marqueeLights) l.pool.alpha = 0.12;
  // The coin slots, red.
  const dotTex = (c: number) => { const r = new Raster(1, 1); r.set(0, 0, c); return r.texture(); };
  const red = dotTex(0xff3a2a);
  for (const c of coinSlots) { const l = glowing(red, c.x, c.y, [3, 2, c.x, c.y + 2, 0xff5a3a]); l.pool.alpha = 0.25; }
  // The desk's tube and case, their pool on the floor before it.
  const deskLight = glowing(null, 0, 0, [40, 10, mid, deskGy + 8, tint(CYAN_LIGHT)]);
  deskLight.pool.alpha = 0.35;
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
      // Five rows, 5 high, 6 apart, under the heading (rows 1 to 5): a clear row of glass under the heading and over the frame.
      const y = f.y + 7 + k * 6, mark = MARKS[info.id];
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
    for (const e of readable) e.label = t.x >= e.x && t.x < e.x + (e.w ?? 1) && t.y === e.y + 1 ? names.get(e) : undefined;
    ctx.refresh();
  };

  let lastScreen = -1, lastBoard = -1, signK = 1;
  return {
    // The whole hall in view, from the sign to the door.
    view: () => ({ x: (W / 2) * B, y: (H / 2) * B, zoom: 1.16 }),
    camera: { hold: { x0: (W / 2) * B, y0: (H / 2) * B, x1: (W / 2) * B, y1: (H / 2) * B }, margin: 2 * B, bounds: { x0: 0, y0: 0, x1: W * B, y1: H * B } },
    effectLayer: () => night.effects,
    fighterFilter: () => night.lift,
    darkness: () => night.level,
    greeted() { arrow?.dismiss(); arrow = null; },
    update({ dt, time }) {
      reread();
      attendant.breathe(time / 3.4 + 0.3);
      // Screens at a tenth of a second; their pools follow how bright each picture is.
      const tick = Math.floor(time * 10);
      if (tick !== lastScreen) {
        lastScreen = tick;
        screens.forEach(s => s.paint(time));
      }
      screens.forEach((s, k) => { screenLights[k].pool.alpha = 0.3 + 0.9 * s.s.bright; });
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
      shadowLights[0].power = lights[0].power * signK;
      shadowLights[0].flick = signK;
      night.update(dt, ctx.bodies().filter(b => b.fighter), shadowLights, 1);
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
