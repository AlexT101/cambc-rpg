import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { Frame } from '../atlas';
import { Body } from '../breath';
import { B } from '../foliage';
import { bayer, glowTexture } from '../fx/pixel';
import { ART_RES } from '../landmask';
import { hash, mixColor, periodicFbm, rng, valueNoise } from '../noise';
import { Tile, World, type Entity } from '../world';
import { BLUE, BRONZE, DARK, GOLD, MARBLE, paintAmphitheatre, rings, TERRA, type Geometry, type Style } from './amphitheatre';
import type { RoomContext, RoomScene } from './index';
import { fireTexture, FIRE_DEEP, FIRE_HOT, flicker, Night, type FireLight, type Lamp, type LitBody } from './night';
import { trophy } from './trophy';

/**
 * The coliseum: a marble amphitheatre on its own island, entered from a small coliseum on the first island. Its
 * floor fills the view on entering; five tiers of spectators watch from the stands, the near wall cut low so the
 * south stands show over it, and a passage through them leads back out.
 */
const P = ART_RES;

export const ROOM: Geometry = {
  P, width: 41, height: 41, cx: 20.5, cy: 20.5, k: 0.8,
  floor: 12, podium: 0.35, tiers: 4, tier: 1.45, gallery: 0.75, plaza: 1,
  podiumH: 1, tierH: 0.45, galleryH: 1.6, nearGalleryH: 0.4,
  cliff: 3.2, passage: 1.5, box: 2.6, gate: 1.5, seed: 11,
};
const ROOM_STYLE: Style = { mini: false, storeys: [30, 28, 28], bay: 1.3, galleryBay: 1.25, aisles: 30 };

/** The building outside: the same plan at 40 art pixels a tile (the characters' scale) on a 3 by 3 footprint. */
const BUILDING: Geometry = {
  P: 40, width: 8.1, height: 6, cx: 2.55, cy: 4.1, k: 0.68,
  floor: 0.82, podium: 0.08, tiers: 5, tier: 0.2, gallery: 0.26, plaza: 3.9,
  podiumH: 0.22, tierH: 0.24, galleryH: 0.45,
  cliff: 0, seed: 12,
};
const BUILDING_STYLE: Style = { mini: true, storeys: [21, 20, 16], bay: 0.48, galleryBay: 0.39, aisles: 0, mainGate: true };

/** Champions in the stands: the roster's people, not its beasts or Tavi's cart, which would crowd out the rows. */
const FANS = ['cassi', 'issac', 'ryth', 'xayah', 'prism', 'stella', 'vendetta', 'marcella', 'willow', 'ren'];
/** The share of seats left empty. */
const EMPTY = 0.18;
/** Seconds between the crowd's waves, and the time one takes round the stands. */
const WAVE_EVERY = 16, WAVE_LAP = 5;
/** Soot over the lit stone round a fire, thinning to a cool grey as it climbs into the dark. */
const SMOKE = [0x1e1a1c, 0x3a3b47];
/**
 * Firelight at night. The rim's braziers light the floor between them (a wash, `WASH` at the floor's middle and at
 * most `WASH_MAX`, each falling to half at `WASH_HALF` tiles); every fire also has a pool round it, `rx` by `ry`
 * tiles and `alpha` strong. The torches' pools are wide and faint: they light the stands round them, not the floor.
 */
const WASH = 0.4, WASH_MAX = 0.72, WASH_HALF = 3;
const POOLS = { brazier: { rx: 3.4, ry: 2.6, alpha: 0.55 }, torch: { rx: 3.4, ry: 2.6, alpha: 0.4 } };
/**
 * A soft light from above on the floor's middle at night, so the fight there isn't fought in the ring's dimmest
 * part: `SPOT` at its middle, fading to nothing `SPOT_R` tiles out, a paler, whiter light than the fires'. It holds
 * shadows in under the feet as `SPOT_PULL` fires' worth of light would.
 */
const SPOT = 0.24, SPOT_R = 7.5, SPOT_COLOR = [1, 0.95, 0.84], SPOT_PULL = 2.5;
const spotAt = (u: number, v: number) => { const r = Math.hypot(u, v) / SPOT_R; return r >= 1 ? 0 : (1 - r * r) ** 2; };
/** A torch on the rim gives this much of a brazier's light to the floor. */
const RIM_TORCH = 0.55;
/** Torches on posts round the rim, between the braziers and either side of the passage, degrees. */
const RIM_TORCHES = [-140, -110, -68, -40, -6, 32, 54, 74, 106, 126, 148, -174];
/** Seconds after night is called that the first torch catches, and that the sweep round the stands takes. */
const CATCH_AFTER = 0.6, CATCH_SWEEP = 1.8;
/** Seconds from the win to the trophy's drop: once the victory banner has cleared the view. */
const TROPHY_AFTER = 6.2;
/** The trophy's plaque, read on inspecting it. */
const TROPHY_LINES = [
  'Pantheon. Champions of Cambridge Battlecode Autumn 2026.',
  'Mite beat us 11–10 in the upper bracket. We met again in the grand final and won it 12–9, then the bracket reset 14–7.',
  'Under the plaque, someone has scratched three words into the stone: prism best fih.',
];

const R = rings(ROOM);
const K = ROOM.k;
/** A ring point in world tiles: its ground and, `z` art pixels up, where it shows. */
const at = (s: number, th: number, z = 0) => {
  const x = ROOM.cx + s * Math.cos(th), gy = ROOM.cy + s * Math.sin(th) * K;
  return { x, gy, y: gy - z / P };
};
/** Snapped to the art-pixel grid. */
const snap = (v: number) => Math.round(v * P) / P;

/** The south half's structures draw over anything on the floor: this deep in world pixels, all of the floor is behind them. */
const FRONT_Z = (ROOM.cy + R.R0 * K) * B;
const OUTER_Z = (ROOM.cy + R.R3 * K) * B;

