import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { hash, valueNoise } from '../noise';
import { Raster } from '../pixelart';
import type { Entity } from '../world';
import { BLUE, GOLD, GROUND_SHADOW, SLATE, STONE, TERRA } from './amphitheatre';
import { GREEN, IRON } from './apparatus';
import { WOOD } from './chamber';
import { PLASTER } from './studio';

/**
 * The workshop's house outdoors, at the characters' 40 art pixels a tile, painted as solids in the islands'
 * projection and lit by their sun (west, south, above) with cast shadows, as the lab's house is: a half-timbered
 * painter's studio on a stone plinth, a steep slate roof to the south with snow on its ridge and its eaves, and to
 * the north a long shallow slope glazed for the north light (seen over the ridge from here, the sky in its panes), a
 * brick chimney smoking, a wide window lit warm, a blue door, and a palette hung out by it for a sign.
 */
export const STUDIO_HOUSE = { P: 40, w: 160, d: 120, oy: 44, shadowW: 230, shadowOy: 64 };

const HALL = { x0: 12, x1: 148, y0: 40, y1: 108, h: 44 };
/** The roof: its ridge's ground row and height, the south slope's rise a row, the north slope's. */
const ROOF = { ridge: 88, eave: 41, south: 1.2, north: 0.5, over: 3 };
const RIDGE_Z = ROOF.eave + (HALL.y1 + ROOF.over - ROOF.ridge) * ROOF.south;
/** The north light: glazed between these columns and ground rows. */
const GLAZING = { x0: 22, x1: 138, y0: 46, y1: 84 };
const CHIMNEY = { x0: 116, x1: 128, y0: 60, y1: 72, h: 94 };
const DOOR = { x: 100, half: 9, h: 31 };
const WINDOW = { x: 50, half: 21, z0: 12, z1: 34 };
/** The palette hung out for a sign, by the door: its middle on the front, its height. */
const SIGN = { x: 131, z: 28 };

const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
const AMBIENT = 0.2, TOP_LIGHT = AMBIENT + (1 - AMBIENT) * LIGHT[2], SHADE_SPAN = 3.8;
const SNOW = [0xffffff, 0xeef4f9, 0xd7e3ee, 0xb9cadb, 0x98abc0, 0x7a8ea6];
const SKY = [0x6ea3d8, 0x86b6e2, 0xa2c9ec, 0xbedbf3, 0xd9eaf8];

const Part = { None: 0, Base: 1, Hall: 2, Roof: 3, Chimney: 4, Step: 5 } as const;

interface HouseArt { body: Raster; shadow: Raster; window: { x: number; y: number }; smoke: { x: number; y: number } }

