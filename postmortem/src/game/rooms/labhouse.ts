import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { hash, valueNoise } from '../noise';
import { Raster } from '../pixelart';
import type { Entity } from '../world';
import { BRONZE, DARK, GROUND_SHADOW, SLATE, STONE } from './amphitheatre';
import { arc, GEM, GREEN, IRON } from './apparatus';
import { WOOD } from './chamber';

/**
 * The lab's house outdoors, at the characters' 40 art pixels a tile, painted as solids in the islands' projection and
 * lit by their sun (west, south, above) with cast shadows, as the keep and the museum's front are: a run-down stone
 * hall under a steep slate roof with slates missing and moss on it, a round tower at its west end under a copper
 * cone of slate with a lightning rod that crackles, a riveted tank at its east end with a glowing sight glass, a slim flue
 * turret rising behind the roof (fumes seeping green through its vent under a small slate cone), one window lit pink
 * from inside and one boarded up, and the door ajar.
 */
export const HOUSE = { P: 40, w: 160, d: 120, oy: 96, shadowW: 270, shadowOy: 200 };

/** The tower: its axis, radius and wall height, and its conical roof's rise and radius at the eaves. */
const TOWER = { x: 30, y: 72, r: 21, h: 86, cone: 38, eave: 24 };
const HALL = { x0: 44, x1: 136, y0: 48, y1: 102, h: 40, ridge: 75, rise: 30 };
const TANK = { x: 146, y: 94, r: 10, h: 40, cap: 6 };
/**
 * The flue turret behind the hall: its axis, radius and wall height; over the wall a vent (a sill, openings, then the
 * cone's eave over them: in the projection an eave hides the rows under it as far as it overhangs, so the vent is
 * taller than it shows), and its cone's rise and radius at the eaves. Only its top clears the roof.
 */
const TURRET = { x: 112, y: 36, r: 8, h: 50, vent: 8, cone: 16, eave: 9 };
const BARREL = { x: 60, y: 109, r: 5, h: 12 };
const DOOR = { x: 90, half: 8, spring: 21 };
/** The hall's two windows: the west one lit, the east one boarded. Their middles, sill and arch. */
const WINDOWS = { lit: 64, boarded: 116, half: 5, sill: 13, spring: 27 };
/** The porthole high on the tower's south face. */
const PORT = { z: 64, r: 5 };
/** A skylight in the roof's south slope over the door, lit from inside. */
const SKY = { x0: 80, x1: 101, y0: 82, y1: 95 };
/** The rod over the cone: its height, the coils round it, the ball on top. */
const ROD = { h: 30, coils: [9, 17], ball: 3 };

/** Sun: toward it is west, south and up, as on the islands; the steps a face loses from full sun to none. */
const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
/** The greens palest first, as the other ramps run (the liquids' ramp runs dark first). */
const LEAF = [...GREEN].reverse();
const AMBIENT = 0.2, TOP_LIGHT = AMBIENT + (1 - AMBIENT) * LIGHT[2], SHADE_SPAN = 3.8;

interface HouseArt {
  body: Raster; shadow: Raster;
  /** Lit openings, for their light on the ground: middle and colour, in the body's pixels. */
  windows: { x: number; y: number; colour: number }[];
  /** The rod's ball and the turret's vent (its east side, where the fumes leave), in the body's pixels. */
  rod: { x: number; y: number }; vent: { x: number; y: number };
}

const Part = { None: 0, Base: 1, Hall: 2, Roof: 3, Tower: 4, Cone: 5, Turret: 6, Tank: 7, Cap: 8, Step: 9, Barrel: 10, Vent: 11, TurretCone: 12 } as const;

/** A round tower's cone: its axis, its walls' top (`h`, where the cone's eave starts 2 under), rise and eave radius. */
interface Spire { x: number; y: number; h: number; cone: number; eave: number }
const SPIRE: Spire = TOWER, TURRET_SPIRE: Spire = { ...TURRET, h: TURRET.h + TURRET.vent };