export function coliseumWorld(): World {
  const g = ROOM, w = new World(g.width, g.height);
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
    const u = x + 0.5 - g.cx, v = (y + 0.6 - g.cy) / g.k, s = Math.hypot(u, v);
    const floor = s < R.R0 - 0.5, passage = v > 0 && Math.abs(u) < g.passage! - 0.4 && s < R.R3 + 0.2;
    w.set(x, y, floor || passage ? Tile.Ground : Tile.Wall);
  }
  // The passage's last row, under the outer wall's arch.
  let exitY = 0;
  for (let y = 0; y < g.height; y++) if (w.at(Math.floor(g.cx), y) === Tile.Ground) exitY = y;
  const x0 = Math.ceil(g.cx - g.passage! + 0.4 - 0.5);
  let width = 0;
  while (w.at(x0 + width, exitY) === Tile.Ground) width++;
  w.exits.push({ x0, y0: exitY, width, height: 1 });
  return w;
}

/** The floor proper, inside the podium: not the passage out through the stands. */
function isFloor(x: number, y: number) {
  return Math.hypot(x + 0.5 - ROOM.cx, (y + 0.6 - ROOM.cy) / ROOM.k) < R.R0 - 0.5;
}

/** The last floor tile going south down a column, before the passage. */
function southmost(x: number) {
  let y = Math.floor(ROOM.cy);
  while (Math.hypot(x + 0.5 - ROOM.cx, (y + 1.6 - ROOM.cy) / K) < R.R0 - 0.5) y++;
  return y;
}

// ---------------------------------------------------------------- small pixel art

type Paint = (x: number, y: number, c: number, a?: number) => void;

function pixels(w: number, h: number, draw: (set: Paint) => void): Texture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(w, h);
  draw((x, y, col, a = 255) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    img.data[i] = (col >> 16) & 255; img.data[i + 1] = (col >> 8) & 255; img.data[i + 2] = col & 255; img.data[i + 3] = a;
  });
  ctx.putImageData(img, 0, 0);
  const t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  return t;
}

const canvasTexture = (c: HTMLCanvasElement) => { const t = Texture.from(c); t.source.scaleMode = 'nearest'; return t; };

/** A sprite of art pixels at `scale` art pixels a tile, its anchor in texels. */
function artSprite(t: Texture, ax: number, ay: number, scale = P): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / scale);
  return s;
}

/** A bronze brazier on a tripod, 13 by 16 art pixels, its feet at (6, 15). */
const brazierTexture = () => pixels(13, 16, set => {
  for (let y = 9; y < 16; y++) { set(6 - Math.floor((y - 9) / 2), y, BRONZE[2]); set(6, y, BRONZE[3]); set(6 + Math.floor((y - 9) / 2), y, BRONZE[4]); }
  for (let x = 1; x <= 11; x++) for (let y = 4; y <= 8; y++) {
    const d = Math.hypot((x - 6) / 5.5, (y - 4) / 4.5);
    if (d > 1 || (y === 4 && (x < 1 || x > 11))) continue;
    set(x, y, y === 4 ? GOLD[1] : x < 5 ? BRONZE[1] : x < 8 ? BRONZE[2] : BRONZE[3]);
  }
  for (let x = 2; x <= 10; x++) set(x, 4, x < 5 ? GOLD[0] : GOLD[2]);
  set(1, 4, GOLD[3]); set(11, 4, GOLD[3]);
  for (let x = 3; x <= 9; x++) set(x, 3, BRONZE[5]);
});

/** A fire's loop of frames, `w` by `h` art pixels (11 by 15 for a brazier), rising from its base's middle. */
const FLAME = [0xfff8d8, 0xffe27a, 0xffb43a, 0xf2702a, 0xb8361f];
function flameFrames(n: number, seed: number, w = 11, h = 15): Texture[] {
  const mid = (w - 1) / 2;
  return Array.from({ length: n }, (_, f) => pixels(w, h, set => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const up = (h - 1 - y) / (h - 1), width = (mid + 0.2) * (1 - up) ** 0.8 + 0.4;
      const d = Math.abs(x - mid) / width;
      if (d > 1.2) continue;
      // Noise scrolling up through one period over the loop, so the last frame runs into the first.
      const n0 = periodicFbm(x / 4, ((y + (f / n) * 8) / 4) * (15 / h) + seed, 2, seed, 3);
      const v = (1 - d) * (1.25 - up) + (n0 - 0.5) * 0.9 - up * 0.25;
      if (v < 0.08) continue;
      const band = v > 0.75 ? 0 : v > 0.55 ? 1 : v > 0.36 ? 2 : v > 0.2 ? 3 : 4;
      set(x, y, FLAME[band]);
    }
  }));
}

/**
 * A torch, 6 art pixels wide: an iron cup on a wooden haft `haft` long, its top `y` 0. `bracket`: a sconce's
 * ring and arm, for one on a wall; otherwise a foot, for one standing. Unlit, the cup holds charred pitch.
 */
const torchTexture = (haft: number, bracket: boolean) => pixels(6, haft + 5, set => {
  const IRON = [DARK[0], DARK[1], DARK[2]];
  for (let x = 0; x < 6; x++) set(x, 0, x === 0 ? BRONZE[3] : x === 5 ? BRONZE[5] : IRON[1]);
  for (let x = 1; x < 5; x++) set(x, 0, x < 3 ? DARK[3] : DARK[4]);
  for (let x = 0; x < 6; x++) set(x, 1, x < 2 ? BRONZE[3] : x < 4 ? BRONZE[4] : BRONZE[5]);
  for (let x = 1; x < 5; x++) set(x, 2, x < 3 ? BRONZE[4] : BRONZE[5]);
  for (let y = 3; y < 3 + haft; y++) { set(2, y, BRONZE[2]); set(3, y, BRONZE[4]); }
  if (bracket) {
    const r = 3 + Math.floor(haft * 0.45);
    for (let x = 1; x < 5; x++) set(x, r, x < 3 ? IRON[0] : IRON[2]);
    set(4, r + 1, IRON[2]);
  } else for (let x = 1; x < 5; x++) set(x, 3 + haft, x < 3 ? BRONZE[3] : BRONZE[5]);
});

