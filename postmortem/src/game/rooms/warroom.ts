import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { Body } from '../breath';
import { B } from '../foliage';
import { glintFrames } from '../fx/glints';
import { MARKER_COLOURS, markerArt, type MarkerDirection } from '../marker';
import { FOOT_OFFSET, footSize, footTexture, glowTexture } from '../fx/pixel';
import { clamp, mixColor, valueNoise } from '../noise';
import { canvasTexture, Mirror, Raster, SUN, sunShadows, type SunRay } from '../pixelart';
import { THEMES } from '../themes';
import { Tile, World, type Entity } from '../world';
import { BLUE, BRONZE, DARK, GOLD, GROUND_SHADOW, STONE, TERRA } from './amphitheatre';
import { MURAL, P, PLAN, paintChamber, rackCell, STATUE_ROW, STATUE_STEP, TORCH_X, W, H, WALL_H, WOOD } from './chamber';
import { plinth } from './gallery';
import type { MinigameFrame, RoomContext, RoomScene } from './index';
import { beamTexture, bronzed, castShadow } from './museum';
import { banner, flameFrames, middle, pennantFrames, placeX, statue, torch } from './props';
import { letters } from './signpost';
import { CHAMPIONS, Drafter, type DraftResult } from '../table/draft';
import { blankMap, loadMap, mirror, paint, resized, SYMMETRIES, type CampType, type Piece, type StoredMap, type TableMap } from '../table/map';
import { campSprite, FLAG, MiniPainter, PIT, TEAM, WALL } from '../table/mini';
import { cellSize, SIZES } from '../table/sizes';
import { reasons, withoutPrism, type Reason } from '../table/why';
import PRESET_DATA from '../table/presets.json';
import draftWasm from '../table/draft.wasm?url';
import { packTextures } from '../sheet';
import { cut, SpritePool } from '../fx/pool';

/**
 * The war room: a hall with a great table in the middle holding a map, edited in miniature, and along the north
 * wall a plinth for each pick our bot's draft makes on it, its champion cast in bronze. Stepping up to the table
 * (E) eases the view out over the whole of it: the tray along its front holds the pieces, the rack to the west the
 * grand-finals maps rolled up, the stand to the east the map's symmetry, size and picks. Every edit re-drafts,
 * with the bot's own draft compiled to WebAssembly.
 */

/** World pixels an art pixel; a character pixel. */
const PX = B / P, CPX = B / 40;
/** The stand's plates' lettering, world pixels: Silkscreen draws on an 8-pixel grid, so 16 is 2 a pixel of it. */
const PLATE_FONT = 16;

/** `gold`: a finals map with its gem clusters turned to gold, so no longer the map the finals played. */
interface Preset extends StoredMap { theme: string; source: string; gold?: boolean }
const PRESETS = PRESET_DATA as Preset[];

/** The champions' sprites, by CHAMPIONS id. */
const SPRITES: Record<string, string> = {
  ryth: 'ryth', vesper_vale: 'xayah', vendetta: 'vendetta', cassi_and_issac: 'cassi', stellar: 'stella', prism: 'prism', marcella: 'marcella',
  willow: 'willow', ren: 'ren', varg: 'varg', tavi: 'tavi', heart_of_ruin: 'heart-of-ruin-sprite',
};

/** The tray's pieces, west to east, and what each is called. */
const PIECES: (Piece | 'clear')[] = ['wall', 'hole', 'bush', 'altar', 'wolf', 'elk', 'golem', 'gem_cluster', 'gold_cluster', 'monolith', 'spawn', 'erase', 'clear'];
const PIECE_NAMES: Record<string, string> = {
  wall: 'Wall', hole: 'Hole', bush: 'Bush', altar: 'Altar', wolf: 'Wolf', elk: 'Elk', golem: 'Golem', gem_cluster: 'Gem Cluster',
  gold_cluster: 'Gold Cluster', monolith: 'Monolith', spawn: 'Our Spawn', erase: 'Eraser', clear: 'Clear Map',
};

/** Where things are on screen, art pixels (the table's top is `PLAN.table.h` above its ground). */
const TOP = PLAN.table.h;
/** The bed's baize, where the map lies: below its far wall (2 rows), on the top as painted (its surface a row under `TOP`). */
const BED = { x0: PLAN.bed.x0, y0: PLAN.bed.y0 + 2 - (TOP - 1), size: PLAN.bed.x1 - PLAN.bed.x0 };
const TRAY = { x0: PLAN.tray.x0, y0: PLAN.tray.y0 - TOP, y1: PLAN.tray.y1 - TOP };
const PITCH = Math.floor(BED.size / PIECES.length);
const tokenX = (i: number) => TRAY.x0 + Math.floor((BED.size - PITCH * PIECES.length) / 2) + PITCH * i + (PITCH >> 1);
const TOKEN_FOOT = TRAY.y1 - 6;
/** The stand's top, on screen: plates in three rows (symmetry, size, picks). */
const STAND = { x0: PLAN.stand.x0, y0: PLAN.stand.y0 - PLAN.stand.h, w: PLAN.stand.x1 - PLAN.stand.x0, h: PLAN.stand.y1 - PLAN.stand.y0 - 2 };
/** The rack's front face, on screen: its bottom row. */
const RACK_FACE = PLAN.rack.y1 - 1;
/** The plinths' feet, on screen (the dais's top is 4 above the floor). */
const PLINTH_FOOT = STATUE_ROW - 4;
/** What the camera frames at the table, world pixels. */
const FRAME: MinigameFrame = {
  /** The sign over the statues down to the table's front edge (450 rows, all a 900-pixel screen shows at 2 a pixel). */
  show:{ x0: 0, y0: (MURAL.y0 - 4) * PX, x1: W * P * PX, y1: (MURAL.y0 + 446) * PX },
  /** The back wall's top down to the player at the rug's front edge. */
  fill: { x0: 0, y0: (PLAN.wall.y0 - WALL_H) * PX, x1: W * P * PX, y1: (PLAN.rug.y1 + 5) * PX },
};

export function warRoomWorld(): World {
  const w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, Tile.Wall);
  const floor = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.set(x, y, Tile.Ground); };
  floor(1, W - 1, 4, 23);
  floor(11, 14, 23, 24);
  w.exits.push({ x0: 11, y0: 23, width: 3, height: 1 });
  w.add({ sprite: 'map-table', x: 6, y: 6, w: 13, h: 14, label: 'Map Table', lines: TABLE_LINES });
  // After the table, so the dais's prompt wins where both are in reach.
  w.add({ sprite: 'dais', x: 6, y: 4, w: 13, h: 1, label: 'The Draft', lines: ['Drafting…'] });
  w.add({ sprite: 'map-rack', x: 1, y: 11, w: 4, h: 2 });
  w.add({ sprite: 'stand', x: 20, y: 11, w: 4, h: 2 });
  w.add({ sprite: 'stella', x: 21, y: 14, label: 'Stellar', lines: STELLAR_LINES });
  return w;
}

/**
 * Said the first time the player steps up to the table, before it opens (`scene.use` declines it once). Sources:
 * research/EXPERIMENTS.md, "Draft lab draft2 and counter-aware drafting (2026-10-30)" (counters: 48.4% of 10,240
 * against the same draft without them; re-ranking changed the team on ~11% of maps); the draft's model as `why.ts`.
 */
const TABLE_LINES = [
  'Our draft is a model, not a fixed list. We fitted it to about a million games with all kinds of teams, and it scores every team we could pick from 92 features of the map.',
  "It doesn't counter the other team's picks. We tried, and a counter-picking version won no more games than the same draft without it.",
  'Pick a map from the rack, or design your own, and see how our draft changes.',
];

const STELLAR_LINES = [
  'Build a map on the table and our bot will draft for it. The statues by the wall are its picks.',
  "It's the same draft model our bot used in its matches, running here in your browser.",
  'It reads things like how far apart the spawns are, where the gems and gold are, and how open the ground is.',
  'Prism makes it into nine teams out of ten. Take the gems off the map and see what happens.',
];

// ---------------------------------------------------------------- small art

/** A sprite of art pixels, its anchor in texels, at `scale` art pixels a tile. */
function art(t: Texture, ax: number, ay: number, scale = P): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / scale);
  return s;
}

const PARCHMENT = [0xf3e6c4, 0xe0cb9c, 0xc6ab78, 0x9c8155, 0x6b5638];

/** A rolled map seen end-on, 11 across: the outer turn lit from the west, the spiral of turns inside. */
export function scrollEnd(): Raster {
  const n = 11, r = new Raster(n, n), c = (n - 1) / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - c, y - c);
    if (d > c + 0.45) continue;
    const a = Math.atan2(y - c, x - c), turn = (d + (a / (2 * Math.PI)) * 2 + 2) % 2;
    let col = turn < 0.7 ? PARCHMENT[3] : PARCHMENT[1];
    if (d > c - 0.6) col = x + y < n - 1 ? PARCHMENT[2] : PARCHMENT[4];
    if (d < 1) col = PARCHMENT[4];
    r.set(x, y, col);
  }
  return r;
}

/**
 * A rolled map's gilt rim: its end's outline grown by a pixel, paler to the west and north where the light falls,
 * and none under it, where it rests on the shelf.
 */
export function scrollRim(): Raster {
  const end = scrollEnd(), r = new Raster(end.w + 2, end.h + 1), inside = (x: number, y: number) => end.get(x - 1, y - 1) >= 0;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    if (inside(x, y) || !(inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1))) continue;
    r.set(x, y, x + y < r.w - 1 ? GOLD[1] : GOLD[2]);
  }
  return r;
}

/** A tag hung from a cubby's lip, in a map's grass: which island it belongs to. */
export function tag(colour: number): Raster {
  const r = new Raster(3, 6);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 3; x++) {
    if (y === 5 && x === 1) continue;
    r.set(x, y, y === 0 ? GOLD[2] : x === 0 ? mixColor(colour, 0xffffff, 0.25) : x === 2 ? mixColor(colour, 0x000000, 0.35) : colour);
  }
  return r;
}

