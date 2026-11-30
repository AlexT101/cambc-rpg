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
import { FOLIAGE, LINEN } from './studio-props';

/**
 * The workshop's house outdoors, at the characters' 40 art pixels a tile, painted as solids in the islands'
 * projection and lit by their sun (west, south, above) with cast shadows, as the lab's house is: a half-timbered
 * painter's studio on a stone plinth, its oak frame standing proud of the plaster; a steep slate roof to the south,
 * laid in courses, snow drifted on its lower courses and capping its ridge, icicles along the eave; to the north a
 * long shallow slope glazed for the north light (seen over the ridge from here, the sky in its panes, snow in their
 * corners); a brick chimney through the south slope over the fireplace inside, a corbelled cap and two pots smoking;
 * a deep-set window lit by the fire, its curtains, the easel and the sill's plants against the glow, a snowy sill and
 * a window box of evergreen under it; a blue door under a little hood, a lantern by it; logs stacked against the east
 * end under the palette hung out for a sign; a potted fir by the door; snow banked along the plinth.
 */
export const STUDIO_HOUSE = { P: 40, w: 160, d: 120, oy: 44, shadowW: 230, shadowOy: 64 };

const HALL = { x0: 12, x1: 148, y0: 40, y1: 108, h: 41 };
/** The front's ground row. */
const FRONT = HALL.y1 - 1;
/** The roof: its ridge's ground row and height, the south slope's rise a row, the north slope's; its fascia's depth. */
const ROOF = { ridge: 88, eave: 41, south: 1.2, north: 0.5, over: 3, fascia: 3 };
const RIDGE_Z = ROOF.eave + (HALL.y1 + ROOF.over - ROOF.ridge) * ROOF.south;
/** The north light: glazed between these columns and ground rows. */
const GLAZING = { x0: 22, x1: 138, y0: 50, y1: 80 };
/** The chimney through the south slope, over the fireplace in the room's north-east; its corbelled cap's depth. */
const CHIMNEY = { x0: 111, x1: 131, y0: 92, y1: 104, h: 70, cap: 3 };
/**
 * A dormer on the south slope's west, the studio's loft window: its middle and half width, its back (where its roof
 * meets the slope's) and front rows, its walls' height, and its roof's rise a column.
 */
const DORMER = { x: 46, half: 16, y0: 88, y1: 104, wall: 55, pitch: 0.68 };
/** Its two pots: their axes, ground row, radius and height. */
const POT = { xs: [116.5, 125.5], gy: 98, r: 2.7, h: 4 };
const DOOR = { x: 100, half: 9, h: 30 };
/** The window's middle, half width and opening (set back two rows). */
const WINDOW = { x: 48, half: 18, z0: 12, z1: 29 };
/** The hood over the door: its half width, how far it stands out, its height at the wall. */
const HOOD = { half: DOOR.half + 4, out: 3, z: 36 };
/** Logs stacked against the east end. */
const LOGS = { x0: 122, x1: 146, out: 4 };
/** The lantern on its bracket by the door: its middle and the foot of its glass. */
const LANTERN = { x: 118, z: 20 };
/** The palette hung out for a sign: its middle on the front, its height. */
const SIGN = { x: 134, z: 23 };
/** A potted fir by the door: its middle column and ground row. */
const FIR = { x: 78, gy: 112 };
/** The facade's top: rows above this are under the eave. */
const PLATE = 32;

const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
const AMBIENT = 0.2, TOP_LIGHT = AMBIENT + (1 - AMBIENT) * LIGHT[2], SHADE_SPAN = 3.8;
const SNOW = [0xffffff, 0xeef4f9, 0xd7e3ee, 0xb9cadb, 0x98abc0, 0x7a8ea6];
const ICE = [0xf4fbff, 0xd2e9f7, 0xa6cde8, 0x7fadd2];
const SKY = [0x6ea3d8, 0x86b6e2, 0xa2c9ec, 0xbedbf3, 0xd9eaf8];
const SOOT = 0x2a2426;

const Part = { None: 0, Base: 1, Hall: 2, Roof: 3, Chimney: 4, Cap: 5, Pot: 6, Step: 7, Hood: 8, Sill: 9, Box: 10, Logs: 11, Drift: 12, Dormer: 13, DormerRoof: 14 } as const;

interface HouseArt {
  body: Raster; shadow: Raster; glass: Raster;
  window: { x: number; y: number }; lantern: { x: number; y: number };
  smoke: { x: number; y: number }[]; drips: { x: number; y: number }[];
}

