import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { hash, valueNoise } from '../noise';
import { despeckle, Raster } from '../pixelart';
import type { Entity } from '../world';
import { DARK, GROUND_SHADOW } from './amphitheatre';

/**
 * The garage's house outdoors, at the characters' 40 art pixels a tile, painted as solids in the islands' projection
 * and lit by their sun (west, south, above) with cast shadows, as the lab's house is: a shed of galvanised corrugated
 * iron under a shallow gable of rust-red sheet, its ribs catching the light, rust weeping from the roof's edge and its
 * nails; a roll-up door raised a third, warm lamplight under it on the concrete apron; a window to the west lit green
 * by the terminals inside; a lattice radio mast at its east end, guyed, a red lamp on top; an oil drum and a stack of
 * tyres by the walls. At night it's lit from inside.
 */
export const GARAGE_HOUSE = { P: 40, w: 160, d: 120, oy: 120, shadowW: 300, shadowOy: 220 };

const SHED = { x0: 10, x1: 142, y0: 44, y1: 100, h: 38, ridge: 72, rise: 16 };
/** The roll-up door: its middle and half-width, how far it's raised, its top. */
const DOOR = { x: 94, half: 22, open: 12, top: 30 };
/** The window, lit green: its edges and sill and head. */
const WINDOW = { x0: 26, x1: 46, z0: 14, z1: 26 };
/** The mast: its foot, its width, its height; the lamp on top. */
const MAST = { x: 151, y: 70, half: 2, h: 128 };
const DRUM = { x: 59, y: 107, r: 5, h: 12 };
/** A skylight in the roof's south slope, lit warm from the lamps inside: its span across and down the slope. */
const SKY = { x0: 30, x1: 50, y0: 80, y1: 92 };
const TYRES = { x: 133, y: 108, r: 7, h: 12 };

/** Sun: toward it is west, south and up, as on the islands; the steps a face loses from full sun to none. */
const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
const AMBIENT = 0.2, TOP_LIGHT = AMBIENT + (1 - AMBIENT) * LIGHT[2], SHADE_SPAN = 3.8;

/** Palest first. */
const GALV = [0xd2d9dc, 0xb3bdc2, 0x949fa6, 0x77818b, 0x5c6570, 0x444b56, 0x30353f, 0x1f232b];
const ROOF = [0xa8644c, 0x8d4f3c, 0x743f32, 0x5c3229, 0x452620, 0x301b17];
const RUST = [0xc07a40, 0x9a5a2e, 0x744224, 0x52301c];
const CONCRETE = [0xb9b4aa, 0xa29d93, 0x8a857c, 0x726e67, 0x5b5853];
const MAST_RED = [0xe2584a, 0xb83e34, 0x8a2c27];
const MAST_WHITE = [0xe8e6e0, 0xc4c2bc, 0x9b9994];
const RUBBER = [0x605e68, 0x4c4a54, 0x3a3941, 0x2a292f];
const DRUM_BLUE = [0x5c8cc4, 0x46709f, 0x35567c, 0x263f5c, 0x1a2c40];

const Part = { None: 0, Base: 1, Wall: 2, Roof: 3, Mast: 4, Drum: 5, Tyres: 6, Apron: 7 } as const;

interface HouseArt {
  body: Raster; shadow: Raster;
  /** The light under the door and from the window, on the ground before them: middle and colour, in the body's pixels. */
  spill: { x: number; y: number; colour: number; door: boolean }[];
  /** The mast's lamp, in the body's pixels; the window's glass and the door's gap, for their glow. */
  lamp: { x: number; y: number }; window: { x: number; y: number; w: number; h: number }; gap: { x: number; y: number; w: number; h: number };
}

