import { hash, valueNoise } from '../noise';
import { despeckle, Mirror, Raster } from '../pixelart';
import { BRONZE, DARK, GOLD, MARBLE, STONE, TERRA } from './amphitheatre';
import { BAIZE, WOOD } from './chamber';
import { AMBER, bottle, conicalFlask, cylinder, GEM, GREEN, IRON, retort, roundFlask, specimenJar, testTubes, VIOLET, books, type Glowing } from './apparatus';

/**
 * The lab painted at the ground's 25 art pixels a tile, as solids drawn from the front in the game's projection (a
 * height of z draws z higher), as the war room is: a cellar of grimy stone, its north wall glazed in cracked white
 * tiles to the waist with a chalkboard between shelves of bottles over two benches, pipes along its top, and a floor
 * of chequered tiles, stained, cracked and missing in places. It is lit only by the light map (`night.ts`), so the
 * paint carries form, not light: tops a step paler than the faces under them, grime darker toward walls and corners.
 * Symmetric about the room's middle but for its props, stains and wear.
 */
export const P = 25;
/** Canvas, tiles. */
export const W = 13, H = 12;
export const CW = W * P, CH = H * P;
const AX = CW / 2;
export const mx = new Mirror(AX);

/** The north wall's height, the south wall's (cut low), art pixels. */
export const WALL_H = 80;
const LOW_H = 12;

/** Where things stand, art pixels in ground coordinates. */
export const PLAN = {
  wall: { y0: 78, y1: 100, side: [10, 25] as const },
  south: { y0: 275, y1: 287, door: [125, 200] as const },
  /** One bench the north wall's length; the machine stands just south of its middle. */
  bench: { x0: 25, x1: 300, y0: 100, y1: 124, h: 24 },
  table: { x0: 27, x1: 73, y0: 160, y1: 194, h: 22 },
  /** A low stand west of the door. */
  stand: { x0: 78, x1: 122, y0: 234, y1: 266, h: 18 },
  /** The iron deck under the machine, flush with the floor. */
  deck: { x0: 87, x1: 238, y0: 139, y1: 217 },
  chalk: { x0: 105, x1: 220, z0: 44, z1: 74 },
};
/** The north wall's face, ground row. */
export const NORTH_FACE = PLAN.wall.y1 - 1;

const Part = { Void: 0, Floor: 1, Wall: 2, Low: 3, Bench: 4, Table: 5, Stand: 6 } as const;
type Part = (typeof Part)[keyof typeof Part];

const inR = (x: number, gy: number, r: { x0: number; x1: number; y0: number; y1: number }) => x >= r.x0 && x < r.x1 && gy >= r.y0 && gy < r.y1;

function partAt(x: number, gy: number): [Part, number] {
  const { wall, south, bench, table, stand } = PLAN;
  if (x < wall.side[0] || x >= CW - wall.side[0] || gy < wall.y0 || gy >= south.y1 + 15) return [Part.Void, -1];
  if (gy < wall.y1) return [Part.Wall, WALL_H - 1];
  if (x < wall.side[1] || x >= CW - wall.side[1]) return gy < south.y1 ? [Part.Wall, WALL_H - 1] : [Part.Void, -1];
  if (gy >= south.y0 && gy < south.y1) return x >= south.door[0] && x < south.door[1] ? [Part.Floor, 0] : [Part.Low, LOW_H - 1];
  if (gy >= south.y1) return x >= south.door[0] && x < south.door[1] ? [Part.Floor, 0] : [Part.Void, -1];
  if (inR(x, gy, bench)) return [Part.Bench, bench.h - 1];
  if (inR(x, gy, table)) return [Part.Table, table.h - 1];
  if (inR(x, gy, stand)) return [Part.Stand, stand.h - 1];
  return [Part.Floor, 0];
}

/** A solid lifted out of the painting to sort with the sprites: its pixels, where they go, and its north edge. */
export interface Occluder { canvas: HTMLCanvasElement; x0: number; y0: number; north: number }