/** A hanging banner 9 by 27 art pixels: blue, bordered white, a gold disc, cut in a swallowtail. Hung from (4, 0). */
const bannerTexture = (color: number[]) => pixels(9, 27, set => {
  for (let x = 0; x < 9; x++) set(x, 0, GOLD[x < 4 ? 1 : 3]);
  for (let y = 1; y < 27; y++) for (let x = 0; x < 9; x++) {
    const tail = y > 21 && Math.abs(x - 4) < y - 21;
    if (tail) continue;
    const edge = x === 0 || x === 8 || y === 26 || (y > 21 && Math.abs(x - 4) === y - 21);
    const disc = Math.hypot(x - 4, y - 11) < 2.6;
    const c = edge ? MARBLE[x === 8 ? 3 : 1] : disc ? (Math.hypot(x - 3.5, y - 10.5) < 1.2 ? GOLD[0] : GOLD[2]) : (y === 4 || y === 18) ? MARBLE[2] : color[x < 3 ? 2 : x < 6 ? 3 : 4];
    set(x, y, c);
  }
});

const LETTERS: Record<string, string[]> = {
  P: ['11110', '10001', '11110', '10000', '10000'], A: ['01110', '10001', '11111', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001'], T: ['11111', '00100', '00100', '00100', '00100'],
  H: ['10001', '10001', '11111', '10001', '10001'], E: ['11111', '10000', '11110', '10000', '11111'],
  O: ['01110', '10001', '10001', '10001', '01110'],
};

/** A bronze tablet with the team's name cut in gold. */
const tabletTexture = (word: string) => {
  const w = word.length * 6 + 7, h = 11;
  return pixels(w, h, set => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      set(x, y, edge ? (x === 0 || y === 0 ? BRONZE[1] : BRONZE[4]) : BRONZE[2]);
    }
    // Cut letters: each casts a dark edge down and to the right, then the gold goes on top.
    const letters = (dx: number, c: number) => [...word].forEach((ch, n) => LETTERS[ch].forEach((row, y) => [...row].forEach((bit, x) => {
      if (bit === '1') set(4 + n * 6 + x + dx, 3 + y + dx, c);
    })));
    letters(1, BRONZE[4]);
    letters(0, GOLD[1]);
  });
};

/**
 * The loge's canopy: slim gold columns at its corners and a striped awning, `w` art pixels wide; the front
 * columns stand `depth` art pixels in front of the back ones and `tall` high. Anchored at the front columns' feet.
 */
function canopyTexture(w: number, depth: number, tall: number) {
  const h = tall + depth + 8;
  return { texture: pixels(w, h, set => {
    const frontFoot = h - 1, backFoot = h - 1 - depth, roofFront = frontFoot - tall, roofBack = backFoot - tall;
    for (const [x, foot, top] of [[2, backFoot, roofBack], [w - 3, backFoot, roofBack], [1, frontFoot, roofFront], [w - 2, frontFoot, roofFront]] as const)
      for (let y = top; y <= foot; y++) { set(x - 1, y, GOLD[1]); set(x, y, GOLD[2]); set(x + 1, y, GOLD[4]); }
    for (let y = roofBack - 3; y <= roofFront; y++) for (let x = 0; x < w; x++) {
      const f = (y - (roofBack - 3)) / Math.max(1, roofFront - (roofBack - 3));
      const stripe = Math.floor(x / 5) % 2, light = 1 - f;
      set(x, y, stripe ? TERRA[light > 0.5 ? 2 : 3] : MARBLE[light > 0.5 ? 1 : 3]);
    }
    for (let x = 0; x < w; x++) {
      set(x, roofFront + 1, GOLD[1]);
      if (x % 4 !== 3) set(x, roofFront + 2, GOLD[2]);
      if (x % 4 === 1) set(x, roofFront + 3, GOLD[3]);
    }
  }), ax: w / 2, ay: h - 1 };
}

/** A character's frame recut in marble: its shading kept, its colours turned to stone. */
function statueTexture(frame: Frame): Texture {
  const src = frame.texture.source.resource as CanvasImageSource, f = frame.texture.frame;
  const c = document.createElement('canvas');
  c.width = f.width; c.height = f.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, f.x, f.y, f.width, f.height, 0, 0, f.width, f.height);
  const img = ctx.getImageData(0, 0, f.width, f.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    const c2 = MARBLE[Math.max(0, Math.min(8, Math.round((1 - l) * 7.5 - 0.6)))];
    d[i] = (c2 >> 16) & 255; d[i + 1] = (c2 >> 8) & 255; d[i + 2] = c2 & 255; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvasTexture(c);
}

// ---------------------------------------------------------------- night

/**
 * The braziers' light at night, baked once: each pixel gets the sum of every rim brazier's light, falling off with
 * the distance on the ground from the brazier to the point under it, scaled so the floor's middle gets `WASH`, and
 * times the share its surface takes (`lit`, from the painter: the ground all of it, the stands' steps and walls
 * less). Near a brazier it runs hotter and yellower, toward the middle deeper amber: a ring of fires lighting the
 * floor and the rows round it, not a spotlight. Cut into dithered steps on the art grid. `fires`: the braziers'
 * ground offsets from the middle, tiles.
 */