export function paintGarageHouse(flat = false): HouseArt {
  const { w: FW, d: FD, oy: OY } = GARAGE_HOUSE;
  const inDisc = (x: number, gy: number, c: { x: number; y: number; r: number }) => (x + 0.5 - c.x) ** 2 + (gy + 0.5 - c.y) ** 2 < c.r * c.r;
  /** The roof's height over a ground row: from its eaves, overhanging the walls by 3, up to its ridge. */
  const roofZ = (gy: number) => SHED.h - 1 + SHED.rise * (1 - Math.abs(gy + 0.5 - SHED.ridge) / (SHED.ridge - SHED.y0 + 3));
  const doorway = (x: number, z: number) => Math.abs(x + 0.5 - DOOR.x) <= DOOR.half && z < DOOR.open;
  const solid = (x: number, gy: number, z: number): number => {
    if (x < 0 || x >= FW || gy < 0 || gy >= FD || z < 0) return Part.None;
    if (Math.abs(x + 0.5 - MAST.x) <= MAST.half && Math.abs(gy + 0.5 - MAST.y) <= MAST.half && z < MAST.h) return Part.Mast;
    if (inDisc(x, gy, DRUM) && z < DRUM.h) return Part.Drum;
    if (inDisc(x, gy, TYRES) && z < TYRES.h) return Part.Tyres;
    if (x >= SHED.x0 && x < SHED.x1 && gy >= SHED.y0 && gy < SHED.y1 && z < SHED.h) {
      if (gy >= SHED.y1 - 2 && doorway(x, z)) return Part.None;
      return Part.Wall;
    }
    if (x >= SHED.x0 - 2 && x < SHED.x1 + 2 && gy >= SHED.y0 - 3 && gy < SHED.y1 + 3 && z >= SHED.h - 2 && z < roofZ(gy)) return Part.Roof;
    if (z < 2 && x >= SHED.x0 - 1 && x < SHED.x1 + 1 && gy >= SHED.y0 - 1 && gy < SHED.y1 + 1) return Part.Base;
    if (z < 1 && Math.abs(x + 0.5 - DOOR.x) <= DOOR.half + 4 && gy >= SHED.y1 && gy < SHED.y1 + 14) return Part.Apron;
    return Part.None;
  };
  const shadowed = (x: number, gy: number, z: number, ray = { length: 1, east: 1 }) => {
    if (flat) return false;
    for (let t = 1; z + t / ray.length < SHED.h + SHED.rise + 4; t += 0.5)
      if (solid(Math.floor(x + 0.5 - ray.east * t), Math.floor(gy + 0.5 + 0.8 * t), Math.floor(z + 0.5 + t / ray.length))) return true;
    return false;
  };
  const shade = (n: number[], dark: boolean) => {
    if (flat) return 0;
    const lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return Math.round((1 - (AMBIENT + (1 - AMBIENT) * (dark ? 0 : lam)) / TOP_LIGHT) * SHADE_SPAN);
  };
  const step = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))];
  /** A round thing's facing, shaded in pairs of columns so its sides don't break into single pixels. */
  const round = (x: number, c: { x: number; r: number }) => {
    const px = (Math.floor((x - Math.floor(c.x - c.r)) / 2) * 2 + 1 + Math.floor(c.x - c.r) - c.x) / c.r, nx = Math.max(-1, Math.min(1, px));
    return [nx, Math.sqrt(1 - nx * nx), 0];
  };
  /** Corrugation: a rib every 4 pixels: its crest catches the light, its trough falls a step, then two. */
  const RIB = [0, -1, 0, 1, 2];
  const rib = (u: number) => RIB[((u % 5) + 5) % 5];

  const colour = (part: number, x: number, gy: number, z: number, top: boolean): number => {
    switch (part) {
      case Part.Base: return step(CONCRETE, top ? 2 : 3 + shade([0, 1, 0], shadowed(x, gy, z)));
      case Part.Apron: {
        // Concrete, the oil-dark of the door's tracks on it, a crack.
        const s = shade([0, 0, 1], shadowed(x, gy, z + 1)), oil = Math.abs(Math.abs(x + 0.5 - DOOR.x) - 10) < 3 && valueNoise(x / 3, gy / 3, 91) > 0.45;
        return step(CONCRETE, 1 + s + (oil ? 2 : 0) + (gy === SHED.y1 + 13 ? 1 : 0));
      }
      case Part.Wall: {
        if (top) return step(GALV, 2);
        // The south face: ribs standing up it, a darker band of rust weeping from under the eave, the nails' rust.
        const s = shade([0, 1, 0], shadowed(x, gy, z)), r = rib(x);
        if (z === 0) return step(GALV, 5 + s);
        const weep = !flat && z > SHED.h - 9 - 8 * valueNoise(x / 4, 0, 92) && hash(Math.floor(x / 5), 0, 93) < 0.55;
        const nail = !flat && (z === 5 || z === 6 || z === SHED.h - 5 || z === SHED.h - 6) && ((x % 5) + 5) % 5 === 1;
        if (nail) return RUST[2];
        if (weep) return step(RUST, 1 + Math.max(0, r) + Math.min(1, s));
        const patch = !flat && x >= 112 && x < 126 && z >= 6 && z < 20;
        return step(GALV, (patch ? 3 : 2) + s + r);
      }
      case Part.Roof: {
        // Rust-red sheet in ribs down the slope, the south slope toward the sun, the north away; an edge where it meets
        // the eave; a few sheets more rusted than others; a darker ridge cap.
        const south = gy + 0.5 > SHED.ridge, slope = SHED.rise / (SHED.ridge - SHED.y0 + 3);
        const n = [0, south ? slope : -slope, 1].map(v => v / Math.hypot(slope, 1));
        const s = shade(n, shadowed(x, gy, z + 1)), r = rib(x);
        if (Math.abs(gy + 0.5 - SHED.ridge) < 2) return step(GALV, 3 + s + (r > 0 ? 1 : 0));
        const sheet = Math.floor((x - SHED.x0 + 2) / 22), worn = hash(sheet, south ? 1 : 0, 94);
        // The sloped sheet shows its rows stepping down the slope; only the eave's edge, to the south, is a face.
        if (!top && gy >= SHED.y1 + 1) return step(ROOF, 3 + s);
        if (x >= SKY.x0 && x < SKY.x1 && gy >= SKY.y0 && gy < SKY.y1) {
          // Wired glass in a steel frame, the room's light through it, a glazing bar down its middle.
          const e = Math.min(x - SKY.x0, SKY.x1 - 1 - x, gy - SKY.y0, SKY.y1 - 1 - gy);
          if (e === 0 || x === (SKY.x0 + SKY.x1) >> 1) return GALV[gy === SKY.y0 ? 2 : 5];
          return flat ? 0xd9a35e : (x + gy) % 4 === 0 ? 0xc78a4a : gy < SKY.y0 + 3 ? 0xf0c27a : 0xd9a35e;
        }
        if (!flat && worn > 0.55 && valueNoise(x / 3, gy / 2, 95) > 0.62) return step(RUST, 1 + s + Math.max(0, r));
        const lap = ((x - SHED.x0 + 2) % 22 + 22) % 22 === 0;
        return step(ROOF, 1 + s + r + (lap ? 1 : 0));
      }
      case Part.Mast: {
        // A lattice: two legs and cross-bracing, painted in bands red and white.
        const band = Math.floor(z / 16) % 2 === 0 ? MAST_RED : MAST_WHITE, dx = x + 0.5 - MAST.x;
        const leg = Math.abs(dx) > MAST.half - 1, brace = Math.abs(((z % 8) - 4) - dx * 2) < 1;
        if (!leg && !brace) return -1;
        return step(band, dx < 0 ? 0 : 1 + (shadowed(x, gy, z) ? 1 : 0));
      }
      case Part.Drum: {
        if (top) return step(DRUM_BLUE, 1 + shade([0, 0, 1], shadowed(x, gy, z + 1)) + (inDisc(x, gy, { ...DRUM, r: DRUM.r - 1.3 }) ? 0 : 1));
        const s = shade(round(x, DRUM), shadowed(x, gy, z));
        return step(DRUM_BLUE, (z === 3 || z === 8 ? 2 : 1) + s);
      }
      case Part.Tyres: {
        if (top) return inDisc(x, gy, { ...TYRES, r: 3 }) ? DARK[4] : step(RUBBER, shade([0, 0, 1], shadowed(x, gy, z + 1)));
        const s = shade(round(x, TYRES), shadowed(x, gy, z));
        return step(RUBBER, (z % 4 === 3 ? 2 : 0) + s);
      }
    }
    return -1;
  };

  const body = new Raster(FW, OY + FD), parts = new Uint8Array(FW * (OY + FD));
  for (let sy = 0; sy < OY + FD; sy++) for (let x = 0; x < FW; x++) {
    const y = sy - OY;
    for (let gy = FD - 1; gy >= 0; gy--) {
      const z = gy - y;
      if (z < 0) break;
      const part = solid(x, gy, z);
      if (!part) continue;
      const c = colour(part, x, gy, z, !solid(x, gy, z + 1));
      if (c < 0) continue;
      body.set(x, sy, c);
      parts[sy * FW + x] = part;
      break;
    }
  }
  // Merge the specks the rust's noise leaves on the sheets into their neighbours, keeping the nails.
  if (!flat) {
    const labels = new Int32Array(FW * (OY + FD)).fill(-1);
    for (let i = 0; i < labels.length; i++) if ((parts[i] === Part.Roof || parts[i] === Part.Wall) && body.rgb[i] !== RUST[2]) labels[i] = body.rgb[i];
    despeckle(labels, FW, OY + FD, 3);
    for (let i = 0; i < labels.length; i++) if (labels[i] >= 0) body.rgb[i] = labels[i];
  }
  /** A pixel of the south face, `z` up it. */
  const face = (x: number, z: number, c: number) => body.set(x, OY + SHED.y1 - 1 - z, c);
  // The roll-up door: slats from its raised edge to its head, a handle, the guides either side; under it, the room lit
  // warm, deepest at the back.
  for (let x = DOOR.x - DOOR.half; x < DOOR.x + DOOR.half; x++) {
    for (let z = DOOR.open; z < DOOR.top; z++) {
      const slat = (z - DOOR.open) % 4;
      face(x, z, z === DOOR.open ? GALV[6] : step(GALV, [3, 1, 2, 2][slat] + (flat ? 0 : 1)));
    }
    for (let z = 0; z < DOOR.open; z++) {
      const back = z < 2 ? 0 : z < 5 ? 1 : 2;
      body.set(x, OY + SHED.y1 - 3 - z, [0xffcf7a, 0xe59c4e, 0x9a5a34][back]);
    }
  }
  for (let z = 0; z < DOOR.top + 1; z++) for (const x of [DOOR.x - DOOR.half - 1, DOOR.x + DOOR.half]) face(x, z, GALV[5]);
  for (let x = DOOR.x - DOOR.half - 1; x <= DOOR.x + DOOR.half; x++) { face(x, DOOR.top, GALV[1]); face(x, DOOR.top + 1, GALV[4]); }
  for (let x = DOOR.x - 3; x <= DOOR.x + 2; x++) face(x, DOOR.open + 1, GALV[0]);
  // The window: a steel frame, four panes, the terminals' green through them.
  for (let z = WINDOW.z0 - 1; z <= WINDOW.z1; z++) for (let x = WINDOW.x0 - 1; x <= WINDOW.x1; x++) {
    const edge = z === WINDOW.z0 - 1 || z === WINDOW.z1 || x === WINDOW.x0 - 1 || x === WINDOW.x1, mull = x === (WINDOW.x0 + WINDOW.x1) >> 1 || z === (WINDOW.z0 + WINDOW.z1) >> 1;
    face(x, z, edge ? (z === WINDOW.z0 - 1 ? GALV[1] : GALV[6]) : mull ? GALV[7] : z > WINDOW.z1 - 4 ? 0x2e7a52 : 0x4fb877);
  }
  // A sign over the door: an enamel plate, a gear on it.
  for (let z = DOOR.top + 3; z < DOOR.top + 9 && z < SHED.h - 1; z++) for (let x = DOOR.x - 8; x < DOOR.x + 8; x++) {
    const edge = z === DOOR.top + 3 || z === DOOR.top + 8 || x === DOOR.x - 8 || x === DOOR.x + 7;
    const d = Math.hypot(x + 0.5 - DOOR.x, z + 0.5 - (DOOR.top + 5.5));
    face(x, z, edge ? 0x2a3550 : d < 2.6 && d > 1 ? 0xf0d890 : 0x3d5a9a);
  }
  // The guys from the mast's head down to the roof and the ground, and its lamp.
  const mastTop = OY + MAST.y - MAST.h;
  const guy = (x1: number, y1: number) => {
    const n = Math.max(Math.abs(x1 - MAST.x), Math.abs(y1 - mastTop));
    for (let k = 4; k <= n; k += 1) {
      const x = Math.round(MAST.x + ((x1 - MAST.x) * k) / n), y = Math.round(mastTop + 2 + ((y1 - mastTop - 2) * k) / n);
      if (!body.alpha[y * FW + x]) body.set(x, y, 0x5d6068);
    }
  };
  guy(124, OY + SHED.y0 - SHED.h - 4);
  for (let x = MAST.x - 1; x <= MAST.x; x++) for (let y = mastTop - 3; y < mastTop; y++) body.set(x, y, y === mastTop - 3 ? MAST_RED[1] : MAST_RED[2]);
  // A crossbar near the top, its dipoles.
  for (let x = MAST.x - 6; x <= MAST.x + 5; x++) if (x >= 0 && x < FW) body.set(x, mastTop + 6, GALV[x < MAST.x ? 2 : 4]);

  const shadow = new Raster(GARAGE_HOUSE.shadowW, GARAGE_HOUSE.shadowOy + FD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < shadow.w; x++) {
    const gy = sy - GARAGE_HOUSE.shadowOy;
    if (solid(x, gy, 0)) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => solid(x + dx, gy + dy, 0))) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  return {
    body, shadow,
    spill: [
      { x: DOOR.x, y: OY + SHED.y1 + 7, colour: 0xffb060, door: true },
      { x: (WINDOW.x0 + WINDOW.x1) / 2, y: OY + SHED.y1 + 5, colour: 0x6bff95, door: false },
    ],
    lamp: { x: MAST.x - 0.5, y: mastTop - 2 },
    window: { x: WINDOW.x0, y: OY + SHED.y1 - 1 - WINDOW.z1 + 1, w: WINDOW.x1 - WINDOW.x0, h: WINDOW.z1 - WINDOW.z0 },
    gap: { x: DOOR.x - DOOR.half, y: OY + SHED.y1 - 2 - DOOR.open, w: DOOR.half * 2, h: DOOR.open },
  };
}

