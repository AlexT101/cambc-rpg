import { hash, mixColor, valueNoise } from '../noise';
import { despeckle, Mirror, Raster } from '../pixelart';
import { BLUE, BRONZE, DARK, GOLD, STONE, TERRA } from './amphitheatre';

/**
 * The war room painted as pixel art at the ground's 25 art pixels a tile, as solids drawn from the front in the
 * game's projection (a height of z draws z higher), lit by the islands' sun (west, south, above) with cast shadows:
 * a hall of the keep's sandstone with a panelled north wall between pilasters, a dais for the statues along it, and
 * the map table in the middle on a rug (a heavy oak table on turned legs, its top rimmed round a sunken bed of
 * baize), a rack of rolled maps to its west and a drafting stand to its east. The plan is symmetric about the
 * hall's middle, but for the rack and the stand.
 */
export const P = 25;
/** Canvas, tiles. */
export const W = 25, H = 24;
const AX = (W * P) / 2;
export const mx = new Mirror(AX);

/** Warm oak, lightest first. */
export const WOOD = [0xe2b67e, 0xc4925b, 0x9c6c40, 0x77502f, 0x573821, 0x3b2518, 0x261811];
/** The table's baize, where the map lies. */
export const BAIZE = [0x2f4337, 0x24352b, 0x1b2821, 0x131c18];

/** Wall height, art pixels. */
export const WALL_H = 75;
/** The cut-away south wall's height and the dais's step, art pixels. */
const LOW_H = 12, DAIS_H = 4;

/**
 * Where things stand, art pixels in ground coordinates (y as on the floor; a top at height z draws z higher).
 * The table's top holds, inside its rim, the bed (where the map lies) and the tray of tokens along its front.
 */
export const PLAN = {
  wall: { y0: 85, y1: 100, side: [10, 25] as const },
  south: { y0: 570, y1: 585, door: [275, 350] as const },
  dais: { x0: 150, x1: 475, y0: 100, y1: 129 },
  table: { x0: 150, x1: 475, y0: 150, y1: 500, h: 26 },
  /**
   * The bed and the tray, on the table's top (ground coordinates of the top's own grid). The bed's first 2 rows are
   * its far wall, so its baize is as tall as it is wide, and the wall and the rim beyond it are as deep as a side's.
   */
  bed: { x0: 168, x1: 457, y0: 166, y1: 457 },
  tray: { x0: 168, x1: 457, y0: 465, y1: 489 },
  rug: { x0: 125, x1: 500, y0: 135, y1: 525 },
  runner: { x0: 275, x1: 350, y0: 525, y1: 585 },
  rack: { x0: 40, x1: 115, y0: 285, y1: 315, h: 56 },
  stand: { x0: 510, x1: 585, y0: 270, y1: 320, h: 26 },
};
/** Statue feet's row on the dais (ground), and the plinths' spacing. */
export const STATUE_ROW = 122, STATUE_STEP = 62;
/** The north wall's face, ground row, and the painted map's box on it (screen rows). */
export const NORTH_FACE = PLAN.wall.y1 - 1;
export const MURAL = { x0: 216, x1: 409, y0: 30, y1: 62 };
/** The pilasters' middles (west half; mirrored east), their width and how far they stand out of the wall. */
export const PILASTERS = [60, 140];
const PIL_W = 10, PIL_D = 3, CORNICE = 67;
/** The wall torches' columns (west; mirrored), between the pilasters. */
export const TORCH_X = 100;

/** The table: its top's thickness, the apron under it (inset), the legs at its corners (turned, by height). */
const SLAB = 6, APRON = { inset: 1, z0: 12 }, LEG = { inset: 2, w: 18 };
const legWidth = (z: number) => (z < 3 ? 18 : z < 5 ? 12 : z < 9 ? 16 : z < APRON.z0 ? 12 : 18);

const Part = { Void: 0, Floor: 1, Wall: 2, Low: 3, Dais: 4, Table: 5, Rack: 6, Stand: 7 } as const;
type Part = (typeof Part)[keyof typeof Part];

