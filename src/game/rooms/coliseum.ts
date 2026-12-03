import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { Body } from '../breath';
import { B } from '../foliage';
import { bayer, FOOT_OFFSET, footSize, footTexture, glowTexture } from '../fx/pixel';
import { ART_RES } from '../landmask';
import { hash, mixColor, rng, valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, World, type Entity } from '../world';
import { BLUE, GOLD, paintAmphitheatre, ringBays, rings, STONE, TERRA, type Geometry, type Style } from './amphitheatre';
import { HALL_ENTRY } from './hall';
import type { RoomContext, RoomScene } from './index';
import { fireTexture, FIRE_DEEP, FIRE_HOT, flicker, type FireLight, type Lamp, type LightFrame, type LitBody } from './night';
import { banner, brazier, canopy, flameFrames, middle, pennantFrames, placeX, statue, tablet, torch } from './props';
import { trophy } from './trophy';
import { packTextures } from '../sheet';
import { cut, SpritePool } from '../fx/pool';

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
export const ROOM_STYLE: Style = { mini: false, storeys: [30, 28, 28], bay: 1.3, galleryBay: 1.25, aisles: 30 };

/** The building outside: the same plan at 40 art pixels a tile (the characters' scale) on a 3 by 3 footprint. */
export const BUILDING: Geometry = {
  P: 40, width: 8.1, height: 6, cx: 2.55, cy: 4.1, k: 0.68,
  floor: 0.82, podium: 0.08, tiers: 5, tier: 0.2, gallery: 0.26, plaza: 3.9,
  podiumH: 0.22, tierH: 0.24, galleryH: 0.45,
  cliff: 0, seed: 12,
};
export const BUILDING_STYLE: Style = { mini: true, storeys: [21, 20, 16], bay: 0.48, galleryBay: 0.39, aisles: 0, mainGate: true };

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
/**
 * The north gate, under the loge, opens onto the hall of banners once Mite is beaten: `after` seconds once the
 * trophy has settled (the camera free of it), its portcullis rising for `rise` seconds. Its tiles: the row north of
 * the floor's northmost, `width` wide about the axis, whose arch is too low to stand in: the step into it goes `reach`
 * of the way as the iris closes.
 */
const GATE = { after: 0.5, rise: 1.9, width: 3, reach: 0.3 };
/** Seconds the camera eases onto the gate, and back off it once it is open. */
const GATE_LOOK = { in: 0.8, hold: 0.5, out: 1.3 };
/** The trophy's plaque, read on inspecting it. */
export const TROPHY_LINES = [
  'Pantheon: Champions of Cambridge Battlecode Autumn 2026.',
  'Mite beat us 11–10 in the upper bracket. We met them again in the grand final and won 12–9, then 14–7 after the bracket reset.',
  'Someone has scratched "prism best fih" into the stone.',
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

/** A sprite of art pixels at `scale` art pixels a tile, its anchor in texels. */
function artSprite(t: Texture, ax: number, ay: number, scale = P): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / scale);
  return s;
}