export function paintStudioHouse(flat = false): HouseArt {
  const { w: FW, d: FD, oy: OY } = STUDIO_HOUSE;
  /** The roof's top over a ground row: up from the south eave steeply to the ridge, down gently to the north eave. */
  const roofZ = (gy: number) => (gy + 0.5 >= ROOF.ridge ? RIDGE_Z - (gy + 0.5 - ROOF.ridge) * ROOF.south : RIDGE_Z - (ROOF.ridge - gy - 0.5) * ROOF.north);
  const doorway = (x: number, z: number) => Math.abs(x + 0.5 - DOOR.x) <= DOOR.half && z >= 3 && z < DOOR.h;
  const solid = (x: number, gy: number, z: number): number => {
    if (x < 0 || x >= FW || gy < 0 || gy >= FD || z < 0) return Part.None;
    if (x >= CHIMNEY.x0 && x < CHIMNEY.x1 && gy >= CHIMNEY.y0 && gy < CHIMNEY.y1 && z < CHIMNEY.h) return Part.Chimney;
    if (x >= HALL.x0 && x < HALL.x1 && gy >= HALL.y0 && gy < HALL.y1 && z < HALL.h) {
      if (gy >= HALL.y1 - 3 && doorway(x, z)) return Part.None;
      return Part.Hall;
    }
    const o = ROOF.over;
    if (x >= HALL.x0 - o && x < HALL.x1 + o && gy >= HALL.y0 - o && gy < HALL.y1 + o && z >= ROOF.eave && z < roofZ(gy)) return Part.Roof;
    if (z < 3 && x >= HALL.x0 - 2 && x < HALL.x1 + 2 && gy >= HALL.y0 - 2 && gy < HALL.y1 + 2) return Part.Base;
    if (Math.abs(x + 0.5 - DOOR.x) <= DOOR.half + 3 && gy >= HALL.y1 + 2 && gy < HALL.y1 + 8 && z < (gy < HALL.y1 + 5 ? 3 : 1)) return Part.Step;
    return Part.None;
  };
  const shadowed = (x: number, gy: number, z: number, ray = { length: 1, east: 1 }) => {
    if (flat) return false;
    for (let t = 1; z + t / ray.length < CHIMNEY.h + 2; t += 0.5)
      if (solid(Math.floor(x + 0.5 - ray.east * t), Math.floor(gy + 0.5 + 0.8 * t), Math.floor(z + 0.5 + t / ray.length))) return true;
    return false;
  };
  const shade = (n: number[], dark: boolean) => {
    if (flat) return 0;
    const lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return Math.round((1 - (AMBIENT + (1 - AMBIENT) * (dark ? 0 : lam)) / TOP_LIGHT) * SHADE_SPAN);
  };
  const step = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))];

  /** The front between its timbers: the door, the window, the sign, the frame; -1 for plain plaster. */
  const facade = (x: number, z: number, s: number): number => {
    const dx = x + 0.5 - DOOR.x, adx = Math.abs(dx);
    // The lintel over the door.
    if (adx <= DOOR.half + 3 && z >= DOOR.h && z < DOOR.h + 3) return step(WOOD, (z === DOOR.h + 2 ? 2 : 3) + s);
    // The window: a wide frame of small panes, warm from the sunlit studio inside; snow on its sill.
    const wx = x + 0.5 - WINDOW.x, awx = Math.abs(wx);
    if (awx <= WINDOW.half + 2 && z >= WINDOW.z0 - 2 && z < WINDOW.z1 + 2) {
      if (z < WINDOW.z0) return z === WINDOW.z0 - 1 ? SNOW[0] : SNOW[2];
      if (awx > WINDOW.half || z >= WINDOW.z1) return step(WOOD, 1 + s);
      const u = Math.floor(wx + WINDOW.half), v = z - WINDOW.z0;
      if (u % 7 === 0 || v % 11 === 0) return step(WOOD, 1 + Math.min(1, s));
      // Light through the far panes, an easel's shape against it in one.
      if (!flat && u > 7 && u < 14 && v > 1 && v < 11 && (u === 10 || v === 6 || (u === 9 || u === 11) && v > 6)) return WOOD[3];
      return v > 7 ? GOLD[0] : GOLD[1];
    }
    // The palette hung out on an iron arm: a kidney of pale wood, its thumb hole, four blobs of paint.
    const px = x + 0.5 - SIGN.x, pz = z - SIGN.z;
    if (pz === 9 && px > -10 && px < 9) return IRON[2];
    if (pz > 6 && pz < 9 && Math.abs(px + 5) < 0.6) return IRON[3];
    const d = Math.hypot(px / 9, (pz + 0.5) / 5.5);
    if (d < 1) {
      if (Math.hypot(px - 4, pz + 1) < 1.3) return step(PLASTER, 2 + s);
      const blobs: [number, number, number][] = [[-5, 2, TERRA[1]], [-1, 3, GOLD[1]], [3, 2.5, BLUE[2]], [-5, -2, GREEN[3]]];
      for (const [bx, bz, c] of blobs) if (Math.abs(px - bx) < 1.5 && Math.abs(pz - bz) < 1) return c;
      return d > 0.82 ? WOOD[2] : WOOD[1];
    }
    return -1;
  };
  /** The door at the back of its doorway, painted blue in planks, a brass knob, in the doorway's shade at its top. */
  const door = (x: number, z: number): number => {
    const dx = x + 0.5 - DOOR.x;
    if (Math.abs(dx) > DOOR.half - 1.5) return WOOD[4];
    if (z === 15 && dx > 4 && dx < 7) return GOLD[1];
    return step(BLUE, (Math.floor(dx + DOOR.half) % 4 === 0 ? 3 : 2) + (z > DOOR.h - 4 ? 1 : 0));
  };
  /** The frame of timbers: corner posts, sill and top plates, a rail, posts by the openings, braces. */
  const timber = (x: number, z: number): boolean => {
    if (x < HALL.x0 + 4 || x >= HALL.x1 - 4 || z < 6 || z >= HALL.h - 4) return true;
    const near = (c: number) => Math.abs(x + 0.5 - c) < 1.5;
    if (near(DOOR.x - DOOR.half - 4.5) || near(DOOR.x + DOOR.half + 4.5) || near(WINDOW.x - WINDOW.half - 4.5) || near(WINDOW.x + WINDOW.half + 4.5)) return true;
    if (z >= 22 && z < 25 && !(Math.abs(x + 0.5 - WINDOW.x) < WINDOW.half + 3) && !(Math.abs(x + 0.5 - DOOR.x) < DOOR.half + 4)) return true;
    // A brace in each of the end panels, rising toward the middle.
    const brace = (x0: number, dir: number) => { const u = (x + 0.5 - x0) * dir; return u > 0 && u < 15 && Math.abs(z - 6 - u * 1.1) < 1.6 && z < 22; };
    return brace(HALL.x0 + 4, 1) || brace(HALL.x1 - 4, -1);
  };

  const colour = (part: number, x: number, gy: number, z: number, top: boolean): number => {
    switch (part) {
      case Part.Base: case Part.Step: {
        const s = shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        // Snow drifted against the plinth at the corners.
        if (!flat && top && valueNoise(x / 7, gy / 4, 141) > 0.62) return step(SNOW, 1 + s);
        return step(STONE, (top ? 3 : 5) + s);
      }
      case Part.Hall: {
        const dark = shadowed(x, gy, top ? z + 1 : z), s = shade(top ? [0, 0, 1] : [0, 1, 0], dark);
        if (top) return step(PLASTER, 2 + s);
        if (gy === HALL.y1 - 1) {
          const f = facade(x, z, s);
          if (f >= 0) return f;
          if (timber(x, z)) return step(WOOD, (z === HALL.h - 5 || z === 5 ? 2 : 3) + s);
          return step(PLASTER, 1 + s + (!flat && valueNoise(x / 9, z / 6, 142) > 0.7 ? 1 : 0));
        }
        if (gy === HALL.y1 - 4 && doorway(x, z)) return door(x, z);
        // The doorway's reveals.
        return step(PLASTER, 3 + s);
      }
      case Part.Chimney: {
        const s = shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        // Its top: a rim of stone round the dark of the flue.
        if (top) return x >= CHIMNEY.x0 + 3 && x < CHIMNEY.x1 - 3 && gy >= CHIMNEY.y0 + 3 && gy < CHIMNEY.y1 - 3 ? STONE[7] : step(STONE, 3 + s);
        if (z >= CHIMNEY.h - 3) return step(STONE, (z === CHIMNEY.h - 1 ? 2 : 3) + s);
        // Bricks in courses of 3, staggered; a dusting of snow on the cap.
        const course = Math.floor(z / 3), joint = z % 3 === 2 || (x + (course % 2 ? 3 : 0)) % 6 === 0;
        return step(TERRA, (joint ? 3 : 2) + s);
      }
      case Part.Roof: {
        const south = gy + 0.5 >= ROOF.ridge, o = ROOF.over;
        const n = south ? [0, 0.77, 0.64] : [0, -0.45, 0.89];
        const s = shade(n, shadowed(x, gy, Math.ceil(roofZ(gy))));
        if (!top && gy >= HALL.y1 + o - 1) return step(SLATE, 4 + Math.min(1, s));
        // The ridge, capped with snow.
        if (Math.abs(gy + 0.5 - ROOF.ridge) < 2) return step(SNOW, 1 + Math.min(1, s));
        if (Math.abs(gy + 0.5 - ROOF.ridge) < 3.5) return step(SLATE, 4 + s);
        if (south) {
          // Slates in staggered rows; snow along the eave and in drifts where the slope meets the ends.
          const row = Math.floor((HALL.y1 + o - gy) / 3), col = Math.floor((x + (row % 2 ? 4 : 0)) / 8);
          // Snow lies on the lower courses, its top edge drifting up and down along the roof by whole slates.
          const drift = 3 + 3 * Math.floor(flat ? 0 : valueNoise(Math.floor(x / 8), 0, 143) * 3);
          if (gy >= HALL.y1 + o - drift) return step(SNOW, (gy === HALL.y1 + o - drift ? 0 : 1) + s);
          if (!flat && hash(col, row, 144) < 0.05) return step(SLATE, 3 + s);
          const joint = gy % 3 === 0 || (x + (row % 2 ? 4 : 0)) % 8 === 0;
          return step(SLATE, 2 + s + (joint ? 1 : 0));
        }
        // The north slope: a long glazed light between rafters, the sky in it; slate round it, snow at its eave.
        if (gy < HALL.y0 - o + 4) return step(SNOW, 1 + Math.min(1, s));
        if (x >= GLAZING.x0 && x < GLAZING.x1 && gy >= GLAZING.y0 && gy < GLAZING.y1) {
          const u = x - GLAZING.x0, v = gy - GLAZING.y0;
          if (u % 16 === 0 || u === GLAZING.x1 - GLAZING.x0 - 1) return WOOD[u % 16 === 0 ? 2 : 4];
          if (v === 0 || v === GLAZING.y1 - GLAZING.y0 - 1 || v % 10 === 0) return IRON[v === 0 ? 3 : 2];
          // The sky mirrored in the panes, a streak of glare across them.
          if (!flat && (u + v * 2) % 46 < 5) return SKY[4];
          return SKY[v < 14 ? 2 : 3];
        }
        const row = Math.floor(gy / 3), joint = gy % 3 === 0 || (x + (row % 2 ? 4 : 0)) % 8 === 0;
        return step(SLATE, 2 + s + (joint ? 1 : 0));
      }
    }
    return -1;
  };

  const body = new Raster(FW, OY + FD);
  for (let sy = 0; sy < OY + FD; sy++) for (let x = 0; x < FW; x++) {
    const y = sy - OY;
    for (let gy = FD - 1; gy >= 0; gy--) {
      const z = gy - y;
      if (z < 0) break;
      const part = solid(x, gy, z);
      if (!part) continue;
      const c = colour(part, x, gy, z, !solid(x, gy, z + 1));
      if (c >= 0) body.set(x, sy, c);
      break;
    }
  }
  // Snow on the chimney's cap.
  const capY = OY + CHIMNEY.y1 - 1 - CHIMNEY.h;
  for (let x = CHIMNEY.x0; x < CHIMNEY.x1; x++) body.set(x, capY, SNOW[x < CHIMNEY.x0 + 5 ? 0 : 1]);

  const shadow = new Raster(STUDIO_HOUSE.shadowW, STUDIO_HOUSE.shadowOy + FD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < shadow.w; x++) {
    const gy = sy - STUDIO_HOUSE.shadowOy;
    if (solid(x, gy, 0)) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => solid(x + dx, gy + dy, 0))) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  return {
    body, shadow,
    window: { x: WINDOW.x, y: OY + HALL.y1 + 8 },
    smoke: { x: (CHIMNEY.x0 + CHIMNEY.x1) / 2, y: capY - 2 },
  };
}