/** The tray's pieces that aren't game sprites, about a tile of the table across: lit from the west. */
export function pieceArt(piece: string): Raster {
  switch (piece) {
    case 'wall': {
      // A block of the visualiser's stone: its top, lit on the north and west, and a coursed south face.
      const r = new Raster(13, 13);
      for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
        if (y < 7) r.set(x, y, y === 0 || x === 0 ? WALL.lip : WALL.top);
        else r.set(x, y, y === 12 ? WALL.shade : y === 9 || (y === 11 && x % 6 === 3) ? WALL.joint : WALL.face);
      }
      return r;
    }
    case 'hole': {
      // A square of turf with a pit to the void in it, its far wall catching the light: soil over rock.
      const g = THEMES.meadow.palette, r = new Raster(13, 11);
      for (let y = 0; y < 11; y++) for (let x = 0; x < 13; x++) {
        const pit = x >= 2 && x <= 10 && y >= 2 && y <= 8;
        r.set(x, y, !pit ? (y === 0 || x === 0 ? g.highlight : y === 10 || x === 12 ? g.shade : g.grass) : y === 2 ? PIT.soil : y === 3 ? PIT.rock : y === 4 ? PIT.deep : PIT.void);
      }
      return r;
    }
    case 'bush': {
      const t = THEMES.meadow, r = new Raster(13, 12);
      for (let y = 8; y < 12; y++) for (let x = 1; x < 12; x++) if (y > 8 || (x > 1 && x < 11)) r.set(x, y, mixColor(t.bushBase, t.bushTintMin, 0.3 + 0.1 * (y - 8)));
      for (let b = 0; b < 6; b++) {
        const bx = 1 + 2 * b, tall = 6 + ((b * 5) % 4);
        for (let j = 0; j < tall; j++) r.set(bx, 11 - j, j === tall - 1 ? t.bushTintMax : mixColor(t.bushTintMin, t.bushTintMax, b < 3 ? 0.7 : 0.3));
      }
      return r;
    }
    case 'spawn': {
      // A flagstone ringed in our colour, a pennant on a pole planted in it.
      const r = new Raster(13, 15);
      for (let y = 8; y < 15; y++) for (let x = 0; x < 13; x++) {
        const edge = x === 0 || x === 12 || y === 8 || y === 14;
        r.set(x, y, edge ? TEAM[0] : y === 9 || x === 1 ? FLAG.light : x === 11 || y === 13 ? FLAG.dark : FLAG.stone);
      }
      for (let y = 0; y < 11; y++) r.set(6, y, y === 0 ? GOLD[1] : GOLD[3]);
      for (let y = 1; y < 6; y++) for (let x = 7; x < 12 - Math.abs(y - 3); x++) r.set(x, y, y === 1 ? BLUE[1] : x === 7 ? BLUE[2] : BLUE[3]);
      return r;
    }
    case 'erase': {
      // A drafting rubber in its paper sleeve.
      const r = new Raster(13, 9), cream = [0xf4ead6, 0xdccfb5, 0xb8a98d];
      for (let y = 0; y < 9; y++) for (let x = 0; x < 13; x++) {
        if ((y === 0 || y === 8) && (x === 0 || x === 12)) continue;
        const sleeve = x >= 5 && x <= 10, top = y < 4;
        r.set(x, y, sleeve ? (top ? (y === 0 ? BLUE[1] : BLUE[2]) : y === 8 ? BLUE[5] : BLUE[3]) : top ? (y === 0 || x === 0 ? cream[0] : cream[1]) : y === 8 ? cream[2] : cream[1]);
      }
      return r;
    }
    case 'clear': {
      // A clean sheet, its corner lifting.
      const r = new Raster(14, 10);
      for (let y = 0; y < 10; y++) for (let x = 0; x < 14; x++) {
        if (x + (9 - y) > 18) continue;
        const fold = x + (9 - y) === 18 || x + (9 - y) === 17;
        r.set(x, y, fold ? PARCHMENT[2] : y === 9 ? PARCHMENT[3] : y === 0 || x === 0 ? PARCHMENT[0] : PARCHMENT[1]);
      }
      for (let k = 0; k < 4; k++) r.set(13 - k, 5 + k, k === 0 ? PARCHMENT[0] : PARCHMENT[1]);
      return r;
    }
  }
  return new Raster(1, 1);
}

/** A stand plate's rows: its lit top, the face, its shaded bottom and the lip under it. */
export const PLATE_H = 10;

/** A brass plate for the stand's choices, `w` wide, lit when chosen; what it says is drawn over it (`plateLabel`). */
export function plate(w: number, lit: boolean): Raster {
  const h = PLATE_H, r = new Raster(w, h), ramp = lit ? [GOLD[0], GOLD[1], GOLD[2], GOLD[4]] : [BRONZE[1], BRONZE[2], BRONZE[3], BRONZE[5]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((x === 0 || x === w - 1) && (y === 0 || y === h - 1)) continue;
    r.set(x, y, y === h - 1 ? ramp[3] : y === 0 || x === 0 ? ramp[0] : x === w - 1 || y === h - 2 ? ramp[2] : ramp[1]);
  }
  return r;
}

/** A guide's word at the table: the marker's amber capitals, outlined in its brown so they read on wood or stone. */
export function guideLabel(text: string): Raster {
  const t = letters(text), r = new Raster(t.w + 2, t.bottom - t.top + 3), ink = new Set(t.px.map(([x, y]) => `${x + 1},${y - t.top + 1}`));
  const inked = (x: number, y: number) => ink.has(`${x},${y}`);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    if (inked(x, y)) r.set(x, y, MARKER_COLOURS.fill);
    else if ([-1, 0, 1].some(dy => [-1, 0, 1].some(dx => inked(x + dx, y + dy)))) r.set(x, y, MARKER_COLOURS.outline);
  }
  return r;
}

// ---------------------------------------------------------------- the scene

interface Slot {
  box: Container;
  plinth: Sprite;
  shadow: Sprite;
  plinthMask: Graphics;
  statue: Container | null;
  statueMask: Graphics;
  glow: Container | null;
  glowMask: Graphics;
  /** The champion standing, and the one to cast next (-1 none), after `wait` seconds. */
  champ: number;
  next: number;
  wait: number;
  /** How much of the statue stands, 0 to 1; how far the plinth has risen out of the dais: progress, run linearly
   * and drawn through `eased`, with the way each last ran. */
  cast: number;
  rise: number;
  castUp: boolean;
  riseUp: boolean;
  leaving: boolean;
  x: number;
  target: number;
  height: number;
  /** How far what the statue draws reaches from its feet, world pixels: to either side, above, below. */
  reach: { side: number; up: number; down: number };
  /** How far the statue has turned to face west, 0 to 1 (the dais's east half faces west). */
  turn: number;
}

/**
 * Pairs plinths (at `xs`, each `sunk` 0 to 1) with places on the dais (`to`), both sorted west to east, without
 * crossing: as many pairs as there can be, then the least travel, a sunk plinth counting as a step.
 */
function pairUp(xs: number[], sunk: number[], to: number[]): [number, number][] {
  const m = xs.length, r = to.length, SKIP = 1e6, cost = (i: number, j: number) => Math.abs(xs[i] - to[j]) + sunk[i] * STATUE_STEP;
  const dp = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: r + 1 }, (_, j) => (i + j) * SKIP));
  for (let i = 1; i <= m; i++) for (let j = 1; j <= r; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + SKIP, dp[i][j - 1] + SKIP, dp[i - 1][j - 1] + cost(i - 1, j - 1));
  const out: [number, number][] = [];
  for (let i = m, j = r; i > 0 && j > 0;) {
    if (dp[i][j] === dp[i - 1][j - 1] + cost(i - 1, j - 1)) { out.push([i - 1, j - 1]); i--; j--; }
    else if (dp[i][j] === dp[i - 1][j] + SKIP) i--;
    else j--;
  }
  return out;
}