export interface LabArt {
  base: HTMLCanvasElement;
  /** The bench with its glassware, the table and stand, the low south wall, to draw over whoever walks behind them. */
  occluders: Occluder[];
  /** Where each pixel's surface is: its ground row (art pixels, -1 for none), height, and facing. */
  groundY: Int16Array;
  z: Int16Array;
  normal: Float32Array;
  /** Each pixel's share of the ambient, 0 to 1. */
  share: Float32Array;
  /** Pixels that glow: liquids in glass, lit from inside. Their colour is their light. `order`: the ground row a prop's
   * glass sorts at, which a painted glass takes from the solid it stands on (`lab.ts`). */
  glow: { x: number; y: number; order?: number }[];
  /** Small lights the glow gives off, for the wash: where, and in what colour. */
  vials: { x: number; gy: number; z: number; color: number[] }[];
}

/** A ramp step darker (or `steps`), on whichever ramp the colour is from. */
const RAMPS = [STONE, MARBLE, WOOD, GOLD, BRONZE, IRON, DARK, BAIZE];
export function darker(c: number, steps = 1): number {
  for (const r of RAMPS) { const i = r.indexOf(c); if (i >= 0) return r[Math.min(r.length - 1, i + steps)]; }
  return c;
}

/** The lab painted. `flat`: no wear, stains or props, for the audit's symmetry check. */
export function paintLab(flat = false): LabArt {
  const parts = new Uint8Array(CW * CH), heights = new Int16Array(CW * CH);
  for (let gy = 0; gy < CH; gy++) for (let x = 0; x < CW; x++) {
    const [p, h] = partAt(x, gy);
    parts[gy * CW + x] = p; heights[gy * CW + x] = h;
  }
  const solid = (x: number, gy: number, z: number): Part => {
    if (x < 0 || gy < 0 || x >= CW || gy >= CH || z < 0) return Part.Void;
    const i = gy * CW + x;
    return z > heights[i] ? Part.Void : (parts[i] as Part);
  };
  const out = new Raster(CW, CH);
  const { deck, south } = PLAN;

  // ------------------------------------------------ the floor
  /** How close to a wall or the benches a floor point is, 0 far: grime gathers in the corners and along the walls. */
  const nearWall = (x: number, gy: number) => {
    const fold = mx.fold(x), d = Math.min(fold - PLAN.wall.side[1], gy - PLAN.wall.y1, south.y0 - gy);
    return Math.max(0, 1 - d / 40);
  };
  /** Chequered tiles 11 across with a grout line between, laid from the room's axis so both halves match. */
  const tileAt = (x: number, gy: number) => {
    const u = Math.abs(x - Math.floor(AX)), v = gy - PLAN.wall.y1;
    const col = Math.floor((u + 6) / 12) * (x < AX ? -1 : 1), row = Math.floor(v / 12);
    const grout = (u + 6) % 12 === 0 || v % 12 === 11;
    return { col, row, grout, top: v % 12 === 0, west: (u + 6) % 12 === (x < AX ? 11 : 1) };
  };
  const floor = (x: number, gy: number): number => {
    const t = tileAt(x, gy), pale = (t.col + t.row) % 2 === 0;
    // The deck under the machine: riveted iron plate in a hazard-striped border.
    if (inR(x, gy, deck)) {
      const e = Math.min(x - deck.x0, deck.x1 - 1 - x, gy - deck.y0, deck.y1 - 1 - gy);
      if (e === 0) return IRON[5];
      if (e < 5) return ((mx.fold(x) + gy) >> 2) % 2 ? GOLD[4] : DARK[2];
      if (e === 5) return IRON[4];
      const seam = (mx.fold(x) - deck.x0 - 6) % 35 === 34 || (gy - deck.y0 - 6) % 33 === 32;
      if (seam) return IRON[4];
      return IRON[3];
    }
    if (t.grout) return pale ? MARBLE[7] : MARBLE[8];
    const ramp = MARBLE, base = pale ? 4 : 6;
    if (flat) return ramp[base];
    // A few tiles a step darker or paler, by hash.
    const k = hash(t.col, t.row, 81), tone = base + (k < 0.15 ? 1 : k > 0.93 ? -1 : 0);
    // The tile's near edge catches light.
    return ramp[t.top ? tone - 1 : tone];
  };

  // ------------------------------------------------ the walls
  /** Glazed tiles on the north wall: 10 by 5, staggered, a step darker toward the floor, some cracked or fallen. */
  const glazed = (x: number, z: number): number => {
    const fold = mx.fold(x), course = Math.floor((z - 3) / 5), uu = fold + (course % 2 ? 5 : 0), brick = Math.floor(uu / 10);
    if ((z - 3) % 5 === 4 || uu % 10 === 0) return MARBLE[5];
    if (flat) return MARBLE[1];
    const k = hash(brick * (x < AX ? 1 : -1), course, 82);
    // Fallen ones show the stone behind, its top edge shadowed.
    if (k < 0.05) return (z - 3) % 5 === 3 ? STONE[8] : STONE[6];
    const low = z < 12 ? 2 : z < 22 ? 1 : 0;
    return MARBLE[Math.min(4, 1 + low + (k > 0.88 ? 1 : 0)) - ((z - 3) % 5 === 3 && low === 0 ? 1 : 0)];
  };
  /** Rough stone above the tiles: blocks 16 by 7, staggered, sooty toward the top. */
  const stone = (x: number, z: number, seed: number): number => {
    const fold = mx.fold(x), course = Math.floor(z / 7), uu = fold + (course % 2 ? 8 : 0), block = Math.floor(uu / 16);
    if (z % 7 === 6 || uu % 16 === 0) return STONE[8];
    const k = flat ? 0.5 : hash(block * (x < AX ? 1 : -1), course, seed);
    return STONE[(k < 0.3 ? 6 : 5) + (z > 30 ? 1 : 0)];
  };
  const northFace = (x: number, z: number): number => {
    if (z < 3) return z === 2 ? MARBLE[5] : MARBLE[7];
    if (z < 35) return glazed(x, z);
    // A dark tile cap over the glazed tiles: a lit bullnose over two dark courses.
    if (z < 38) return [MARBLE[6], MARBLE[5], MARBLE[3]][z - 35];
    return stone(x, z - 38, 83);
  };
  const benchColour = (x: number, gy: number, z: number, top: boolean, b: typeof PLAN.bench): number => {
    // A scrubbed deal top, lit along its front edge, on a cupboard of dark boards with brass pulls.
    if (top) {
      if (gy === b.y1 - 1) return WOOD[1];
      if (gy === b.y0) return WOOD[4];
      return valueNoise(x / 30, gy / 2.5, 84) > 0.66 && !flat ? WOOD[3] : WOOD[2];
    }
    const fold = mx.fold(x) - b.x0, w = b.x1 - b.x0;
    if (z >= b.h - 3) return z === b.h - 1 ? WOOD[1] : z === b.h - 2 ? WOOD[3] : WOOD[4];
    if (z < 2) return WOOD[6];
    // Doors 25 wide, their stiles a step darker; a pull on each.
    const door = fold % 25;
    if (door === 0 || door === 24) return WOOD[5];
    if (z === 12 && (door === 21 || door === 3) && (fold < w)) return GOLD[2];
    return door === 1 ? WOOD[3] : WOOD[4];
  };
  const tableColour = (x: number, gy: number, z: number, top: boolean, t: typeof PLAN.table): number => {
    if (top) {
      // A zinc-topped table: grey metal, scratched, a lit front edge.
      if (gy === t.y1 - 1) return IRON[1];
      if (gy === t.y0 || x === t.x0 || x === t.x1 - 1) return IRON[3];
      return !flat && valueNoise(x / 9, gy / 4, 85) > 0.7 ? IRON[3] : IRON[2];
    }
    const fx = x - t.x0, w = t.x1 - t.x0;
    if (z >= t.h - 4) return z === t.h - 1 ? IRON[2] : WOOD[3];
    // Four legs and a shelf low between them.
    const leg = fx < 4 || fx >= w - 4 || Math.abs(fx - w / 2) < 2;
    if (leg) return fx < 2 ? WOOD[3] : WOOD[4];
    if (z === 5 || z === 6) return z === 6 ? WOOD[3] : WOOD[5];
    return -1;
  };
  const colour = (part: Part, x: number, gy: number, z: number, top: boolean): number => {
    switch (part) {
      case Part.Floor: return floor(x, gy);
      case Part.Wall: {
        if (top) {
          const side = x < PLAN.wall.side[1] || x >= CW - PLAN.wall.side[1];
          if (gy === PLAN.wall.y1 - 1 || x === PLAN.wall.side[1] - 1 || x === CW - PLAN.wall.side[1]) return STONE[5];
          return (side ? gy : mx.fold(x)) % 25 === 0 ? STONE[8] : STONE[7];
        }
        return gy === NORTH_FACE ? northFace(x, z) : STONE[7];
      }
      case Part.Low: {
        if (top) return gy === south.y0 ? STONE[5] : mx.fold(x) % 25 === 0 ? STONE[7] : STONE[6];
        return z === LOW_H - 1 ? STONE[6] : z === 0 ? STONE[8] : stone(x, z + 3, 86);
      }
      case Part.Bench: return benchColour(x, gy, z, top, PLAN.bench);
      case Part.Table: return tableColour(x, gy, z, top, PLAN.table);
      case Part.Stand: return tableColour(x, gy, z, top, PLAN.stand);
      default: return DARK[4];
    }
  };

  const owner = new Uint8Array(CW * CH), groundY = new Int16Array(CW * CH).fill(-1), zs = new Int16Array(CW * CH);
  const normal = new Float32Array(CW * CH * 3), share = new Float32Array(CW * CH);
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    let painted = false;
    for (let gy = Math.min(CH - 1, sy + WALL_H); gy >= sy; gy--) {
      const z = gy - sy, part = solid(x, gy, z);
      if (!part) continue;
      const top = !solid(x, gy, z + 1);
      const c = colour(part, x, gy, z, top);
      // The table's frame is open between its legs: the floor shows through there.
      if (c < 0) continue;
      const i = sy * CW + x;
      out.set(x, sy, c);
      owner[i] = part; groundY[i] = gy; zs[i] = z;
      normal.set(top ? [0, 0, 1] : [0, 1, 0], i * 3);
      // The floor takes the ambient in full, faces less as they climb, wall tops little.
      share[i] = part === Part.Floor ? 1 : top && part === Part.Wall ? 0.35 : top ? 0.9 : Math.max(0.25, 0.85 - z * 0.008);
      painted = true;
      break;
    }
    if (!painted) out.set(x, sy, DARK[4]);
  }

  const glow: LabArt['glow'] = [], vials: LabArt['vials'] = [];
  /** A prop painted into the art with its foot's middle at (x, foot) on the screen, standing on ground row `gy` at height `z0`. */
  const stamp = (g: Glowing | Raster, x: number, foot: number, gy: number, z0: number, part: Part, light?: number[]) => {
    const r = g instanceof Raster ? g : g.r, x0 = x - Math.floor(r.w / 2), y0 = foot - r.h + 1;
    for (let y = 0; y < r.h; y++) for (let u = 0; u < r.w; u++) {
      const c = r.get(u, y);
      if (c < 0) continue;
      const i = (y0 + y) * CW + x0 + u, a = r.alpha[y * r.w + u];
      out.rgb[i] = a < 255 ? mixRgb(out.rgb[i], c, a / 255) : c;
      owner[i] = part; groundY[i] = gy; zs[i] = z0 + (foot - (y0 + y)); normal.set([0, 1, 0], i * 3); share[i] = 0.8;
    }
    if (!(g instanceof Raster)) {
      for (const [u, y] of g.glow) glow.push({ x: x0 + u, y: y0 + y });
      if (light) vials.push({ x, gy, z: z0 + Math.round(r.h / 2), color: light });
    }
  };

  // ------------------------------------------------ wear: grime, stains, cracks, fallen tiles
  if (!flat) {
    for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
      const i = sy * CW + x;
      if (owner[i] !== Part.Floor) continue;
      const gy = groundY[i], c = out.rgb[i];
      // Grime toward the walls and in broad drifts across the floor, a step darker; a half step dithered at its edge.
      const n = valueNoise(x / 23, gy / 17, 87) * 0.7 + valueNoise(x / 7, gy / 6, 88) * 0.3;
      const g = n + nearWall(x, gy) * 0.45 - 0.62;
      if (g > 0.08) out.rgb[i] = darker(c, g > 0.24 ? 2 : 1);
      // Stains: a pink one dried by the deck's east corner, a dark one by the table.
      const pink = valueNoise(x / 9, gy / 6, 89) * 0.5 + 0.5 - Math.hypot((x - 246) / 24, (gy - 208) / 14) * 0.6;
      if (pink > 0.62 && !inR(x, gy, deck)) out.rgb[i] = pink > 0.72 ? GEM[1] : darker(c, 2);
      const ink = valueNoise(x / 8, gy / 6, 90) * 0.5 + 0.5 - Math.hypot((x - 58) / 22, (gy - 214) / 12) * 0.6;
      if (ink > 0.62) out.rgb[i] = darker(c, 2);
    }
    // Cracks: wandering one-pixel lines a step dark, with the broken edge lit on their north side.
    const rand = (k: number) => hash(k, 3, 91);
    for (let k = 0; k < 9; k++) {
      let x = 30 + rand(k) * 265, gy = 108 + hash(k, 4, 91) * 160, dir = hash(k, 5, 91) * Math.PI * 2;
      const len = 14 + hash(k, 6, 91) * 30;
      for (let s = 0; s < len; s++) {
        dir += (hash(k, s, 92) - 0.5) * 0.9;
        x += Math.cos(dir); gy += Math.sin(dir) * 0.6;
        const px = Math.round(x), py = Math.round(gy), i = py * CW + px;
        if (py < 0 || py >= CH || px < 0 || px >= CW || owner[i] !== Part.Floor || inR(px, py, deck)) break;
        out.rgb[i] = darker(out.rgb[i], 2);
        const j = (py - 1) * CW + px;
        if (owner[j] === Part.Floor) out.rgb[j] = brighter(out.rgb[j]);
      }
    }
    // Fallen tiles: a few lifted out, the bed under them dark, lit on its far edge where it meets the next tile.
    for (const [cx, cy] of [[60, 222], [250, 140], [180, 258], [40, 140]]) {
      for (let gy = cy - 5; gy <= cy + 5; gy++) for (let x = cx - 5; x <= cx + 5; x++) {
        const i = gy * CW + x;
        if (owner[i] !== Part.Floor) continue;
        const t = tileAt(x, gy), c0 = tileAt(cx, cy);
        if (t.col !== c0.col || t.row !== c0.row || t.grout) continue;
        out.rgb[i] = t.top ? DARK[1] : (x + gy) % 5 === 0 ? STONE[7] : DARK[2];
      }
    }
    // A drain in the floor south of the machine: an iron grate.
    {
      const gx = 148, gyc = 246;
      for (let gy = gyc - 6; gy <= gyc + 6; gy++) for (let x = gx - 6; x <= gx + 6; x++) {
        const i = gy * CW + x, e = Math.max(Math.abs(x - gx), Math.abs(gy - gyc));
        out.rgb[i] = e === 6 ? IRON[2] : e === 5 ? IRON[4] : (x - gx) % 2 === 0 ? DARK[3] : IRON[3];
      }
    }
    // Cables over the floor from the deck, a lit pixel along their top: to the coil, the table, and across the walkway.
    const cable = (pts: [number, number][]) => {
      for (let k = 0; k + 1 < pts.length; k++) {
        const [ax, ay] = pts[k], [bx, by] = pts[k + 1], n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
        for (let s = 0; s <= n; s++) {
          const t = s / n, x = Math.round(ax + (bx - ax) * t), gy = Math.round(ay + (by - ay) * t + Math.sin(t * Math.PI) * 4);
          // Three pixels across the cable's run, lit on the side toward the light: stacked where it runs east-west,
          // side by side where it runs north-south.
          const steep = Math.abs(by - ay) > Math.abs(bx - ax);
          for (const [d, c] of [[-1, DARK[0]], [0, DARK[2]], [1, DARK[3]]] as const) {
            const i = (gy + (steep ? 0 : d)) * CW + x + (steep ? d : 0);
            if (owner[i] === Part.Floor) out.rgb[i] = c;
          }
        }
      }
    };
    cable([[237, 176], [248, 190], [262, 174]]);
    cable([[88, 166], [80, 184], [74, 178]]);
    cable([[236, 210], [214, 226], [188, 216], [166, 232], [134, 220], [104, 232], [72, 214], [26, 224]]);
    cable([[200, 217], [214, 244], [204, 262], [222, 274]]);
    // Despeckle the wear on the floor.
    const labels = new Int32Array(CW * CH);
    for (let i = 0; i < CW * CH; i++) labels[i] = owner[i] === Part.Floor ? out.rgb[i] : -1;
    despeckle(labels, CW, CH, 3, l => l === DARK[0] || l === DARK[2] || l === DARK[3]);
    for (let i = 0; i < CW * CH; i++) if (owner[i] === Part.Floor) out.rgb[i] = labels[i];

    // Grime down the glazed wall: drips from the pipes, a step dark, broken by noise.
    for (let x = PLAN.wall.side[1]; x < CW - PLAN.wall.side[1]; x++) {
      const drip = hash(x >> 1, 0, 93);
      if (drip > 0.16) continue;
      const len = 10 + drip * 220;
      for (let z = 76; z > 76 - len && z > 3; z--) {
        const sy = NORTH_FACE - z, i = sy * CW + x;
        if (owner[i] !== Part.Wall) continue;
        if (valueNoise(x / 2, z / 5, 94) < 0.3) continue;
        out.rgb[i] = darker(out.rgb[i], 1);
      }
    }

    // ------------------------------------------------ on the walls: the chalkboard, shelves, pipes
    const face = (x: number, z: number, c: number, part: Part = Part.Wall) => {
      const sy = NORTH_FACE - z, i = sy * CW + x;
      if (sy < 0 || x < 0 || x >= CW) return;
      out.rgb[i] = c; out.alpha[i] = 255; owner[i] = part;
    };
    const ch = PLAN.chalk;
    for (let z = ch.z0; z <= ch.z1; z++) for (let x = ch.x0; x < ch.x1; x++) {
      const e = Math.min(x - ch.x0, ch.x1 - 1 - x, z - ch.z0, ch.z1 - z);
      face(x, z, e === 0 ? WOOD[5] : e === 1 ? (z === ch.z1 - 1 || x === ch.x0 + 1 ? WOOD[2] : WOOD[4]) : e === 2 ? WOOD[5] : BAIZE[2]);
    }
    // Chalk on it: axes and a noisy curve rising past a dashed half line, old smudges, and scribbles.
    const chalk = MARBLE[4], faint = BAIZE[0];
    for (let z = ch.z0 + 3; z <= ch.z1 - 3; z++) for (let x = ch.x0 + 3; x < ch.x1 - 3; x++)
      if (valueNoise(x / 12, z / 4, 95) > 0.68) face(x, z, faint);
    const ox = ch.x0 + 9, oz = ch.z0 + 6, pw = 52;
    for (let x = ox; x < ox + pw; x++) face(x, oz, chalk);
    for (let z = oz; z < ch.z1 - 4; z++) face(ox, z, chalk);
    for (let x = ox + 2; x < ox + pw; x += 4) { face(x, oz + 11, chalk); face(x + 1, oz + 11, chalk); }
    {
      let prev = oz + 4;
      for (let x = ox + 2; x < ox + pw - 2; x++) {
        const t = (x - ox) / (pw - 2), zz = Math.round(oz + 4 + t * 13 + (hash(x >> 2, 1, 96) - 0.5) * 3);
        for (let z = Math.min(prev, zz); z <= Math.max(prev, zz); z++) face(x, z, MARBLE[3]);
        prev = zz;
      }
    }
    // Scribbled working to the east: rows of loops and strokes, no letters.
    for (let row = 0; row < 4; row++) {
      const z = ch.z1 - 6 - row * 6;
      for (let x = ox + pw + 8; x < ch.x1 - 6 - (row === 3 ? 20 : 0); x++) {
        const word = hash(Math.floor((x - ox) / 9), row, 97) < 0.8 && (x - ox) % 9 < 7;
        if (!word) continue;
        const dz = Math.round(Math.sin(x * 1.7 + row) * 1.2);
        face(x, z + dz, chalk);
        if (hash(x, row, 98) < 0.3) face(x, z + dz + 1, chalk);
      }
    }
    // A circled number-ish blob and a ring of arrows: the board's one bright mark.
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; face(Math.round(ox + 38 + Math.cos(a) * 7), Math.round(oz + 17 + Math.sin(a) * 4), MARBLE[2]); }
    // A chalk ledge.
    for (let x = ch.x0 + 2; x < ch.x1 - 2; x++) { face(x, ch.z0 - 1, WOOD[3]); face(x, ch.z0 - 2, WOOD[5]); }
    face(ch.x0 + 30, ch.z0, MARBLE[1]); face(ch.x0 + 31, ch.z0, MARBLE[2]);

    // Pipes along the wall's top: two runs, flanged every 50, a valve wheel and a gauge on the lower one.
    const pipe = (z0: number, ramp: number[]) => {
      for (let x = PLAN.wall.side[1]; x < CW - PLAN.wall.side[1]; x++) {
        const flange = (mx.fold(x) - 12) % 50 < 3;
        for (let k = -1; k <= 3; k++) {
          if ((k === -1 || k === 3) && !flange) continue;
          face(x, z0 + 2 - k, k === -1 ? ramp[2] : k === 0 ? ramp[1] : k === 1 ? ramp[2] : k === 2 ? ramp[3] : ramp[4]);
        }
      }
    };
    pipe(74, BRONZE);
    pipe(66, IRON);
    // A vertical drop from the iron pipe into the bench's back.
    for (let z = 26; z <= 64; z++) for (let k = 0; k < 4; k++) face(98 + k, z, [IRON[1], IRON[2], IRON[3], IRON[4]][k]);
    {
      const vx = 225, vz = 66;
      for (let a = 0; a < 24; a++) { const t = (a / 24) * Math.PI * 2; face(Math.round(vx + Math.cos(t) * 5), Math.round(vz + Math.sin(t) * 5), t < Math.PI ? TERRA[3] : TERRA[2]); }
      for (let k = -4; k <= 4; k++) { face(vx + k, vz, TERRA[3]); face(vx, vz + k, TERRA[3]); }
      face(vx, vz, GOLD[2]);
    }

    // Shelves over the benches, each with a row of bottles and jars.
    const LIQUIDS = [GEM, GREEN, AMBER, VIOLET];
    const shelf = (x0: number, x1: number, z: number, seed: number) => {
      for (let x = x0; x < x1; x++) { face(x, z, WOOD[1]); face(x, z - 1, WOOD[3]); face(x, z - 2, WOOD[5]); }
      for (const bx of [x0 + 6, x1 - 7]) for (let k = 3; k < 8; k++) face(bx, z - k + 1 - 2, IRON[4]);
      let x = x0 + 4;
      for (let n = 0; x < x1 - 8; n++) {
        const k = hash(n, seed, 99), liquid = LIQUIDS[Math.floor(hash(n, seed, 100) * 4)];
        const sy = NORTH_FACE - z - 1;
        const g: Glowing | Raster = k < 0.3 ? bottle(k < 0.15 ? GREEN : AMBER, n) : k < 0.55 ? cylinder(liquid, 0.3 + hash(n, seed, 101) * 0.6)
          : k < 0.8 ? roundFlask(liquid, 0.4 + hash(n, seed, 102) * 0.5) : specimenJar(liquid, n + seed);
        const r = g instanceof Raster ? g : g.r;
        stamp(g, x + Math.floor(r.w / 2), sy, NORTH_FACE, z + 1, Part.Wall, g instanceof Raster || hash(n, seed, 103) < 0.5 ? undefined : glowColour(liquid));
        x += r.w + 2 + Math.floor(hash(n, seed, 104) * 5);
      }
    };
    shelf(28, 96, 46, 1); shelf(28, 96, 62, 2);
    shelf(231, 297, 46, 3); shelf(231, 297, 62, 4);

    // ------------------------------------------------ on the bench, the table and the stand
    const b = PLAN.bench, btop = (gy: number) => gy - (b.h - 1);
    // West: a retort over its burner, a flask, the test-tube rack.
    stamp(retort(GREEN), 52, btop(114), 114, b.h, Part.Bench, glowColour(GREEN));
    stamp(conicalFlask(GEM, 0.6), 75, btop(116), 116, b.h, Part.Bench, glowColour(GEM));
    stamp(testTubes([GEM, GREEN, AMBER, VIOLET]), 91, btop(118), 118, b.h, Part.Bench, glowColour(VIOLET));
    // Behind the machine, where it leaves gaps: a cylinder, books.
    stamp(cylinder(AMBER, 0.8), 108, btop(112), 112, b.h, Part.Bench);
    stamp(books(), 216, btop(117), 117, b.h, Part.Bench);
    // East: jars of specimens, a round flask, a tall cylinder, books.
    stamp(specimenJar(GREEN, 7), 237, btop(113), 113, b.h, Part.Bench, glowColour(GREEN));
    stamp(specimenJar(AMBER, 9), 251, btop(115), 115, b.h, Part.Bench);
    stamp(roundFlask(VIOLET, 0.7), 266, btop(117), 117, b.h, Part.Bench, glowColour(VIOLET));
    stamp(cylinder(GEM, 0.55), 280, btop(113), 113, b.h, Part.Bench);
    stamp(bottle(GREEN, 3), 291, btop(116), 116, b.h, Part.Bench);
    // The table: flasks spilt and standing.
    const tt = PLAN.table, ttop = (gy: number) => gy - (tt.h - 1);
    stamp(roundFlask(GREEN, 0.5), 37, ttop(176), 176, tt.h, Part.Table, glowColour(GREEN));
    stamp(conicalFlask(AMBER, 0.4), 50, ttop(184), 184, tt.h, Part.Table);
    stamp(testTubes([GREEN, GEM, GEM, AMBER]), 63, ttop(178), 178, tt.h, Part.Table, glowColour(GEM));
    // The stand: a specimen, a bottle, books.
    const st = PLAN.stand, stop = (gy: number) => gy - (st.h - 1);
    stamp(specimenJar(GEM, 11), 88, stop(248), 248, st.h, Part.Stand, glowColour(GEM));
    stamp(bottle(AMBER, 5), 101, stop(252), 252, st.h, Part.Stand);
    stamp(books(), 113, stop(256), 256, st.h, Part.Stand);

    // Hoses from the pipes down into the machine's back, sagging over the wall: their ends are hidden behind it.
    const hose = (x0: number, y0: number, x1: number, y1: number, sag: number, ramp: number[]) => {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
      for (let s = 0; s <= n; s++) {
        const t = s / n, x = Math.round(x0 + (x1 - x0) * t), y = Math.round(y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag);
        for (const [dx, c] of [[-1, ramp[1]], [0, ramp[2]], [1, ramp[3]], [2, ramp[4]]] as const) {
          const i = y * CW + x + dx;
          if (y >= 0 && y < CH) { out.rgb[i] = c; out.alpha[i] = 255; }
        }
      }
    };
    hose(122, NORTH_FACE - 72, 128, 108, 4, BRONZE);
    hose(205, NORTH_FACE - 64, 196, 108, 6, IRON);
  }

  const lift = (part: Part, r: { x0: number; x1: number; y0: number; y1: number; h: number }): Occluder => {
    const y0 = Math.max(0, r.y0 - r.h - 30), w = r.x1 - r.x0, h = r.y1 - y0, o = new Raster(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y0 + y) * CW + r.x0 + x;
      if (owner[i] === part && groundY[i] >= r.y0) o.set(x, y, out.rgb[i]);
    }
    return { canvas: o.canvas(), x0: r.x0, y0, north: r.y0 };
  };
  const { bench, table, stand } = PLAN;
  const occluders = [
    lift(Part.Bench, bench), lift(Part.Table, table), lift(Part.Stand, stand),
    lift(Part.Low, { x0: 0, x1: CW, y0: south.y0, y1: south.y1, h: LOW_H }),
  ];
  return { base: out.canvas(), occluders, groundY, z: zs, normal, share, glow, vials };
}

/** A liquid's light: its ramp's bright step, as a colour 0 to 1. */
function glowColour(ramp: number[]): number[] {
  const c = ramp[4];
  return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
}

const mixRgb = (a: number, b: number, t: number) => {
  const ch = (c: number, s: number) => (c >> s) & 255;
  return [16, 8, 0].reduce((v, s) => v | (Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t) << s), 0);
};

/** A ramp step paler. */
function brighter(c: number): number {
  for (const r of RAMPS) { const i = r.indexOf(c); if (i > 0) return r[i - 1]; }
  return c;
}