function bakeWash(lit: ImageData, fires: { u: number; v: number; w: number }[]): HTMLCanvasElement {
  const w = lit.width, h = lit.height, m = lit.data;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(w, h), d = img.data;
  const sum = (u: number, v: number) => fires.reduce((t, f) => t + f.w / (1 + (Math.hypot(u - f.u, v - f.v) / WASH_HALF) ** 2), 0);
  const middle = sum(0, 0), steps = 28;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4;
    d[j + 3] = 255;
    if (!m[j]) continue;
    const u = (x + 0.5) / P - ROOM.cx, v = ((y + m[j + 1] + 0.5) / P - ROOM.cy) / K;
    const fire = (Math.min(WASH_MAX, (WASH * sum(u, v)) / middle) * m[j]) / 255;
    // The light from above falls on the ground only: the stands' walls face away from it.
    const spot = m[j] === 255 && m[j + 1] === 0 ? SPOT * spotAt(u, v) : 0, value = fire + spot;
    const q = Math.max(0, Math.floor(value * steps + bayer(x, y) - 0.5)) / steps;
    const hot = Math.min(1, fire / WASH_MAX), of = spot / Math.max(1e-3, value);
    for (let k = 0; k < 3; k++) d[j + k] = Math.round(255 * q * ((1 - of) * (FIRE_DEEP[k] + (FIRE_HOT[k] - FIRE_DEEP[k]) * hot) + of * SPOT_COLOR[k]));
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---------------------------------------------------------------- the room

interface Fan { body: Body; x: number; y: number; th: number; phase: number; period: number; hop: number; hopAt: number; hopFor: number }
/**
 * A fire: a brazier, always burning, or a torch in the stands, which burns only at night and catches at `catchAt`.
 * `lit` eases from 0 to 1 as it catches and back as it is put out.
 */
interface Fire {
  flame: Sprite; frames: Texture[]; glow: Sprite | null; lamp: Lamp; torch: boolean;
  phase: number; seed: number; x: number; y: number; z: number; size: number;
  /** Its feet on the ground, world pixels: where its light on the floor comes from; and how much it lights the floor. */
  gx: number; gy: number; floor: number;
  lit: number; flick: number; catchAt: number; outAt: number; puffAt: number; emberAt: number;
}
interface Puff { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; phase: number; ember: boolean; size: number }

export function buildColiseum(ctx: RoomContext): RoomScene {
  const { atlases, ground, sorted, shadows } = ctx;
  const t0 = performance.now();
  const art = paintAmphitheatre(ROOM, ROOM_STYLE);
  const base = artSprite(canvasTexture(art.base), 0, 0);
  ground.addChild(base);
  const front = artSprite(canvasTexture(art.front), 0, 0);
  front.zIndex = FRONT_Z;
  const bridge = artSprite(canvasTexture(art.bridge), 0, 0);
  bridge.zIndex = OUTER_Z;
  sorted.addChild(front, bridge);
  const rand = rng(ROOM.seed);

  // ------------------------------------------------ the crowd
  const fans: Fan[] = [];
  const feet = new Graphics();
  shadows.addChild(feet);
  const aisleStep = (ROOM_STYLE.aisles * Math.PI) / 180;
  const seat = (sprite: string, s: number, th: number, z: number, vip = false) => {
    const p = at(s, th, z), frame = atlases.sprite('characters', sprite, 0), body = new Body(sprite, frame);
    // The same test as the front layer's stone (v > 0): any fan on that side must draw over it.
    const south = Math.sin(th) > 0;
    const x = snap(p.x) * B, y = snap(p.y) * B;
    // Facing the floor.
    body.scale.set((Math.cos(th) > 0.2 ? -1 : Math.cos(th) < -0.2 ? 1 : rand() < 0.5 ? 1 : -1) * (B / 40), B / 40);
    body.position.set(x, y);
    body.zIndex = south ? FRONT_Z + 1 + p.gy : p.gy * B + (vip ? 1 : 0);
    sorted.addChild(body);
    feet.ellipse(x + B * 0.04, y + B * 0.02, B * 0.3, B * 0.09).fill({ color: 0x0a0b10, alpha: south ? 0.16 : 0.24 });
    fans.push({ body, x, y, th, phase: rand(), period: 2.6 + rand() * 1.2, hop: 0, hopAt: -1, hopFor: 0.4 });
  };
  // Seats taken row by row, front to back; each fan differs from the one beside it and the nearest in the row in
  // front, so no two of a kind sit together.
  let ahead: { th: number; sprite: string }[] = [];
  for (let t = 0; t < ROOM.tiers; t++) {
    const s = R.R1 + (t + 0.5) * ROOM.tier, n = Math.round((2 * Math.PI * s) / 1.3), z = R.tierTop(t);
    const row: { th: number; sprite: string }[] = [];
    let last = '';
    for (let q = 0; q < n; q++) {
      const th = ((q + (t % 2) * 0.5 + (rand() - 0.5) * 0.25) * 2 * Math.PI) / n, u = s * Math.cos(th), v = s * Math.sin(th);
      const a = th - aisleStep / 2, off = a - Math.round(a / aisleStep) * aisleStep;
      if (Math.abs(off) * s < 0.75) { last = ''; continue; }
      // The near stands' front row stays clear in front of the floor, so the crowd never hides the fight; the rows
      // behind it show over the near wall, below the floor's edge, either side of the passage.
      if (v > 0 && v / s > 0.7 && (t === 0 || Math.abs(u) < ROOM.passage! + 0.6)) { last = ''; continue; }
      if (v < 0 && Math.abs(u) < ROOM.box! + 0.5 && t < 2) { last = ''; continue; }
      if (rand() < EMPTY) { last = ''; continue; }
      let below = '', gap = Infinity;
      for (const f of ahead) {
        const d = Math.abs(Math.atan2(Math.sin(f.th - th), Math.cos(f.th - th)));
        if (d < gap) { gap = d; below = f.sprite; }
      }
      const pick = FANS.filter(f => f !== last && f !== below), sprite = pick[Math.floor(rand() * pick.length)];
      seat(sprite, s, th, z);
      row.push({ th, sprite });
      last = sprite;
    }
    ahead = row;
  }
  // The loge's guests.
  const boxS = R.R1 + ROOM.tier * 1.1, boxZ = R.tierTop(1);
  for (const [u, sprite] of [[-1.3, 'stella'], [0, 'prism'], [1.3, 'ryth']] as const) seat(sprite, boxS, Math.atan2(-Math.sqrt(boxS * boxS - u * u), u), boxZ, true);

  // ------------------------------------------------ the loge's canopy
  {
    const wpx = Math.round(ROOM.box! * 2 * P) - 4, frontS = R.R1 + 0.15, backS = R.R1 + 2 * ROOM.tier - 0.2;
    const depth = Math.round((backS - frontS) * K * P), tall = Math.round(2.3 * P);
    const c = canopyTexture(wpx, depth, tall), p = at(frontS, -Math.PI / 2, R.tierTop(1));
    const s = artSprite(c.texture, c.ax, c.ay);
    s.position.set(snap(p.x) * B, snap(p.y) * B);
    s.zIndex = p.gy * B + 2;
    sorted.addChild(s);
  }

  // ------------------------------------------------ the gallery: statues in its arches, banners on its piers, the tablet
  {
    const n = Math.max(4, Math.round((2 * Math.PI * R.R2) / ROOM_STYLE.galleryBay)), floorZ = R.tierTop(ROOM.tiers - 1) + 4;
    const blue = bannerTexture(BLUE), red = bannerTexture(TERRA);
    const heroes = ['prism', 'stella', 'ryth', 'marcella', 'varg', 'willow', 'ren', 'vendetta', 'xayah', 'cassi', 'tavi', 'issac'];
    let hero = 0;
    for (let q = 0; q < n; q++) {
      const th = (q * 2 * Math.PI) / n;
      if (Math.sin(th) > -0.25) continue;
      const p = at(R.R2 + 0.02, th, floorZ);
      if (q % 2 === 0 && Math.abs(p.x - ROOM.cx) > 3) {
        const frame = atlases.sprite('characters', heroes[hero++ % heroes.length], 0);
        const st = artSprite(statueTexture(frame), frame.anchorX, frame.anchorY, 40 / 0.7);
        if (Math.cos(th) > 0) st.scale.x *= -1;
        st.position.set(snap(p.x) * B, snap(p.y) * B);
        st.zIndex = p.gy * B - 2;
        sorted.addChild(st);
      }
      if (q % 3 === 1) {
        const pier = th + Math.PI / n, b = at(R.R2 + 0.02, pier, R.wallTop(pier) - 6);
        const s = artSprite(q % 2 ? blue : red, 4, 0);
        s.position.set(snap(b.x) * B, snap(b.y) * B);
        s.zIndex = b.gy * B - 1;
        sorted.addChild(s);
      }
    }
    const tab = tabletTexture('PANTHEON'), p = at(R.R2 + 0.02, -Math.PI / 2, R.wallTop(-Math.PI / 2) - 7);
    const s = artSprite(tab, tab.width / 2, 0);
    s.position.set(snap(p.x) * B, snap(p.y) * B);
    s.zIndex = p.gy * B;
    sorted.addChild(s);
  }

  // ------------------------------------------------ fire
  const rim = R.R0 + ROOM.podium * 0.5;
  const onRim = (u: number) => Math.atan2(-Math.sqrt(rim * rim - u * u), u);
  const rimAngles = [onRim(-(ROOM.gate! + 0.45)), onRim(ROOM.gate! + 0.45), ...[-155, -125, -55, -25, 168, 12].map(d => (d * Math.PI) / 180)];
  const rimTorchAngles = RIM_TORCHES.map(d => (d * Math.PI) / 180);
  const washFrom = [...rimAngles.map(th => ({ th, w: 1 })), ...rimTorchAngles.map(th => ({ th, w: RIM_TORCH }))];
  const night = new Night(
    ctx.renderer, art.night, bakeWash(art.lit, washFrom.map(({ th, w }) => ({ u: rim * Math.cos(th), v: rim * Math.sin(th), w }))), B / P,
    { always: atlases.sprite('characters', 'prism', 0).texture.source, grey: atlases.sprite('effects', 'smoke', 0).texture.source },
  );
  // Smoke and embers draw over the dark in their own colours (the dark would take smoke into the stone behind it),
  // and give no light of their own.
  const sparks = new Container();
  ctx.over.addChild(night.overlay, night.effects, sparks);
  const fires: Fire[] = [];
  const brazier = brazierTexture();
  const glowTex = glowTexture(46, 30, 4, 1.5);
  const poolTex = {
    brazier: fireTexture(Math.round(POOLS.brazier.rx * P), Math.round(POOLS.brazier.ry * P)),
    torch: fireTexture(Math.round(POOLS.torch.rx * P), Math.round(POOLS.torch.ry * P)),
  };
  /** A fire whose base (the flame's foot) is at (x, y) in tiles, drawn at `zIndex`, standing on the ground at `gy`. */
  const fire = (x: number, y: number, gy: number, zIndex: number, torch: boolean, frames: Texture[], size: number) => {
    const flame = artSprite(frames[0], (frames[0].width - 1) / 2, frames[0].height - 1);
    flame.position.set(snap(x) * B, snap(y) * B);
    flame.zIndex = zIndex + 0.1;
    sorted.addChild(flame);
    const f: Fire = {
      flame, frames, glow: null, torch, phase: hash(fires.length, 7, ROOM.seed), seed: fires.length,
      x: snap(x) * B, y: snap(y) * B, z: zIndex, size, gx: x * B, gy: gy * B, floor: 0,
      lamp: night.lamp(poolTex[torch ? 'torch' : 'brazier'], frames[0]),
      lit: torch ? 0 : 1, flick: 1, catchAt: Infinity, outAt: Infinity, puffAt: 0, emberAt: 0,
    };
    f.lamp.core!.anchor.copyFrom(flame.anchor);
    f.lamp.core!.position.set(Math.round(f.x / (B / P)), Math.round(f.y / (B / P)));
    if (torch) flame.visible = false;
    fires.push(f);
    return f;
  };
  /** A brazier with its feet at (x, y) in tiles: its fire, and its light pooled round its feet by day. */
  const light = (x: number, y: number, gy: number, zIndex: number) => {
    const b = artSprite(brazier, 6, 15);
    b.position.set(snap(x) * B, snap(y) * B);
    b.zIndex = zIndex;
    sorted.addChild(b);
    const f = fire(x, y - 11 / P, gy, zIndex, false, flameFrames(8, fires.length * 3 + 1), 1);
    const glow = new Sprite(glowTex);
    glow.anchor.set(0.5);
    glow.scale.set(B / P);
    glow.tint = 0xffa860;
    glow.blendMode = 'add';
    // On whatever it stands on, round its feet: drawn just under it, so it lights the stone it stands on and
    // anything behind, but nothing in front.
    glow.position.set(snap(x) * B, (snap(y) + 0.12) * B);
    glow.zIndex = zIndex - 0.05;
    sorted.addChild(glow);
    f.glow = glow;
  };
  for (const th of rimAngles) {
    const p = at(rim, th, R.hp), south = Math.sin(th) > 0;
    light(p.x, p.y, p.gy, south ? FRONT_Z + 1 + p.gy : p.gy * B);
  }
  for (const f of fires) f.floor = 1;
  // Torches round the rim between them, dark by day: with the braziers, what lights the floor at night.
  {
    const post = torchTexture(9, false);
    rimTorchAngles.forEach((th, q) => {
      const p = at(rim, th, R.hp), zi = Math.sin(th) > 0 ? FRONT_Z + 1 + p.gy : p.gy * B;
      const sp = artSprite(post, 2.5, post.height - 1);
      sp.position.set(snap(p.x) * B, snap(p.y) * B);
      sp.zIndex = zi;
      sorted.addChild(sp);
      fire(p.x, p.y - (post.height - 1.5) / P, p.gy, zi, true, flameFrames(8, 90 + q, 7, 10), 0.72).floor = RIM_TORCH;
    });
  }
  // A pair outside the gate, on the plaza.
  for (const side of [-1, 1]) {
    const u = side * (ROOM.passage! + 0.55), s = R.R3 + 0.5, th = Math.atan2(Math.sqrt(s * s - u * u), u), p = at(s, th, 0);
    light(p.x, p.y, p.gy, p.gy * B);
  }
  // Torches in the stands: in sconces on the gallery's piers round the far side, between the banners, and on posts
  // along the near wall's top. Dark by day.
  {
    const sconce = torchTexture(8, true), post = torchTexture(13, false);
    const n = Math.max(4, Math.round((2 * Math.PI * R.R2) / ROOM_STYLE.galleryBay)), z = R.tierTop(ROOM.tiers - 1) + 17;
    for (let q = 0; q < n; q++) {
      const pier = ((q * 2 * Math.PI) / n) + Math.PI / n;
      if (q % 3 !== 2 || Math.sin(pier) > -0.12) continue;
      const p = at(R.R2 + 0.02, pier, z), sp = artSprite(sconce, 2.5, 0);
      sp.position.set(snap(p.x) * B, snap(p.y) * B);
      sp.zIndex = p.gy * B - 1;
      sorted.addChild(sp);
      fire(p.x, p.y + 0.5 / P, p.gy, p.gy * B - 1, true, flameFrames(8, 40 + q, 7, 10), 0.72);
    }
    for (const deg of [36, 62, 118, 144]) {
      const th = (deg * Math.PI) / 180, p = at((R.R2 + R.R3) / 2, th, R.wallTop(th)), zi = FRONT_Z + 1 + p.gy;
      const sp = artSprite(post, 2.5, post.height - 1);
      sp.position.set(snap(p.x) * B, snap(p.y) * B);
      sp.zIndex = zi;
      sorted.addChild(sp);
      fire(p.x, p.y - (post.height - 1.5) / P, p.gy, zi, true, flameFrames(8, 70 + deg, 7, 10), 0.72);
    }
  }

  // Smoke off every fire at night, and now and then an ember.
  const puffs: Puff[] = [];
  // The visualiser's smoke puffs, small: a wisp, not a cloud.
  const smoke = [0, 2].map(r => atlases.sprite('effects', 'smoke', r).texture);
  const puff = (f: Fire, ember: boolean) => {
    let s: Sprite;
    if (ember) { s = new Sprite(Texture.WHITE); s.setSize(B / P, B / P); s.tint = 0xffb85a; }
    else { s = new Sprite(smoke[Math.floor(Math.random() * 2)]); s.anchor.set(0.5); s.tint = SMOKE[0]; }
    sparks.addChild(s);
    const y = f.y - f.size * 9 * (B / P);
    puffs.push({
      s, x: f.x + (Math.random() - 0.5) * 3 * f.size, y, age: 0, phase: Math.random() * 6.3, ember, size: f.size,
      vx: (Math.random() - 0.5) * 0.08 * B, vy: -(ember ? 0.9 + Math.random() * 0.5 : 0.5 + Math.random() * 0.2) * B,
      life: ember ? 0.7 + Math.random() * 0.5 : 2.4 + Math.random() * 1.2,
    });
  };
  const snapPx = (v: number) => Math.round(v / (B / P)) * (B / P);

  // ------------------------------------------------ the trophy
  const centre = { x: Math.floor(ROOM.cx), y: Math.floor(ROOM.cy) };
  const prize = trophy(atlases, sorted, shadows, centre, { x: ROOM.cx * B, y: (centre.y + 0.72) * B });
  let trophyAt = -1, nightOn = false;

  // ------------------------------------------------ motion
  let waveAt = 6, cheerAt = -1;
  const scene: RoomScene = {
    // The floor's southmost tile, at the passage's mouth.
    entry: { x: Math.floor(ROOM.cx), y: southmost(Math.floor(ROOM.cx)), facing: 1 },
    camera: {
      // Over the floor: at the south door the view shows little else; at the north rim it takes in the stands.
      hold: { x0: (ROOM.cx - 6) * B, y0: (ROOM.cy - R.R0 * K - 3) * B, x1: (ROOM.cx + 6) * B, y1: (ROOM.cy + 3.6) * B },
      // Clear of the ability bar along the bottom.
      margin: 3 * B,
      bounds: { x0: 0, y0: 0.4 * B, x1: ROOM.width * B, y1: (ROOM.height - 0.5) * B },
    },
    update({ dt, time, view }) {
      // The wave: a band of the crowd on its feet sweeping round the stands.
      if (time > waveAt + WAVE_LAP) waveAt = time + WAVE_EVERY * (0.7 + 0.6 * hash(Math.floor(time), 3, 1));
      const wave = time >= waveAt ? ((time - waveAt) / WAVE_LAP) * 2 * Math.PI - Math.PI : NaN;
      for (const f of fans) {
        if (f.x < view.x0 - B || f.x > view.x1 + B || f.y < view.y0 - B || f.y > view.y1 + 3 * B) continue;
        if (f.hopAt < 0 && Math.random() < dt * 0.05) { f.hopAt = time; f.hopFor = 0.32 + Math.random() * 0.12; f.hop = 0.12; }
        if (!Number.isNaN(wave) && f.hopAt < 0) {
          const d = Math.atan2(Math.sin(f.th - wave), Math.cos(f.th - wave));
          if (d > 0 && d < 0.12) { f.hopAt = time; f.hopFor = 0.5; f.hop = 0.22; }
        }
        if (cheerAt >= 0 && f.hopAt < 0 && time >= cheerAt + f.phase * 0.5 && time < cheerAt + 0.6 && Math.random() < 0.6) {
          f.hopAt = time; f.hopFor = 0.36; f.hop = 0.16;
        }
        let lift = 0;
        if (f.hopAt >= 0) {
          const t = (time - f.hopAt) / f.hopFor;
          if (t >= 1) f.hopAt = -1;
          else lift = Math.sin(Math.PI * t) * f.hop * B;
        }
        f.body.position.y = f.y - lift;
        f.body.breathe(time / f.period + f.phase);
      }
      if (cheerAt >= 0 && time > cheerAt + 0.6) cheerAt = -1;

      // Fighters on the floor cast shadows from the braziers round it, which flicker as their fires do.
      const bodies: LitBody[] = ctx.bodies().filter(b => b.fighter && isFloor(Math.floor(b.x / B), Math.round(b.y / B - 0.72)));
      const sources: FireLight[] = [];
      let washPower = 0;
      // The wash follows the rim's fires as they catch and flicker, and a slow draught that stirs them all.
      const draught = 1 + 0.12 * (valueNoise(time * 0.6, 3, 59) - 0.5);
      let washFull = 0;
      for (const f of fires) {
        f.flick = flicker(time, f.seed) * draught;
        if (!f.floor) continue;
        sources.push({ gx: f.gx, gy: f.gy, power: f.floor * f.flick * f.lit, flick: f.flick });
        washPower += f.floor * f.flick * f.lit;
        washFull += f.floor;
      }
      washPower /= washFull;
      night.update(dt, bodies, sources, washPower, (x, y) => SPOT_PULL * spotAt(x / B - ROOM.cx, (y / B - ROOM.cy) / K));
      const dark = night.level;
      for (const f of fires) {
        const t = time * 9 + f.phase * 8;
        f.flame.texture = f.frames[Math.floor(t) % f.frames.length];
        // A torch catches with a flare and dies down to a gutter; eased both ways.
        if (f.torch) {
          const want = time >= f.outAt ? 0 : time >= f.catchAt ? 1 : 0, was = f.lit;
          f.lit = want > f.lit ? Math.min(1, f.lit + dt / 0.45) : Math.max(0, f.lit - dt / 0.7);
          if (was > 0 && f.lit === 0) { f.catchAt = f.outAt = Infinity; for (let i = 0; i < 4; i++) puff(f, false); }
          f.flame.visible = f.lit > 0.02;
          const k = Math.sin((f.lit * Math.PI) / 2);
          f.flame.scale.set((B / P) * k, (B / P) * k);
        }
        // The light flickers with the fire, eased rather than stepped; by night the pool takes over from the day's glow.
        if (f.glow) f.glow.alpha = 0.16 * f.flick * (1 - dark);
        const flare = f.torch && time >= f.catchAt ? 0.6 * Math.max(0, 1 - (time - f.catchAt) / 0.6) : 0;
        const pool = POOLS[f.torch ? 'torch' : 'brazier'];
        f.lamp.pool.alpha = f.lit * pool.alpha * (f.flick + flare);
        // Its reach breathes with it too, so the light's edge moves over the stone as firelight does.
        f.lamp.pool.scale.set(1 + 0.4 * (f.flick - 1));
        // The pool centres a little under the flame, where its light falls, and wavers by an art pixel as it flickers.
        const jx = Math.round((valueNoise(time * 2.7, f.seed, 47) - 0.5) * 2.6), jy = Math.round((valueNoise(time * 2.3, f.seed, 53) - 0.5) * 1.6);
        f.lamp.pool.position.set(Math.round(f.x / (B / P)) + jx, Math.round(f.y / (B / P)) + Math.round(f.size * 0.5 * P) + jy);
        f.lamp.core!.texture = f.flame.texture;
        f.lamp.core!.scale.set(f.flame.scale.x / (B / P), f.flame.scale.y / (B / P));
        f.lamp.core!.visible = f.flame.visible;
        if (dark < 0.05 || f.lit < 0.5) continue;
        if (f.x < view.x0 || f.x > view.x1 || f.y < view.y0 || f.y > view.y1 + B) continue;
        if (time >= f.puffAt) { puff(f, false); f.puffAt = time + (0.2 + Math.random() * 0.25) / f.size; }
        if (time >= f.emberAt) { if (f.emberAt) puff(f, true); f.emberAt = time + 2.5 + Math.random() * 4; }
      }
      // Smoke rises, slowing, swaying and spreading as it thins: dark against the firelit stone, gone in the dark above.
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        const n = p.age / p.life;
        if (n >= 1) { p.s.destroy(); puffs.splice(i, 1); continue; }
        p.vy *= Math.exp(-dt * (p.ember ? 1.6 : 0.35));
        p.x += (p.vx + (p.ember ? 0.25 : 0.12) * B * Math.sin(p.age * 2.2 + p.phase) * Math.min(1, n * 3) + 0.07 * B * n) * dt;
        p.y += p.vy * dt;
        p.s.position.set(snapPx(p.x), snapPx(p.y));
        if (!p.ember) p.s.scale.set((B / 40) * (0.7 + 0.9 * n) * Math.sqrt(p.size));
        p.s.alpha = p.ember
          ? (1 - n) * (0.65 + 0.35 * Math.sin(p.age * 31 + p.phase))
          : 0.3 * Math.min(1, p.age / 0.4) * Math.min(1, (1 - n) / 0.65) * dark;
        if (!p.ember) p.s.tint = mixColor(SMOKE[0], SMOKE[1], Math.min(1, n * 1.6));
      }
      if (trophyAt >= 0 && time >= trophyAt && ctx.world.walkable(centre.x, centre.y) && !ctx.blocked(centre.x, centre.y)) {
        trophyAt = -1;
        // Its tile is taken from the start of the drop, so no one walks under it.
        const e = ctx.world.add({ sprite: 'trophy', x: centre.x, y: centre.y });
        prize.drop(time, () => {
          ctx.shake(0.16);
          scene.roar!();
          e.label = 'Statue of Prism';
          e.lines = TROPHY_LINES;
          ctx.refresh();
        });
      }
      prize.update(time, dt);
    },
    cheer() { if (cheerAt < 0) cheerAt = ctx.time(); },
    // A boss keeps to the floor, out of the passage.
    arena: isFloor,
    roar() {
      const t = ctx.time();
      cheerAt = t;
      // A wave now, unless one is already going round.
      if (t < waveAt || t > waveAt + WAVE_LAP) waveAt = t;
    },
    effectLayer: () => (night.on ? night.effects : null),
    fighterFilter: () => (night.level > 0.001 ? night.lift : null),
    darkness: () => night.level,
    night(on, instant = false) {
      if (on === nightOn && !instant) return;
      nightOn = on;
      const now = ctx.time();
      night.set(on, instant, on ? 0.35 : 0.9);
      for (const f of fires) {
        if (!f.torch) continue;
        if (instant) { f.lit = on ? 1 : 0; f.catchAt = on ? now - 1 : Infinity; f.outAt = Infinity; f.flame.visible = on; continue; }
        // They catch in a sweep from the loge round both sides to the near wall, and go out in no order.
        const th = Math.atan2((f.y / B - ROOM.cy) / K, f.x / B - ROOM.cx), from = Math.abs(Math.atan2(Math.sin(th + Math.PI / 2), Math.cos(th + Math.PI / 2)));
        if (on) { f.catchAt = now + CATCH_AFTER + (from / Math.PI) * CATCH_SWEEP + Math.random() * 0.15; f.outAt = Infinity; }
        else f.outAt = now + 1 + Math.random() * 1.4;
      }
    },
    trophy() { if (trophyAt < 0) trophyAt = ctx.time() + TROPHY_AFTER; },
    focus: () => prize.framing(ctx.time()),
  };
  console.debug(`coliseum painted in ${Math.round(performance.now() - t0)} ms`);
  return scene;
}