export function paintHouse(flat = false): HouseArt {
  const { w: FW, d: FD, oy: OY } = HOUSE;
  const inDisc = (x: number, gy: number, c: { x: number; y: number; r: number }) => (x + 0.5 - c.x) ** 2 + (gy + 0.5 - c.y) ** 2 < c.r * c.r;
  /** The roof's height over a ground row: from its eaves, overhanging the walls by 3, up to its ridge. */
  const roofZ = (gy: number) => HALL.h - 2 + HALL.rise * (1 - Math.abs(gy + 0.5 - HALL.ridge) / (HALL.ridge - HALL.y0 + 3));
  const inCone = (x: number, gy: number, z: number, c: Spire) =>
    z >= c.h - 2 && z < c.h + c.cone && inDisc(x, gy, { ...c, r: c.eave * (1 - Math.max(0, z - c.h + 0.5) / c.cone) });
  const doorway = (x: number, z: number) => {
    const d = Math.abs(x + 0.5 - DOOR.x);
    return d <= DOOR.half && z >= 3 && (z < DOOR.spring || (z - DOOR.spring + 0.5) ** 2 + d ** 2 <= DOOR.half ** 2);
  };
  const solid = (x: number, gy: number, z: number): number => {
    if (x < 0 || x >= FW || gy < 0 || gy >= FD || z < 0) return Part.None;
    if (inDisc(x, gy, TOWER) && z < TOWER.h - 2) return Part.Tower;
    if (inCone(x, gy, z, SPIRE)) return Part.Cone;
    if (inDisc(x, gy, TURRET) && z < TURRET.h) return Part.Turret;
    if (z >= TURRET.h && z < TURRET.h + TURRET.vent && inDisc(x, gy, TURRET)) return Part.Vent;
    if (inCone(x, gy, z, TURRET_SPIRE)) return Part.TurretCone;
    if (inDisc(x, gy, TANK)) {
      if (z < TANK.h) return Part.Tank;
      const k = (z - TANK.h + 0.5) / TANK.cap;
      if (k < 1 && ((x + 0.5 - TANK.x) ** 2 + (gy + 0.5 - TANK.y) ** 2) / TANK.r ** 2 + k * k < 1) return Part.Cap;
    }
    if (inDisc(x, gy, BARREL) && z < BARREL.h) return Part.Barrel;
    if (x >= HALL.x0 && x < HALL.x1 && gy >= HALL.y0 && gy < HALL.y1 && z < HALL.h) {
      // The doorway, cut 3 deep under a round arch.
      if (gy >= HALL.y1 - 3 && doorway(x, z)) return Part.None;
      return Part.Hall;
    }
    if (x >= HALL.x0 - 3 && x < HALL.x1 + 3 && gy >= HALL.y0 - 3 && gy < HALL.y1 + 3 && z >= HALL.h - 3 && z < roofZ(gy)) return Part.Roof;
    if (z < 3 && (inDisc(x, gy, { ...TOWER, r: TOWER.r + 2 }) || inDisc(x, gy, { ...TANK, r: TANK.r + 2 })
      || (x >= HALL.x0 - 2 && x < HALL.x1 + 2 && gy >= HALL.y0 - 2 && gy < HALL.y1 + 2))) return Part.Base;
    if (Math.abs(x + 0.5 - DOOR.x) <= DOOR.half + 3 && gy >= HALL.y1 + 2 && gy < HALL.y1 + 8 && z < (gy < HALL.y1 + 5 ? 3 : 1)) return Part.Step;
    return Part.None;
  };
  const shadowed = (x: number, gy: number, z: number, ray = { length: 1, east: 1 }) => {
    if (flat) return false;
    for (let t = 1; z + t / ray.length < TOWER.h + TOWER.cone + 4; t += 0.5)
      if (solid(Math.floor(x + 0.5 - ray.east * t), Math.floor(gy + 0.5 + 0.8 * t), Math.floor(z + 0.5 + t / ray.length))) return true;
    return false;
  };
  /** Whole ramp steps a surface with normal `n` loses to its facing and to shadow: none for a sunlit top. */
  const shade = (n: number[], dark: boolean) => {
    if (flat) return 0;
    const lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return Math.round((1 - (AMBIENT + (1 - AMBIENT) * (dark ? 0 : lam)) / TOP_LIGHT) * SHADE_SPAN);
  };
  const step = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))];
  /** Round a vertical axis: the unit normal, and the distance round from due south (art pixels, west negative). */
  const round = (x: number, gy: number, c: { x: number; y: number; r: number }) => {
    const dx = x + 0.5 - c.x, dy = gy + 0.5 - c.y, l = Math.hypot(dx, dy) || 1;
    // Shaded in pairs of columns: toward the sides the facing turns a step a column, which would leave single pixels.
    const px = (Math.floor((x - Math.floor(c.x - c.r)) / 2) * 2 + 1 + Math.floor(c.x - c.r) - c.x) / c.r, nx = Math.max(-1, Math.min(1, px));
    return { n: [nx, Math.sqrt(1 - nx * nx), 0], u: Math.atan2(dx, dy) * c.r, side: dx / l };
  };
  /** Rough stone in courses 6 high, blocks 12 long, staggered: 0 a block, 1 a darker one, 2 a joint. */
  const coursed = (u: number, z: number, seed: number) => {
    const course = Math.floor(z / 6), uu = Math.floor(u) + (course % 2 ? 6 : 0);
    if (z % 6 === 5 || ((uu % 12) + 12) % 12 === 0) return 2;
    return !flat && hash(Math.floor(uu / 12), course, seed) < 0.3 ? 1 : 0;
  };
  /** Grime: up from the ground, and down from the eaves, a step dark in streaks. */
  const grime = (u: number, z: number, top: number) => {
    if (flat) return 0;
    return z < 4 + valueNoise(u / 6, 0, 73) * 7 || (z > top - 12 && valueNoise(u / 3, z / 9, 74) > 0.6) ? 1 : 0;
  };

  /** What's on the hall's front at a pixel: the door's arch, the windows; -1 for plain wall. */
  const facade = (x: number, z: number, dark: boolean): number => {
    const d = Math.abs(x + 0.5 - DOOR.x);
    // Voussoirs round the doorway's arch.
    if (d <= DOOR.half + 3 && z < DOOR.spring + DOOR.half + 3 && !doorway(x, z) && (z >= DOOR.spring || d > DOOR.half))
      return step(STONE, ((Math.round(Math.atan2(z - DOOR.spring, d + 0.5) * 4) % 2) ? 2 : 4) + (dark ? 2 : 0) + (z < DOOR.spring ? 1 : 0));
    for (const [wx, lit] of [[WINDOWS.lit, true], [WINDOWS.boarded, false]] as const) {
      const dx = Math.abs(x + 0.5 - wx), inside = (h: number) => dx <= h && z >= WINDOWS.sill && (z < WINDOWS.spring || (z - WINDOWS.spring) ** 2 + dx ** 2 <= h * h);
      if (!inside(WINDOWS.half + 1.5)) continue;
      if (z === WINDOWS.sill) return step(STONE, 2 + (dark ? 2 : 0));
      if (!inside(WINDOWS.half)) return step(STONE, 6);
      if (lit) {
        // Pink from inside, mullioned; one pane broken out, dark.
        if (dx < 0.6 || z === 22) return WOOD[5];
        if (!flat && x + 0.5 > wx && z > 22) return DARK[2];
        return GEM[z < 17 ? 4 : z < 22 ? 3 : 2];
      }
      // Boarded: three planks nailed across the dark, sloping a little.
      const off = (p: number) => z - p - (x + 0.5 - wx) * 0.25;
      const plank = [16, 22, 28].find(p => Math.abs(off(p)) < 1.5);
      if (plank !== undefined) return dx > WINDOWS.half - 1.5 && Math.abs(off(plank)) < 0.6 ? IRON[3] : off(plank) > 0 ? WOOD[3] : WOOD[4];
      return DARK[3];
    }
    return -1;
  };

  /**
   * A cone's slates, shaded by its facing (in pairs of columns, as the walls), its eave a dark lip; moss low on it, and
   * if `gone`, a few slates missing. Nothing stands high enough to shade either cone but itself, which its facing already does.
   */
  const slates = (c: Spire, x: number, gy: number, z: number, seed: number, gone = true) => {
    const dx = x + 0.5 - c.x, dy = gy + 0.5 - c.y, d = Math.hypot(dx, dy) || 1, len = Math.hypot(c.cone, c.eave);
    const pair = (Math.floor((x - (c.x - c.eave)) / 2) * 2 + 1 + (c.x - c.eave) - c.x) / c.eave, nx = Math.max(-1, Math.min(1, pair));
    const ny = Math.sqrt(1 - nx * nx), k = c.cone / len;
    const s = shade([nx * k, ny * k, c.eave / len], false);
    if (z < c.h) return step(SLATE, 4 + Math.min(1, s));
    if (!flat && gone && Math.abs(dx / d) < 0.6 && hash(Math.floor(Math.atan2(dx, dy) * 6), Math.floor(z / 5), seed) < 0.08) return DARK[2];
    if (!flat && z < c.h + 10 && valueNoise(x / 6, z / 4, seed + 1) > 0.66) return step(LEAF, 3 + s);
    return step(SLATE, 2 + s);
  };

  const colour = (part: number, x: number, gy: number, z: number, top: boolean): number => {
    switch (part) {
      case Part.Base: case Part.Step:
        return step(STONE, (top ? 3 : 5) + shade(top ? [0, 0, 1] : [0, 1, 0], shadowed(x, gy, top ? z + 1 : z)));
      case Part.Hall: {
        const dark = shadowed(x, gy, top ? z + 1 : z), s = shade(top ? [0, 0, 1] : [0, 1, 0], dark);
        if (top) return step(STONE, 3 + s);
        if (gy === HALL.y1 - 1) {
          const opening = facade(x, z, dark);
          if (opening >= 0) return opening;
        } else if (gy >= HALL.y1 - 3) return step(STONE, 5 + s);
        return step(STONE, 3 + s + coursed(x, z, 71) + grime(x, z, HALL.h));
      }
      case Part.Tower: {
        const { n, u, side } = round(x, gy, TOWER), s = shade(n, shadowed(x, gy, z));
        // The porthole: a green glow from inside behind an iron ring; an iron band round the tower under it.
        const pd = Math.hypot(u, (z - PORT.z) * 1.1);
        if (pd < PORT.r + 1.5) return pd < PORT.r - 0.5 ? (pd < 1.5 && !flat ? GREEN[5] : pd < 3 ? GREEN[4] : GREEN[3]) : step(IRON, 2 + s);
        if (z >= 50 && z < 53) return step(IRON, (z === 52 ? 1 : 3) + s);
        // A slit lower down, lit pink.
        if (Math.abs(u + 9) < 1.3 && z >= 24 && z < 36) return z < 28 ? GEM[4] : GEM[3];
        if (Math.abs(u + 9) < 2.3 && z >= 23 && z < 37) return step(STONE, 7);
        // Ivy up the west side, thickest low.
        if (!flat && u < -8 && valueNoise(u / 4, z / 5, 76) > 0.45 + z / 140) return step(LEAF, 2 + s + (valueNoise(u / 2, z / 2, 77) > 0.6 ? 1 : 0));
        // Toward its sides the courses curve up steeply and the blocks crowd into slivers: there the stone is plain.
        const c = Math.abs(side) > 0.45 ? 0 : coursed(u + 40, z, 72);
        return step(STONE, 3 + s + c + grime(u, z, TOWER.h));
      }
      case Part.Cone: return slates(SPIRE, x, gy, z, 85);
      // Too small for a gap in its slates to read as one.
      case Part.TurretCone: return slates(TURRET_SPIRE, x, gy, z, 87, false);
      case Part.Turret: {
        const { n, u, side } = round(x, gy, TURRET), s = shade(n, shadowed(x, gy, top ? z + 1 : z));
        if (top) return step(STONE, 3 + s);
        // Soot run down from the vent in streaks.
        const soot = !flat && z > TURRET.h - 16 && valueNoise(u / 2, z / 14, 89) > 0.55 ? 1 : 0;
        // Too narrow for blocks to read: its courses only, one tone all round, so their steps over the curve don't
        // break them where the shading steps.
        if (z % 6 === 5 && Math.abs(side) < 0.8) return STONE[6];
        return step(STONE, 3 + s + soot);
      }
      case Part.Vent: {
        // Louvres: iron slats over a sill, the gaps between them lit green by the fumes inside, brightest low and in
        // the middle, dimmer toward the sides, which face away.
        const { n } = round(x, gy, TURRET), s = shade(n, shadowed(x, gy, z)), k = z - TURRET.h, dx = Math.abs(x + 0.5 - TURRET.x);
        // Its sides, turned edge-on, are its frame.
        if (k % 2 === 0 || dx > 5) return step(IRON, (k ? 2 : 3) + s);
        if (flat) return GREEN[3];
        return GREEN[(k === 1 ? 4 : 3) - (dx < 3 ? 0 : 1)];
      }
      case Part.Roof: {
        // Slates in rows along the slope, staggered; a few gone, showing the dark under them and a lath; moss on the
        // lower courses; a ridge of darker tiles.
        // Coloured by where on the slope it is, not by the steps the heightfield cuts it into: a slope reads as one plane.
        const south = gy + 0.5 > HALL.ridge, n = south ? [0, 0.707, 0.707] : [0, -0.707, 0.707];
        const s = shade(n, shadowed(x, gy, Math.ceil(roofZ(gy)))), edge = !top && gy >= HALL.y1 + 2;
        if (edge) return step(SLATE, 4 + Math.min(1, s));
        if (Math.abs(gy + 0.5 - HALL.ridge) < 2.5) return step(SLATE, 3 + s);
        if (gy >= SKY.y0 && gy < SKY.y1 && x >= SKY.x0 && x < SKY.x1) {
          // The skylight: an iron frame, its panes pink from the lab below, one cracked dark.
          const fx = x - SKY.x0, fyy = gy - SKY.y0;
          if (fx === 0 || fx === SKY.x1 - SKY.x0 - 1 || fyy === 0 || fyy === SKY.y1 - SKY.y0 - 1 || fx % 5 === 0) return step(IRON, fyy === 0 ? 1 : 3);
          if (!flat && fx > 15 && fyy > 6) return DARK[2];
          return GEM[!top ? 3 : fyy < 6 ? 2 : 3];
        }
        if (gy >= SKY.y0 - 1 && gy <= SKY.y1 && x >= SKY.x0 - 1 && x <= SKY.x1) return step(SLATE, 4);
        const row = Math.floor(gy / 3), col = Math.floor((x + (row % 2 ? 4 : 0)) / 8);
        if (!flat && hash(col, row, 79) < 0.05) return top ? WOOD[4] : DARK[2];
        if (!flat && valueNoise(x / 9, gy / 5, 75) + (gy > HALL.y1 - 10 ? 0.22 : 0) > 0.86) return step(LEAF, 3 + s);
        const joint = (!top && gy % 3 === 0) || (x + (row % 2 ? 4 : 0)) % 8 === 0;
        return step(SLATE, 2 + s + (joint ? 1 : 0));
      }
      case Part.Tank: {
        // Riveted iron, hooped; rust weeping from the rivets; a sight glass of green on its south-west.
        const { n, u, side } = round(x, gy, TANK), s = shade(n, shadowed(x, gy, z)), g = Math.abs(u + 4);
        if (g < 1.6 && z >= 9 && z < 31) return g < 0.6 || flat ? GREEN[4] : z > 18 ? GREEN[3] : GREEN[4];
        if (g < 2.6 && z >= 8 && z < 32) return step(IRON, 4);
        const hoop = z % 12 === 4 || z % 12 === 5, rivet = z % 12 === 7 && Math.round(u) % 4 === 0 && Math.abs(n[0]) < 0.7;
        if (!flat && !hoop && z % 12 > 6 && valueNoise(u / 2, 0, 80) > 0.62 && hash(Math.round(u / 4), Math.floor(z / 12), 81) < 0.6) return step(BRONZE, 3 + Math.min(1, s));
        return step(IRON, (hoop ? (z % 12 === 5 && Math.abs(side) < 0.6 ? 1 : 3) : rivet ? 1 : 2) + s);
      }
      case Part.Cap: {
        const dx = x + 0.5 - TANK.x, dy = gy + 0.5 - TANK.y, dz = z + 0.5 - TANK.h;
        const m = [dx / TANK.r ** 2, dy / TANK.r ** 2, dz / TANK.cap ** 2], l = Math.hypot(...m);
        return step(IRON, 1 + shade(m.map(v => v / l), shadowed(x, gy, z + 1)));
      }
      case Part.Barrel: {
        if (top) return step(WOOD, 3 + shade([0, 0, 1], shadowed(x, gy, z + 1)) + (Math.hypot(x + 0.5 - BARREL.x, gy + 0.5 - BARREL.y) > BARREL.r - 1.2 ? 1 : 0));
        const { n } = round(x, gy, BARREL), s = shade(n, shadowed(x, gy, z));
        return z === 2 || z === 9 ? step(IRON, 3 + s) : step(WOOD, 3 + s);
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
  // At the back of the doorway: the door ajar, dark boards, and pink light down its edge.
  const fy = OY + HALL.y1 - 4;
  for (let z = 3; z < DOOR.spring + DOOR.half; z++) for (let x = DOOR.x - DOOR.half; x <= DOOR.x + DOOR.half; x++) {
    if (!doorway(x, z)) continue;
    const sy = fy - z;
    // Only where the doorway shows through to its back.
    if ([1, 2, 3].some(k => solid(x, HALL.y1 - k, z + 3 - k))) continue;
    const dx = x - DOOR.x;
    body.set(x, sy, dx > 2 ? GEM[dx === 3 ? 4 : 3] : dx < -DOOR.half + 2 ? DARK[3] : z === 9 || z === 18 ? IRON[4] : (dx + 8) % 3 === 0 ? WOOD[5] : WOOD[4]);
  }
  // A crack up the front from the lit window's sill, a step darker, its lip lit.
  if (!flat) {
    let x = WINDOWS.lit + 4, z = WINDOWS.sill - 1;
    for (let k = 0; k < 11; k++) {
      const sy = OY + HALL.y1 - 1 - z;
      body.set(x, sy, STONE[7]);
      body.set(x + 1, sy, STONE[2]);
      z -= 1;
      if (hash(k, 2, 82) < 0.45) x += hash(k, 3, 82) < 0.5 ? 1 : -1;
    }
  }
  // A copper pipe from the tank along the front and down into the ground, bracketed.
  const face = (x: number, z: number, c: number) => body.set(x, OY + HALL.y1 - 1 - z, c);
  for (let x = 126; x < HALL.x1; x++) for (let k = 0; k < 3; k++) face(x, 34 - k, [BRONZE[1], BRONZE[2], BRONZE[4]][k]);
  for (let z = 1; z < 35; z++) for (let k = 0; k < 3; k++) face(125 + k, z, [BRONZE[1], BRONZE[2], BRONZE[4]][k]);
  for (const z of [10, 22]) for (let x = 124; x <= 128; x++) face(x, z, IRON[3]);
  // The rod on the cone's point: an iron mast, two copper coils round it, a ball on top.
  const rx = TOWER.x, base = OY + TOWER.y - (TOWER.h + TOWER.cone) + 2;
  for (let k = 0; k < ROD.h; k++) { body.set(rx - 1, base - k, IRON[1]); body.set(rx, base - k, IRON[3]); }
  for (const c of ROD.coils) for (let k = 0; k < 3; k++) for (let x = rx - 3; x <= rx + 2; x++) body.set(x, base - c - k, k === 1 ? BRONZE[x < rx ? 1 : 3] : BRONZE[x < rx ? 2 : 4]);
  const by = base - ROD.h - ROD.ball + 1;
  for (let y = -ROD.ball; y < ROD.ball; y++) for (let x = -ROD.ball; x < ROD.ball; x++) {
    if (Math.hypot(x + 0.5, y + 0.5) > ROD.ball) continue;
    body.set(rx + x, by + y, x + y < -2 ? BRONZE[0] : x + y < 1 ? BRONZE[1] : BRONZE[3]);
  }
  // A finial on the turret's cone: an iron spike, lit on its west.
  const tx = TURRET.x, tTop = OY + TURRET.y - (TURRET_SPIRE.h + TURRET.cone) + 1;
  for (let k = 0; k < 5; k++) { body.set(tx - 1, tTop - k, IRON[1]); body.set(tx, tTop - k, IRON[3]); }

  const shadow = new Raster(HOUSE.shadowW, HOUSE.shadowOy + FD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < shadow.w; x++) {
    const gy = sy - HOUSE.shadowOy;
    if (solid(x, gy, 0)) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => solid(x + dx, gy + dy, 0))) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  return {
    body, shadow,
    windows: [
      { x: WINDOWS.lit, y: OY + HALL.y1 + 8, colour: 0xff70dc },
      { x: DOOR.x + 4, y: OY + HALL.y1 + 8, colour: 0xff70dc },
    ],
    rod: { x: rx, y: by },
    vent: { x: TURRET.x + TURRET.r - 2, y: OY + TURRET.y + TURRET.r - 1 - (TURRET.h + 2) },
  };
}

let houseArt: { body: Texture; shadow: Texture; glow: Texture; puff: Texture; ventGlow: Texture; arcs: { t: Texture; x: number; y: number }[]; art: HouseArt } | undefined;

/** A sprite of the building's art pixels, its anchor at texel (ax, ay). */
function sprite(t: Texture, ax: number, ay: number): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / HOUSE.P);
  return s;
}

