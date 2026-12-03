import { Container, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import { bayer, glowTexture } from '../fx/pixel';
import { ChangeBag, succeeded, type Change } from '../lab/changes';
import { clamp, hash, valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, World, type Entity } from '../world';
import {
  AMBER, arc, barrel, consoleLamp, crate, dialNeedles, fireGrate, GAUGE_SWING, gaugeAngle, GEM, gearFrames, GOVERNOR, governorFrames, GREEN,
  hangingLamp, lampBulb, LEVER, leverFrames, machine, MACHINE, needleFrames, orbLit, pistonRod, teslaCoil, VIOLET, carboy, gasCylinder, type Glowing,
} from './apparatus';
import { BRONZE, DARK, GOLD } from './amphitheatre';
import type { RoomContext, RoomScene } from './index';
import { CW, CH, H, P, paintLab, W, type LabArt } from './laboratory';
import { fireTexture, FIRE_DEEP, FIRE_HOT, flicker } from './night';
import { labHouse } from './labhouse';
import { middle, placeX } from './props';
import { packTextures } from '../sheet';
import { sound } from '../../audio/sound';

/**
 * The lab: a cellar where our bot's changes were tried. Benches of glassware line its north wall under shelves of
 * bottles and a chalkboard; at its middle stands the machine. E at it runs it (gears turn, the piston pumps, the
 * gems' essence boils in its vat and runs down a coiled tube into a flask, the gauge's needle swings to the result)
 * and then shows one change we tested, with the win rate it scored: a clean finish for a change that won, a sputter
 * and a puff of smoke for one that didn't. Always dark: the light map (`night.ts`) takes its light from hanging
 * lamps, the vat, the glowing liquids in the glassware, a Tesla coil's sparks, and the machine's fire, orb and lamps.
 */

/** World pixels an art pixel. */
const PX = B / P;

/** Seconds the machine runs before it shows its result, and settles after. */
const RUN = 1.9, SETTLE = 1.2;
/** Frames a tooth of the gears turns through. */
const GEAR_FRAMES = 12;
/** The machine's foot (its body's bottom row) on the screen, and its body's top-left there, art pixels. */
const FOOT = 197, MX0 = placeX(CW / 2, MACHINE.w) - middle(MACHINE.w), MY0 = FOOT - (MACHINE.h - 1);
/** The coil's foot, art pixels. */
const COIL = { x: 262, foot: 171 };

/**
 * Light, in the light map's units (1 lights a surface fully): `power` at the source, falling to half at `half` art
 * pixels, gone by `reach`, in `color`; `z` its height, so faces turned toward it take more.
 */
interface Light { x: number; gy: number; z: number; power: number; half: number; reach: number; color: number[] }
const WARM = FIRE_DEEP.map((v, k) => (v + FIRE_HOT[k]) / 2), PINK = [1, 0.5, 0.92], DAY = [0.86, 0.92, 1], SPARK = [0.75, 0.8, 1];
/** The essence gone bad in a dud, by the same steps as `GEM`: a dull, sooty mauve. */
const MURK = [0x1d151d, 0x2b1f29, 0x3e2c37, 0x523b45, 0x6c5258];
/** The lab's ambient at full share: a cold, dim slate. */
const AMBIENT = [0.2, 0.22, 0.29];
/** The hanging lamps: where each hangs (its bulb's ground point and height), and whether it's the one going bad. */
const LAMPS = [
  { x: 58, gy: 212, z: 116, faulty: false },
  { x: 250, gy: 222, z: 128, faulty: true },
];

export function labWorld(): World {
  const w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, Tile.Wall);
  const floor = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.set(x, y, Tile.Ground); };
  floor(1, W - 1, 4, 11);
  floor(5, 8, 11, 12);
  w.exits.push({ x0: 5, y0: 11, width: 3, height: 1 });
  const block = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.set(x, y, Tile.Wall); };
  // Cramped: the bench along the north wall, the machine's back against it, the table and the coil either side of
  // the machine, and stock piled everywhere else, leaving a lane from the door, a strip before the machine's front
  // and a gap round each side of it.
  block(1, 12, 4, 5); block(4, 9, 5, 6);
  block(1, 3, 6, 8); block(10, 11, 6, 7); block(11, 12, 5, 8);
  block(1, 2, 8, 9); block(10, 12, 8, 9);
  block(1, 5, 9, 11); block(8, 12, 9, 11);
  w.add({ sprite: 'apparatus', x: 4, y: 6, w: 5, h: 2, label: 'Apparatus' });
  return w;
}

/**
 * What is drawn in front at each pixel, as ground rows it sorts at (-1 for nothing): `front` the room's lifted solids
 * (`north + 0.5`, as their sprites), `cover` the props stood in the light map (their foot).
 */
interface Depth { front: Float32Array; cover: Float32Array }

/** The lifted solids' depth, before any prop stands (`Depth`). */
function depthOf(art: LabArt): Depth {
  const front = new Float32Array(CW * CH).fill(-1);
  for (const o of art.occluders) {
    const w = o.canvas.width, h = o.canvas.height, d = o.canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = o.x0 + x, sy = o.y0 + y;
      if (d[(y * w + x) * 4 + 3] && sx >= 0 && sy >= 0 && sx < CW && sy < CH) front[sy * CW + sx] = Math.max(front[sy * CW + sx], o.north + 0.5);
    }
  }
  return { front, cover: new Float32Array(CW * CH).fill(-1) };
}

/**
 * The frames a prop stands for in the light map: its pixels on the ground row it stands on, faces turned south. Not
 * where a lifted solid in front of it covers it (`depth.front`): a crate against the low south wall doesn't light the
 * wall's top as its own face. Where it stands, it covers what glows behind it (`depth.cover`, `bakeWash`).
 */
function standUp(art: LabArt, depth: Depth, r: Raster, x0: number, y0: number, gy: number) {
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    if (r.get(x, y) < 0) continue;
    const sx = x0 + x, sy = y0 + y;
    if (sx < 0 || sy < 0 || sx >= CW || sy >= CH) continue;
    const i = sy * CW + sx;
    if (depth.front[i] > gy) continue;
    art.groundY[i] = gy; art.z[i] = Math.max(0, gy - sy); art.normal.set([0, 0.8, 0.6], i * 3); art.share[i] = 0.75;
    depth.cover[i] = Math.max(depth.cover[i], gy);
  }
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const easeOut = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 3;