const inR = (x: number, gy: number, r: { x0: number; x1: number; y0: number; y1: number }) => x >= r.x0 && x < r.x1 && gy >= r.y0 && gy < r.y1;

/** The solid at a ground pixel and the height its top is at (a heightfield; the table is carved out after). */
function partAt(x: number, gy: number): [Part, number] {
  const { wall, south, dais, table, rack, stand } = PLAN;
  if (x < wall.side[0] || x >= W * P - wall.side[0] || gy < wall.y0 || gy >= south.y1 + 15) return [Part.Void, -1];
  if (gy < wall.y1) return [Part.Wall, WALL_H - 1];
  if (x < wall.side[1] || x >= W * P - wall.side[1]) return gy < south.y1 ? [Part.Wall, WALL_H - 1] : [Part.Void, -1];
  if (gy >= south.y0 && gy < south.y1) return x >= south.door[0] && x < south.door[1] ? [Part.Floor, 0] : [Part.Low, LOW_H - 1];
  if (gy >= south.y1) return x >= south.door[0] && x < south.door[1] ? [Part.Floor, 0] : [Part.Void, -1];
  // The pilasters and their cornice, standing out of the north wall.
  const fold = mx.fold(x);
  if (gy < wall.y1 + PIL_D && PILASTERS.some(p => Math.abs(fold + 0.5 - p) <= PIL_W / 2)) return [Part.Wall, CORNICE + 2];
  if (inR(x, gy, table)) return [Part.Table, table.h - 1];
  if (inR(x, gy, dais)) return [Part.Dais, DAIS_H - 1];
  if (inR(x, gy, rack)) return [Part.Rack, rack.h];
  if (inR(x, gy, stand)) return [Part.Stand, stand.h];
  return [Part.Floor, 0];
}

/** The table's solid: the top slab over its whole footprint, the apron set in under it, turned legs at the corners. */
function tableSolid(x: number, gy: number, z: number): boolean {
  const t = PLAN.table, top = t.h - SLAB;
  if (z >= t.h) return false;
  if (z >= top) return true;
  const fold = mx.fold(x), ex = fold - t.x0, ey = Math.min(gy - t.y0, t.y1 - 1 - gy);
  if (z >= APRON.z0 && ex >= APRON.inset && ey >= APRON.inset) return true;
  // A leg's square, centred in its corner's, narrowing and swelling with height.
  const c = LEG.inset + LEG.w / 2, half = legWidth(z) / 2;
  return Math.abs(ex + 0.5 - c) <= half && Math.abs(ey + 0.5 - c) <= half;
}

/** A solid lifted out of the painting to sort with the sprites: its pixels, where they go, and its north edge. */
export interface Occluder { canvas: HTMLCanvasElement; x0: number; y0: number; north: number }

export interface Chamber {
  /** Everything static, under the shadows and sprites. */
  base: HTMLCanvasElement;
  /** The table, the rack, the stand and the low south wall again, to draw over whoever walks behind them. */
  occluders: Occluder[];
}