export function buildWarRoom(ctx: RoomContext): RoomScene {
  const { atlases, ground, sorted, shadows, over } = ctx;
  const t0 = performance.now();
  const room = paintChamber();
  ground.addChild(art(canvasTexture(room.base), 0, 0));
  const layer = (north: number) => { const c = new Container(); c.zIndex = north * PX + 1; sorted.addChild(c); return c; };
  const lifted = room.occluders.map(o => {
    const c = layer(o.north), s = art(canvasTexture(o.canvas), 0, 0);
    s.position.set(o.x0 * PX, o.y0 * PX);
    c.addChild(s);
    return c;
  });
  const [tableLayer, rackLayer, standLayer] = lifted;
  const shadowTint = 0x0a0b10;
  const place = (parent: Container, r: Raster | Texture, x: number, y: number, ax = 0, ay = 0) => {
    const s = art(r instanceof Raster ? r.texture() : r, ax, ay);
    s.position.set(x * PX, y * PX);
    parent.addChild(s);
    return s;
  };

  // ------------------------------------------------ the walls: the sign, banners, torches
  {
    const wall = new Container();
    ground.addChild(wall);
    wall.addChild(art(sign().texture(), 0, 0)).position.set(MURAL.x0 * PX, MURAL.y0 * PX);
    const flag = banner(BLUE).texture();
    for (const x of [MURAL.x0 - 22, W * P - 1 - (MURAL.x0 - 22)]) wall.addChild(art(flag, 4, 0)).position.set(x * PX, (MURAL.y0 - 2) * PX);
  }
  const flames: { s: Sprite; frames: Texture[]; phase: number }[] = [], glows: { s: Sprite; base: number; phase: number }[] = [];
  const pool = (x: number, y: number, rx: number, ry: number, color: number, alpha: number, parent: Container = ground) => {
    const s = new Sprite(glowTexture(Math.round(rx), Math.round(ry), 4));
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.tint = color;
    s.blendMode = 'add';
    s.alpha = alpha;
    s.position.set((x + 0.5) * PX, (y + 0.5) * PX);
    parent.addChild(s);
    glows.push({ s, base: alpha, phase: glows.length * 1.9 });
    return s;
  };
  {
    const fire = packTextures(flameFrames(8, 5, 7, 10).map(r => r.texture())), t = torch(9, true).texture();
    [TORCH_X, W * P - 1 - TORCH_X].forEach((x, i) => {
      const s = art(t, 3, 0);
      s.position.set(placeX(x, 6) * PX, 48 * PX);
      ground.addChild(s);
      const f = art(fire[0], 3, 9);
      f.position.set(placeX(x, 7) * PX, 49 * PX);
      f.blendMode = 'add';
      over.addChild(f);
      flames.push({ s: f, frames: fire, phase: i * 3 });
      // On the wall round the flame, and on the dais and the floor below.
      pool(x, 46, 26, 22, 0xffb46a, 0.2);
      pool(x, 118, 44, 16, 0xffa860, 0.12);
    });
  }
  // Candles on the table's far corners, their light on the map.
  {
    const fire = packTextures(flameFrames(6, 9, 5, 7).map(r => r.texture())), stick = new Raster(5, 12);
    for (let y = 0; y < 12; y++) for (let x = 0; x < 5; x++) {
      if (y < 8 && (x === 0 || x === 4)) continue;
      r5(stick, x, y);
    }
    for (const x of [PLAN.table.x0 + 6, PLAN.table.x1 - 7]) {
      place(tableLayer, stick, placeX(x, 5) - 2, PLAN.table.y0 - TOP - 7);
      const f = art(fire[0], 2, 7);
      f.position.set(placeX(x, 5) * PX, (PLAN.table.y0 - TOP - 7) * PX);
      f.blendMode = 'add';
      over.addChild(f);
      flames.push({ s: f, frames: fire, phase: x });
      pool(x, PLAN.table.y0 - TOP - 6, 12, 10, 0xffd08a, 0.18, over);
      pool(x, PLAN.table.y0 - TOP + 4, 44, 30, 0xffc27a, 0.1, over);
    }
  }
  // A high window's light falling across the table from the west, dust turning in it.
  const SHAFT_TOP = 0, SHAFTS = [{ x: 214, y: 292, w: 18 }, { x: 246, y: 330, w: 8 }];
  const shafts = SHAFTS.map(b => {
    const len = b.y - SHAFT_TOP, s = new Sprite(beamTexture(b.w, len));
    s.scale.set(PX);
    s.tint = 0xffe9c0;
    s.blendMode = 'add';
    s.position.set(Math.round(b.x - b.w / 2 - len / 2) * PX, SHAFT_TOP * PX);
    over.addChild(s);
    const p = new Sprite(glowTexture(Math.round(b.w * 1.2), Math.round(b.w * 0.7), 3, 1.2));
    p.anchor.set(0.5);
    p.scale.set(PX);
    p.tint = 0xfff0cc;
    p.blendMode = 'add';
    p.position.set((b.x + 0.5) * PX, (b.y + 0.5) * PX);
    over.addChild(p);
    return { s, p };
  });
  const motes = SHAFTS.flatMap((_, beam) => Array.from({ length: beam ? 4 : 8 }, () => {
    const s = new Sprite(Texture.WHITE);
    s.setSize(PX, PX);
    s.tint = 0xfff6dc;
    s.blendMode = 'add';
    over.addChild(s);
    return { s, beam, u: Math.random(), v: Math.random(), phase: Math.random() * 6.3, speed: 0.008 + Math.random() * 0.01 };
  }));
  /** Glints on what shines: brass and the tray's gems and gold, a star now and then. */
  const glinters: { at: () => [number, number] | null; frames: Texture[]; next: number }[] = [];
  /** A candlestick: a wax stub over a brass cup and foot. */
  function r5(r: Raster, x: number, y: number) {
    if (y < 7) r.set(x, y, x === 1 ? 0xfbf3e0 : x === 3 ? 0xd9cdb4 : 0xeee3ca);
    else if (y === 7 || y === 8) r.set(x, y, x === 0 ? GOLD[1] : x === 4 ? GOLD[4] : GOLD[2]);
    else if (y < 11) { if (x === 2) r.set(x, y, GOLD[3]); }
    else r.set(x, y, x < 2 ? GOLD[2] : GOLD[4]);
  }

  // ------------------------------------------------ the map on the table
  const painter = new MiniPainter(atlases);
  /** The preset last laid out, and the one lying on the table as it was laid (-1 once edited). */
  let presetIndex = 0, laid = 0;
  let map: TableMap = loadMap(PRESETS[0]);
  let theme = PRESETS[0].theme;
  const mini = new Sprite();
  mini.scale.set(PX);
  tableLayer.addChild(mini);
  const unrollMask = new Graphics();
  tableLayer.addChild(unrollMask);
  const roller = new Sprite();
  roller.scale.set(PX);
  roller.visible = false;
  tableLayer.addChild(roller);
  /** Where the map lies, art pixels: its top-left corner, a tile's side and how far its sprites rise over its top. */
  let layout = { ox: 0, oy: 0, c: 1, top: 0 };
  let dirty = true, unroll = 1;
  const repaint = () => {
    const c = cellSize(map.width, map.height), m = painter.paint(map, THEMES[theme] ?? THEMES.meadow, c);
    mini.texture?.destroy(true);
    mini.texture = canvasTexture(m.canvas);
    const ox = BED.x0 + Math.floor((BED.size - map.width * c) / 2), oy = BED.y0 + Math.floor((BED.size - map.height * c) / 2);
    layout = { ox, oy, c, top: m.top };
    mini.position.set(ox * PX, (oy - m.top) * PX);
    dirty = false;
  };
  /** The paper's roll as it opens down the table: a cylinder across the map, lit along its top. */
  const rollerTexture = (w: number) => {
    const r = new Raster(w + 4, 5);
    for (let y = 0; y < 5; y++) for (let x = 0; x < w + 4; x++) r.set(x, y, [PARCHMENT[0], PARCHMENT[1], PARCHMENT[1], PARCHMENT[2], PARCHMENT[3]][y]);
    for (let y = 0; y < 5; y++) { r.set(0, y, PARCHMENT[3]); r.set(w + 3, y, PARCHMENT[4]); }
    return r.texture();
  };
  const startUnroll = () => {
    unroll = 0;
    roller.texture.destroy(true);
    roller.texture = rollerTexture(map.width * cellSize(map.width, map.height));
    roller.visible = true;
  };

  // Hover marks: the tile under the pointer and its mirror.
  const box = (alpha: number) => {
    const g = new Container(), sides = Array.from({ length: 4 }, () => { const s = new Sprite(Texture.WHITE); g.addChild(s); return s; });
    g.alpha = alpha;
    g.visible = false;
    tableLayer.addChild(g);
    return {
      g, set(x0: number, y0: number, w: number, h: number, tint: number) {
        const [a, b, c, d] = sides;
        a.position.set(x0 * PX, y0 * PX); a.setSize(w * PX, PX);
        b.position.set(x0 * PX, (y0 + h - 1) * PX); b.setSize(w * PX, PX);
        c.position.set(x0 * PX, y0 * PX); c.setSize(PX, h * PX);
        d.position.set((x0 + w - 1) * PX, y0 * PX); d.setSize(PX, h * PX);
        for (const s of sides) s.tint = tint;
        g.visible = true;
      },
    };
  };
  const cursor = box(0.9), echo = box(0.45);

  // ------------------------------------------------ the tray's pieces
  let selected = 0, hoverToken = -1;
  const tokens = PIECES.map((piece, i) => {
    let r: Raster, ax: number, ay: number;
    if (['wolf', 'elk', 'golem', 'gem_cluster', 'gold_cluster', 'monolith', 'altar'].includes(piece)) {
      const cut = painter.sprite(piece === 'altar' ? 'altar' : campSprite(piece as CampType), 15);
      r = new Raster(cut.w, cut.h);
      for (let j = 0; j < cut.h; j++) for (let k = 0; k < cut.w; k++) if (cut.px[j * cut.w + k] >= 0) r.set(k, j, cut.px[j * cut.w + k]);
      ax = cut.ax; ay = cut.ay;
    } else { r = pieceArt(piece); ax = middle(r.w); ay = r.h - 1; }
    const s = art(r.texture(), ax, ay), x = tokenX(i);
    s.position.set(placeX(x, r.w) * PX, TOKEN_FOOT * PX);
    tableLayer.addChild(s);
    if (piece === 'gem_cluster' || piece === 'gold_cluster') {
      // Where light catches it: its palest pixels, in its upper two thirds.
      const lum = (c: number) => (c < 0 ? -1 : ((c >> 16) & 255) * 3 + ((c >> 8) & 255) * 6 + (c & 255));
      let best = 0;
      for (let y = 0; y < (r.h * 2) / 3; y++) for (let k = 0; k < r.w; k++) best = Math.max(best, lum(r.get(k, y)));
      const pts: [number, number][] = [];
      for (let y = 0; y < (r.h * 2) / 3; y++) for (let k = 0; k < r.w; k++) if (lum(r.get(k, y)) >= best * 0.9) pts.push([k - ax, y - ay]);
      if (pts.length) glinters.push({
        frames: glintFrames(piece === 'gem_cluster' ? 0xffc4f0 : 0xfff0b0), next: 1 + Math.random() * 3,
        at: () => { const [dx, dy] = pts[Math.floor(Math.random() * pts.length)]; return [s.position.x / PX + dx, s.position.y / PX + dy]; },
      });
    }
    return { s, x };
  });
  // A gilt mark on the tray under the piece in hand.
  const mark = new Raster(11, 3);
  for (let x = 0; x < 11; x++) { mark.set(x, 1, x === 0 || x === 10 ? GOLD[3] : GOLD[1]); if (x > 2 && x < 8) mark.set(x, 2, GOLD[3]); }
  const marker = art(mark.texture(), 5, 1);
  tableLayer.addChildAt(marker, tableLayer.children.indexOf(tokens[0].s));
  const placeTokens = () => {
    tokens.forEach((t, i) => { t.s.position.y = (TOKEN_FOOT - (i === selected ? 2 : i === hoverToken ? 1 : 0)) * PX; });
    marker.position.set(placeX(tokens[selected].x, 11) * PX, (TOKEN_FOOT + 3) * PX);
  };
  placeTokens();

  // ------------------------------------------------ the rack's rolled maps
  const scrollTex = scrollEnd().texture();
  const cubby = (i: number) => {
    const row = Math.floor(i / 3), col = i % 3, fromBottom = 2 - row;
    const x0 = PLAN.rack.x0 + 3 + col * 24 + 1, bottom = RACK_FACE - (4 + fromBottom * 16 + 1);
    return { x0, x1: x0 + 22, y0: bottom - 13, y1: bottom };
  };
  // The scroll whose map lies on the table as it was laid: a warm glow in its cubby, its end rimmed in gilt.
  const rimGlow = new Sprite(glowTexture(14, 9, 3, 1));
  rimGlow.anchor.set(0.5);
  rimGlow.scale.set(PX);
  rimGlow.tint = 0xffb45e;
  rimGlow.blendMode = 'add';
  rackLayer.addChild(rimGlow);
  PRESETS.slice(0, 9).forEach((p, i) => {
    const b = cubby(i);
    place(rackLayer, scrollTex, b.x0 + 5, b.y1 - 11);
    place(rackLayer, tag(THEMES[p.theme]?.palette.grass ?? 0x5e6f25), b.x0 + 9, b.y1 + 1);
  });
  const rim = place(rackLayer, scrollRim().texture(), 0, 0);
  const showLaid = () => {
    rim.visible = rimGlow.visible = laid >= 0;
    if (laid < 0) return;
    const b = cubby(laid);
    rim.position.set((b.x0 + 4) * PX, (b.y1 - 12) * PX);
    rimGlow.position.set((b.x0 + 10.5) * PX, (b.y1 - 5.5) * PX);
  };
  showLaid();
  const rackAt = (ax: number, ay: number) => {
    const cell = rackCell(Math.floor(ax) - PLAN.rack.x0, RACK_FACE - Math.floor(ay));
    return cell && cell.row * 3 + cell.col < PRESETS.length ? cell.row * 3 + cell.col : -1;
  };

  // ------------------------------------------------ the stand's plates
  const plates = new Container();
  standLayer.addChild(plates);
  // Each row's plates and the gaps between them.
  const ROWS = [
    { y: STAND.y0 + 3, n: 3, w: 21, gap: 4 },
    { y: STAND.y0 + 17, n: SIZES.length, w: 14, gap: 1 },
    { y: STAND.y0 + 31, n: 3, w: 21, gap: 4 },
  ];
  const plateRect = (row: number, i: number) => {
    const r = ROWS[row], span = r.n * r.w + (r.n - 1) * r.gap;
    const x0 = STAND.x0 + Math.floor((STAND.w - span) / 2) + i * (r.w + r.gap);
    return { x0, y0: r.y, x1: x0 + r.w, y1: r.y + PLATE_H };
  };
  /** What a plate says: the symmetry's first three letters, the map's side, the picks. */
  const plateText = (row: number, i: number) => (row === 0 ? SYMMETRIES[i].slice(0, 3).toUpperCase() : row === 1 ? String(SIZES[i][0]) : String(3 + i));
  /**
   * What a plate says, in the UI's pixel font (Silkscreen) rather than on the art grid, engraved dark on a lit plate
   * and in shadow on the others; none until the font has loaded, as a canvas draws a font only once it has.
   */
  let fontReady = false;
  document.fonts.load(`${PLATE_FONT}px Silkscreen`).then(() => { fontReady = true; paintPlates(); }, () => {});
  const plateLabel = (text: string, lit: boolean, rect: { x0: number; y0: number; x1: number }) => {
    // Letters and digits a pixel of the font closer than it sets them, so a word or a two-digit size reads as one.
    const t = new Text({
      text, resolution: 2, textureStyle: { scaleMode: 'nearest' },
      style: { fontFamily: 'Silkscreen', fontSize: PLATE_FONT, fill: lit ? DARK[1] : BRONZE[4], letterSpacing: -PLATE_FONT / 8 },
    });
    // On whole world pixels, so the font's pixels fall on the screen's where the table is framed; an art pixel up
    // from the middle of its box, which leaves room under the capitals for descenders Silkscreen hasn't.
    t.position.set(Math.round(((rect.x0 + rect.x1) / 2) * PX - t.width / 2), Math.round((rect.y0 + (PLATE_H - 1) / 2 - 1) * PX - t.height / 2));
    return t;
  };
  const paintPlates = () => {
    plates.removeChildren().forEach(c => c.destroy(c instanceof Text ? undefined : { texture: true }));
    ROWS.forEach((row, ri) => {
      for (let i = 0; i < row.n; i++) {
        const rect = plateRect(ri, i);
        const lit = ri === 0 ? map.symmetry === SYMMETRIES[i] : ri === 1 ? map.width === SIZES[i][0] && map.height === SIZES[i][1] : map.picks === 3 + i;
        place(plates, plate(row.w, lit), rect.x0, rect.y0);
        if (fontReady) plates.addChild(plateLabel(plateText(ri, i), lit, rect));
      }
    });
  };
  // Now and then a glint along a lit plate's top edge.
  glinters.push({
    frames: glintFrames(0xfff0b0), next: 2 + Math.random() * 3,
    at: () => {
      const lit = ROWS.flatMap((row, ri) => Array.from({ length: row.n }, (_, i) => [ri, i])).filter(([ri, i]) =>
        ri === 0 ? map.symmetry === SYMMETRIES[i] : ri === 1 ? map.width === SIZES[i][0] && map.height === SIZES[i][1] : map.picks === 3 + i);
      if (!lit.length) return null;
      const [ri, i] = lit[Math.floor(Math.random() * lit.length)], r = plateRect(ri, i);
      return [r.x0 + 2 + Math.floor(Math.random() * (r.x1 - r.x0 - 4)), r.y0];
    },
  });
  const plateAt = (ax: number, ay: number): [number, number] | null => {
    for (let ri = 0; ri < ROWS.length; ri++) for (let i = 0; i < ROWS[ri].n; i++) {
      const r = plateRect(ri, i);
      if (ax >= r.x0 && ax < r.x1 && ay >= r.y0 && ay < r.y1) return [ri, i];
    }
    return null;
  };

  // ------------------------------------------------ the statues
  /** Each statue's art, and the box of the pixels it draws (`x0`, `y0` to `x1`, `y1`, ends exclusive). */
  const statueArt = new Map<string, { tex: Texture; ax: number; ay: number; h: number; x0: number; y0: number; x1: number; y1: number }>();
  const cast = (name: string, scale = 1) => {
    const key = `${name}:${scale}`;
    let a = statueArt.get(key);
    if (!a) {
      const cut = statue(atlases.sprite('characters', name, 0), scale), r = bronzed(cut.raster);
      a = { tex: r.texture(), ax: cut.ax, ay: cut.ay, h: cut.raster.h, x0: r.w, y0: r.h, x1: 0, y1: 0 };
      for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
        if (!r.alpha[y * r.w + x]) continue;
        a.x0 = Math.min(a.x0, x); a.x1 = Math.max(a.x1, x + 1); a.y0 = Math.min(a.y0, y); a.y1 = Math.max(a.y1, y + 1);
      }
      statueArt.set(key, a);
    }
    return a;
  };
  const pl = plinth(19, 7, 9), plinthTex = pl.raster.texture(), plinthShadow = castShadow(19, 7, 4);
  const PLINTH_H = pl.raster.h;
  const slots: Slot[] = [];
  const slotX = (i: number, n: number) => W * P / 2 + (i - (n - 1) / 2) * STATUE_STEP;
  const makeSlot = (x: number): Slot => {
    const b = new Container();
    b.zIndex = STATUE_ROW * PX;
    sorted.addChild(b);
    const p = art(plinthTex, middle(19), PLINTH_H - 1), pm = new Graphics(), sm = new Graphics(), gm = new Graphics();
    // Held by whole texels, not a fractional anchor, so its edges fall exactly on the mask's and letting the mask go
    // once it has risen changes no pixel.
    p.anchor.set(0);
    p.pivot.set(middle(19), PLINTH_H - 1);
    b.addChild(p, pm, sm, gm);
    p.mask = pm;
    const sh = new Sprite(plinthShadow);
    sh.scale.set(PX);
    sh.tint = shadowTint;
    sh.alpha = 0;
    shadows.addChild(sh);
    return { box: b, plinth: p, shadow: sh, plinthMask: pm, statue: null, statueMask: sm, glow: null, glowMask: gm, champ: -1, next: -1, wait: 0, cast: 0, rise: 0, castUp: true, riseUp: true, leaving: false, x, target: x, height: 0, reach: { side: 0, up: 0, down: 0 }, turn: 0 };
  };
  /**
   * A champion's statue facing east: Cassi with Issac at her side, a step behind. With how far what it draws reaches
   * from its feet (world pixels): to either side however it turns, above, below.
   */
  const statueOf = (champ: number, tint?: number) => {
    const c = new Container(), name = CHAMPIONS[champ], parts = name === 'cassi_and_issac' ? [{ s: 'issac', dx: 7, k: 0.85 }, { s: 'cassi', dx: -3, k: 1 }] : [{ s: SPRITES[name], dx: 0, k: 1 }];
    let h = 0;
    const reach = { side: 0, up: 0, down: 0 };
    for (const p of parts) {
      const a = cast(p.s, p.k), s = new Sprite(a.tex);
      // By whole texels, as the plinth, so a settled statue's edges fall exactly where its mask's would.
      s.pivot.set(a.ax, a.ay);
      s.scale.set(CPX);
      s.position.x = Math.round(p.dx * PX / CPX) * CPX;
      if (tint !== undefined) { s.tint = tint; s.blendMode = 'add'; }
      c.addChild(s);
      h = Math.max(h, a.ay * CPX);
      reach.side = Math.max(reach.side, Math.abs(s.position.x + (a.x0 - a.ax) * CPX), Math.abs(s.position.x + (a.x1 - a.ax) * CPX));
      reach.up = Math.max(reach.up, (a.ay - a.y0) * CPX);
      reach.down = Math.max(reach.down, (a.y1 - a.ay) * CPX);
    }
    return { c, h, reach };
  };
  const dust: { s: Sprite; vx: number; vy: number; life: number; age: number; g: number; up: boolean }[] = [];
  // The dust in a layer of its own at its depth, its grains reused as they settle: a grain each added to the sorted
  // layer and destroyed rebuilt the room's draw order. Seen through only while it holds some, as a unit walking past
  // may keep its place past what draws nothing.
  const dustLayer = new Container();
  dustLayer.zIndex = STATUE_ROW * PX + 0.5;
  dustLayer.alpha = 0;
  sorted.addChild(dustLayer);
  const dustPool = new SpritePool(dustLayer), glowPool = new SpritePool(dustLayer, 'add');
  const puff = (x: number, y: number, n: number, colours: number[], up = false) => {
    for (let k = 0; k < n; k++) {
      const s = (up ? glowPool : dustPool).take(Texture.WHITE);
      s.setSize(PX, PX);
      s.tint = colours[k % colours.length];
      s.position.set(Math.round(x + (Math.random() - 0.5) * 18) * PX, Math.round(y - Math.random() * 3) * PX);
      dustLayer.alpha = 1;
      dust.push({ s, vx: (Math.random() - 0.5) * 14, vy: up ? -6 - Math.random() * 10 : -4 - Math.random() * 8, life: 0.5 + Math.random() * 0.5, age: 0, g: up ? -2 : 26, up });
    }
  };

  let draft: DraftResult | null = null, why: Reason[] = [];
  const dais = ctx.world.entities.find(e => e.sprite === 'dais')!;
  /**
   * The new team in the dais's order, not pick order (the bot's picks don't depend on their order): each place keeps
   * its champion if it stays (the one it's waiting to cast, else the statue still standing), a newcomer takes the place
   * of one leaving, so its plinth is recast where it stands, and newcomers left over join at the east end.
   */
  const lineup = (team: number[]) => {
    const want = new Set(team), order: number[] = [];
    for (const s of [...slots].sort((a, b) => a.target - b.target)) {
      const c = [s.leaving ? -1 : s.next, s.champ].find(c => want.has(c) && !order.includes(c));
      if (c !== undefined) order.push(c);
      else if (!s.leaving) order.push(-1);
    }
    const fresh = team.filter(c => !order.includes(c));
    return [...order.map(c => (c >= 0 ? c : (fresh.shift() ?? -1))).filter(c => c >= 0), ...fresh];
  };
  /**
   * A new team on the dais, west to east. A champion in it keeps its statue, sliding with its plinth to its new
   * place; a statue leaving crumbles on its plinth, which then takes a newcomer between the same neighbours or sinks
   * into the dais; newcomers without one get a plinth risen for them.
   */
  const setTeam = (team: number[]) => {
    const n = team.length, at = new Map<Slot, number>(), placed = new Set<number>();
    // Kept: a statue standing (or crumbling) first, then a plinth already waiting to cast that champion.
    for (const pass of [0, 1]) team.forEach((c, k) => {
      if (placed.has(k)) return;
      let best: Slot | null = null;
      for (const s of slots) if (!at.has(s) && (pass ? s.next === c : s.champ === c) && (!best || s.cast > best.cast)) best = s;
      if (best) { at.set(best, k); placed.add(k); }
    });
    // The rest pair up between the same kept neighbours, so no plinth slides through another.
    const kept = [...at.values()].sort((a, b) => a - b), keptX = [...at.keys()].map(s => s.x).sort((a, b) => a - b);
    const gapOf = (sorted: number[], v: number) => sorted.filter(u => u < v).length;
    const free = slots.filter(s => !at.has(s)).sort((a, b) => a.x - b.x), arrivals = team.map((_, k) => k).filter(k => !placed.has(k));
    for (let g = 0; g <= kept.length; g++) {
      const ds = free.filter(s => gapOf(keptX, s.x) === g), as = arrivals.filter(k => gapOf(kept, k) === g);
      for (const [i, j] of pairUp(ds.map(s => s.x), ds.map(s => 1 - s.rise), as.map(k => slotX(k, n)))) at.set(ds[i], as[j]);
    }
    const taken = new Set(at.values());
    for (const k of arrivals) if (!taken.has(k)) { const s = makeSlot(slotX(k, n)); slots.push(s); at.set(s, k); }
    for (const [s, k] of at) {
      s.leaving = false;
      s.target = slotX(k, n);
      if (s.next !== team[k]) { s.next = team[k]; s.wait = 0.25 + 0.22 * k; }
    }
    // The rest leave one after another, west to east, pushed aside where a plinth staying would come too close.
    let j = 0;
    for (const s of free) {
      if (at.has(s)) continue;
      if (!s.leaving) { s.leaving = true; s.next = -1; s.wait = 0.22 * j++; }
      let lo = -Infinity, hi = Infinity;
      for (const [o] of at) if (o.x < s.x) lo = Math.max(lo, o.target); else hi = Math.min(hi, o.target);
      const half = STATUE_STEP / 2;
      s.target = lo + half > hi - half ? (lo + hi) / 2 : clamp(s.x, lo + half, hi - half);
    }
  };
  /** No draft to show: the statues go rather than stand for another map, and the dais says why. */
  const unavailable = (line: string) => {
    draft = null;
    why = [];
    setTeam([]);
    dais.lines = [line];
    ctx.refresh();
  };
  const runDraft = () => {
    if (!drafter) return;
    try { draft = drafter.run(map); } catch (e) { console.error('draft failed', e); draft = null; }
    if (!draft) { unavailable("The draft couldn't run on this map."); return; }
    why = reasons(draft);
    setTeam(lineup(draft.team));
    const lines = why.map(r => `${r.pick + 1}. ${r.line}`), no = withoutPrism(draft);
    dais.lines = [...lines, ...(no ? [no] : [])];
    ctx.refresh();
  };
  let drafter: Drafter | null = null, draftAt = -1;
  Drafter.load(fetch(draftWasm).then(r => r.arrayBuffer())).then(d => { drafter = d; runDraft(); }, e => {
    console.error('draft failed to load', e);
    unavailable("The draft couldn't load.");
  });

  // ------------------------------------------------ Stellar, by the stand
  const keeper = (() => {
    const frame = atlases.sprite('characters', 'stella', 0), body = new Body('stella', frame), x = 21.5 * B, y = 14.72 * B;
    body.scale.set(-CPX, CPX);
    body.position.set(x, y);
    body.zIndex = y;
    sorted.addChild(body);
    const ft = footSize(frame.width), foot = new Sprite(footTexture(ft.rx, ft.ry, 1));
    foot.anchor.set(0.5);
    foot.scale.set(PX);
    foot.tint = shadowTint;
    foot.alpha = 0.3;
    foot.position.set((Math.floor((x + B * FOOT_OFFSET.x) / PX) + 0.5) * PX, (Math.floor((y + B * FOOT_OFFSET.y) / PX) + 0.5) * PX);
    shadows.addChild(foot);
    return body;
  })();
  // Daylight through the door on the runner.
  pool(312, 588, 40, 14, 0xffe2a8, 0.16);

  // ------------------------------------------------ editing
  let engaged = false, stroke: { piece: Piece; last: [number, number] | null } | null = null;
  const tileAt = (ax: number, ay: number): [number, number] | null => {
    const { ox, oy, c } = layout, tx = Math.floor((ax - ox) / c), row = Math.floor((ay - oy) / c);
    if (tx < 0 || row < 0 || tx >= map.width || row >= map.height) return null;
    return [tx, map.height - 1 - row];
  };
  const changed = () => { dirty = true; draftAt = ctx.time() + 0.12; if (laid >= 0) { laid = -1; showLaid(); } };
  const paintLine = (piece: Piece, from: [number, number] | null, to: [number, number]) => {
    let any = false;
    if (piece === 'spawn' || !from) any = paint(map, to[0], to[1], piece);
    else {
      const n = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
      for (let k = 1; k <= n; k++) any = paint(map, Math.round(from[0] + ((to[0] - from[0]) * k) / n), Math.round(from[1] + ((to[1] - from[1]) * k) / n), piece) || any;
    }
    if (any) changed();
  };
  const load = (i: number) => {
    presetIndex = laid = i;
    map = loadMap(PRESETS[i]);
    theme = PRESETS[i].theme;
    showLaid();
    paintPlates();
    repaint();
    startUnroll();
    draftAt = ctx.time() + 0.3;
  };
  const statueAt = (ax: number, ay: number) =>
    slots.find(s => !s.leaving && Math.abs(ax - s.x) <= 11 && ay >= PLINTH_FOOT - PLINTH_H - s.height / PX && ay <= PLINTH_FOOT) ?? null;
  const hover = (ax: number, ay: number) => {
    const t = tileAt(ax, ay);
    cursor.g.visible = echo.g.visible = false;
    let next = -1, text: string | null = null;
    if (t) {
      const { ox, oy, c } = layout, piece = PIECES[selected];
      const tint = piece === 'erase' ? 0xff9a8a : piece === 'spawn' ? TEAM[0] : 0xfff2c8;
      cursor.set(ox + t[0] * c, oy + (map.height - 1 - t[1]) * c, c, c, tint);
      const [mx, my] = mirror(map, t[0], t[1]);
      if (mx !== t[0] || my !== t[1]) echo.set(ox + mx * c, oy + (map.height - 1 - my) * c, c, c, piece === 'spawn' ? TEAM[1] : tint);
    } else if (ay >= TRAY.y0 - 16 && ay < TRAY.y1 + 2 && ax >= TRAY.x0 && ax < TRAY.x0 + BED.size) {
      next = Math.floor((ax - tokenX(0) + PITCH / 2) / PITCH);
      if (next < 0 || next >= PIECES.length) next = -1;
      else text = PIECE_NAMES[PIECES[next]];
    } else if (rackAt(ax, ay) >= 0) {
      const i = rackAt(ax, ay), p = PRESETS[i];
      const finals = PRESETS.find(q => q.source === p.source && !q.gold)?.name ?? p.source;
      text = i === presetIndex && laid < 0 ? `Reset ${p.name}` : p.gold ? `${p.name} (${finals}, Gems Turned to Gold)` : `${p.name} (Finals Map)`;
    } else if (plateAt(ax, ay)) {
      const [ri, i] = plateAt(ax, ay)!;
      text = ri === 0 ? `${SYMMETRIES[i][0].toUpperCase()}${SYMMETRIES[i].slice(1)} symmetry` : ri === 1 ? `${SIZES[i][0]}x${SIZES[i][1]} map` : `${3 + i} picks`;
    } else {
      // Why the statue standing there was picked, or, while it is recast, the one to come: unnumbered, as the dais
      // isn't in pick order.
      const s = statueAt(ax, ay), r = s && (why.find(r => r.champion === s.champ) ?? why.find(r => r.champion === s.next));
      if (r) text = r.line;
      else if (s && draft?.fallback) text = "The spawns aren't connected, so the draft uses its fixed backup team.";
    }
    if (next !== hoverToken) { hoverToken = next; placeTokens(); }
    ctx.hint(text);
  };
  const press = (ax: number, ay: number, button: number) => {
    // Left lays a piece, right erases; any other button does nothing.
    if (button !== 0 && button !== 2) return;
    const t = tileAt(ax, ay);
    if (t) {
      used(trayGuide);
      const piece: Piece = button === 2 ? 'erase' : (PIECES[selected] === 'clear' ? 'erase' : PIECES[selected]) as Piece;
      stroke = { piece, last: null };
      paintLine(piece, null, t);
      stroke.last = t;
      return;
    }
    if (button !== 0) return;
    if (hoverToken >= 0) {
      used(trayGuide);
      if (PIECES[hoverToken] === 'clear') {
        map = blankMap(map.width, map.height, map.symmetry, map.picks);
        theme = 'meadow';
        presetIndex = laid = -1;
        showLaid();
        repaint();
        startUnroll();
        draftAt = ctx.time() + 0.3;
      } else selected = hoverToken;
      placeTokens();
      return;
    }
    const r = rackAt(ax, ay);
    if (r >= 0) { used(rackGuide); load(r); return; }
    const p = plateAt(ax, ay);
    if (p) {
      used(standGuide);
      const [ri, i] = p;
      // A plate already lit changes nothing.
      if (ri === 0 && map.symmetry !== SYMMETRIES[i]) map = resized(map, map.width, map.height, SYMMETRIES[i]);
      else if (ri === 1 && (map.width !== SIZES[i][0] || map.height !== SIZES[i][1])) { map = resized(map, SIZES[i][0], SIZES[i][1], map.symmetry); theme = 'meadow'; startUnroll(); }
      else if (ri === 2 && map.picks !== 3 + i) map.picks = 3 + i;
      else return;
      paintPlates();
      changed();
    }
  };

  paintPlates();
  repaint();

  // ------------------------------------------------ the update
  /** A height's progress `t` as drawn: eased out whichever way it runs (fast off the mark, settling). */
  const eased = (t: number, up: boolean) => (up ? 1 - (1 - t) ** 3 : t ** 3);
  /** Steps progress toward `up`, re-mapping it on a reversal so the drawn height holds rather than jumps. */
  const stepEased = (t: number, was: boolean, up: boolean, d: number): number => {
    if (was !== up) t = up ? 1 - Math.cbrt(1 - t ** 3) : Math.cbrt(1 - (1 - t) ** 3);
    return clamp(t + (up ? d : -d), 0, 1);
  };
  /** Statues face the dais's middle: 1 where one on the east half turns to face west. */
  const facing = (s: Slot) => (s.target > W * P / 2 ? 1 : 0);
  /** Each mask's rect as last drawn: drawn again only when it moves. */
  const drawn = new WeakMap<Graphics, string>();
  const maskRect = (g: Graphics, x: number, y: number, w: number, h: number) => {
    const at = `${x} ${y} ${w} ${h}`;
    if (drawn.get(g) === at) return;
    drawn.set(g, at);
    g.clear().rect(x, y, w, h).fill(0xffffff);
  };
  /** A mask kept on only while it cuts something, hidden while off (one let go of draws as itself). */
  const cutBy = (c: Container, g: Graphics, on: boolean) => {
    if (on) { g.visible = true; c.mask = g; } else if (c.mask === g) { c.mask = null; g.visible = false; }
  };
  const animateSlot = (s: Slot, dt: number) => {
    s.x += (s.target - s.x) * (1 - Math.exp(-dt * 5));
    if (Math.abs(s.target - s.x) < 0.05) s.x = s.target;
    const riseTo = s.leaving && s.cast <= 0 ? 0 : 1;
    // A plinth rises only once the others sliding past have cleared its place.
    const clear = riseTo === 0 || s.rise >= 1 || !slots.some(o => o !== s && o.rise > 0 && Math.abs(o.x - s.x) < 22);
    const wasRising = s.rise < 1 && riseTo === 1 && clear;
    if (clear && s.rise !== riseTo) { s.rise = stepEased(s.rise, s.riseUp, riseTo === 1, dt / 0.55); s.riseUp = riseTo === 1; }
    s.wait -= dt;
    if (s.wait <= 0 && s.next !== s.champ) {
      // The old statue crumbles into the dais, then the new one is cast up from its feet.
      if (s.cast > 0) {
        s.cast = stepEased(s.cast, s.castUp, false, dt / 0.3); s.castUp = false;
        if (Math.random() < dt * 40) puff(s.x, PLINTH_FOOT - PLINTH_H + 2 - eased(s.cast, false) * s.height / PX, 1, [BRONZE[2], BRONZE[3], STONE[3]]);
        if (s.cast === 0) {
          s.statue?.destroy({ children: true }); s.glow?.destroy({ children: true });
          s.statue = s.glow = null;
          s.champ = -1;
        }
      } else if (s.rise >= 1) {
        s.champ = s.next;
        if (s.champ >= 0) {
          const st = statueOf(s.champ), gl = statueOf(s.champ, 0xffb054);
          s.turn = facing(s);
          s.statue = st.c; s.glow = gl.c; s.height = st.h; s.reach = st.reach;
          gl.c.alpha = 0.75;
          s.box.addChild(st.c, gl.c);
          st.c.mask = s.statueMask;
          gl.c.mask = s.glowMask;
          puff(s.x, PLINTH_FOOT - PLINTH_H + 4, 6, [STONE[1], STONE[2], STONE[3]]);
        }
      }
    } else if (s.champ >= 0 && s.cast < 1) {
      s.cast = stepEased(s.cast, s.castUp, true, dt / 0.75); s.castUp = true;
      if (Math.random() < dt * 24) puff(s.x, PLINTH_FOOT - PLINTH_H + 3 - eased(s.cast, true) * s.height / PX, 1, [GOLD[0], GOLD[1], 0xffb054], true);
    }
    if (wasRising && Math.random() < dt * 30) puff(s.x, PLINTH_FOOT, 1, [STONE[2], STONE[3], STONE[4]]);
    // Drawn on the art grid: the plinth slides up out of the dais (its mask the dais's top), the statue stands on it.
    const x = placeX(s.x, 19), rise = eased(s.rise, s.riseUp), sink = Math.round((1 - rise) * PLINTH_H);
    s.plinth.position.set(x * PX, (PLINTH_FOOT + sink) * PX);
    // Risen in full, the plinth lies inside its mask, which then cuts nothing.
    if (sink > 0) maskRect(s.plinthMask, (x - 12) * PX, (PLINTH_FOOT - PLINTH_H - 2) * PX, 24 * PX, (PLINTH_H + 3) * PX);
    cutBy(s.plinth, s.plinthMask, sink > 0);
    s.shadow.alpha = 0.2 * rise;
    s.shadow.position.set((x - 9) * PX, (PLINTH_FOOT + 4 - 7 - 4) * PX);
    const feet = PLINTH_FOOT - PLINTH_H + 1 + pl.stand + sink;
    const fx = Math.round(((x + 0.5) * PX) / CPX) * CPX, fy = Math.round((feet * PX) / CPX) * CPX;
    if (s.statue && s.glow) {
      // A statue sliding across the dais's middle turns on its plinth to face it again.
      const to = facing(s);
      s.turn = to > s.turn ? Math.min(to, s.turn + dt / 0.6) : Math.max(to, s.turn - dt / 0.6);
      const e = s.turn * s.turn * (3 - 2 * s.turn), sx = Math.cos(Math.PI * e);
      s.statue.scale.x = s.glow.scale.x = sx;
      s.statue.position.set(fx, fy);
      s.glow.position.set(fx, fy);
      const top = fy - s.height - CPX, reveal = fy - Math.round((eased(s.cast, s.castUp) * (fy - top)) / PX) * PX;
      // Cast in full, a statue lying inside its mask (as each champion's does) leaves it cutting nothing.
      const { side, up, down } = s.reach, cuts = s.cast < 1 || side > 20 * PX || fy - up < reveal || down > CPX;
      if (cuts) maskRect(s.statueMask, fx - 20 * PX, reveal, 40 * PX, fy - reveal + CPX);
      cutBy(s.statue, s.statueMask, cuts);
      // The bronze runs hot where it has just set and cools behind; set, it is spent.
      s.glow.visible = s.cast < 1;
      if (s.glow.visible) maskRect(s.glowMask, fx - 20 * PX, reveal, 40 * PX, 7 * PX);
    }
  };

  // An arrow up at the table's front edge until the player first steps up to it, as over the fight pit's bookie.
  /** Whether the table's lines have been said: once, kept across visits (`save.ts`). */
  let briefed = ctx.saved.flag('briefed');
  let tableArrow: { dismiss(): void } | null = ctx.marker({ x: ((PLAN.table.x0 + PLAN.table.x1) / 2) * PX, y: (PLAN.table.y1 - 4) * PX }, 'up', 'table');

  /**
   * At the table, an amber arrow and a word at each of its tools (the rack's maps, the tray's pieces, the stand's
   * plates), each gone for good (across visits, `save.ts`) once that tool is first used. On the room's own art grid, so they come out even
   * framed at whole screen pixels an art pixel; the arrow bobs, the word holds still to be read.
   */
  const GUIDE = { w: 15, gap: 2, bob: 2, period: 1.1, fade: 0.3 };
  interface Guide { id: string; box: Container; arrow: Sprite; y: number; away: number; phase: number; goneAt: number; shown: number }
  const guides: Guide[] = [];
  /** A guide whose arrow points `dir` at (x, y), on-screen art pixels: a down arrow's word over it, an up arrow's beside it. */
  const guide = (id: string, text: string, dir: MarkerDirection, x: number, y: number): Guide => {
    const box = new Container(), ah = (GUIDE.w + 1) / 2, l = guideLabel(text);
    const arrow = art(markerArt(dir, GUIDE.w).texture(), middle(GUIDE.w), dir === 'down' ? ah : 0), label = art(l.texture(), 0, 0);
    // An up arrow and its word centred together on x.
    const ax = dir === 'down' ? placeX(x, GUIDE.w) : Math.round(x - (GUIDE.w + 3 + l.w) / 2) + middle(GUIDE.w);
    const ay = dir === 'down' ? y - GUIDE.gap : y + GUIDE.gap;
    if (dir === 'down') label.position.set((ax - middle(l.w)) * PX, (ay - ah - 2 - l.h) * PX);
    else label.position.set((ax - middle(GUIDE.w) + GUIDE.w + 3) * PX, (ay + Math.floor((ah - l.h) / 2)) * PX);
    box.addChild(arrow, label);
    box.alpha = 0;
    over.addChild(box);
    // One used on an earlier visit is gone at the first frame, unseen.
    const g = { id, box, arrow, y: ay, away: dir === 'down' ? 1 : -1, phase: guides.length * 0.37, goneAt: ctx.saved.flag(`guide-${id}`) ? -Infinity : -1, shown: 0 };
    arrow.position.x = ax * PX;
    guides.push(g);
    return g;
  };
  const rackGuide = guide('rack', 'SELECT A MAP', 'down', (PLAN.rack.x0 + PLAN.rack.x1) / 2, PLAN.rack.y0 - PLAN.rack.h - 1);
  const trayGuide = guide('tray', 'EDIT TOOLS', 'up', (BED.x0 * 2 + BED.size) / 2, TRAY.y1);
  const standGuide = guide('stand', 'CONFIGURE', 'down', (PLAN.stand.x0 + PLAN.stand.x1) / 2, STAND.y0 - 1);
  /** That tool was used: its guide fades and doesn't come back. */
  const used = (g: Guide) => { if (g.goneAt === -1) { g.goneAt = ctx.time(); ctx.saved.mark(`guide-${g.id}`); } };
  const updateGuides = (dt: number, time: number) => {
    for (let i = guides.length - 1; i >= 0; i--) {
      const g = guides[i];
      g.shown = clamp(g.shown + (engaged ? dt : -dt) / 0.35, 0, 1);
      const fade = g.goneAt === -1 ? 0 : Math.min((time - g.goneAt) / GUIDE.fade, 1);
      const bob = 0.5 - 0.5 * Math.cos(((time + g.phase) / GUIDE.period) * 2 * Math.PI);
      g.arrow.position.y = (g.y - g.away * (bob * GUIDE.bob + fade * fade * 3)) * PX;
      g.box.alpha = g.shown * (1 - fade * fade * (3 - 2 * fade));
      if (fade >= 1) { g.box.destroy({ children: true }); guides.splice(i, 1); }
    }
  };

  // Each glinter's star, made once over everything and shown by its alpha: adding and destroying one per glint rebuilt
  // the room's draw order. One a glinter is enough, as a glint is gone (0.42 s) long before the next (2 s or more).
  const sparks = glinters.map(g => {
    const s = new Sprite(g.frames[0]);
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.blendMode = 'add';
    s.alpha = 0;
    over.addChild(s);
    return { s, age: 0, live: false };
  });
  const scene: RoomScene = {
    entry: { x: 12, y: 22, facing: 1 },
    camera: {
      hold: { x0: 12.5 * B, y0: 8 * B, x1: 12.5 * B, y1: 17 * B },
      margin: 3 * B,
      bounds: { x0: 0, y0: 0.6 * B, x1: W * B, y1: 24.2 * B },
    },
    use(e: Entity) {
      if (e.sprite !== 'map-table') return false;
      tableArrow?.dismiss();
      tableArrow = null;
      // The first time, the game shows the table's `lines`, and the table opens once they are closed (`talked`).
      if (!briefed) { briefed = true; ctx.saved.mark('briefed'); return false; }
      engaged = true;
      ctx.engage(true);
      return true;
    },
    pointer(kind, x, y, button, buttons) {
      if (!engaged) return;
      const ax = x / PX, ay = y / PX;
      // Hovered again after the press, so the hint names what is there now (a scroll just laid out, say).
      if (kind === 'down') { hover(ax, ay); press(ax, ay, button); hover(ax, ay); return; }
      if (kind === 'up') { if (stroke) draftAt = Math.min(draftAt < 0 ? Infinity : draftAt, ctx.time()); stroke = null; return; }
      hover(ax, ay);
      if (stroke && buttons) {
        const t = tileAt(ax, ay);
        if (t && (!stroke.last || t[0] !== stroke.last[0] || t[1] !== stroke.last[1])) { paintLine(stroke.piece, stroke.last, t); stroke.last = t; }
      } else stroke = null;
    },
    leave() {
      if (!engaged) return;
      engaged = false;
      stroke = null;
      cursor.g.visible = echo.g.visible = false;
      hoverToken = -1;
      placeTokens();
      ctx.engage(false);
    },
    talked(e: Entity) { if (e.sprite === 'map-table') scene.use!(e); },
    leaveLabel: 'Exit Map Table',
    frame: () => (engaged ? FRAME : null),
    update({ dt, time }) {
      keeper.breathe(time / 3.1 + 0.6);
      updateGuides(dt, time);
      if (dirty) repaint();
      if (draftAt >= 0 && time >= draftAt) { draftAt = -1; runDraft(); }
      if (unroll < 1) {
        unroll = Math.min(1, unroll + dt / 0.5);
        const e = 1 - (1 - unroll) ** 2, { ox, oy, c, top } = layout, edge = oy + Math.round(e * map.height * c);
        unrollMask.clear().rect((ox - 2) * PX, (oy - top) * PX, (map.width * c + 4) * PX, (edge - oy + top) * PX).fill(0xffffff);
        mini.mask = unrollMask;
        roller.position.set((ox - 2) * PX, (edge - 2) * PX);
        if (unroll >= 1) { mini.mask = null; unrollMask.clear(); roller.visible = false; }
      }
      for (const s of slots) animateSlot(s, dt);
      for (let i = slots.length - 1; i >= 0; i--) {
        const s = slots[i];
        if (s.leaving && s.rise <= 0) { s.box.destroy({ children: true }); s.shadow.destroy(); slots.splice(i, 1); }
      }
      for (let i = dust.length - 1; i >= 0; i--) {
        const d = dust[i];
        d.age += dt;
        if (d.age >= d.life) { (d.up ? glowPool : dustPool).give(d.s); cut(dust, i); continue; }
        d.vy += d.g * dt;
        d.s.position.x += d.vx * dt * PX;
        d.s.position.y += d.vy * dt * PX;
        d.s.alpha = 1 - d.age / d.life;
      }
      if (!dust.length) dustLayer.alpha = 0;
      dustPool.tick(dt);
      glowPool.tick(dt);
      for (const f of flames) f.s.texture = f.frames[Math.floor(time * 9 + f.phase) % f.frames.length];
      // Firelight breathing: a slow swell with a quicker waver over it, both eased.
      for (const g of glows) g.s.alpha = g.base * (0.8 + 0.13 * valueNoise(time * 1.1, g.phase, 7) + 0.07 * valueNoise(time * 4.3, g.phase, 8));
      const swell = 0.5 + 0.5 * Math.sin(time * 2.2);
      rim.alpha = 0.7 + 0.3 * swell;
      rimGlow.alpha = 0.35 + 0.15 * swell;
      // The window's light dims over the map while it is being worked on, and drifts with the clouds.
      shafts.forEach(({ s, p }, i) => {
        const k = (0.8 + 0.3 * valueNoise(time * 0.12, i, 91)) * (engaged ? 0.55 : 1);
        s.alpha = 0.06 * k;
        p.alpha = 0.1 * k;
      });
      for (const m of motes) {
        const b = SHAFTS[m.beam], len = b.y - SHAFT_TOP;
        m.v = (m.v + dt * m.speed) % 1;
        const along = m.v * len, across = ((m.u + Math.sin(time * 0.7 + m.phase) * 0.12 + 1) % 1) * b.w;
        m.s.position.set(Math.round(b.x - b.w / 2 - len / 2 + across + along / 2) * PX, Math.round(SHAFT_TOP + along) * PX);
        m.s.alpha = 0.3 * Math.sin(Math.PI * m.v) * (0.6 + 0.4 * Math.sin(time * 2.3 + m.phase * 3));
      }
      for (let i = 0; i < glinters.length; i++) {
        const g = glinters[i];
        g.next -= dt;
        if (g.next > 0) continue;
        g.next = 2 + Math.random() * 4;
        const at = g.at();
        if (!at) continue;
        const l = sparks[i];
        l.s.position.set((at[0] + 0.5) * PX, (at[1] + 0.5) * PX);
        l.s.alpha = 1;
        l.age = 0;
        l.live = true;
      }
      for (let i = 0; i < glinters.length; i++) {
        const l = sparks[i], frames = glinters[i].frames;
        if (!l.live) continue;
        l.age += dt;
        const k = Math.floor(l.age / 0.07);
        if (k >= frames.length) { l.live = false; l.s.alpha = 0; continue; }
        l.s.texture = frames[k];
      }
    },
  };
  console.debug(`war room painted in ${Math.round(performance.now() - t0)} ms`);
  return scene;
}