/**
 * The lab's house on its footprint, its cast shadow, and its motion: fumes from the turret's vent, its green glow and
 * the pink windows' light breathing, and now and then the rod crackling, arcs from its ball down to its coils and cone.
 */
export function labHouse(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!houseArt) {
    const h = paintHouse();
    // A handful of arcs from the ball: down to the upper coil, the lower, the cone's slope either side.
    const ends = [[-2, 15], [3, 23], [-8, 38], [7, 37], [-5, 30]];
    const arcs = ends.map(([dx, dy], k) => {
      const w = Math.abs(dx) + 9, x0 = dx < 0 ? w - 5 : 4, r = arc(w, dy + 6, x0, 2, x0 + dx, dy + 2, 91 + k, 2);
      return { t: r.texture(), x: h.rod.x - x0, y: h.rod.y - 2 };
    });
    houseArt = { body: h.body.texture(), shadow: h.shadow.texture(), glow: glowTexture(20, 9, 3, 1.4), puff: glowTexture(4, 3, 2, 1.2), ventGlow: glowTexture(11, 5, 3, 1.4), arcs, art: h };
  }
  const a = houseArt, h = a.art, K = B / HOUSE.P, body = new Container(), shadow = new Container();
  body.addChild(sprite(a.body, 0, HOUSE.oy));
  shadow.addChild(sprite(a.shadow, 0, HOUSE.shadowOy));
  // The windows' and the door's light on the ground before them.
  const glows = h.windows.map(wn => {
    const g = new Sprite(a.glow);
    g.anchor.set(0.5);
    g.scale.set(B / 25);
    g.tint = wn.colour;
    g.blendMode = 'add';
    g.position.set(wn.x * K, (wn.y - HOUSE.oy) * K);
    shadow.addChild(g);
    return g;
  });
  // The vent's glow, breathing with the fumes.
  const vent = new Sprite(a.ventGlow);
  vent.anchor.set(0.5);
  vent.scale.set(K);
  vent.tint = 0x9cff8a;
  vent.blendMode = 'add';
  vent.position.set((TURRET.x - 0.5) * K, (h.vent.y + 0.5 - HOUSE.oy) * K);
  body.addChild(vent);
  // Fumes from the vent: a few soft puffs rising and drifting east, each on the art grid.
  const puffs = Array.from({ length: 5 }, (_, k) => {
    const s = new Sprite(a.puff);
    s.anchor.set(0.5);
    s.tint = 0x8a9088;
    body.addChild(s);
    return { s, phase: k / 5 };
  });
  const arcs = a.arcs.map(c => {
    const s = sprite(c.t, 0, 0);
    s.position.set(c.x * K, (c.y - HOUSE.oy) * K);
    s.visible = false;
    body.addChild(s);
    return s;
  });
  const spark = new Sprite(glowTexture(7, 7, 3, 1.6));
  spark.anchor.set(0.5);
  spark.scale.set(K);
  spark.tint = 0xd8e0ff;
  spark.blendMode = 'add';
  spark.position.set(h.rod.x * K, (h.rod.y - HOUSE.oy) * K);
  body.addChild(spark);
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  return {
    body, shadow,
    update(time) {
      for (const p of puffs) {
        const t = (time * 0.22 + p.phase) % 1;
        p.s.position.set(Math.round(h.vent.x + t * 18 + Math.sin(t * 5 + p.phase * 9) * 2) * K, Math.round(h.vent.y - HOUSE.oy - t * 40) * K);
        p.s.scale.set(K * (0.7 + t * 1.3));
        p.s.alpha = 0.55 * Math.sin(Math.PI * t) ** 0.7;
      }
      for (const g of glows) g.alpha = 0.3 + 0.06 * Math.sin(time * 1.7) + 0.04 * valueNoise(time * 3, 1, 83);
      vent.alpha = 0.3 + 0.15 * valueNoise(time * 0.9, 2, 88);
      // Now and then the rod crackles: a burst of flickering arcs, one at a time.
      const n = valueNoise(time * 0.6, 3, 77), live = n > 0.72;
      const which = live && Math.sin(time * 37) > -0.2 ? Math.floor(hash(Math.floor(time * 14), 0, 84) * arcs.length) : -1;
      arcs.forEach((s, k) => { s.visible = k === which; });
      spark.alpha = live ? (0.55 + 0.45 * Math.sin(time * 41)) * Math.min(1, (n - 0.72) * 12) : 0;
    },
  };
}