let houseArt: { body: Texture; shadow: Texture; glow: Texture; puff: Texture; art: HouseArt } | undefined;

function sprite(t: Texture, ax: number, ay: number): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / STUDIO_HOUSE.P);
  return s;
}

/** The workshop's house on its footprint, its cast shadow, and its motion: the chimney's smoke, the window's glow. */
export function studioHouse(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!houseArt) {
    const h = paintStudioHouse();
    houseArt = { body: h.body.texture(), shadow: h.shadow.texture(), glow: glowTexture(24, 9, 3, 1.4), puff: glowTexture(4, 3, 2, 1.2), art: h };
  }
  const a = houseArt, h = a.art, K = B / STUDIO_HOUSE.P, body = new Container(), shadow = new Container();
  body.addChild(sprite(a.body, 0, STUDIO_HOUSE.oy));
  shadow.addChild(sprite(a.shadow, 0, STUDIO_HOUSE.shadowOy));
  // The window's warm light on the snow before it.
  const glow = new Sprite(a.glow);
  glow.anchor.set(0.5);
  glow.scale.set(B / 25);
  glow.tint = 0xffd890;
  glow.blendMode = 'add';
  glow.position.set(h.window.x * K, (h.window.y - STUDIO_HOUSE.oy) * K);
  shadow.addChild(glow);
  // Smoke from the chimney: soft puffs rising and drifting east, each on the art grid.
  const puffs = Array.from({ length: 6 }, (_, k) => {
    const s = new Sprite(a.puff);
    s.anchor.set(0.5);
    s.tint = 0xc9ccd2;
    body.addChild(s);
    return { s, phase: k / 6 };
  });
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  return {
    body, shadow,
    update(time) {
      for (const p of puffs) {
        const t = (time * 0.16 + p.phase) % 1;
        p.s.position.set(Math.round(h.smoke.x + t * 22 + Math.sin(t * 4 + p.phase * 9) * 2) * K, Math.round(h.smoke.y - STUDIO_HOUSE.oy - t * 46) * K);
        p.s.scale.set(K * (0.8 + t * 1.6));
        p.s.alpha = 0.5 * Math.sin(Math.PI * t) ** 0.7;
      }
      glow.alpha = 0.22 + 0.04 * Math.sin(time * 0.9);
    },
  };
}