/** A line of capitals' pixels with `tracking` pixels between letters, and its width. */
function capitals(text: string, tracking: number): { px: [number, number][]; w: number } {
  const px: [number, number][] = [];
  let x = 0;
  for (const ch of text) {
    const t = letters(ch);
    for (const [dx, y] of t.px) px.push([x + dx, y]);
    x += (ch === ' ' ? 2 * tracking : t.w) + tracking;
  }
  return { px, w: x - tracking };
}

/**
 * The north wall's sign, framed in gilt as a chart would be: "PANTHEON DRAFT" in gilt capitals on our blue, cast a
 * pixel down and east, between gilt rules ending in lozenges.
 */
export function sign(): Raster {
  const w = MURAL.x1 - MURAL.x0, h = MURAL.y1 - MURAL.y0, r = new Raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const frame = Math.min(x, y, w - 1 - x, h - 1 - y);
    if (frame === 0) r.set(x, y, GOLD[3]);
    else if (frame === 1) r.set(x, y, x === 1 || y === 1 ? GOLD[1] : GOLD[4]);
    else if (frame === 2) r.set(x, y, GOLD[2]);
    else if (frame === 3) r.set(x, y, WOOD[5]);
    // The field, shaded a row under the frame's top and a column inside its west side.
    else r.set(x, y, y === 4 || x === 4 ? BLUE[5] : BLUE[4]);
  }
  const t = capitals('PANTHEON DRAFT', 2), tx = Math.floor((w - t.w) / 2), ty = Math.floor((h - 7) / 2), mid = ty + 3;
  for (const [x, y] of t.px) r.set(tx + x + 1, ty + y + 1, DARK[2]);
  for (const [x, y] of t.px) r.set(tx + x, ty + y, y === 0 ? GOLD[0] : GOLD[1]);
  // A rule each side, from a lozenge by the frame to one by the letters.
  for (const [a, b] of [[10, tx - 8], [tx + t.w + 7, w - 11]]) {
    for (let x = a; x <= b; x++) { r.set(x, mid, GOLD[2]); r.set(x, mid + 1, DARK[2]); }
    for (const c of [a, b]) {
      for (let k = -2; k <= 2; k++) for (let j = -(2 - Math.abs(k)); j <= 2 - Math.abs(k); j++) r.set(c + j, mid + k, k < 0 || (k === 0 && j <= 0) ? GOLD[1] : GOLD[3]);
    }
  }
  return r;
}