/** The fixed lights baked over the art, each pixel by its distance from the light and how far it turns toward it. */
function bakeWash(art: LabArt, depth: Depth, lights: Light[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CW; c.height = CH;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(CW, CH), d = img.data, steps = 22;
  // A light reaches no pixel further from it across than its reach, as a distance is no less than that.
  const near = Array.from({ length: CW }, (_, px) => lights.filter(l => Math.abs(l.x - px) <= l.reach));
  for (let sy = 0; sy < CH; sy++) for (let px = 0; px < CW; px++) {
    const i = sy * CW + px, j = i * 4, gy = art.groundY[i];
    d[j + 3] = 255;
    if (gy < 0) continue;
    const z = art.z[i], nx = art.normal[i * 3], ny = art.normal[i * 3 + 1], nz = art.normal[i * 3 + 2];
    let r = 0, g = 0, b = 0;
    for (const l of near[px]) {
      const dy = l.gy - gy;
      if (Math.abs(dy) > l.reach) continue;
      const dx = l.x - px, dz = l.z - z, dist = l.z > 300 ? Math.hypot(dx, dy) : Math.hypot(dx, dy, dz);
      if (dist > l.reach) continue;
      const fall = (1 / (1 + (dist / l.half) ** 2)) * smooth((l.reach - dist) / (l.reach * 0.35));
      const turn = l.z > 300 ? 0.75 + 0.25 * nz : 0.45 + 0.55 * Math.max(0, (nx * dx + ny * dy + nz * dz) / (dist || 1));
      const v = l.power * fall * turn;
      r += v * l.color[0]; g += v * l.color[1]; b += v * l.color[2];
    }
    const m = Math.max(r, g, b);
    if (m <= 0) continue;
    // Whole steps of the brightest channel, dithered at each seam; the hue kept.
    const q = Math.max(0, Math.floor(Math.min(1, m) * steps + bayer(px, sy) - 0.5)) / steps, k = q / m;
    d[j] = Math.round(255 * r * k); d[j + 1] = Math.round(255 * g * k); d[j + 2] = Math.round(255 * b * k);
  }
  // What glows lights itself in full, where it shows: not behind a prop drawn in front of it (the amber cylinder on the
  // bench behind the machine's boiler). Painted glass sorts with the solid it stands on, or under everything.
  for (const p of art.glow) {
    const i = p.y * CW + p.x, j = i * 4;
    if (depth.cover[i] > (p.order ?? depth.front[i])) continue;
    d[j] = d[j + 1] = d[j + 2] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function ambientCanvas(art: LabArt): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CW; c.height = CH;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(CW, CH);
  for (let i = 0; i < CW * CH; i++) {
    const q = art.groundY[i] < 0 ? 0 : Math.round(art.share[i] * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = q;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** A sprite of art pixels with its anchor at texel (ax, ay), placed at art pixel (x, y). */
function art(t: Texture, ax: number, ay: number, x: number, y: number): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(PX);
  s.position.set(x * PX, y * PX);
  return s;
}

/** A canvas texture repainted in place, for the liquid that moves. */
class Painted {
  readonly canvas: HTMLCanvasElement;
  readonly texture: Texture;
  private readonly ctx: CanvasRenderingContext2D;
  readonly img: ImageData;
  constructor(readonly w: number, readonly h: number) {
    this.canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(w, h);
    this.texture = canvasTexture(this.canvas);
  }
  clear() { this.img.data.fill(0); }
  set(x: number, y: number, c: number, a = 255) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.img.data[i] = (c >> 16) & 255; this.img.data[i + 1] = (c >> 8) & 255; this.img.data[i + 2] = c & 255; this.img.data[i + 3] = a;
  }
  flush() { this.ctx.putImageData(this.img, 0, 0); this.texture.source.update(); }
}

export function buildLab(ctx: RoomContext): RoomScene {
  const { atlases, ground, sorted, shadows, over } = ctx;
  const t0 = performance.now();
  const room = paintLab(), depth = depthOf(room);
  ground.addChild(art(canvasTexture(room.base), 0, 0, 0, 0));
  for (const o of room.occluders) {
    const s = art(canvasTexture(o.canvas), 0, 0, o.x0, o.y0);
    // Sorted by the solid's front edge: whoever stands behind it is hidden by it.
    s.zIndex = (o.north + 0.5) * PX;
    sorted.addChild(s);
  }
  const shade = (x: number, y: number, rx: number, ry: number, alpha: number) => {
    const s = new Sprite(glowTexture(rx, ry, 3, 1.1));
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.tint = 0x050407;
    s.alpha = alpha;
    s.position.set((x + 0.5) * PX, (y + 0.5) * PX);
    shadows.addChild(s);
  };
  /** A raster standing with its foot's middle at art pixel (x, foot), sorted there. */
  const stand = (r: Raster, x: number, foot: number) => {
    const s = art(r.texture(), middle(r.w), r.h - 1, placeX(x, r.w), foot);
    s.zIndex = foot * PX;
    sorted.addChild(s);
    standUp(room, depth, r, placeX(x, r.w) - middle(r.w), foot - r.h + 1, foot);
    return s;
  };

  // ------------------------------------------------ the stock piled round the walls, and the coil
  /** Stacked `lift` art pixels up on what's under it, sorted with it. */
  const stack = (r: Raster, x: number, foot: number, lift: number) => {
    const s = art(r.texture(), middle(r.w), r.h - 1, placeX(x, r.w), foot - lift);
    s.zIndex = foot * PX + 0.01;
    sorted.addChild(s);
    standUp(room, depth, r, placeX(x, r.w) - middle(r.w), foot - lift - r.h + 1, foot);
  };
  const vessel = (g: Glowing, x: number, foot: number, light: number[]) => {
    stand(g.r, x, foot);
    for (const [u, y] of g.glow) room.glow.push({ x: placeX(x, g.r.w) - middle(g.r.w) + u, y: foot - g.r.h + 1 + y, order: foot });
    room.vials.push({ x, gy: foot - 2, z: 10, color: light });
  };
  // North-east, beside the coil: two crates and a barrel against the east wall.
  stand(crate(4), 287, 146); stand(crate(5), 288, 171); stack(crate(6), 288, 171, 15); stand(barrel(), 287, 196);
  // West, south of the table: a barrel, then crates two high to the stand.
  stand(barrel(), 37, 221);
  stand(crate(1), 37, 246); stack(crate(7), 37, 246, 15); stand(crate(2), 62, 248);
  stand(crate(3), 38, 271); stand(gasCylinder(GREEN), 60, 270); stand(gasCylinder(GOLD), 68, 272);
  // East of the lane: a carboy, crates, gas, a barrel.
  stand(crate(8), 262, 221); stand(crate(9), 287, 222);
  stand(barrel(), 212, 246); vessel(carboy(GREEN), 237, 247, [0.66, 0.79, 0.56]);
  stand(crate(10), 263, 246); stack(crate(11), 263, 246, 15); stand(gasCylinder(VIOLET), 289, 244);
  stand(crate(12), 213, 271); stand(barrel(), 238, 272); stand(crate(13), 263, 271); stand(crate(14), 288, 271);
  const coil = teslaCoil();
  stand(coil, COIL.x, COIL.foot);
  shade(COIL.x + 1, COIL.foot - 2, 13, 5, 0.55);

  // ------------------------------------------------ the machine
  const m = machine();
  const body = art(m.body.texture(), 0, 0, MX0, MY0);
  body.zIndex = FOOT * PX;
  sorted.addChild(body);
  standUp(room, depth, m.body, MX0, MY0, FOOT);
  shade(CW / 2, FOOT - 2, 64, 9, 0.6);
  /** A part of the machine at its body's pixel (x, y), anchored at texel (ax, ay), drawn over the body by `over` steps. */
  const part = (t: Texture, ax: number, ay: number, x: number, y: number, z: number) => {
    const s = art(t, ax, ay, MX0 + x, MY0 + y);
    s.zIndex = FOOT * PX + 0.01 * z;
    sorted.addChild(s);
    return s;
  };
  // The liquid: the vat's, the tube's and the flask's, repainted as it moves.
  const liquid = new Painted(MACHINE.w, MACHINE.h);
  const liquidSprite = part(liquid.texture, 0, 0, 0, 0, 1);
  // Render groups, these and `glowLayer`: bubbles and sparks come and go, rebuilding only their own draw order.
  const bubbleLayer = new Container({ isRenderGroup: true });
  bubbleLayer.zIndex = FOOT * PX + 0.02;
  sorted.addChild(bubbleLayer);
  part(m.vatFront.texture(), 0, 0, 0, 0, 3);
  const gears = MACHINE.gears.map((g, k) => {
    const rasters = gearFrames(g, GEAR_FRAMES, k ? GOLD : BRONZE), c = (g.d - 1) / 2;
    // Lit as the body it stands on, where it overhangs the boiler too (else the wall's light falls on it there).
    const reach = new Raster(g.d, g.d);
    for (const r of rasters) for (let y = 0; y < g.d; y++) for (let x = 0; x < g.d; x++) if (r.get(x, y) >= 0) reach.set(x, y, 0);
    standUp(room, depth, reach, MX0 + g.x - c, MY0 + g.y - c, FOOT);
    const frames = packTextures(rasters.map(r => r.texture()));
    return { s: part(frames[0], c, c, g.x, g.y, 4), frames };
  });
  const rod = part(pistonRod(18).texture(), 4, 0, MACHINE.piston.x, MACHINE.piston.y0 - 4, 0.5);
  const needles = packTextures(needleFrames(61).map(r => r.texture())), g = MACHINE.gauge;
  const needle = part(needles[0], (g.d - 1) / 2, (g.d - 1) / 2, g.x, g.y, 4);
  const levers = packTextures(leverFrames().map(r => r.texture())), lever = part(levers[0], LEVER.ox, LEVER.oy, MACHINE.lever.x, MACHINE.lever.y, 4);
  const bulbTex = { pass: lampBulb('pass').texture(), fail: lampBulb('fail').texture(), off: lampBulb('off').texture() };
  const bulbs = MACHINE.lamps.map(l => {
    part(bulbTex.off, 2, 2, l.x, l.y, 4);
    const on = part(bulbTex[l.colour], 2, 2, l.x, l.y, 4.5);
    on.alpha = 0;
    return { l, on, level: 0 };
  });
  // The boiler's governor turning on its dome, its dial's needle, the water in its sight glass; the console's lamps;
  // the orb in the bell jar; the fire behind the firebox grate.
  const govFrames = packTextures(governorFrames().map(row => row.map(r => r.texture())));
  const governor = part(govFrames[0][0], (GOVERNOR.w - 1) / 2, GOVERNOR.h - 1, MACHINE.governor.x, MACHINE.governor.y, 4);
  const dv = MACHINE.dial, dialTex = packTextures(dialNeedles(31).map(r => r.texture()));
  const dial = part(dialTex[0], (dv.d - 1) / 2, (dv.d - 1) / 2, dv.x, dv.y, 4);
  const sv = MACHINE.sight, sight = new Painted(sv.x1 - sv.x0 + 1, sv.y1 - sv.y0 + 1);
  part(sight.texture, 0, 0, sv.x0, sv.y0, 1);
  const consoleLamps = MACHINE.console.lamps.map(l => {
    const t = consoleLamp(l.ramp).texture(), s = part(t, 0, 0, l.x, MACHINE.console.y, 4);
    s.alpha = 0;
    return { l, t, s, level: 0 };
  });
  const jo = MACHINE.jar.orb, orbTex = orbLit().texture();
  // Under the jar's glass.
  const orb = part(orbTex, (jo.d - 1) / 2, (jo.d - 1) / 2, jo.x, jo.y, 2);
  const fb = MACHINE.firebox, grateTex = fireGrate().texture();
  const grate = part(grateTex, 0, 0, fb.x0, fb.y0, 1);

  // ------------------------------------------------ light
  const lights: Light[] = [];
  for (const l of LAMPS) lights.push({ x: l.x, gy: l.gy, z: l.z, power: l.faulty ? 0.85 : 1.05, half: l.faulty ? 50 : 70, reach: l.faulty ? 170 : 240, color: WARM });
  const vat = MACHINE.vat, vatX = MX0 + (vat.x0 + vat.x1) / 2, vatGy = FOOT - 20;
  lights.push({ x: vatX, gy: vatGy, z: 60, power: 0.95, half: 38, reach: 160, color: PINK });
  lights.push({ x: COIL.x, gy: COIL.foot, z: 52, power: 0.3, half: 26, reach: 90, color: SPARK });
  lights.push({ x: CW / 2, gy: CH + 8, z: 400, power: 0.7, half: 40, reach: 110, color: DAY });
  for (const v of room.vials) lights.push({ x: v.x, gy: v.gy + 3, z: v.z, power: 0.3, half: 9, reach: 30, color: v.color });
  const wash = bakeWash(room, depth, lights);
  // Lit at their feet: the player walks right up to the machine, the benches and the shelves, and is lit as the floor
  // it stands on, not as their faces behind it. The fighters' shadows run from the lamps.
  const night = ctx.light({
    ambient: ambientCanvas(room), wash, px: PX, color: AMBIENT,
    frame: () => ({ fires: lamps.map(l => ({ gx: l.l.x * PX, gy: l.l.gy * PX, power: l.k * 0.8, flick: l.k })) }),
  });
  const glowLayer = new Container({ isRenderGroup: true });
  over.addChild(glowLayer);

  // The lamps: a cable from out of sight above to a tin shade, the bulb lit over the dark, a flickering pool.
  const lampArt = hangingLamp(), lampTex = lampArt.r.texture();
  const lampCore = new Raster(lampArt.r.w, lampArt.r.h);
  for (const [x, y] of lampArt.glow) lampCore.set(x, y, 0xffffff);
  const lampCoreTex = lampCore.texture();
  const poolTex = fireTexture(Math.round(2.6 * P), Math.round(2 * P));
  const lamps = LAMPS.map((l, n) => {
    const sy = l.gy - l.z, cable = new Raster(1, sy);
    for (let y = 0; y < sy; y++) cable.set(0, y, y % 7 === 3 ? DARK[1] : DARK[2]);
    const c = art(cable.texture(), 0, 0, l.x, 0);
    const s = art(lampTex, 7, 0, l.x, sy);
    // Over the floor and benches but under nothing tall: they hang high, in front of everything.
    c.zIndex = s.zIndex = (l.gy + 60) * PX;
    sorted.addChild(c, s);
    const lamp = night.lamp(poolTex, lampCoreTex);
    lamp.pool.position.set(l.x, l.gy - 6);
    lamp.core!.anchor.set(7 / lampCore.w, 0);
    lamp.core!.position.set(l.x, sy);
    return { l, lamp, seed: 70 + n, k: 1 };
  });
  // The vat's glow, and the liquid lighting itself.
  const vatPool = night.lamp(glowTexture(Math.round(2.4 * P), Math.round(1.7 * P), 6, 1.5), liquid.texture);
  vatPool.pool.tint = 0xff70dc;
  vatPool.pool.position.set(Math.round(vatX), FOOT - 18);
  vatPool.core!.position.set(MX0, MY0);
  // The bulbs on the machine's front, the coil's flashes, and a burst for the end of a run.
  const bulbPools = bulbs.map(b => {
    const p = night.lamp(glowTexture(12, 8, 4, 1.4), bulbTex[b.l.colour]);
    p.pool.tint = b.l.colour === 'pass' ? 0x9cff8a : 0xff6a4a;
    p.pool.position.set(MX0 + b.l.x, MY0 + b.l.y + 6);
    p.core!.anchor.set(0.4, 0.4);
    p.core!.position.set(MX0 + b.l.x, MY0 + b.l.y);
    p.pool.alpha = 0; p.core!.alpha = 0;
    return p;
  });
  const coilPool = night.lamp(glowTexture(Math.round(2.2 * P), Math.round(1.6 * P), 5, 1.4));
  coilPool.pool.tint = 0xb8c4ff;
  coilPool.pool.position.set(COIL.x, COIL.foot - 10);
  coilPool.pool.alpha = 0;
  /** A part of the machine lighting itself over the dark, with a pool of its light `dy` under it. */
  const selfLit = (t: Texture, ax: number, ay: number, x: number, y: number, pool: Texture, tint: number, dy: number) => {
    const l = night.lamp(pool, t);
    l.core!.anchor.set(ax / t.width, ay / t.height);
    l.core!.position.set(MX0 + x, MY0 + y);
    l.pool.tint = tint;
    l.pool.position.set(MX0 + x, MY0 + y + dy);
    return { pool: l.pool, core: l.core! };
  };
  const lampPool = glowTexture(6, 4, 3, 1.4);
  // The governor stands up in the dark above the light's reach: lit a little by its own colour, so it reads.
  const govLight = selfLit(govFrames[0][0], (GOVERNOR.w - 1) / 2, GOVERNOR.h - 1, MACHINE.governor.x, MACHINE.governor.y, lampPool, 0, 0);
  govLight.core.alpha = 0.4; govLight.pool.alpha = 0;
  // So is the lever, on the cabinet's front at the far end from the lamps.
  const leverLight = selfLit(levers[0], LEVER.ox, LEVER.oy, MACHINE.lever.x, MACHINE.lever.y, lampPool, 0, 0);
  leverLight.core.alpha = 0.4; leverLight.pool.alpha = 0;
  const consoleLights = consoleLamps.map(c =>
    selfLit(c.t, 0, 0, c.l.x, MACHINE.console.y, lampPool, c.l.ramp === 'amber' ? 0xffb347 : c.l.ramp === 'green' ? 0x9cff8a : 0xff6a4a, 2));
  const orbLight = selfLit(orbTex, (jo.d - 1) / 2, (jo.d - 1) / 2, jo.x, jo.y, glowTexture(14, 10, 4, 1.4), 0xa3b0ff, 4);
  const sightLight = selfLit(sight.texture, 0, 0, sv.x0, sv.y0, glowTexture(6, 14, 3, 1.4), 0x9cff8a, 14);
  const fireLight = selfLit(grateTex, 0, 0, fb.x0, fb.y0, glowTexture(Math.round(1.4 * P), Math.round(0.8 * P), 5, 1.4), 0xff9040, 0);
  // The fire's light falls on the deck before the door.
  fireLight.pool.position.set(MX0 + (fb.x0 + fb.x1 + 1) / 2, FOOT + 6);
  const burst = night.lamp(glowTexture(Math.round(3.4 * P), Math.round(2.4 * P), 6, 1.6));
  burst.pool.position.set(Math.round(vatX), FOOT - 30);
  burst.pool.alpha = 0;
  // The spirit burner under the retort on the west bench: a small blue flame.
  const flame = new Raster(3, 4);
  for (const [x, y, c] of [[1, 0, VIOLET[5]], [0, 1, VIOLET[4]], [1, 1, 0xffffff], [2, 1, VIOLET[4]], [0, 2, VIOLET[3]], [1, 2, VIOLET[4]], [2, 2, VIOLET[3]], [1, 3, VIOLET[3]]] as const) flame.set(x, y, c);
  const flameSprite = art(flame.texture(), 1, 3, 52, 114 - 23 - 6);
  flameSprite.zIndex = 125 * PX;
  sorted.addChild(flameSprite);
  const flameLamp = night.lamp(glowTexture(14, 9, 4, 1.4), flame.texture());
  flameLamp.pool.tint = 0x8fa0ff;
  flameLamp.pool.position.set(52, 114 - 23 - 6);
  flameLamp.core!.anchor.set(1 / 3, 3 / 4);
  flameLamp.core!.position.set(52, 114 - 23 - 6);

  // ------------------------------------------------ the dangling cable
  // Torn from the ceiling over the east bench, its frayed end swaying and spitting a spark now and then.
  const cable = new Painted(24, 150), CABLE_X = 236;
  const cableSprite = art(cable.texture, 12, 0, CABLE_X, 0);
  cableSprite.zIndex = 300 * PX;
  sorted.addChild(cableSprite);
  let cableEnd = 0;
  const drawCable = (end: number) => {
    cable.clear();
    const len = 128;
    for (let y = 0; y < len; y++) {
      const t = y / len, x = Math.round(12 + end * t * t);
      cable.set(x, y, DARK[2]);
      if (y % 6 === 2) cable.set(x - 1, y, DARK[0]);
    }
    const ex = Math.round(12 + end);
    for (const [dx, dy, c] of [[0, 0, BRONZE[1]], [-1, 1, BRONZE[0]], [1, 1, BRONZE[2]], [0, 2, BRONZE[1]]] as const) cable.set(ex + dx, len + dy, c);
    cable.flush();
    return { x: CABLE_X - 12 + ex, y: len + 1 };
  };
  let frayed = drawCable(0);

  // ------------------------------------------------ live bits: bubbles, sparks, smoke, arcs
  const bubbles: { s: Sprite; x: number; y: number; vy: number; phase: number }[] = [];
  const sparks: { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number }[] = [];
  const smokeFrames = [0, 1, 2, 3].map(r => atlases.sprite('effects', 'smoke', r));
  const puffs: { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; grow: number; size: number; alpha: number }[] = [];
  const arcs: { s: Sprite; light: { pool: Sprite; core: Sprite | null }; age: number; life: number }[] = [];
  const arcGlow = glowTexture(16, 12, 4, 1.4);
  const spark = (x: number, y: number, n: number, speed: number, colour = 0xfff1c4) => {
    for (let k = 0; k < n; k++) {
      const s = new Sprite(Texture.WHITE);
      s.setSize(PX, PX);
      s.tint = k % 3 ? colour : 0xffffff;
      glowLayer.addChild(s);
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6;
      sparks.push({ s, x, y, vx: Math.cos(a) * speed * (0.4 + Math.random()), vy: Math.sin(a) * speed * (0.5 + Math.random()), age: 0, life: 0.35 + Math.random() * 0.4 });
    }
  };
  /** Puffs of smoke: black from a dud, white for a success, a faint wisp from the stack, steam from the whistle. */
  const puff = (x: number, y: number, n: number, kind: 'dark' | 'white' | 'wisp' | 'steam') => {
    const steam = kind === 'steam', wisp = kind === 'wisp';
    for (let k = 0; k < n; k++) {
      const f = smokeFrames[k % smokeFrames.length], s = new Sprite(f.texture);
      s.anchor.set(0.5);
      s.tint = kind === 'dark' ? 0x3a3640 : wisp ? 0x8c8896 : steam ? 0xeef0f6 : 0xd8d4e0;
      night.effects.addChild(s);
      puffs.push({
        s, x: x + (Math.random() - 0.5) * (steam ? 2 : 6), y, vx: steam ? -10 - Math.random() * 10 : (Math.random() - 0.5) * 8,
        vy: wisp ? -7 - Math.random() * 5 : -14 - Math.random() * 14, age: -k * 0.06,
        life: steam ? 0.45 + Math.random() * 0.25 : wisp ? 2 + Math.random() * 0.8 : 1.1 + Math.random() * 0.6,
        grow: kind === 'dark' ? 1.2 : steam ? 0.5 : 0.8, size: steam ? 0.4 : wisp ? 0.5 : 0.7, alpha: wisp ? 0.3 : steam ? 0.6 : 0.85,
      });
    }
  };
  /** An arc between two art points, lit over the dark for its short life. */
  const zap = (x0: number, y0: number, x1: number, y1: number, life: number, jag = 3) => {
    const ax = Math.min(x0, x1) - 6, ay = Math.min(y0, y1) - 6, w = Math.abs(x1 - x0) + 13, h = Math.abs(y1 - y0) + 13;
    const t = arc(w, h, x0 - ax, y0 - ay, x1 - ax, y1 - ay, Math.floor(Math.random() * 1e6), jag).texture();
    const s = art(t, 0, 0, ax, ay), light = night.lamp(arcGlow, t);
    s.zIndex = FOOT * PX + 0.06;
    sorted.addChild(s);
    light.core!.position.set(ax, ay);
    light.pool.tint = 0xb8c4ff;
    light.pool.position.set(Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2) + 10);
    arcs.push({ s, light, age: 0, life });
  };

  // ------------------------------------------------ running it
  const bag = new ChangeBag();
  let run: { at: number; change: Change; pass: boolean; shown: boolean; banged: boolean; puffed: boolean } | null = null;
  let settleAt = -1, settledPass = true;
  /** The last frame the room was updated: it isn't while the player is away. */
  let lastFrame = -Infinity;
  /** How far the lever is thrown, and from where the run threw it (a run started as it returns throws it from there). */
  let leverAt = 0, leverFrom = 0;
  /** Turned so far (in teeth of the big gear), how fast now; the piston's phase; the needle's angle and speed. */
  let turned = 0, phase = 0, needleA = -GAUGE_SWING, needleV = 0, lastLevel = -1, lastFront = -2, lastFill = -2, lastMurk = -1;
  let nextArc = 2, nextSpark = 3, nextBubble = 0;
  /** The governor's turn (in half turns) and spread; the dial's needle and its speed; the sight glass's bubbles. */
  let govTurn = 0, govSpread = 0, dialA = -GAUGE_SWING, dialV = 0, nextSteam = 0, nextWisp = 1, nextSightBubble = 0, lastSight = '';
  const sightBubbles: { x: number; y: number; vy: number }[] = [];

  /** Repaints the liquid: the vat filled to `level` rows, the tube up to `front` (0 to 1) from `tail`, the flask `fill` full. */
  const paintLiquid = (level: number, tail: number, front: number, fill: number, murk: number) => {
    liquid.clear();
    const v = MACHINE.vat;
    for (let y = level; y <= v.y1; y++) for (let x = v.x0 + 1; x < v.x1; x++) {
      const u = (x - v.x0) / (v.x1 - v.x0);
      // A cylinder's shading across it, a lit surface, deepening toward the bottom.
      const band = y === level ? 5 : u < 0.2 ? 3 : u < 0.55 ? 4 : u < 0.8 ? 3 : 2;
      liquid.set(x, y, GEM[Math.max(1, band - (y > v.y1 - 6 ? 1 : 0))]);
    }
    const n = m.tube.length, a = Math.floor(tail * n), b = Math.floor(front * n);
    for (let k = a; k < b; k++) { const [x, y] = m.tube[k]; liquid.set(x, y, k > b - 3 ? GEM[5] : GEM[4]); }
    const rows = m.flask.length, filled = Math.round(fill * (rows - 9));
    // Shaded the same way clear or murky (lit on the west, its surface palest); a dud clouds it through in a dither.
    for (let k = 0; k < filled; k++) for (const [x, y] of m.flask[k]) {
      liquid.set(x, y, (murk > bayer(x, y) ? MURK : GEM)[k === filled - 1 ? 4 : x < MACHINE.flask.x - 2 ? 3 : 2]);
    }
    liquid.flush();
  };

  const start = () => {
    const change = bag.next();
    run = { at: ctx.time(), change, pass: succeeded(change), shown: false, banged: false, puffed: false };
    settleAt = -1;
    leverFrom = leverAt;
    sound.play('lab-run');
  };

  const scene: RoomScene = {
    entry: { x: 6, y: 10, facing: 1 },
    camera: {
      hold: { x0: (W / 2) * B, y0: 5.5 * B, x1: (W / 2) * B, y1: 7 * B },
      margin: 2 * B,
      bounds: { x0: 0, y0: 0, x1: W * B, y1: H * B },
    },
    use(e: Entity) {
      if (e.sprite !== 'apparatus') return false;
      if (!run) start();
      return true;
    },
    dismissed() {
      if (run?.shown) { settleAt = ctx.time(); settledPass = run.pass; run = null; }
    },
    focus() {
      // The view leans toward the machine while it works, and eases back once it settles.
      const t = ctx.time();
      const w = run ? smooth((t - run.at) / 0.6) : settleAt >= 0 ? 1 - smooth((t - settleAt) / SETTLE) : 0;
      return w > 0 ? { x: (MX0 + MACHINE.c) * PX, y: (MY0 + MACHINE.top.y0 - 2) * PX, weight: 0.4 * w } : null;
    },
    update({ dt, time, view }) {
      // Left mid-run (no frames went by here since), the run is dropped: back in, the machine stands at rest.
      if (run && !run.shown && time - lastFrame > 0.25) run = null;
      lastFrame = time;
      const u = run ? time - run.at : Infinity, s = settleAt >= 0 ? time - settleAt : Infinity;
      const pass = run?.pass ?? true;
      // How hard the machine is working, 0 to 1: up over the first half second, down at the end; a failure stalls.
      let work = 0;
      if (run) {
        work = smooth(u / 0.5) * (1 - smooth((u - 1.35) / 0.45));
        if (!pass) work *= 1 - smooth((u - 1.15) / 0.12) * 0.85 + (u > 1.15 && u < 1.5 ? 0.35 * Math.max(0, Math.sin(u * 47)) : 0);
      }

      // Gears and the piston: the gears creep round at rest, as the governor turns.
      // At most a turn a second, a fifth of a tooth a frame at 60 Hz: much faster and the teeth seem to run backward.
      turned += dt * (0.05 + work * 0.95) * MACHINE.gears[0].teeth;
      phase += dt * (0.4 + work * 3.4) * Math.PI * 2 * (work > 0.01 ? 1 : 0);
      // Both advance the same teeth, so they stay meshed; each one's frames run its own way.
      const frame = Math.floor(turned * GEAR_FRAMES);
      for (const gr of gears) gr.s.texture = gr.frames[frame % gr.frames.length];
      const stroke = Math.round((0.5 - 0.5 * Math.cos(phase)) * 10 * Math.max(work, 0));
      rod.position.y = (MY0 + MACHINE.piston.y0 - 4 - stroke) * PX;

      // The lever: thrown at the start, back as it settles.
      leverAt = run ? leverFrom + (1 - leverFrom) * smooth(u / 0.3) : settleAt >= 0 ? 1 - smooth(s / 0.5) : 0;
      lever.texture = leverLight.core.texture = levers[Math.round(leverAt * (levers.length - 1))];

      // The needle: a damped spring toward where each stage of the run puts it. A failure rises in hope, then sags.
      let target = -GAUGE_SWING + 0.04 * Math.sin(time * 7.3) * (1 + valueNoise(time * 2, 3, 5));
      if (run && u > 0.35) {
        const rate = run.change.rate, aim = gaugeAngle(rate);
        target = pass ? aim : u < 1.2 ? Math.max(aim, 0.25) : aim;
        if (Math.abs(aim) >= GAUGE_SWING && u > 0.8) target = aim + 0.05 * Math.sin(u * 40) * Math.sign(aim);
      }
      const k = run && u > 1.2 && !pass ? 40 : 55, damp = run ? 7 : 10;
      needleV += ((target - needleA) * k - needleV * damp) * dt;
      needleA = clamp(needleA + needleV * dt, -GAUGE_SWING, GAUGE_SWING);
      if (Math.abs(needleA) >= GAUGE_SWING) needleV *= -0.3;
      needle.texture = needles[Math.round(((needleA + GAUGE_SWING) / (2 * GAUGE_SWING)) * (needles.length - 1))];

      // The liquid: down the tube and into the flask while it runs; back as it settles.
      let tail = 0, front = 0, fill = 0, drop = 0, murk = 0;
      if (run) {
        front = easeOut((u - 0.3) / 0.75);
        fill = smooth((u - 0.85) / 0.75);
        drop = smooth((u - 0.3) / 1);
        // Clouding from the bang on.
        murk = pass ? 0 : smooth((u - 1.15) / 0.35);
      } else if (settleAt >= 0) {
        const e = smooth(s / SETTLE);
        tail = e; front = 1; fill = 1 - e; drop = 1 - e; murk = settledPass ? 0 : 1;
        if (s > SETTLE) { front = 0; tail = 0; }
      }
      const level = MACHINE.vat.level + Math.round(drop * 7);
      const fq = Math.round(front * 60), tq = Math.round(tail * 60), flq = Math.round(fill * 30);
      const mq = tq * 100 + Math.round(murk * 16);
      if (level !== lastLevel || fq !== lastFront || flq !== lastFill || mq !== lastMurk) {
        lastLevel = level; lastFront = fq; lastFill = flq; lastMurk = mq;
        paintLiquid(level, tail, front, fill, murk);
      }
      liquidSprite.visible = true;

      // Bubbles: a few idling up the vat, a boil while it runs.
      nextBubble -= dt * (1.5 + work * 30);
      while (nextBubble <= 0) {
        nextBubble += 1;
        const sp = new Sprite(Texture.WHITE), size = Math.random() < 0.3 ? 2 : 1;
        sp.setSize(PX * size, PX * size);
        sp.tint = Math.random() < 0.5 ? GEM[5] : GEM[4];
        bubbleLayer.addChild(sp);
        bubbles.push({ s: sp, x: MACHINE.vat.x0 + 3 + Math.random() * (MACHINE.vat.x1 - MACHINE.vat.x0 - 6), y: MACHINE.vat.y1 - 1, vy: 14 + Math.random() * 12, phase: Math.random() * 6 });
      }
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i];
        b.y -= b.vy * dt * (1 + work * 1.5);
        if (b.y <= level + 1) { b.s.destroy(); bubbles.splice(i, 1); continue; }
        const x = Math.round(b.x + Math.sin(time * 3 + b.phase) * 1.2);
        b.s.position.set((MX0 + x) * PX, (MY0 + Math.round(b.y)) * PX);
      }

      // The vat glows, swelling while it runs.
      vatPool.pool.alpha = 0.32 + 0.06 * Math.sin(time * 1.7) + 0.25 * work;
      vatPool.pool.scale.set(1 + 0.15 * work);

      // The lamps on the front: blinking by turns while it works, then the result's held.
      bulbs.forEach((b, n) => {
        let want = 0;
        if (run) {
          if (u < 1.45) want = work > 0.2 ? (Math.sin(u * 11 + n * Math.PI) > 0 ? 1 : 0.15) : 0;
          else want = (b.l.colour === 'pass') === pass ? (pass ? 1 : u < 1.9 ? (Math.sin(u * 38) > 0 ? 1 : 0.2) : 1) : 0;
        }
        b.level += (want - b.level) * Math.min(1, dt * 18);
        b.on.alpha = b.level;
        bulbPools[n].pool.alpha = 0.45 * b.level;
        bulbPools[n].core!.alpha = b.level;
      });

      // The boiler: its governor turning slowly at rest, its balls flung out as the machine works; its dial's needle
      // quivering low, then climbing into the red; the water in its sight glass bobbing, and boiling while it works.
      govTurn += dt * (0.6 + work * 5);
      govSpread += (work - govSpread) * Math.min(1, dt * 2.5);
      governor.texture = govLight.core.texture = govFrames[Math.round(clamp(govSpread, 0, 1) * (GOVERNOR.spreads - 1))][Math.floor(govTurn * GOVERNOR.turns) % GOVERNOR.turns];
      const pressure = 0.3 + 0.68 * work + 0.025 * Math.sin(time * 9.1) * (1 + valueNoise(time * 2.3, 8, 5));
      dialV += ((pressure * 2 - 1) * GAUGE_SWING - dialA) * 60 * dt - dialV * 8 * dt;
      dialA = clamp(dialA + dialV * dt, -GAUGE_SWING, GAUGE_SWING);
      dial.texture = dialTex[Math.round(((dialA + GAUGE_SWING) / (2 * GAUGE_SWING)) * (dialTex.length - 1))];
      const rows = sv.y1 - sv.y0 + 1;
      const surface = Math.round(6 + Math.sin(time * 1.3) * 0.8 + valueNoise(time * 0.7, 4, 9) * 1.5 - work * 2 + Math.sin(time * 21) * work);
      nextSightBubble -= dt * (1.2 + work * 14);
      while (nextSightBubble <= 0) { nextSightBubble += 1; sightBubbles.push({ x: Math.floor(Math.random() * 3), y: rows - 1, vy: 7 + Math.random() * 6 }); }
      for (let i = sightBubbles.length - 1; i >= 0; i--) {
        const b = sightBubbles[i];
        b.y -= b.vy * dt * (1 + work * 1.5);
        if (b.y <= surface + 1) sightBubbles.splice(i, 1);
      }
      const sightKey = surface + ':' + sightBubbles.map(b => b.x + ',' + Math.round(b.y)).join(';');
      if (sightKey !== lastSight) {
        lastSight = sightKey;
        sight.clear();
        for (let y = surface; y < rows; y++) for (let x = 0; x < 3; x++) sight.set(x, y, y === surface ? GREEN[5] : GREEN[[4, 3, 2][x]]);
        for (const b of sightBubbles) sight.set(b.x, Math.round(b.y), GREEN[5]);
        sight.flush();
      }
      sightLight.pool.alpha = 0.25 + 0.1 * work;

      // The console's lamps: at rest the green one breathes and the red one blinks now and then; while it works they
      // chase along the row, then all hold for a success and stutter for a dud.
      consoleLamps.forEach((c, k) => {
        let want = 0;
        if (run && u < 1.45) want = work > 0.15 && Math.floor(u * 9) % 4 === k ? 1 : 0.1;
        else if (run) want = pass ? 1 : Math.sin(u * 31 + k * 2.3) > 0.3 ? 0.8 : 0;
        else if (k === 1) want = 0.2 + 0.7 * smooth(0.5 + 0.5 * Math.sin(time * 1.6));
        else if (k === 3) want = valueNoise(time * 0.8, k, 17) > 0.72 ? 0.9 : 0;
        c.level += (want - c.level) * Math.min(1, dt * 14);
        c.s.alpha = consoleLights[k].core.alpha = c.level;
        consoleLights[k].pool.alpha = 0.3 * c.level;
      });

      // The orb pulses at rest, and crackles while the machine works, arcs leaping from it to the glass.
      const glow = clamp(0.45 + 0.18 * Math.sin(time * 2.1) + 0.12 * valueNoise(time * 4, 6, 3) + (run ? 0.5 * work * (0.6 + 0.4 * Math.sin(time * 37)) : 0), 0, 1);
      orb.alpha = orbLight.core.alpha = glow;
      orbLight.pool.alpha = 0.35 * glow;
      if (run && work > 0.3 && Math.random() < dt * 12 * work) {
        const a = Math.random() * Math.PI * 2, jx = MX0 + MACHINE.jar.x;
        zap(MX0 + jo.x, MY0 + jo.y, Math.round(jx + Math.cos(a) * 5), Math.round(MY0 + jo.y + clamp(Math.sin(a) * 7, -5, 8)), 0.05 + Math.random() * 0.04, 1.2);
      }

      // The fire behind the grate flickers, roars while it works, and flares at a dud's bang.
      const bang = run && !pass ? 0.7 * Math.exp(-Math.max(0, u - 1.2) * 6) * smooth((u - 1.15) / 0.05) : 0;
      const fire = clamp(0.45 * flicker(time * 0.9, 31) + 0.45 * work + bang, 0, 1);
      grate.alpha = fireLight.core.alpha = fire;
      fireLight.pool.alpha = 0.3 * fire;

      // Steam from the whistle while it works hardest; a wisp from the stack now and then, oftener while it works.
      nextSteam -= dt;
      if (run && work > 0.55 && nextSteam <= 0) { nextSteam = 0.08 + Math.random() * 0.08; puff(MX0 + MACHINE.whistle.x, MY0 + MACHINE.whistle.y, 1, 'steam'); }
      nextWisp -= dt * (1 + work * 6);
      if (nextWisp <= 0) { nextWisp = 2.2 + Math.random() * 2.5; puff(MX0 + MACHINE.flue.x, MY0 + MACHINE.flue.y - 2, 1, 'wisp'); }

      // The end of a run: a clean flash and a breath of steam for a success; a bang, sparks and black smoke for a dud.
      if (run && !run.banged && u >= (pass ? 1.55 : 1.2)) {
        run.banged = true;
        sound.play(pass ? 'lab-pass' : 'lab-fail');
        const fx = MX0 + MACHINE.flue.x, fy = MY0 + MACHINE.flue.y - 2;
        if (pass) puff(fx, fy, 3, 'white');
        else {
          puff(fx, fy, 7, 'dark');
          puff(MX0 + (fb.x0 + fb.x1 + 1) / 2, MY0 + fb.y0 + 6, 3, 'dark');
          spark(MX0 + MACHINE.electrodes[0].x + 8, MY0 + MACHINE.electrodes[0].y, 14, 70);
          ctx.shake(0.07);
        }
      }
      if (run && !pass && !run.puffed && u >= 1.6) { run.puffed = true; puff(MX0 + MACHINE.flue.x, MY0 + MACHINE.flue.y - 2, 3, 'dark'); }
      const flash = run ? (pass ? Math.exp(-Math.max(0, u - 1.55) * 4) * smooth((u - 1.45) / 0.1) : 0.6 * Math.exp(-Math.max(0, u - 1.2) * 9) * smooth((u - 1.15) / 0.05)) : 0;
      burst.pool.alpha = 0.5 * flash;
      burst.pool.tint = pass ? 0xffd0f4 : 0xffb070;

      // Arcs across the electrodes while it works; the coil's now and then, often while the machine runs.
      const [e0, e1] = MACHINE.electrodes;
      if (run && work > 0.3 && Math.random() < dt * 22 * work) zap(MX0 + e0.x, MY0 + e0.y - 1, MX0 + e1.x + 1, MY0 + e1.y - 1, 0.06 + Math.random() * 0.05, 2 + Math.random() * 2);
      nextArc -= dt * (1 + work * 8);
      if (nextArc <= 0) {
        nextArc = 1.5 + Math.random() * 3.5;
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, len = 12 + Math.random() * 16, top = COIL.foot - coil.h + 7;
        zap(COIL.x, top, Math.round(COIL.x + Math.cos(a) * len), Math.round(top + Math.sin(a) * len * 0.8), 0.1 + Math.random() * 0.1);
        coilPool.pool.alpha = 0.55;
      }
      coilPool.pool.alpha *= Math.exp(-dt * 9);
      for (let i = arcs.length - 1; i >= 0; i--) {
        const a = arcs[i];
        a.age += dt;
        if (a.age >= a.life) {
          // Each arc paints its own texture, which goes with it (its core light shares it).
          a.light.core!.destroy();
          a.s.destroy({ texture: true, textureSource: true });
          a.light.pool.destroy();
          arcs.splice(i, 1);
          continue;
        }
        a.s.alpha = a.light.core!.alpha = 1 - smooth(a.age / a.life) * 0.6;
        a.light.pool.alpha = 0.35 * a.s.alpha;
      }

      // The hanging lamps flicker; the faulty one gutters, drops out and catches again.
      for (const l of lamps) {
        let f = flicker(time * 0.25, l.seed) * 0.5 + 0.5;
        if (l.l.faulty) {
          const gut = valueNoise(time * 1.3, l.seed, 61);
          f *= gut < 0.22 ? 0.15 + 0.4 * Math.max(0, Math.sin(time * 31)) : 1;
        }
        l.k += (f - l.k) * Math.min(1, dt * 20);
        l.lamp.pool.alpha = 0.3 * l.k;
        l.lamp.core!.alpha = 0.35 + 0.65 * l.k;
      }
      flameLamp.pool.alpha = 0.3 * flicker(time, 9);
      flameSprite.scale.y = PX * (0.9 + 0.2 * (valueNoise(time * 6, 2, 3)));

      // The dangling cable sways, and spits a spark from its end now and then.
      const end = Math.round(Math.sin(time * 0.9) * 3 + Math.sin(time * 2.3) * 1);
      if (end !== cableEnd) { cableEnd = end; frayed = drawCable(end); }
      nextSpark -= dt;
      if (nextSpark <= 0) {
        nextSpark = 2.5 + Math.random() * 4;
        spark(frayed.x, frayed.y, 5, 40, 0xbfd3e4);
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.age += dt;
        if (p.age >= p.life) { p.s.destroy(); sparks.splice(i, 1); continue; }
        p.vy += 160 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.s.position.set(Math.round(p.x) * PX, Math.round(p.y) * PX);
        p.s.alpha = 1 - smooth(p.age / p.life);
      }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        if (p.age < 0) { p.s.visible = false; continue; }
        if (p.age >= p.life) { p.s.destroy(); puffs.splice(i, 1); continue; }
        p.s.visible = true;
        const t = p.age / p.life;
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy *= 1 - dt * 0.8;
        p.s.position.set(Math.round(p.x) * PX, Math.round(p.y) * PX);
        p.s.scale.set((B / 40) * (p.size + t * p.grow));
        p.s.alpha = p.alpha * (1 - smooth(t)) * smooth(t / 0.15);
      }

      // Show the result once the run's done, and the screen is free for it.
      if (run && !run.shown && u >= RUN) run.shown = ctx.present(run.change);
      void view; void hash; void AMBER; void GREEN;
    },
  };
  paintLiquid(MACHINE.vat.level, 0, 0, 0, 0);
  console.debug(`lab painted in ${Math.round(performance.now() - t0)} ms`);
  return scene;
}

export { labHouse as labBuilding };