// ---------------------------------------------------------------- the building outside

/** A pennant's loop of frames, 9 by 12 art pixels at the building's scale: a pole and a flag rippling off it. */
function pennantFrames(n: number, color: number[]): Texture[] {
  return Array.from({ length: n }, (_, f) => pixels(9, 12, set => {
    for (let y = 0; y < 12; y++) set(0, y, y === 0 ? GOLD[1] : GOLD[3]);
    for (let x = 1; x < 9; x++) {
      const wave = Math.round(Math.sin((x / 8) * 2.4 * Math.PI - (f / n) * 2 * Math.PI) * (x / 8) * 1.4);
      const len = 5 - Math.floor(x / 4);
      for (let j = 0; j < len; j++) set(x, 1 + wave + j + Math.floor(x / 5), color[j === 0 ? 1 : j === len - 1 ? 3 : 2]);
    }
  }));
}

let buildingArt: { body: Texture; shadow: Texture; flags: Texture[][]; glow: Texture } | null = null;

/** The coliseum outside: its body, sorted with the sprites, the shadow and light it casts on the ground, its pennants. */
export function coliseumBuilding(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  const g = BUILDING, r = rings(g);
  if (!buildingArt) {
    const art = paintAmphitheatre(g, BUILDING_STYLE);
    buildingArt = {
      body: canvasTexture(art.base), shadow: canvasTexture(art.shadow),
      flags: [pennantFrames(10, BLUE), pennantFrames(10, TERRA)], glow: glowTexture(39, 18, 3, 1.4),
    };
  }
  const art = buildingArt;
  // The footprint's middle is the arena's.
  const ox = (e.x + (e.w ?? 1) / 2 - g.cx) * B, oy = (e.y + (e.h ?? 1) / 2 - g.cy) * B;
  const body = new Container(), shadow = new Container();
  const walls = artSprite(art.body, 0, 0, g.P), cast = artSprite(art.shadow, 0, 0, g.P);
  body.addChild(walls);
  shadow.addChild(cast);
  body.position.set(ox, oy);
  shadow.position.set(ox, oy);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  // Torchlight spilling from the gate onto the ground before it.
  const glow = new Sprite(art.glow);
  glow.anchor.set(0.5);
  glow.scale.set(B / ART_RES);
  glow.tint = 0xffb45a;
  glow.blendMode = 'add';
  glow.position.set(g.cx * B, (g.cy + r.R3 * g.k + 0.15) * B);
  shadow.addChild(glow);
  // Pennants round the top of the wall, on the far half where they stand clear of it.
  const flags: { s: Sprite; frames: Texture[]; phase: number }[] = [];
  [-165, -140, -115, -90, -65, -40, -15].forEach((deg, i) => {
    const th = (deg * Math.PI) / 180, top = r.wallTop(th);
    const x = g.cx + r.R3 * 0.97 * Math.cos(th), y = g.cy + r.R3 * 0.97 * Math.sin(th) * g.k - top / g.P;
    const frames = art.flags[i % 2], s = artSprite(frames[0], 0, 11, g.P);
    s.position.set(Math.round(x * g.P) * (B / g.P), Math.round(y * g.P) * (B / g.P));
    body.addChildAt(s, 0);
    flags.push({ s, frames, phase: i * 0.37 });
  });
  return {
    body, shadow,
    update(time) {
      for (const f of flags) f.s.texture = f.frames[Math.floor((time * 0.9 + f.phase) * f.frames.length) % f.frames.length];
      glow.alpha = 0.2 + 0.04 * Math.sin(time * 4.7) + 0.025 * Math.sin(time * 7.9);
    },
  };
}