// ---------------------------------------------------------------- the building outside

/** The keep, at 40 art pixels a tile: its footprint, the rows above its ground origin, its shadow's canvas. */
export const KEEP = { P: 40, w: 160, d: 120, oy: 150, shadowW: 240, shadowOy: 160 };
/** The keep's tower: its west face, back and front rows and height, in art pixels; mirrored about the middle. */
const TOWER = { x: 36, y0: 14, y1: 76, h: 72 };

/**
 * A squat stone keep for the war room: a crenellated hall with a tower rising from its back, a studded door under a
 * round arch, lit slits, blue banners either side, a pennant on the tower. Painted as a solid in the islands'
 * projection and light, like the museum's front.
 */
export function paintKeep(flat = false): { body: Raster; shadow: Raster } {
  const { w: FW, d: FD, oy: OY } = KEEP, fm = new Mirror(FW / 2);
  const HALL = { x: 12, y0: 30, y1: 100, h: 46 };
  const DOOR = { half: 9, spring: 26 }, SLITS = [30, 44];
  const Part = { None: 0, Base: 1, Hall: 2, Tower: 3, Step: 4 } as const;
  /** Merlons along a parapet: solid where `u` falls on a merlon (5 of every 8). */
  const merlon = (u: number) => ((u % 8) + 8) % 8 < 5;
  const parapet = (xf: number, gy: number, z: number, b: { x: number; y0: number; y1: number; h: number }) => {
    if (z < b.h) return true;
    const rim = xf < b.x + 3 || gy < b.y0 + 3 || gy > b.y1 - 3;
    if (!rim || z >= b.h + 8) return false;
    if (z < b.h + 3) return true;
    return xf < b.x + 3 ? merlon(gy - b.y0) : merlon(xf - b.x);
  };
  const solid = (x: number, gy: number, z: number): number => {
    if (x < 0 || x >= FW || gy < 0 || gy >= FD || z < 0) return Part.None;
    const xf = fm.fold(x), d = FW / 2 - 1 - xf;
    if (xf >= TOWER.x && gy >= TOWER.y0 && gy <= TOWER.y1 && parapet(xf, gy, z, TOWER)) return Part.Tower;
    if (xf >= HALL.x && gy >= HALL.y0 && gy <= HALL.y1) {
      const front = gy > HALL.y1 - 4;
      if (front && d <= DOOR.half && z >= 4 && (z < DOOR.spring || (z - DOOR.spring + 0.5) ** 2 + (d + 0.5) ** 2 <= DOOR.half ** 2)) return Part.None;
      if (front && gy > HALL.y1 - 2 && SLITS.some(s => Math.abs(xf + 0.5 - s) < 1.01) && z >= 18 && z < 32) return Part.None;
      if (parapet(xf, gy, z, HALL)) return Part.Hall;
    }
    if (xf >= HALL.x - 3 && gy >= HALL.y0 - 3 && gy <= HALL.y1 + 2 && z < 4) return Part.Base;
    if (d <= DOOR.half + 4 && gy > HALL.y1 + 2 && gy <= HALL.y1 + 8 && z < (gy <= HALL.y1 + 5 ? 3 : 1)) return Part.Step;
    return Part.None;
  };
  const shadows = sunShadows(solid, TOWER.h + 10, { w: FW, d: FD, x1: KEEP.shadowW, y0: -KEEP.shadowOy });
  const shadowed = (x: number, gy: number, z: number, ray: SunRay = SUN) => !flat && shadows(x, gy, z, ray);
  const step = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))];
  const colour = (part: number, x: number, gy: number, z: number, top: boolean): number => {
    const xf = fm.fold(x), d = FW / 2 - 1 - xf;
    let ramp = STONE, i = 2;
    if (part === Part.Hall || part === Part.Tower) {
      const b = part === Part.Hall ? HALL : TOWER;
      if (top) {
        // Lead on the roofs inside the parapets, the walks along them stone.
        const inner = z < b.h && !(xf < b.x + 3 || gy < b.y0 + 3 || gy > b.y1 - 3);
        if (inner) return step(SLATEISH, (xf % 10 === 4 ? 2 : 1) + (shadowed(x, gy, z + 1) ? 2 : 0));
        i = 0;
      } else if (part === Part.Hall && gy === HALL.y1 - 4 && d <= DOOR.half && z >= 4 && z < DOOR.spring + DOOR.half) {
        // The door: oak boards, iron straps and studs.
        const board = (d + 20) % 4 === 0, strap = z === 10 || z === 20, stud = strap && (d + 20) % 4 === 2;
        return stud ? STONE[1] : strap ? DARK[0] : board ? WOOD[5] : (d + 20) % 4 === 1 ? WOOD[3] : WOOD[4];
      } else if (part === Part.Hall && gy > HALL.y1 - 4 && SLITS.some(s => Math.abs(xf + 0.5 - s) < 1.01) && z >= 18 && z < 32) {
        // Firelight inside the slits, warmest low.
        return z < 22 ? GOLD[2] : z < 27 ? TERRA[2] : TERRA[3];
      } else if (part === Part.Hall && gy > HALL.y1 - 4 && d <= DOOR.half + 3 && z < DOOR.spring + DOOR.half + 3) {
        // Voussoirs round the arch.
        i = (Math.round(Math.atan2(z - DOOR.spring, d + 0.5) * 4) % 2) ? 1 : 3;
      } else {
        const course = Math.floor(z / 6), joint = z % 6 === 5 || (xf + (course % 2 ? 6 : 0)) % 12 === 0 || (gy + (course % 2 ? 6 : 0)) % 12 === 0 && xf < b.x + 1;
        i = joint ? 4 : z >= b.h ? 1 : (valueNoise(xf / 5, z / 4, 61) > 0.68 ? 3 : 2);
      }
    } else if (part === Part.Base) i = top ? 1 : 4;
    else if (part === Part.Step) i = top ? 0 : 3;
    return step(ramp, i + (shadowed(x, gy, top ? z + 1 : z) ? 2 : 0));
  };
  const body = new Raster(FW, OY + FD);
  for (let sy = 0; sy < OY + FD; sy++) for (let x = 0; x < FW; x++) {
    const y = sy - OY;
    for (let gy = FD - 1; gy >= 0; gy--) {
      const z = gy - y;
      if (z < 0) break;
      const part = solid(x, gy, z);
      if (!part) continue;
      body.set(x, sy, colour(part, x, gy, z, !solid(x, gy, z + 1)));
      break;
    }
  }
  // Banners on the front either side of the door, and a shield over it: our blue, a gilt star.
  const flag = banner(BLUE), front = OY + HALL.y1;
  for (const cx of [FW / 2 - 1 - 20, FW / 2 + 20]) for (let y = 0; y < flag.h; y++) for (let x = 0; x < flag.w; x++) {
    const c = flag.get(x, y);
    if (c >= 0) body.set(cx - 4 + x, front - 42 + y, c);
  }
  // Even rows, centred on the axis between two pixels.
  const SHIELD = [10, 10, 10, 10, 10, 8, 6, 4, 2], sy0 = front - (DOOR.spring + DOOR.half + 14);
  SHIELD.forEach((wd, row) => {
    for (let k = 0; k < wd; k++) {
      const x = FW / 2 - wd / 2 + k, dx = Math.abs(x + 0.5 - FW / 2), edge = k === 0 || k === wd - 1 || row === 0 || row === SHIELD.length - 1;
      const star = (row === 3 && dx < 3) || (dx < 1 && row >= 1 && row <= 6) || (row === 4 && dx < 2);
      body.set(x, sy0 + row, edge ? GOLD[3] : star ? GOLD[1] : x < FW / 2 ? BLUE[2] : BLUE[3]);
    }
  });
  const shadow = new Raster(KEEP.shadowW, KEEP.shadowOy + FD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < shadow.w; x++) {
    const gy = sy - KEEP.shadowOy;
    if (solid(x, gy, 0)) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => solid(x + dx, gy + dy, 0))) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  return { body, shadow };
}