let houseArt: { body: Texture; shadow: Texture; spill: Texture; lamp: Texture; art: HouseArt } | undefined;

function sprite(t: Texture, ax: number, ay: number): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / GARAGE_HOUSE.P);
  return s;
}

/** The garage's house on its footprint, its cast shadow, and its motion: the mast's lamp blinking, the light under the door humming. */
export function garageHouse(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!houseArt) {
    const h = paintGarageHouse();
    houseArt = { body: h.body.texture(), shadow: h.shadow.texture(), spill: glowTexture(22, 9, 3, 1.4), lamp: glowTexture(6, 6, 3, 1.6), art: h };
  }
  const a = houseArt, h = a.art, K = B / GARAGE_HOUSE.P, body = new Container(), shadow = new Container();
  body.addChild(sprite(a.body, 0, GARAGE_HOUSE.oy));
  shadow.addChild(sprite(a.shadow, 0, GARAGE_HOUSE.shadowOy));
  const spills = h.spill.map(sp => {
    const g = new Sprite(a.spill);
    g.anchor.set(0.5);
    g.scale.set(K * (sp.door ? 1.2 : 0.7));
    g.tint = sp.colour;
    g.blendMode = 'add';
    g.position.set(sp.x * K, (sp.y - GARAGE_HOUSE.oy) * K);
    shadow.addChild(g);
    return { g, sp };
  });
  const lamp = new Sprite(a.lamp);
  lamp.anchor.set(0.5);
  lamp.scale.set(K);
  lamp.tint = 0xff5040;
  lamp.blendMode = 'add';
  lamp.position.set(h.lamp.x * K, (h.lamp.y - GARAGE_HOUSE.oy) * K);
  body.addChild(lamp);
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  return {
    body, shadow,
    update(time) {
      // The pendant inside hums: the door's light with it; the screens' green is steadier.
      for (const { g, sp } of spills) g.alpha = sp.door ? 0.38 + 0.03 * valueNoise(time * 23, 1, 96) : 0.22 + 0.03 * valueNoise(time * 3, 2, 97);
      // The mast's lamp: on a second, off a second, easing up and down.
      const t = (time * 0.5) % 1, on = t < 0.5 ? Math.sin(Math.PI * t * 2) : 0;
      lamp.alpha = 0.15 + 0.75 * on;
    },
  };
}