/** A prop `width` texels wide, anchored at its middle (`middle`), centred over `x` tiles: world pixels, on the art grid. */
const propX = (x: number, width: number, scale = P) => (placeX(x * scale, width) / scale) * B;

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
  const fu = fires.map(f => f.u), fv = fires.map(f => f.v), fw = fires.map(f => f.w), n = fires.length;
  const sum = (u: number, v: number) => {
    let t = 0;
    for (let i = 0; i < n; i++) { const a = u - fu[i], b = v - fv[i]; t += fw[i] / (1 + (a * a + b * b) / (WASH_HALF * WASH_HALF)); }
    return t;
  };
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
  const aisleStep = (ROOM_STYLE.aisles * Math.PI) / 180;
  const seat = (sprite: string, s: number, th: number, z: number, vip = false) => {
    const p = at(s, th, z), frame = atlases.sprite('characters', sprite, 0), body = new Body(sprite, frame);
    // The same test as the front layer's stone (v > 0): any fan on that side must draw over it.
    const south = Math.sin(th) > 0;
    const x = snap(p.x) * B, y = snap(p.y) * B, ft = footSize(frame.width);
    // Facing the floor.
    body.scale.set((Math.cos(th) > 0.2 ? -1 : Math.cos(th) < -0.2 ? 1 : rand() < 0.5 ? 1 : -1) * (B / 40), B / 40);
    body.position.set(x, y);
    body.zIndex = south ? FRONT_Z + 1 + p.gy : p.gy * B + (vip ? 1 : 0);
    sorted.addChild(body);
    // The pixel foot shadow every body has, centred on an art pixel.
    const foot = new Sprite(footTexture(ft.rx, ft.ry, 1)), px = B / P;
    foot.anchor.set(0.5);
    foot.scale.set(px);
    foot.tint = 0x0a0b10;
    foot.alpha = south ? 0.2 : 0.3;
    foot.position.set((Math.floor((x + B * FOOT_OFFSET.x) / px) + 0.5) * px, (Math.floor((y + B * FOOT_OFFSET.y) / px) + 0.5) * px);
    shadows.addChild(foot);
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
    // Odd, to centre on the room's axis, a pixel's middle.
    const wpx = (Math.round(ROOM.box! * 2 * P) - 4) | 1, frontS = R.R1 + 0.15, backS = R.R1 + 2 * ROOM.tier - 0.2;
    const depth = Math.round((backS - frontS) * K * P), tall = Math.round(2.3 * P);
    const c = canopy(wpx, depth, tall), p = at(frontS, -Math.PI / 2, R.tierTop(1));
    const s = artSprite(c.texture(), middle(c.w), c.h - 1);
    s.position.set(propX(p.x, c.w), snap(p.y) * B);
    s.zIndex = p.gy * B + 2;
    sorted.addChild(s);
  }

  // ------------------------------------------------ the gallery: statues in its arches, banners on its piers, the tablet
  {
    const n = ringBays(R.R2, ROOM_STYLE.galleryBay), floorZ = R.tierTop(ROOM.tiers - 1) + 4;
    const blue = banner(BLUE).texture(), red = banner(TERRA).texture();
    const heroes = ['prism', 'stella', 'ryth', 'marcella', 'varg', 'willow', 'ren', 'vendetta', 'xayah', 'cassi', 'tavi', 'issac'];
    let hero = 0;
    for (let q = 0; q < n; q++) {
      const th = (q * 2 * Math.PI) / n;
      if (Math.sin(th) > -0.25) continue;
      const p = at(R.R2 + 0.02, th, floorZ);
      if (q % 2 === 0 && Math.abs(p.x - ROOM.cx) > 3) {
        const frame = atlases.sprite('characters', heroes[hero++ % heroes.length], 0);
        const cut = statue(frame, 0.7), st = artSprite(cut.raster.texture(), cut.ax, cut.ay, 40);
        if (Math.cos(th) > 0) st.scale.x *= -1;
        st.position.set(propX(p.x, cut.raster.w, 40), Math.round(p.y * 40) * (B / 40));
        st.zIndex = p.gy * B - 2;
        sorted.addChild(st);
      }
      if (q % 3 === 1) {
        const pier = th + Math.PI / n, b = at(R.R2 + 0.02, pier, R.wallTop(pier) - 6);
        const s = artSprite(q % 2 ? blue : red, 4, 0);
        s.position.set(propX(b.x, 9), snap(b.y) * B);
        s.zIndex = b.gy * B - 1;
        sorted.addChild(s);
      }
    }
    const tab = tablet('PANTHEON'), p = at(R.R2 + 0.02, -Math.PI / 2, R.wallTop(-Math.PI / 2) - 7);
    const s = artSprite(tab.texture(), middle(tab.w), 0);
    s.position.set(propX(p.x, tab.w), snap(p.y) * B);
    s.zIndex = p.gy * B;
    sorted.addChild(s);
  }

  // ------------------------------------------------ fire
  const rim = R.R0 + ROOM.podium * 0.5;
  const onRim = (u: number) => Math.atan2(-Math.sqrt(rim * rim - u * u), u);
  const rimAngles = [onRim(-(ROOM.gate! + 0.45)), onRim(ROOM.gate! + 0.45), ...[-155, -125, -55, -25, 168, 12].map(d => (d * Math.PI) / 180)];
  const rimTorchAngles = RIM_TORCHES.map(d => (d * Math.PI) / 180);
  const washFrom = [...rimAngles.map(th => ({ th, w: 1 })), ...rimTorchAngles.map(th => ({ th, w: RIM_TORCH }))];
  // Fighters on the floor cast shadows from the braziers round it, as `update` leaves them each frame.
  const lightFrame: LightFrame & { fires: FireLight[] } = {
    fires: [], wash: 0, overhead: (x, y) => SPOT_PULL * spotAt(x / B - ROOM.cx, (y / B - ROOM.cy) / K),
  };
  const night = ctx.light({
    ambient: art.night, wash: bakeWash(art.lit, washFrom.map(({ th, w }) => ({ u: rim * Math.cos(th), v: rim * Math.sin(th), w }))), px: B / P,
    // Day until the bracket reset (`night`).
    dark: false,
    // Painted as a heightfield, the fight out on the open floor: the fighters take the light map under each of their
    // pixels, as the stone round them does.
    fighters: 'map',
    frame: () => lightFrame,
  });
  // Smoke and embers draw over the dark in their own colours (the dark would take smoke into the stone behind it),
  // and give no light of their own.
  // Its own render group: they come and go every few frames, rebuilding only its draw order, not the room's.
  const sparks = new Container({ isRenderGroup: true });
  ctx.over.addChild(sparks);
  const fires: Fire[] = [];
  const bowl = brazier(), brazierTex = bowl.texture();
  const glowTex = glowTexture(46, 30, 4, 1.5);
  const poolTex = {
    brazier: fireTexture(Math.round(POOLS.brazier.rx * P), Math.round(POOLS.brazier.ry * P)),
    torch: fireTexture(Math.round(POOLS.torch.rx * P), Math.round(POOLS.torch.ry * P)),
  };
  /**
   * A fire whose base (the flame's foot) is at (x, y) in tiles, drawn at `zIndex`, standing on the ground at `gy`;
   * over a prop `under` texels wide, centred as it is.
   */
  const fire = (x: number, y: number, gy: number, zIndex: number, torch: boolean, rasters: Raster[], size: number, under: number) => {
    const frames = packTextures(rasters.map(r => r.texture()));
    const flame = artSprite(frames[0], middle(frames[0].width), frames[0].height - 1);
    flame.position.set(propX(x, under), snap(y) * B);
    flame.zIndex = zIndex + 0.1;
    sorted.addChild(flame);
    const f: Fire = {
      flame, frames, glow: null, torch, phase: hash(fires.length, 7, ROOM.seed), seed: fires.length,
      x: flame.position.x, y: snap(y) * B, z: zIndex, size, gx: x * B, gy: gy * B, floor: 0,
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
    const b = artSprite(brazierTex, middle(bowl.w), bowl.h - 1);
    b.position.set(propX(x, bowl.w), snap(y) * B);
    b.zIndex = zIndex;
    sorted.addChild(b);
    const f = fire(x, y - 11 / P, gy, zIndex, false, flameFrames(8, fires.length * 3 + 1), 1, bowl.w);
    const glow = new Sprite(glowTex);
    glow.anchor.set(0.5);
    glow.scale.set(B / P);
    glow.tint = 0xffa860;
    glow.blendMode = 'add';
    // On whatever it stands on, round its feet: drawn just under it, so it lights the stone it stands on and
    // anything behind, but nothing in front.
    glow.position.set(propX(x, bowl.w) + B / P / 2, (Math.round((y + 0.12) * P) + 0.5) * (B / P));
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
    const post = torch(9, false), postTex = post.texture();
    rimTorchAngles.forEach((th, q) => {
      const p = at(rim, th, R.hp), zi = Math.sin(th) > 0 ? FRONT_Z + 1 + p.gy : p.gy * B;
      const sp = artSprite(postTex, middle(post.w), post.h - 1);
      sp.position.set(propX(p.x, post.w), snap(p.y) * B);
      sp.zIndex = zi;
      sorted.addChild(sp);
      fire(p.x, p.y - (post.h - 1.5) / P, p.gy, zi, true, flameFrames(8, 90 + q, 7, 10), 0.72, post.w).floor = RIM_TORCH;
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
    const sconce = torch(8, true), post = torch(13, false), sconceTex = sconce.texture(), postTex = post.texture();
    const n = ringBays(R.R2, ROOM_STYLE.galleryBay), z = R.tierTop(ROOM.tiers - 1) + 17;
    for (let q = 0; q < n; q++) {
      const pier = ((q * 2 * Math.PI) / n) + Math.PI / n;
      if (q % 3 !== 2 || Math.sin(pier) > -0.12) continue;
      const p = at(R.R2 + 0.02, pier, z), sp = artSprite(sconceTex, middle(sconce.w), 0);
      sp.position.set(propX(p.x, sconce.w), snap(p.y) * B);
      sp.zIndex = p.gy * B - 1;
      sorted.addChild(sp);
      fire(p.x, p.y + 0.5 / P, p.gy, p.gy * B - 1, true, flameFrames(8, 40 + q, 7, 10), 0.72, sconce.w);
    }
    for (const deg of [36, 62, 118, 144]) {
      const th = (deg * Math.PI) / 180, p = at((R.R2 + R.R3) / 2, th, R.wallTop(th)), zi = FRONT_Z + 1 + p.gy;
      const sp = artSprite(postTex, middle(post.w), post.h - 1);
      sp.position.set(propX(p.x, post.w), snap(p.y) * B);
      sp.zIndex = zi;
      sorted.addChild(sp);
      fire(p.x, p.y - (post.h - 1.5) / P, p.gy, zi, true, flameFrames(8, 70 + deg, 7, 10), 0.72, post.w);
    }
  }

  // Smoke off every fire at night, and now and then an ember.
  const puffs: Puff[] = [];
  // The visualiser's smoke puffs, small: a wisp, not a cloud.
  const smoke = [0, 2].map(r => atlases.sprite('effects', 'smoke', r).texture);
  // Reused as they go: the puffs from the smoke's sheet, the embers and the gate's grit plain white.
  const smokePool = new SpritePool(sparks), whitePool = new SpritePool(sparks);
  const puff = (f: Fire, ember: boolean) => {
    let s: Sprite;
    if (ember) { s = whitePool.take(Texture.WHITE); s.setSize(B / P, B / P); s.tint = 0xffb85a; }
    else { s = smokePool.take(smoke[Math.floor(Math.random() * 2)]); s.anchor.set(0.5); s.tint = SMOKE[0]; }
    const y = f.y - f.size * 9 * (B / P);
    puffs.push({
      s, x: f.x + (Math.random() - 0.5) * 3 * f.size, y, age: 0, phase: Math.random() * 6.3, ember, size: f.size,
      vx: (Math.random() - 0.5) * 0.08 * B, vy: -(ember ? 0.9 + Math.random() * 0.5 : 0.5 + Math.random() * 0.2) * B,
      life: ember ? 0.7 + Math.random() * 0.5 : 2.4 + Math.random() * 1.2,
    });
  };
  const snapPx = (v: number) => Math.round(v / (B / P)) * (B / P);

  // ------------------------------------------------ the north gate
  // Its portcullis and the light beyond it, over the painted opening and clipped to it; shut until Mite is beaten.
  const gateArt = art.gate!, px = B / P;
  const gateLayer = new Container(), gateMask = new Graphics();
  {
    const m = gateArt.mask.getContext('2d')!.getImageData(0, 0, gateArt.mask.width, gateArt.mask.height);
    for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
      if (!m.data[(y * m.width + x) * 4 + 3] || (x > 0 && m.data[(y * m.width + x - 1) * 4 + 3])) continue;
      let run = 1;
      while (x + run < m.width && m.data[(y * m.width + x + run) * 4 + 3]) run++;
      gateMask.rect((gateArt.x0 + x) * px, (gateArt.y0 + y) * px, run * px, px);
    }
    gateMask.fill(0xffffff);
  }
  ground.addChild(gateLayer, gateMask);
  gateLayer.mask = gateMask;
  // The hall's torchlight at the far end of the passage under the stands: a small arch, warm, faint at first.
  const beyond = artSprite(passageLight().texture(), 0, 0);
  const gateW = gateArt.mask.width, gateH = gateArt.mask.height;
  beyond.position.set((gateArt.x0 + Math.floor((gateW - 13) / 2)) * px, (gateArt.y0 + gateH - 13) * px);
  beyond.alpha = 0;
  const bars = artSprite(canvasTexture(gateArt.bars), 0, 0);
  bars.position.set(gateArt.x0 * px, gateArt.y0 * px);
  gateLayer.addChild(beyond, bars);
  // The light spilling out of it onto the floor in front, once open.
  const spill = new Sprite(glowTexture(30, 12, 4, 1.5));
  spill.anchor.set(0.5);
  spill.scale.set(px);
  spill.tint = 0xffb45a;
  spill.blendMode = 'add';
  spill.alpha = 0;
  const gateFoot = { x: ROOM.cx * B, y: (gateArt.y0 + gateH) * px };
  spill.position.set(gateFoot.x + px / 2, gateFoot.y + 6 * px);
  ground.addChild(spill);
  let gateRow = 0;
  while (!ctx.world.walkable(Math.floor(ROOM.cx), gateRow + 1)) gateRow++;
  const gateX0 = Math.floor(ROOM.cx) - (GATE.width >> 1);
  /** When the gate starts to rise (-1 until the trophy has settled), and whether it has finished. */
  let gateAt = -1, gateOpen = false, gateArrow: { dismiss(): void } | null = null;
  const grit: { s: Sprite; x: number; y: number; vy: number; until: number }[] = [];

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
    update({ dt, time, view, player }) {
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
      const bodies: LitBody[] = ctx.fighters().filter(b => isFloor(Math.floor(b.x / B), Math.round(b.y / B - 0.72)));
      const sources = lightFrame.fires;
      sources.length = 0;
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
      lightFrame.bodies = bodies;
      lightFrame.wash = washPower;
      // This frame's: night falls or lifts before the room's update, and the light map is drawn after it.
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
        if (n >= 1) { (p.ember ? whitePool : smokePool).give(p.s); cut(puffs, i); continue; }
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
      smokePool.tick(dt);
      whitePool.tick(dt);
      if (trophyAt >= 0 && time >= trophyAt && ctx.world.walkable(centre.x, centre.y) && !ctx.blocked(centre.x, centre.y)) {
        trophyAt = -1;
        // Its tile is taken from the start of the drop, so no one walks under it.
        const e = ctx.world.add({ sprite: 'trophy', x: centre.x, y: centre.y });
        prize.drop(time, () => {
          ctx.shake(0.16);
          scene.roar!();
          e.label = "Champions' Trophy";
          e.lines = TROPHY_LINES;
          ctx.refresh();
        });
      }
      prize.update(time, dt);
      updateGate(time, dt, player);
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
    won() {
      if (trophyAt >= 0 || gateOpen) return;
      ctx.world.add({ sprite: 'trophy', x: centre.x, y: centre.y, label: "Champions' Trophy", lines: TROPHY_LINES });
      prize.stand(ctx.time());
      // Long since risen: no rise, roar or look at it (`gateAt` stays unset).
      openGate();
    },
    focus: () => prize.framing(ctx.time()) ?? gateFocus(ctx.time()),
  };

  /** The camera on the gate from when the trophy lets it go, through the rise, and back. */
  function gateFocus(time: number) {
    if (gateAt < 0) return null;
    const s = time - (gateAt - GATE.after), end = GATE.after + GATE.rise + GATE_LOOK.hold;
    if (s < 0 || s > end + GATE_LOOK.out) return null;
    const weight = s < end ? smooth(s / GATE_LOOK.in) : 1 - smooth((s - end) / GATE_LOOK.out);
    return { x: gateFoot.x, y: gateFoot.y + B * 0.2, weight: 0.8 * weight };
  }

  /**
   * Once the trophy has settled the portcullis rises, eased, its bars sliding up into the masonry with grit falling
   * from the arch, the hall's light warming beyond; then the passage opens (an exit to the hall) under an arrow
   * that fades once the player goes through.
   */
  function updateGate(time: number, dt: number, player: { x: number; y: number }) {
    // Into the gate (a step that goes only partway): its arrow has done its work.
    if (gateArrow && player.y / B - 0.72 < gateRow + 1) { gateArrow.dismiss(); gateArrow = null; }
    for (let i = grit.length - 1; i >= 0; i--) {
      const g = grit[i];
      g.vy += 9 * B * dt;
      g.y += g.vy * dt;
      g.s.position.set(g.x, Math.round(g.y / px) * px);
      if (g.y >= g.until) { whitePool.give(g.s); cut(grit, i); }
    }
    if (gateAt < 0 && !gateOpen && prize.settledAt() >= 0) gateAt = prize.settledAt() + GATE.after;
    if (!gateOpen && (gateAt < 0 || time < gateAt)) return;
    if (!gateOpen) {
      const t = Math.min(1, (time - gateAt) / GATE.rise), e = smooth(t);
      bars.position.y = (gateArt.y0 - e * (gateH + 1)) * px;
      beyond.alpha = 0.35 + 0.65 * e;
      spill.alpha = 0.22 * e;
      // Grit shaken loose from the arch as the bars grind up.
      if (t < 0.85 && Math.random() < dt * 22) {
        const s = whitePool.take(Texture.WHITE);
        s.setSize(px, px);
        s.tint = Math.random() < 0.5 ? STONE[3] : STONE[5];
        const x = (gateArt.x0 + 2 + Math.floor(Math.random() * (gateW - 4))) * px;
        grit.push({ s, x, y: (gateArt.y0 + 1) * px, vy: 0, until: gateFoot.y + Math.random() * 3 * px });
      }
      if (time - dt < gateAt) { ctx.shake(0.05); scene.roar!(); }
      if (t < 1) return;
      ctx.shake(0.07);
      openGate();
    }
    // The light beyond breathes with its fires.
    beyond.alpha = 0.85 + 0.15 * flicker(time, 77);
    spill.alpha = 0.2 * flicker(time, 77);
  }

  /** The portcullis up for good: the passage walkable, an exit to the hall, and its arrow until the player goes through. */
  function openGate() {
    gateOpen = true;
    bars.visible = false;
    for (let x = gateX0; x < gateX0 + GATE.width; x++) ctx.world.set(x, gateRow, Tile.Ground);
    ctx.world.exits.push({ x0: gateX0, y0: gateRow, width: GATE.width, height: 1, to: HALL_ENTRY, reach: GATE.reach });
    gateArrow = ctx.marker(gateFoot, 'up', 'gate');
  }

  console.debug(`coliseum painted in ${Math.round(performance.now() - t0)} ms`);
  return scene;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * The far end of the passage under the stands, seen through the open gate: a small round-headed doorway 13 art
 * pixels across, lit warm by the hall's fires, brightest at its foot.
 */
function passageLight() {
  const r = new Raster(13, 13), w = 6.5;
  for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
    const dx = x + 0.5 - w, top = 6;
    const inside = Math.abs(dx) < 5 && (y >= top || (top - y) ** 2 + dx * dx < 25);
    if (!inside) continue;
    // Banded from its foot up, dithered at each seam.
    const v = (y / 12) * 3 + bayer(x, y) - 0.5;
    r.set(x, y, v > 2.2 ? GOLD[1] : v > 1.2 ? GOLD[2] : GOLD[3]);
  }
  return r;
}

// ---------------------------------------------------------------- the building outside

let buildingArt: { body: Texture; shadow: Texture; flags: Texture[][]; glow: Texture } | null = null;

/** The coliseum outside: its body, sorted with the sprites, the shadow and light it casts on the ground, its pennants. */
export function coliseumBuilding(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  const g = BUILDING, r = rings(g);
  if (!buildingArt) {
    const art = paintAmphitheatre(g, BUILDING_STYLE);
    buildingArt = {
      body: canvasTexture(art.base), shadow: canvasTexture(art.shadow),
      flags: [packTextures(pennantFrames(10, BLUE).map(r => r.texture())), packTextures(pennantFrames(10, TERRA).map(r => r.texture()))], glow: glowTexture(39, 18, 3, 1.4),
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