/** The keep's roof lead. */
const SLATEISH = [0x8d97a3, 0x737e8c, 0x5d6878, 0x4a5464, 0x394150];

let keepArt: { body: Texture; shadow: Texture; flags: Texture[]; glow: Texture } | undefined;

export function warRoomBuilding(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!keepArt) {
    const k = paintKeep();
    keepArt = { body: k.body.texture(), shadow: k.shadow.texture(), flags: packTextures(pennantFrames(10, BLUE).map(r => r.texture())), glow: glowTexture(30, 14, 3, 1.4) };
  }
  const a = keepArt, body = new Container(), shadow = new Container();
  body.addChild(art(a.body, 0, KEEP.oy, KEEP.P));
  shadow.addChild(art(a.shadow, 0, KEEP.shadowOy, KEEP.P));
  // The pennant on a pole from the middle of the tower's roof (its own pole stands on this one).
  const K = B / KEEP.P, base = { x: KEEP.w / 2 - 1, y: (TOWER.y0 + TOWER.y1) / 2 - TOWER.h };
  const pole = new Raster(1, 8);
  for (let y = 0; y < 8; y++) pole.set(0, y, GOLD[3]);
  const p = art(pole.texture(), 0, 7, KEEP.P), flag = art(a.flags[0], 0, 11, KEEP.P);
  p.position.set(base.x * K, base.y * K);
  flag.position.set(base.x * K, (base.y - 8) * K);
  body.addChild(p, flag);
  // Firelight from the slits and under the door, on the ground before it.
  const glow = new Sprite(a.glow);
  glow.anchor.set(0.5);
  glow.scale.set(B / 25);
  glow.tint = 0xffb45a;
  glow.blendMode = 'add';
  glow.alpha = 0.5;
  glow.position.set((KEEP.w / 2) * (B / KEEP.P), (100 + 9) * (B / KEEP.P));
  shadow.addChild(glow);
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  return {
    body, shadow,
    update(time) { flag.texture = a.flags[Math.floor(time * 0.9 * a.flags.length) % a.flags.length]; },
  };
}