export function paintStudioHouse(flat = false): HouseArt {
  const { w: FW, d: FD, oy: OY } = STUDIO_HOUSE;
  const o = ROOF.over;
  /** The roof's top over a ground row: up from the south eave steeply to the ridge, down gently to the north eave. */
  const roofZ = (gy: number) => (gy + 0.5 >= ROOF.ridge ? RIDGE_Z - (gy + 0.5 - ROOF.ridge) * ROOF.south : RIDGE_Z - (ROOF.ridge - gy - 0.5) * ROOF.north);
  const hoodZ = (gy: number) => HOOD.z - (gy - HALL.y1) * 0.8;
  const inDoor = (x: number, z: number) => Math.abs(x + 0.5 - DOOR.x) <= DOOR.half && z >= 3 && z < DOOR.h;
  const inWindow = (x: number, z: number) => Math.abs(x + 0.5 - WINDOW.x) <= WINDOW.half && z >= WINDOW.z0 && z < WINDOW.z1;
  /** The stacked logs' ends: rows of 5, each laid in the grooves of the one below. */
  const logAt = (x: number, z: number) => {
    let best = { d: 9, cx: 0, cz: 0 };
    for (let k = 0; k < 3; k++) {
      const cz = 2.5 + 5 * k, off = (k % 2) * 2.5;
      const j = Math.round((x + 0.5 - LOGS.x0 - 2.5 - off) / 5), cx = LOGS.x0 + 2.5 + off + 5 * j;
      if (cx - 2.5 < LOGS.x0 || cx + 2.5 > LOGS.x1) continue;
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d < best.d) best = { d, cx, cz };
    }
    return best;
  };
  /** Snow banked along the plinth, rising and falling along it, kept off the step. */
  const driftZ = (x: number, gy: number) => Math.floor(valueNoise(x / 8, 0, 145) * 6) - 1 - (gy - HALL.y1 - 2);

  const solid = (x: number, gy: number, z: number): number => {
    if (x < 0 || x >= FW || gy < 0 || gy >= FD || z < 0) return Part.None;
    const top = CHIMNEY.h;
    if (z >= top && z < top + POT.h && Math.abs(gy + 0.5 - POT.gy) < 3)
      for (const px of POT.xs) if (Math.hypot(x + 0.5 - px, gy + 0.5 - POT.gy) < POT.r) return Part.Pot;
    if (z >= top - CHIMNEY.cap && z < top && x >= CHIMNEY.x0 - 1 && x < CHIMNEY.x1 + 1 && gy >= CHIMNEY.y0 - 1 && gy < CHIMNEY.y1 + 1) return Part.Cap;
    if (z < top - CHIMNEY.cap && x >= CHIMNEY.x0 && x < CHIMNEY.x1 && gy >= CHIMNEY.y0 && gy < CHIMNEY.y1) return Part.Chimney;
    if (x >= HALL.x0 && x < HALL.x1 && gy >= HALL.y0 && gy < HALL.y1 && z < HALL.h) {
      if (gy >= FRONT - 2 && inDoor(x, z)) return Part.None;
      if (gy >= FRONT - 1 && inWindow(x, z)) return Part.None;
      return Part.Hall;
    }
    const ddx = Math.abs(x + 0.5 - DORMER.x);
    if (gy >= DORMER.y0 && gy <= DORMER.y1 && z >= ROOF.eave && ddx <= DORMER.half + 1) {
      const gable = DORMER.wall + (DORMER.half - ddx) * DORMER.pitch;
      if (gy < DORMER.y1 && ddx <= DORMER.half && z < gable) return Part.Dormer;
      if (z < gable + DORMER.pitch + 1.5 && z >= gable - 1 - (ddx > DORMER.half ? 1 : 0)) return Part.DormerRoof;
    }
    if (x >= HALL.x0 - o && x < HALL.x1 + o && gy >= HALL.y0 - o && gy < HALL.y1 + o && z >= ROOF.eave - ROOF.fascia && z < roofZ(gy)) return Part.Roof;
    const front = gy >= HALL.y1;
    if (front && gy < HALL.y1 + HOOD.out && Math.abs(x + 0.5 - DOOR.x) <= HOOD.half && z < hoodZ(gy) && z >= hoodZ(gy) - 3) return Part.Hood;
    const awx = Math.abs(x + 0.5 - WINDOW.x);
    if (front && gy < HALL.y1 + 2 && awx <= WINDOW.half + 3 && z >= WINDOW.z0 - 2 && z < WINDOW.z0) return Part.Sill;
    if (front && gy < HALL.y1 + 3 && awx <= WINDOW.half + 1 && z >= 4 && z < 9) return Part.Box;
    if (front && gy < HALL.y1 + LOGS.out && x >= LOGS.x0 && x < LOGS.x1 && (z < 10 || (z < 15 && logAt(x, z).d < 2.6))) return Part.Logs;
    if (z < 3 && x >= HALL.x0 - 2 && x < HALL.x1 + 2 && gy >= HALL.y0 - 2 && gy < HALL.y1 + 2) return Part.Base;
    const atStep = Math.abs(x + 0.5 - DOOR.x) <= DOOR.half + 3;
    if (atStep && gy >= HALL.y1 + 2 && gy < HALL.y1 + 8 && z < (gy < HALL.y1 + 5 ? 3 : 1)) return Part.Step;
    if (!atStep && gy >= HALL.y1 + 2 && gy < HALL.y1 + 5 && x >= HALL.x0 - 2 && x < HALL.x1 + 2 && z < driftZ(x, gy)) return Part.Drift;
    return Part.None;
  };
  /** The fir as a solid for the shadows only (it's painted by hand): a pot and a cone. */
  const fir = (x: number, gy: number, z: number) => {
    const r = z < 6 ? 3.5 : z < 30 ? 6.5 * (1 - (z - 6) / 25) : 0;
    return Math.hypot(x + 0.5 - (FIR.x + 0.5), gy + 0.5 - FIR.gy) < r;
  };
  const occludes = (x: number, gy: number, z: number) => !!solid(x, gy, z) || fir(x, gy, z);
  const MAX_Z = CHIMNEY.h + POT.h + 2;
  /** The dormer's window: under its gable, lit from the loft. */
  const inDormerWindow = (x: number, gy: number, z: number) => Math.abs(x + 0.5 - DORMER.x) <= 8 && z >= roofZ(gy) + 2 && z < DORMER.wall + 5 - Math.max(0, Math.abs(x + 0.5 - DORMER.x) - 5);
  const shadowed = (x: number, gy: number, z: number, ray = { length: 1, east: 1 }) => {
    if (flat) return false;
    for (let t = 1; z + t / ray.length < MAX_Z; t += 0.5)
      if (occludes(Math.floor(x + 0.5 - ray.east * t), Math.floor(gy + 0.5 + 0.8 * t), Math.floor(z + 0.5 + t / ray.length))) return true;
    return false;
  };
  const shade = (n: number[], dark: boolean) => {
    if (flat) return 0;
    const lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return Math.round((1 - (AMBIENT + (1 - AMBIENT) * (dark ? 0 : lam)) / TOP_LIGHT) * SHADE_SPAN);
  };
  const step = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))];
  const noise = (x: number, y: number, seed: number) => (flat ? 0.5 : valueNoise(x, y, seed));

  // ---------------------------------------------------------------- the front

  /** The lantern on its bracket by the door: an iron arm from the post, a cap, four panes lit, a foot. */
  const lantern = (x: number, z: number): number => {
    const u = x - LANTERN.x, v = z - LANTERN.z;
    if (v === 9 && u >= -5 && u <= 0) return IRON[4];
    if (v === 8 && u === 0) return IRON[4];
    if (v === 7 && Math.abs(u) <= 1) return IRON[3];
    if (v === 6 && Math.abs(u) <= 2) return u < 0 ? IRON[2] : IRON[4];
    if (v >= 1 && v <= 5 && Math.abs(u) <= 2) {
      if (Math.abs(u) === 2) return IRON[u < 0 ? 3 : 4];
      return v === 2 && u === 0 ? 0xffffff : v <= 2 ? GOLD[0] : GOLD[1];
    }
    if (v === 0 && Math.abs(u) <= 2) return IRON[4];
    if (v === -1 && u === 0) return IRON[4];
    return -1;
  };
  /** The palette hung out on an iron arm from the corner post: a kidney of pale wood, its thumb hole, four blobs. */
  const sign = (x: number, z: number): number => {
    const px = x + 0.5 - SIGN.x, pz = z - SIGN.z;
    if (pz === 8 && px > -7 && px < 11) return IRON[4];
    if (pz > 5 && pz < 8 && (Math.abs(px + 5) < 0.6 || Math.abs(px - 5) < 0.6)) return IRON[3];
    const d = Math.hypot(px / 9, (pz + 0.5) / 5.5);
    if (d < 1) {
      if (Math.hypot(px - 4, pz + 1) < 1.3) return -2;
      const blobs: [number, number, number][] = [[-5, 2, TERRA[1]], [-1, 3, GOLD[1]], [3, 2.5, BLUE[2]], [-5, -2, GREEN[3]]];
      for (const [bx, bz, c] of blobs) if (Math.abs(px - bx) < 1.5 && Math.abs(pz - bz) < 1) return c;
      return d > 0.82 ? WOOD[2] : pz > 2 ? WOOD[0] : WOOD[1];
    }
    return -1;
  };
  /** The oak frame: sill and top plates, corner posts, posts by the openings, rails and braces in the panels. */
  const timber = (x: number, z: number): boolean => {
    if (x < HALL.x0 || x >= HALL.x1 || z < 4) return false;
    if (z < 7 || z >= PLATE) return true;
    if (x < HALL.x0 + 4 || x >= HALL.x1 - 4) return true;
    const awx = Math.abs(x + 0.5 - WINDOW.x), adx = Math.abs(x + 0.5 - DOOR.x);
    if ((awx > WINDOW.half + 2 && awx <= WINDOW.half + 5) || (adx > DOOR.half + 2 && adx <= DOOR.half + 5)) return true;
    const west = x + 0.5 < WINDOW.x - WINDOW.half - 5, mid = x + 0.5 > WINDOW.x + WINDOW.half + 5 && x + 0.5 < DOOR.x - DOOR.half - 5;
    if ((west || mid) && z >= 18 && z < 21) return true;
    // A brace in each, rising east from the sill plate to the rail.
    const brace = (x0: number, slope: number, span: number) => { const u = x + 0.5 - x0; return u > 0 && u < span && Math.abs(z - 7 - u * slope) < 1.2 && z < 18; };
    return (west && brace(HALL.x0 + 4, 11 / 9, 9)) || (mid && brace(WINDOW.x + WINDOW.half + 5, 11 / 15, 15));
  };
  /** The frames of the openings, on the face: the window's, the door's jambs and head. */
  const frame = (x: number, z: number): boolean => {
    const awx = Math.abs(x + 0.5 - WINDOW.x), adx = Math.abs(x + 0.5 - DOOR.x);
    if (awx <= WINDOW.half + 2 && z >= WINDOW.z0 && z < WINDOW.z1 + 2 && !inWindow(x, z)) return true;
    return adx <= DOOR.half + 2 && z >= 3 && z < DOOR.h + 2 && !inDoor(x, z);
  };
  /** What stands proud of the plaster, casting a pixel's shadow east and down onto it. */
  const proud = (x: number, z: number) => timber(x, z) || frame(x, z) || sign(x, z) !== -1 || lantern(x, z) !== -1;

  /** The front, at a column and height, `s` its light: -1 where the solids beneath show through. */
  const facade = (x: number, z: number, s: number): number => {
    const l = lantern(x, z);
    if (l !== -1) return l;
    const g = sign(x, z);
    if (g === -2) return step(PLASTER, 2 + s);
    if (g !== -1) return g;
    if (frame(x, z)) {
      const awx = Math.abs(x + 0.5 - WINDOW.x);
      const edge = awx <= WINDOW.half + 2 && awx > WINDOW.half + 1 ? (x + 0.5 < WINDOW.x ? -1 : 1) : 0;
      return step(WOOD, 1 + s + (edge > 0 ? 1 : 0) + (z === WINDOW.z1 + 1 || z === DOOR.h + 1 ? -1 : 0));
    }
    if (timber(x, z)) {
      // Light on the tops of the horizontals and the west sides of the posts, shade under and east.
      const up = !timber(x, z + 1), down = !timber(x, z - 1), west = !timber(x - 1, z), east = !timber(x + 1, z);
      const grain = !flat && hash(x >> 1, Math.floor(z / 4), 146) < 0.12 ? 1 : 0;
      return step(WOOD, 2 + s + (up || west ? -1 : 0) + (down || east ? 1 : 0) + grain + (z >= PLATE ? 1 : 0));
    }
    // Plaster: a step darker in the frame's shadow and under the eave, washed unevenly.
    const cast = proud(x - 1, z) || proud(x, z + 1) || proud(x - 1, z + 1) ? 1 : 0;
    const eave = z >= PLATE - 2 ? 1 : 0;
    const wash = noise(x / 9, z / 6, 142) > 0.68 ? 1 : 0;
    return step(PLASTER, 1 + s + Math.min(1, cast + eave) + wash);
  };

  /** The window's glass, deep in its reveal: the room's firelight, its curtains, the easel and the sill's plants. */
  const glass = (x: number, z: number, dark: boolean): number => {
    const u = x - (WINDOW.x - WINDOW.half), v = z - WINDOW.z0, W = WINDOW.half * 2, H = WINDOW.z1 - WINDOW.z0;
    const d = dark ? 1 : 0;
    if (u === 12 || u === 23 || v === 8) return step(WOOD, 3 + d);
    // Curtains tied back, their folds.
    const tie = v === 9 ? 1 : 0;
    if (u <= 2 - (v < 9 && v > 3 ? 1 : 0) + tie || u >= W - 3 + (v < 9 && v > 3 ? 1 : 0) - tie)
      return step(LINEN, 2 + d + ((u === 1 || u === W - 2) ? 1 : 0) + (v === 9 ? 1 : 0));
    // The sill's plants inside, dark against the light: a pot and a round of leaves each.
    for (const [pu, ph] of [[6, 5], [18, 3], [29, 6]] as const) {
      const du = u + 0.5 - pu;
      if (v <= 1 && Math.abs(du) <= 1.5) return step(TERRA, 3 + d);
      // Leaves: upright blades fanning from the pot, the middle one tallest.
      if (v >= 2 && ((Math.abs(du) < 0.6 && v < 2 + ph) || (Math.abs(Math.abs(du) - 1.5 - (v - 2) * 0.35) < 0.5 && v < 1 + ph))) return step(FOLIAGE, 5 + d);
    }
    // The glow: brightest low and towards the fire (east).
    const g = Math.hypot((u - W * 0.6) / W, v / (H * 1.3));
    return step(GOLD, (g < 0.32 ? 0 : g < 0.62 ? 1 : 2) + d);
  };
  /** The door, deep in its doorway: blue planks, iron straps, a brass knob. */
  const door = (x: number, z: number, dark: boolean): number => {
    const dx = x + 0.5 - DOOR.x, d = dark ? 1 : 0;
    if (z === 15 && dx > 4 && dx < 7) return GOLD[1];
    if (z === 16 && dx > 4 && dx < 7) return GOLD[3];
    if ((z === 8 || z === 23) && dx < 3) return IRON[3 + d];
    const plank = Math.floor(dx + DOOR.half) % 4 === 0;
    return step(BLUE, 2 + d + (plank ? 1 : 0));
  };

  // ---------------------------------------------------------------- the roof

  /** The south slope's rows, counted in screen rows up from its eave. */
  const eaveRow = Math.round(HALL.y1 + o - 1 - roofZ(HALL.y1 + o - 1));
  const ridgeRow = Math.round(ROOF.ridge - RIDGE_Z);
  /** How far the snow on the south slope reaches up from the eave, by column, in whole pixels. */
  const snowLine = (x: number) => 5 + Math.round(noise(x / 11, 0, 143) * 7 + noise(x / 4, 1, 147) * 2);

  const colour = (part: number, x: number, gy: number, z: number, top: boolean): number => {
    const r = gy - z;
    switch (part) {
      case Part.Base: case Part.Step: {
        const s = shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        if (top) {
          if (!flat && noise(x / 6, gy / 3, 141) > (part === Part.Step ? 0.66 : 0.5)) return step(SNOW, 1 + s);
          return step(STONE, 2 + s);
        }
        // Dressed blocks, their joints staggered course to course.
        const course = part === Part.Step ? 0 : Math.floor(z / 3), w = 8 + Math.floor(hash(Math.floor(x / 10), course, 148) * 4);
        if ((x + course * 5) % w === 0) return step(STONE, 5 + s);
        return step(STONE, (z === 2 || (part === Part.Step && top) ? 3 : 4) + s + (hash(Math.floor((x + course * 5) / w), course, 149) < 0.3 ? 1 : 0));
      }
      case Part.Drift: {
        const s = shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        return step(SNOW, (top ? 0 : 2) + s);
      }
      case Part.Hall: {
        const dark = shadowed(x, gy, top ? z + 1 : z), s = shade(top ? [0, 0, 1] : [0, 1, 0], dark);
        if (top) {
          // The reveals' sills, snow drifted in.
          return step(SNOW, 2 + s);
        }
        if (gy === FRONT) {
          const f = facade(x, z, s);
          if (f >= 0) return f;
        }
        if (gy === FRONT - 2 && inWindow(x, z)) return glass(x, z, dark);
        if (gy === FRONT - 3 && inDoor(x, z)) return door(x, z, dark);
        return step(PLASTER, 3 + s);
      }
      case Part.Sill: {
        const s = shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        return top ? step(SNOW, (gy === HALL.y1 + 1 ? 0 : 1) + s) : step(WOOD, 2 + s);
      }
      case Part.Box: {
        const s = shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        if (top) {
          // Evergreen sprigs, snow caught on them.
          const h = noise(x / 2.5, gy / 2, 150);
          return h > 0.62 ? step(SNOW, 1 + s) : step(FOLIAGE, (h > 0.4 ? 3 : 4) + s);
        }
        return step(WOOD, (z === 8 ? 1 : z === 4 ? 3 : 2) + s + (z === 6 ? 1 : 0));
      }
      case Part.Hood: {
        const s = shade(top ? [0, 0.6, 0.8] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        if (top) return step(SNOW, (gy === HALL.y1 + HOOD.out - 1 ? 0 : 1) + s);
        return z >= Math.ceil(hoodZ(gy)) - 1 ? step(SNOW, 1 + s) : step(WOOD, 2 + s + (z === Math.ceil(hoodZ(gy)) - 3 ? 1 : 0));
      }
      case Part.Logs: {
        const s = shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        if (top) return gy < HALL.y1 + LOGS.out - 1 || hash(x, 0, 151) < 0.7 ? step(SNOW, 1 + s) : step(WOOD, 4 + s);
        if (gy !== HALL.y1 + LOGS.out - 1) return step(WOOD, 4 + s);
        const { d, cx, cz } = logAt(x, z);
        if (d >= 2.0) return WOOD[6];
        // The cut ends, paler toward the light's side.
        const lit = x + 0.5 < cx && z + 0.5 >= cz ? 0 : 1;
        return step(WOOD, lit + s - 1);
      }
      case Part.Chimney: {
        const s = shade([0, 1, 0], shadowed(x, gy, z));
        // Lead where it comes through the slates.
        if (z < roofZ(gy) + 2) return step(IRON, 3 + s);
        // Bricks in courses of 3, staggered; mortar dark; the west edge lit, the east shaded, soot under the cap.
        const course = Math.floor(z / 3), joint = z % 3 === 2 || (x - CHIMNEY.x0 + (course % 2 ? 3 : 0)) % 6 === 5;
        if (joint) return step(TERRA, 4 + Math.min(1, s - 1));
        const b = hash(Math.floor((x - CHIMNEY.x0 + (course % 2 ? 3 : 0)) / 6), course, 152);
        const edge = x === CHIMNEY.x0 ? -1 : x === CHIMNEY.x1 - 1 ? 1 : 0;
        const soot = z >= CHIMNEY.h - CHIMNEY.cap - 4 ? 1 : 0;
        return step(TERRA, 1 + s + edge + soot + (b < 0.18 ? -1 : b > 0.82 ? 1 : 0));
      }
      case Part.Cap: {
        const s = shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        if (top) return step(SNOW, (gy === CHIMNEY.y1 ? 0 : 1) + s);
        const k = CHIMNEY.h - 1 - z;
        return step(STONE, (k === 0 ? 1 : k === 1 ? 3 : 5) + s);
      }
      case Part.Pot: {
        const px = POT.xs.reduce((a, b) => (Math.abs(x + 0.5 - b) < Math.abs(x + 0.5 - a) ? b : a));
        if (top) return Math.abs(x + 0.5 - px) < POT.r - 1 && Math.abs(gy + 0.5 - POT.gy) < 1 ? SOOT : TERRA[1];
        const nx = (x + 0.5 - px) / POT.r, ny = Math.sqrt(Math.max(0, 1 - nx * nx));
        const s = shade([nx, ny, 0], shadowed(x, gy, z));
        const rim = z === CHIMNEY.h + POT.h - 1 ? -1 : 0, soot = z >= CHIMNEY.h + POT.h - 2 ? 1 : 0;
        return step(TERRA, 1 + s + rim + soot);
      }
      case Part.Dormer: {
        const dark = shadowed(x, gy, top ? z + 1 : z), s = shade(top ? [0, 0, 1] : [0, 1, 0], dark), dx = x + 0.5 - DORMER.x;
        if (top) return step(SNOW, 1 + s);
        if (inDormerWindow(x, gy, z)) {
          const v = z - Math.ceil(roofZ(gy) + 2);
          if (Math.abs(Math.abs(dx) - 3) < 0.6 || v === 5) return step(WOOD, 3 + (dark ? 1 : 0));
          return step(GOLD, (v < 4 && Math.abs(dx) < 6 ? 0 : 1) + (dark ? 1 : 0));
        }
        // Its frame, posts at the corners, plaster in the gable.
        const frameAt = Math.abs(dx) <= 10 && z >= roofZ(gy) + 1 && z < DORMER.wall + 6 - Math.max(0, Math.abs(dx) - 6);
        if (frameAt) return step(WOOD, 1 + s + (dx > 4 ? 1 : 0) + (z === Math.floor(roofZ(gy) + 1) ? -1 : 0));
        if (Math.abs(dx) > DORMER.half - 2) return step(WOOD, 2 + s + (dx > 0 ? 1 : -1));
        if (z >= DORMER.wall && z < DORMER.wall + 2) return step(WOOD, 2 + s);
        return step(PLASTER, 1 + s + (z >= DORMER.wall + (DORMER.half - Math.abs(dx)) * DORMER.pitch - 2 ? 1 : 0));
      }
      case Part.DormerRoof: {
        const dx = x + 0.5 - DORMER.x, n = [Math.sign(dx) * 0.67, 0, 0.74];
        const s = shade(top ? n : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z));
        // Snow on both slopes, slates showing at the east slope's edge; barge boards in front, the snow's lip on them.
        if (top) return Math.abs(dx) > DORMER.half - 1 && dx > 0 ? step(SLATE, 2 + s) : step(SNOW, (gy === DORMER.y1 ? 0 : 1) + Math.min(1, s));
        const lip = !solid(x, gy, z + 1) || !solid(x, gy, z + 2);
        return lip ? SNOW[1] : step(WOOD, 3 + Math.min(1, s));
      }
      case Part.Roof: {
        const south = gy + 0.5 >= ROOF.ridge;
        const n = south ? [0, 0.77, 0.64] : [0, -0.45, 0.89];
        const s = shade(n, shadowed(x, gy, Math.ceil(roofZ(gy))));
        // The fascia under the eave, the snow's lip over it.
        if (!top && gy >= HALL.y1 + o - 1) return z >= roofZ(gy) - 1 ? step(SNOW, 1 + Math.min(1, s)) : step(WOOD, (z === ROOF.eave - ROOF.fascia ? 4 : 3) + Math.min(1, s));
        if (!top && gy < HALL.y0 - o + 1) return step(SNOW, 2 + Math.min(1, s));
        // The ridge, capped with snow, a shadow under its south edge.
        if (r >= ridgeRow - 3 && r <= ridgeRow + 1) return step(SNOW, (r === ridgeRow - 3 ? 0 : r === ridgeRow + 1 ? 2 : 1) + Math.min(1, s));
        if (r === ridgeRow + 2) return step(SLATE, 4 + s);
        // Barge boards at the gable ends.
        const end = x < HALL.x0 - o + 2 || x >= HALL.x1 + o - 2;
        if (south) {
          const up = eaveRow - r;
          const line = snowLine(x);
          if (up < line) return step(SNOW, (up === line - 1 ? 0 : up === 0 ? 2 : 1) + Math.min(1, s));
          // Snow banked against the chimney's foot.
          if (x >= CHIMNEY.x0 && x < CHIMNEY.x1 && gy === CHIMNEY.y1 && top) return step(SNOW, 1 + Math.min(1, s));
          if (end) return step(WOOD, (x === HALL.x0 - o || x === HALL.x1 + o - 2 ? 2 : 3) + s);
          // Slates in courses of 7 rows, staggered: each course's lower edge catching the light, a shadow under it.
          const course = Math.floor(up / 7), k = up % 7, off = Math.floor(hash(course, 0, 157) * 9);
          const col = Math.floor((x + off) / 9), t = hash(col, course, 144);
          if (k === 6) return step(SLATE, 4 + Math.min(1, s));
          if ((x + off) % 9 === 0) return step(SLATE, 4 + Math.min(1, s));
          // Each slate's lower edge catches the light, but not every one alike; the upper courses a little paler.
          if (k === 0) return step(SLATE, (t < 0.7 ? 1 : 2) + Math.min(2, s));
          const pale = up > 30 && hash(col, course, 158) < 0.45 ? -1 : 0;
          return step(SLATE, 2 + Math.min(2, s) + pale + (t < 0.15 ? -1 : t > 0.75 ? 1 : 0) + (k === 5 && t > 0.5 ? 1 : 0));
        }
        // The north slope: a long glazed light between rafters, the sky in it, snow in the panes' low corners.
        if (gy < HALL.y0 - o + 4) return step(SNOW, (gy === HALL.y0 - o + 3 ? 0 : 1) + Math.min(1, s));
        if (end) return step(WOOD, 3 + s);
        if (x >= GLAZING.x0 && x < GLAZING.x1 && gy >= GLAZING.y0 && gy < GLAZING.y1) {
          const u = x - GLAZING.x0, v = gy - GLAZING.y0, U = GLAZING.x1 - GLAZING.x0 - 1, V = GLAZING.y1 - GLAZING.y0 - 1;
          const pu = u % 16;
          if (pu === 0 || u === U) return WOOD[u === U ? 4 : 2];
          if (pu === 15) return WOOD[4];
          if (v === V || v % 10 === 0) return v === 0 ? SNOW[2] : IRON[v === V ? 3 : 2];
          // Snow lies in each pane's low (north) corners.
          const pv = v % 10;
          if (pv === 1 && (pu <= 3 || pu >= 12)) return SNOW[pu <= 3 ? 1 : 2];
          if (pv === 2 && (pu <= 1 || pu >= 14)) return SNOW[2];
          if (!flat && (u + v * 2) % 46 < 4) return SKY[4];
          return SKY[pv < 5 ? 3 : 2];
        }
        return step(SLATE, 2 + s + (gy % 4 === 0 ? 1 : 0));
      }
    }
    return -1;
  };

  const body = new Raster(FW, OY + FD), glassMask = new Raster(FW, OY + FD);
  for (let sy = 0; sy < OY + FD; sy++) for (let x = 0; x < FW; x++) {
    const y = sy - OY;
    for (let gy = FD - 1; gy >= 0; gy--) {
      const z = gy - y;
      if (z < 0) break;
      const part = solid(x, gy, z);
      if (!part) continue;
      const c = colour(part, x, gy, z, !solid(x, gy, z + 1));
      if (c >= 0) body.set(x, sy, c);
      if ((part === Part.Hall && gy === FRONT - 2 && inWindow(x, z)) || (part === Part.Dormer && inDormerWindow(x, gy, z) && Math.abs(Math.abs(x + 0.5 - DORMER.x) - 3) >= 0.6)) glassMask.set(x, sy, 0xffffff);
      break;
    }
  }

  // The fir in its pot by the door, painted by hand over the solids: four tiers, snow along their tops.
  const tiers = [{ hem: 7, apex: 17, hw: 6 }, { hem: 12, apex: 21, hw: 5 }, { hem: 17, apex: 25, hw: 3.5 }, { hem: 21, apex: 28, hw: 2 }];
  const tierAt = (u: number, v: number) => {
    for (let t = tiers.length - 1; t >= 0; t--) {
      const { hem, apex, hw } = tiers[t];
      const half = hw * (apex - v) / (apex - hem) + 0.5;
      if (v >= hem && v <= apex && Math.abs(u) <= half) return t;
      // A ragged hem: every third tip hangs a pixel lower.
      if (v === hem - 1 && Math.abs(u) <= hw && (u + t * 2 + 9) % 3 === 0) return t;
    }
    return -1;
  };
  const ground = OY + FIR.gy;
  for (let v = 0; v <= 29; v++) for (let u = -7; u <= 7; u++) {
    const x = FIR.x + u, sy = ground - 1 - v;
    let c = -1;
    if (v <= 5) {
      // The pot: a rim, a body tapering to its foot.
      const hw = v === 5 ? 4 : v === 0 ? 2 : 3;
      if (Math.abs(u) <= hw) c = step(TERRA, (u === -hw ? 1 : u === hw ? 3 : 2) + (v === 4 ? 1 : 0) - (v === 5 && u < hw ? 1 : 0));
    } else {
      const t = tierAt(u, v);
      if (t >= 0) {
        const { hem, apex, hw } = tiers[t];
        const f = u / Math.max(1, hw * (apex - v) / (apex - hem) + 0.5);
        // Snow along the tiers' tops on the lit (west) side, and on the tip.
        const edge = tierAt(u, v + 1) < 0 || (u < 0 && tierAt(u - 1, v + 1) < 0);
        if (edge && (u <= 0 || v >= 27)) c = SNOW[1];
        else {
          const under = t + 1 < tiers.length && v >= tiers[t + 1].hem - 2 ? 1 : 0;
          c = step(FOLIAGE, (f < -0.35 ? 3 : f > 0.4 ? 5 : 4) + under + (v < hem + 1 ? 1 : 0));
        }
      } else if (v === 6 && u === 0) c = WOOD[5];
    }
    if (c >= 0) body.set(x, sy, c);
  }

  // Icicles along the eave, a few under the hood: one pixel wide, now and then two at the root, of varied length.
  const drips: { x: number; y: number }[] = [];
  const eaveY = OY + HALL.y1 + o - 1 - (ROOF.eave - ROOF.fascia) + 1;
  let last = -9;
  for (let x = HALL.x0 - o + 2; x < HALL.x1 + o - 2; x++) {
    if (flat || x - last < 4) continue;
    if (Math.abs(x + 0.5 - DOOR.x) <= HOOD.half + 1 || (x >= LANTERN.x - 6 && x <= LANTERN.x + 2) || (x >= CHIMNEY.x0 - 30 && x < CHIMNEY.x0 - 26)) continue;
    if (hash(x, 0, 153) > 0.2) continue;
    const len = 2 + Math.floor(hash(x, 1, 154) * (snowLine(x) > 9 ? 7 : 4));
    for (let k = 0; k < len; k++) body.set(x, eaveY + k, len >= 3 && k >= len - 2 ? ICE[2] : ICE[1]);
    if (len >= 4) { body.set(x + 1, eaveY, ICE[1]); if (len >= 6) body.set(x + 1, eaveY + 1, ICE[2]); drips.push({ x, y: eaveY + len }); }
    last = x + (len >= 4 ? 1 : 0);
  }
  const hoodY = OY + HALL.y1 + HOOD.out - 1 - Math.ceil(hoodZ(HALL.y1 + HOOD.out - 1) - 3) + 1;
  for (const [dx, len] of [[-10, 2], [-5, 3], [3, 1], [8, 2]] as const)
    for (let k = 0; k < len; k++) body.set(DOOR.x + dx, hoodY + k, ICE[1]);

  const shadow = new Raster(STUDIO_HOUSE.shadowW, STUDIO_HOUSE.shadowOy + FD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < shadow.w; x++) {
    const gy = sy - STUDIO_HOUSE.shadowOy;
    if (occludes(x, gy, 0)) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => occludes(x + dx, gy + dy, 0))) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  const potTop = OY + POT.gy - (CHIMNEY.h + POT.h) - 1;
  return {
    body, shadow, glass: glassMask,
    window: { x: WINDOW.x, y: OY + HALL.y1 + 8 },
    lantern: { x: LANTERN.x, y: OY + FRONT - LANTERN.z - 3 },
    smoke: POT.xs.map(x => ({ x, y: potTop })),
    drips: drips.sort((a, b) => b.y - a.y).slice(0, 4),
  };
}