/** The hall painted. `flat`: no light, for the audit's symmetry checks. */
export function paintChamber(flat = false): Chamber {
  const CW = W * P, CH = H * P;
  const parts = new Uint8Array(CW * CH), heights = new Int16Array(CW * CH);
  for (let gy = 0; gy < CH; gy++) for (let x = 0; x < CW; x++) {
    const [p, h] = partAt(x, gy);
    parts[gy * CW + x] = p; heights[gy * CW + x] = h;
  }
  const solid = (x: number, gy: number, z: number): Part => {
    if (x < 0 || gy < 0 || x >= CW || gy >= CH || z < 0) return Part.Void;
    const i = gy * CW + x, p = parts[i] as Part;
    if (z > heights[i]) return Part.Void;
    if (p === Part.Table && !tableSolid(x, gy, z)) return z === 0 ? Part.Floor : Part.Void;
    return p;
  };
  // Toward the sun: west, south and up.
  const shadowed = (x: number, gy: number, z: number) => {
    if (flat) return false;
    for (let t = 1; z + t < WALL_H; t += 1) if (solid(Math.floor(x + 0.5 - t), Math.floor(gy + 0.5 + 0.8 * t), z + t)) return true;
    return false;
  };
  const out = new Raster(CW, CH);
  const { table, bed, tray, rug, runner, dais } = PLAN;

  // ------------------------------------------------ the floor
  /**
   * Wear: stone polished a step paler where feet go, round the rug and up from the door, in patches cut by noise
   * at a slab's scale (despeckled after), stronger the nearer the path.
   */
  const wear = (x: number, gy: number) => {
    const nearRug = Math.max(rug.x0 - x, x - rug.x1 + 1, rug.y0 - gy, gy - rug.y1 + 1);
    const path = Math.abs(x + 0.5 - AX) - 50;
    const d = Math.min(nearRug > 0 ? nearRug : 99, gy > rug.y1 ? Math.max(0, path) : 99);
    return valueNoise(x / 11, gy / 9, 73) > 0.42 + d / 40;
  };
  /** Laid stone: courses of slabs a tile deep, a tile or two long and staggered, a border round the hall. */
  const floor = (x: number, gy: number): number => {
    if (inR(x, gy, rug) || inR(x, gy, runner)) return rugColour(x, gy);
    const fold = mx.fold(x), edge = Math.min(fold - PLAN.wall.side[1], gy - PLAN.wall.y1, PLAN.south.y0 - 1 - gy);
    // The border: a band of darker stone along the walls, a pale fillet inside it.
    if (edge < 10) return edge === 9 ? STONE[2] : edge === 8 ? STONE[6] : edge === 0 ? STONE[6] : STONE[5];
    const course = Math.floor(gy / 25), off = course % 2 ? 12 : 0;
    // Slabs one or two tiles long by the course and its place, so the joints don't line up.
    const u = x + off, unit = Math.floor(u / 25), long = hash(Math.floor(unit / 2), course, 74) < 0.45;
    const slab = long ? Math.floor(unit / 2) * 2 : unit, sx = u - slab * 25, sw = long ? 50 : 25, jy = gy % 25;
    if (sx === sw - 1 || jy === 24) return STONE[6];
    const k = hash(slab, course, 71), tone = k < 0.2 ? 4 : k > 0.9 ? 2 : 3;
    // Each slab's near edge catches the light; its far one, just under the next slab, a touch darker.
    if (jy === 0 || sx === 0) return STONE[tone - 1];
    if (jy === 23) return STONE[tone + 1];
    return STONE[wear(x, gy) ? tone - 1 : tone];
  };
  /** The rug under the table and the runner from the door: a red field, a gold border and a dark guard. */
  const rugColour = (x: number, gy: number): number => {
    const r = inR(x, gy, rug) ? rug : runner, fold = mx.fold(x);
    const inset = r === runner ? fold - r.x0 : Math.min(fold - r.x0, gy - r.y0, r.y1 - 1 - gy);
    if (inset === 0) return TERRA[5];
    if (inset === 1) return GOLD[4];
    if (inset === 2 || inset === 4) return GOLD[3];
    if (inset === 3) return TERRA[4];
    // Lozenges along the border band, a dot a tile.
    if (inset >= 5 && inset <= 8 && Math.abs(((r === runner ? gy : fold + gy) % 12) - 6) + Math.abs(inset - 6.5) < 2.5) return GOLD[3];
    if (inset === 9) return TERRA[4];
    return TERRA[3];
  };

  // ------------------------------------------------ the table
  /** Grain on the table's top: long streaks along it a step dark, cut by noise stretched along the planks. */
  const grain = (x: number, gy: number) => valueNoise(x / 34, gy / 2.6, 75) > 0.64;
  /** Brass at the top's corners: an L of plate along each edge, riveted. */
  const brass = (ex: number, ey: number): number => {
    if (ex > 11 || ey > 11 || (ex > 3 && ey > 3)) return -1;
    if ((ex === 1 && ey === 9) || (ex === 9 && ey === 1)) return GOLD[0];
    return ex === 0 || ey === 0 ? GOLD[1] : ex === 3 || ey === 3 || ex === 11 || ey === 11 ? GOLD[4] : GOLD[2];
  };
  const tableTop = (x: number, gy: number): number => {
    const fold = mx.fold(x), ex = fold - table.x0, ey0 = gy - table.y0, ey1 = table.y1 - 1 - gy;
    const metal = brass(ex, Math.min(ey0, ey1));
    if (metal >= 0) return metal;
    const e = Math.min(ex, ey0, ey1);
    // A rounded edge, lit along its crest, then a groove a little in.
    if (e === 0) return WOOD[1];
    if (e === 1) return WOOD[0];
    if (e === 5) return WOOD[4];
    if (e === 6) return WOOD[1];
    if (inR(x, gy, bed)) {
      // The bed sunk into the top: its far wall faces the viewer and the sun, lit; the near rim and the west one
      // cast their shade onto the baize.
      if (gy < bed.y0 + 2) return gy === bed.y0 ? WOOD[3] : WOOD[2];
      if (fold < bed.x0 + 2 || gy >= bed.y1 - 2) return fold < bed.x0 + 1 || gy === bed.y1 - 1 ? BAIZE[3] : BAIZE[2];
      return BAIZE[1];
    }
    if (inR(x, gy, tray)) {
      if (gy < tray.y0 + 2) return gy === tray.y0 ? WOOD[4] : WOOD[3];
      if (fold < tray.x0 + 1 || gy === tray.y1 - 1) return WOOD[5];
      return WOOD[4];
    }
    // A bead round the bed and the tray, lit on its near (south) side.
    const ring = (r: { x0: number; x1: number; y0: number; y1: number }) => {
      const d = Math.max(r.x0 - fold, r.y0 - gy, gy - r.y1 + 1);
      return d >= 1 && d <= 2 && fold >= r.x0 - 2 ? d : 0;
    };
    const b = ring(bed) || ring(tray);
    if (b) return b === 1 && (gy >= bed.y1 || gy >= tray.y1) ? WOOD[0] : b === 1 ? WOOD[1] : WOOD[3];
    return grain(x, gy) ? WOOD[3] : WOOD[2];
  };
  /** The table's near faces: the top slab's moulded edge, the apron's carved panels, the turned legs. */
  const tableFace = (x: number, gy: number, z: number): number => {
    const fold = mx.fold(x), ex = fold - table.x0, top = table.h - SLAB;
    if (z >= top) return [WOOD[5], WOOD[4], WOOD[3], WOOD[2], WOOD[0], WOOD[1]][z - top];
    const c = LEG.inset + LEG.w / 2, half = legWidth(z) / 2, lx = ex + 0.5 - c;
    if (Math.abs(lx) <= half && table.y1 - 1 - gy < LEG.inset + LEG.w) {
      // A leg: lit down its west side, dark down its east; a brass shoe; a lit swell and a dark neck.
      if (z < 2) return z === 1 ? GOLD[2] : GOLD[4];
      const s = lx / half;
      const base = z >= 5 && z < 9 ? 0 : z === 4 || z === 9 ? 2 : 1;
      return s < -0.55 ? WOOD[base] : s > 0.55 ? WOOD[base + 3] : WOOD[base + 1];
    }
    // The apron: a frame round long panels, each with a carved lozenge.
    const pz = z - APRON.z0, fx = ex - APRON.inset;
    if (pz === top - APRON.z0 - 1) return WOOD[5];
    if (pz === 0) return WOOD[4];
    const panel = (fx - 20) % 46, ph = top - APRON.z0;
    if (fx < 20 || panel < 3 || pz < 2 || pz >= ph - 2) return pz === ph - 2 ? WOOD[2] : WOOD[3];
    if (Math.abs(panel - 24) + Math.abs(pz - (ph - 1) / 2) * 3 < 5) return Math.abs(panel - 24) < 1 ? WOOD[1] : WOOD[2];
    return pz === ph - 3 ? WOOD[5] : pz === 2 ? WOOD[3] : WOOD[4];
  };

  // ------------------------------------------------ the walls
  /** Ashlar of the keep's sandstone: courses six high, blocks sixteen long, staggered, a tone a block. */
  const ashlar = (u: number, z: number, seed: number) => {
    const course = Math.floor(z / 6), uu = u + (course % 2 ? 8 : 0), block = Math.floor(uu / 16);
    if (z % 6 === 5 || uu % 16 === 0) return STONE[4];
    return hash(block, course, seed) < 0.3 ? STONE[3] : STONE[2];
  };
  /** The north wall's face, `z` up from the floor: stone skirting, wainscot, dado rail, ashlar, a cornice. */
  const northFace = (x: number, z: number): number => {
    const fold = mx.fold(x);
    if (z < 3) return z === 2 ? STONE[3] : STONE[5];
    if (z < 31) {
      // Panels a tile wide in an oak frame, painted our blue, so bronze stands out against them: a lit top and
      // west bevel, a dark bottom and east.
      const px = (fold - 25) % 25, pz = z - 3;
      if (pz === 0) return WOOD[5];
      if (px < 3 || pz < 4 || pz > 24) return pz === 27 ? WOOD[2] : pz === 25 || px === 2 ? WOOD[5] : WOOD[4];
      // A raised field in the panel: bevels lit on top and west, dark below and east.
      const fx = px - 3, fz = pz - 4;
      if (fx < 2 || fx > 19 || fz < 2 || fz > 18) return fz === 20 || fx === 0 ? BLUE[3] : fz === 0 || fx === 21 ? DARK[1] : BLUE[5];
      if (fz === 18 || fx === 2) return BLUE[3];
      if (fz === 2 || fx === 19) return DARK[2];
      return BLUE[4];
    }
    if (z < 35) return [WOOD[4], WOOD[2], WOOD[1], WOOD[3]][z - 31];
    if (z >= CORNICE) return z === CORNICE ? STONE[5] : STONE[1];
    return ashlar(fold, z - 35, 76);
  };
  /** A pilaster's face: plain stone, a base, a capital under the cornice that runs across it. */
  const pilaster = (x: number, z: number): number => {
    const fold = mx.fold(x), p = PILASTERS.reduce((a, b) => (Math.abs(fold + 0.5 - b) < Math.abs(fold + 0.5 - a) ? b : a));
    const u = fold + 0.5 - p, west = x + 0.5 < AX === u < 0;
    if (z >= CORNICE) return z === CORNICE + 2 ? STONE[0] : z === CORNICE ? STONE[4] : STONE[1];
    if (z >= CORNICE - 4) return z === CORNICE - 4 ? STONE[4] : STONE[1];
    if (z < 5) return z === 4 ? STONE[2] : STONE[4];
    const edge = Math.abs(u) > PIL_W / 2 - 1;
    return edge ? (west ? STONE[1] : STONE[4]) : STONE[2];
  };

  const colour = (part: Part, x: number, gy: number, z: number, top: boolean): number => {
    const fold = mx.fold(x);
    let c: number;
    switch (part) {
      case Part.Floor: c = floor(x, gy); break;
      case Part.Dais: {
        // Slabs a tile wide, a lit nosing along its front, a bronze strip let in a little behind it.
        if (top) c = gy === dais.y1 - 1 ? STONE[1] : gy === dais.y1 - 4 ? BRONZE[2] : gy === dais.y0 ? STONE[4] : (fold - dais.x0) % 25 === 24 ? STONE[4] : STONE[2];
        else c = z === DAIS_H - 1 ? STONE[2] : z === 0 ? STONE[6] : STONE[4];
        if (top && fold === dais.x0) c = STONE[1];
        break;
      }
      case Part.Wall: {
        const pil = gy >= PLAN.wall.y1;
        if (top) {
          if (pil) { c = STONE[1]; break; }
          // Coping stones along the wall's top, their front edge lit.
          const along = x < PLAN.wall.side[1] || x >= W * P - PLAN.wall.side[1] ? gy : x;
          c = gy === PLAN.wall.y1 - 1 || x === PLAN.wall.side[1] - 1 || x === W * P - PLAN.wall.side[1] ? STONE[0] : along % 25 === 0 ? STONE[3] : STONE[1];
          break;
        }
        c = pil ? pilaster(x, z) : gy === NORTH_FACE ? northFace(x, z) : STONE[4];
        break;
      }
      case Part.Low: {
        if (top) { c = gy === PLAN.south.y0 ? STONE[1] : x % 25 === 0 ? STONE[3] : STONE[2]; break; }
        c = z === LOW_H - 1 ? STONE[2] : z === 0 ? STONE[5] : ashlar(x, z, 77);
        break;
      }
      case Part.Table: c = top ? tableTop(x, gy) : tableFace(x, gy, z); break;
      case Part.Rack: c = rackColour(x, gy, z, top); break;
      case Part.Stand: c = standColour(x, gy, z, top); break;
      default: return DARK[4];
    }
    if (flat) return c;
    if (!shadowed(x, gy, top ? z + 1 : z)) return c;
    // Shadow on the floor is marked and darkened after, so its edges can soften.
    if (top && z === 0) { shade = 1; return c; }
    return darker(c);
  };

  /**
   * The rack of rolled maps: a cabinet of nine cubbies in three rows, each holding a map rolled with its end toward
   * the room (drawn over it), on stubby feet; a cornice on top.
   */
  const rackColour = (x: number, gy: number, z: number, top: boolean): number => {
    const r = PLAN.rack;
    if (top) return gy === r.y1 - 1 ? WOOD[1] : gy === r.y0 ? WOOD[3] : x === r.x0 ? WOOD[1] : grain(x, gy) ? WOOD[3] : WOOD[2];
    const fx = x - r.x0, w = r.x1 - r.x0;
    if (z >= r.h - 4) return z === r.h ? WOOD[1] : z === r.h - 4 ? WOOD[5] : z === r.h - 1 ? WOOD[0] : WOOD[2];
    if (z < 4) return z === 0 || (fx > 3 && fx < w - 4) ? WOOD[6] : WOOD[4];
    const cell = rackCell(fx, z);
    if (cell) return cell.inner ? (cell.row === 0 ? WOOD[6] : WOOD[5]) : WOOD[4];
    return fx === 0 ? WOOD[2] : fx === w - 1 ? WOOD[4] : WOOD[3];
  };

  const standColour = (x: number, gy: number, z: number, top: boolean): number => {
    const s = PLAN.stand;
    if (top) {
      // A writing top, lit, with a raised lip along its front; the plates are drawn over it.
      if (gy === s.y1 - 1 || gy === s.y1 - 2) return gy === s.y1 - 1 ? WOOD[1] : WOOD[3];
      if (x === s.x0 || gy === s.y0) return WOOD[1];
      return grain(x, gy) ? WOOD[3] : WOOD[2];
    }
    const fx = x - s.x0, w = s.x1 - s.x0;
    if (z >= s.h - 3) return z === s.h ? WOOD[1] : z === s.h - 1 ? WOOD[0] : WOOD[3];
    if (z < 3) return WOOD[6];
    // A drawer front with a brass pull.
    if (Math.abs(fx - (w - 1) / 2) <= 2 && z === 12) return GOLD[2];
    return fx < 3 ? WOOD[2] : fx > w - 4 ? WOOD[4] : z === 4 || z === s.h - 5 ? WOOD[5] : WOOD[3];
  };

  const owner = new Uint8Array(CW * CH), cast = new Uint8Array(CW * CH), ground = new Uint8Array(CW * CH);
  let shade = 0;
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    let painted = false;
    for (let gy = Math.min(CH - 1, sy + WALL_H); gy >= sy; gy--) {
      const z = gy - sy, part = solid(x, gy, z);
      if (!part) continue;
      shade = 0;
      const top = !solid(x, gy, z + 1);
      out.set(x, sy, colour(part, x, gy, z, top));
      owner[sy * CW + x] = part;
      cast[sy * CW + x] = shade;
      ground[sy * CW + x] = top && z === 0 ? 1 : 0;
      painted = true;
      break;
    }
    if (!painted) out.set(x, sy, DARK[4]);
  }
  // The floor's wear and the table's grain despeckled: no lone pixels of either.
  {
    const labels = new Int32Array(CW * CH);
    for (let i = 0; i < CW * CH; i++) labels[i] = out.rgb[i];
    const loose = new Set([STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], WOOD[2], WOOD[3]]);
    despeckle(labels, CW, CH, 3, l => !loose.has(l));
    for (let i = 0; i < CW * CH; i++) if (owner[i] === Part.Floor || owner[i] === Part.Table) out.rgb[i] = labels[i];
  }
  // Cast shadows on the floor as the other rooms' are, a translucent dark over the floor and the rug, half as dark
  // along their edges where they meet lit floor (a penumbra two pixels wide), so they don't end in a hard block.
  {
    const R = 2, at = (x: number, y: number) => y * CW + x;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const i = at(x, y);
      if (!cast[i]) continue;
      let edge = false;
      for (let dy = -R; dy <= R && !edge; dy++) for (let dx = -R; dx <= R; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= CW || yy >= CH) continue;
        const j = at(xx, yy);
        if (ground[j] && !cast[j]) { edge = true; break; }
      }
      out.rgb[i] = mixColor(out.rgb[i], 0x0a0b10, edge ? 0.2 : 0.38);
    }
  }
  const lift = (part: Part, r: { x0: number; x1: number; y0: number; y1: number; h: number }): Occluder => {
    const y0 = r.y0 - r.h, w = r.x1 - r.x0, h = r.y1 - y0, o = new Raster(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y0 + y) * CW + r.x0 + x;
      if (owner[i] === part) o.set(x, y, out.rgb[i]);
    }
    return { canvas: o.canvas(), x0: r.x0, y0, north: r.y0 };
  };
  const { rack, stand, south } = PLAN;
  const occluders = [
    lift(Part.Table, table), lift(Part.Rack, { ...rack, h: rack.h + 1 }), lift(Part.Stand, { ...stand, h: stand.h + 1 }),
    lift(Part.Low, { x0: 0, x1: CW, y0: south.y0, y1: south.y1, h: LOW_H }),
  ];
  return { base: out.canvas(), occluders };
}

/** Which cubby of the rack a point of its front is in (front x, height), and whether inside its opening. */
export function rackCell(fx: number, z: number): { row: number; col: number; inner: boolean } | null {
  const r = PLAN.rack, zz = z - 4, rows = 3, cols = 3, cw = 23, chh = 15;
  if (fx < 3 || fx >= r.x1 - r.x0 - 3 || zz < 0 || zz >= rows * (chh + 1) + 1) return null;
  const col = Math.floor((fx - 3) / (cw + 1)), cx = (fx - 3) % (cw + 1), row = Math.floor(zz / (chh + 1)), cz = zz % (chh + 1);
  if (col >= cols || row >= rows || cx === cw || cz === chh) return null;
  return { row: rows - 1 - row, col, inner: cx > 0 && cz > 0 };
}

/** One tone darker in shadow, on whichever ramp the colour is from. */
const RAMPS = [STONE, WOOD, GOLD, TERRA, BAIZE, BLUE, DARK, BRONZE];
export function darker(c: number, steps = 2): number {
  for (const r of RAMPS) { const i = r.indexOf(c); if (i >= 0) return r[Math.min(r.length - 1, i + steps)]; }
  return c;
}