let houseArt: { body: Texture; shadow: Texture; glass: Texture; glow: Texture; lamp: Texture; puff: Texture; drop: Texture; art: HouseArt } | undefined;

function sprite(t: Texture, ax: number, ay: number): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / STUDIO_HOUSE.P);
  return s;
}

/** Firelight: two slow swells and a quicker flutter, never quite still. */
const fire = (time: number, seed: number) => 0.55 * Math.sin(time * 1.7 + seed) + 0.3 * Math.sin(time * 3.1 + seed * 2.3) + 0.15 * Math.sin(time * 7.3 + seed * 4.1);

/**
 * The workshop's house on its footprint, its cast shadow, and its motion: smoke from both pots, the window flickering
 * with the fire inside and its light on the snow, the lantern's glow, now and then a drop from an icicle.
 */
export function studioHouse(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!houseArt) {
    const h = paintStudioHouse();
    const drop = new Raster(1, 2);
    drop.set(0, 0, ICE[1]); drop.set(0, 1, ICE[0]);
    houseArt = {
      body: h.body.texture(), shadow: h.shadow.texture(), glass: h.glass.texture(),
      glow: glowTexture(24, 9, 3, 1.4), lamp: glowTexture(9, 8, 3, 1.4), puff: glowTexture(4, 3, 2, 1.2), drop: drop.texture(), art: h,
    };
  }
  const a = houseArt, h = a.art, K = B / STUDIO_HOUSE.P, OY = STUDIO_HOUSE.oy, body = new Container(), shadow = new Container();
  body.addChild(sprite(a.body, 0, OY));
  shadow.addChild(sprite(a.shadow, 0, STUDIO_HOUSE.shadowOy));
  // The fire's flicker in the glass itself.
  const flicker = sprite(a.glass, 0, OY);
  flicker.tint = 0xffb060;
  flicker.blendMode = 'add';
  body.addChild(flicker);
  const glow = (t: Texture, tint: number, x: number, y: number, scale: number, parent: Container) => {
    const s = new Sprite(t);
    s.anchor.set(0.5);
    s.scale.set(scale);
    s.tint = tint;
    s.blendMode = 'add';
    s.position.set(x * K, (y - OY) * K);
    parent.addChild(s);
    return s;
  };
  // The window's warm light on the snow before it; the lantern's on the wall and the snow under it.
  const pool = glow(a.glow, 0xffd890, h.window.x, h.window.y, B / 25, shadow);
  const lamp = glow(a.lamp, 0xffc874, h.lantern.x + 0.5, h.lantern.y, K, body);
  const lampPool = glow(a.lamp, 0xffd890, h.lantern.x + 0.5, OY + HALL.y1 + 5, K * 1.3, shadow);
  // Smoke from both pots: soft puffs rising and drifting east, each on the art grid.
  const puffs = Array.from({ length: 10 }, (_, k) => {
    const s = new Sprite(a.puff);
    s.anchor.set(0.5);
    s.tint = 0xa4aab4;
    body.addChild(s);
    return { s, from: h.smoke[k % 2], phase: k / 10 + (k % 2) * 0.05, sway: hash(k, 0, 155) * 6 };
  });
  // Drops from the longest icicles, each falling now and then.
  const drops = h.drips.map((d, k) => {
    const s = new Sprite(a.drop);
    s.scale.set(K);
    s.alpha = 0;
    body.addChild(s);
    return { s, d, period: 4.5 + k * 1.7, offset: hash(k, 1, 156) * 5 };
  });
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  return {
    body, shadow,
    update(time) {
      for (const p of puffs) {
        const t = (time * 0.15 + p.phase) % 1;
        p.s.position.set(Math.round(p.from.x + t * 24 + Math.sin(t * 4 + p.sway) * 2) * K, Math.round(p.from.y - OY - t * 48) * K);
        p.s.scale.set(K * (0.7 + t * 1.7));
        p.s.alpha = 0.45 * Math.sin(Math.PI * t) ** 0.7;
      }
      const f = fire(time, 0);
      flicker.alpha = 0.1 + 0.07 * f;
      pool.alpha = 0.22 + 0.05 * f;
      const l = fire(time * 1.4, 3);
      lamp.alpha = 0.3 + 0.08 * l;
      lampPool.alpha = 0.16 + 0.05 * l;
      for (const d of drops) {
        // A drop swells at the tip, then falls about a tile's quarter and is gone.
        const u = ((time + d.offset) % d.period) / d.period, fall = (u - 0.9) / 0.1;
        d.s.alpha = u < 0.82 ? 0 : u < 0.9 ? (u - 0.82) / 0.08 : 1 - fall;
        d.s.position.set(d.d.x * K, Math.round(d.d.y - OY - 1 + (u < 0.9 ? 0 : fall * fall * 10)) * K);
      }
    },
  };
}
