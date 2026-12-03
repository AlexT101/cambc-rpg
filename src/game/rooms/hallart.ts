import { bayer } from '../fx/pixel';
import { hash, mixColor } from '../noise';
import { Mirror, Raster } from '../pixelart';
import { BLUE, BRONZE, DARK, GOLD, MARBLE, SLATE, STONE, TERRA } from './amphitheatre';
import type { Lifted } from './light-bake';

/**
 * The hall of banners painted as pixel art at the ground's 25 art pixels a tile, as solids drawn from the front in
 * the game's projection (a height of z draws z higher), as the war room is: a long nave of the coliseum's
 * travertine under a marble floor, piers standing out of its side walls in a row of bays, a dais under the north
 * wall (an arched niche for the competition's standard between the panels where ours and 2nd's hang), and a cut-away
 * south wall with the door. The plan is symmetric about the nave.
 *
 * Its key light falls from high windows to the south-west, steeper than the islands' sun (it is indoors), so the
 * tall walls' shadows lie along their feet rather than across the nave; the fires light the rest (`hall.ts`).
 */
export const P = 25;
/** Canvas, tiles. */
export const W = 19, H = 41;
export const CW = W * P, CH = H * P;
/** The nave's axis: a pixel's middle, as the canvas is odd. */
export const AX = CW / 2;
export const mx = new Mirror(AX);

/** The walls' height, and the cut-away south wall's, art pixels. */
export const WALL_H = 150;
const LOW_H = 12;
/** The dais's two steps' heights. */
export const DAIS_H = [10, 5];

/** Where things stand, art pixels in ground coordinates (y as on the floor; a top at height z draws z higher). */
export const PLAN = {
  /** The west wall's thickness (the east mirrors it), the north wall's rows, the south wall's and its door. */
  side: [30, 50] as const,
  north: { y0: 180, y1: 200 },
  south: { y0: 1000, y1: 1015, door: [200, 275] as const },
  /** Its back step runs to `step`, its front from there; wide enough for the three plinths of the podium. */
  dais: { x0: 100, x1: 375, y0: 200, step: 228, y1: 250 },
  runner: { x0: 200, x1: 275, y0: 250 },
  /** Piers along both walls, their south faces every `pitch` rows from `y0`, `n` of them; the bays between. */
  piers: { y0: 275, pitch: 50, n: 15, w: 10, d: 8 },
};
/** The north wall's face, a ground row; the niche in it, half its width and its arch's spring and rise (art pixels). */
export const NORTH_FACE = PLAN.north.y1 - 1;
export const NICHE = { half: 44, sill: 6, spring: 96, rise: 32 };
/**
 * The north wall's two flanking panels, between the niche's pilasters and the outer pair, where ours and 2nd's hang:
 * their middles this far either side of the axis, on a pixel edge so their even cloths mirror.
 */
export const PANEL_D = 103.5;
/** A pier's south face, ground row, for pier k. */
export const pierFace = (k: number) => PLAN.piers.y0 + k * PLAN.piers.pitch - 1;

/** The key light: toward it, per row up, columns west and rows south. Out of it, stone is two ramp steps darker. */
const KEY = { x: -0.42, y: 0.34, z: 1 };

const Part = { Void: 0, Floor: 1, Wall: 2, Pier: 3, Low: 4, Dais: 5 } as const;
type Part = (typeof Part)[keyof typeof Part];

const inR = (x: number, gy: number, r: { x0: number; x1: number; y0: number; y1: number }) => x >= r.x0 && x < r.x1 && gy >= r.y0 && gy < r.y1;

/** The solid at a ground pixel and the height its top is at. */
function partAt(x: number, gy: number): [Part, number] {
  const { side, north, south, dais, piers } = PLAN, f = mx.fold(x);
  if (f < side[0] || gy < north.y0) return [Part.Void, -1];
  if (gy < north.y1) return [Part.Wall, WALL_H - 1];
  if (f < side[1]) return gy < south.y1 ? [Part.Wall, WALL_H - 1] : [Part.Void, -1];
  const door = x >= south.door[0] && x < south.door[1];
  if (gy >= south.y0) return door ? [Part.Floor, 0] : gy < south.y1 ? [Part.Low, LOW_H - 1] : [Part.Void, -1];
  if (f < side[1] + piers.w) {
    const k = Math.round((gy - piers.y0) / piers.pitch), face = piers.y0 + k * piers.pitch;
    if (k >= 0 && k < piers.n && gy >= face - piers.d && gy < face) return [Part.Pier, WALL_H - 1];
  }
  if (inR(x, gy, dais)) return [Part.Dais, (gy < dais.step ? DAIS_H[0] : DAIS_H[1]) - 1];
  return [Part.Floor, 0];
}

export interface HallArt {
  /** Everything static, under the shadows and sprites. */
  base: HTMLCanvasElement;
  /** Where the night's ambient falls: white on stone, clear on the void (`night.ts`). */
  ambient: HTMLCanvasElement;
  /** Per screen pixel, the surface's ground row (-1 for none), its height, and whether it is a top (else a south face). */
  groundY: Int32Array;
  z: Int16Array;
  top: Uint8Array;
  /**
   * The low south wall, lifted out of `base` (which keeps it too) to sort with the sprites at its north edge: whoever
   * stands just north of it is drawn behind its top, and their shadow doesn't run down its outer face.
   */
  occluders: Lifted[];
  /**
   * The side walls and their piers, in bands of a few ground rows, white where each band's surfaces are seen: each
   * stands in front of a body north of it, its top drawn far up the screen from its foot, so the body's shadow mustn't
   * fall across it (`Night.shadowSolid`). The base draws them; these only cut the shadows.
   */
  standing: Lifted[];
}

/** The hall painted. `flat`: no light, for the audit's symmetry checks. */
export function paintHall(flat = false): HallArt {
  const N = CW * CH, parts = new Uint8Array(N), heights = new Int16Array(N);
  let hmax = 0;
  for (let gy = 0; gy < CH; gy++) for (let x = 0; x < CW; x++) {
    const [p, h] = partAt(x, gy);
    parts[gy * CW + x] = p; heights[gy * CW + x] = h;
    hmax = Math.max(hmax, h);
  }
  const hAt = (x: number, gy: number) => (x < 0 || gy < 0 || x >= CW || gy >= CH ? -1 : heights[gy * CW + x]);
  /** Whether a point has stone between it and the key light. */
  const shadowed = (x: number, gy: number, z: number) => {
    if (flat) return false;
    for (let t = 1; z + t * KEY.z <= hmax; t++) if (hAt(Math.floor(x + 0.5 + t * KEY.x), Math.floor(gy + 0.5 + t * KEY.y)) >= z + t * KEY.z) return true;
    return false;
  };

  // ------------------------------------------------ who owns each screen pixel: the nearest surface, front to back
  const groundY = new Int32Array(N).fill(-1), zOf = new Int16Array(N), topOf = new Uint8Array(N);
  for (let x = 0; x < CW; x++) for (let gy = CH - 1; gy >= 0; gy--) {
    const h = heights[gy * CW + x];
    for (let z = 0; z <= h; z++) {
      const sy = gy - z;
      if (sy < 0) break;
      const j = sy * CW + x;
      if (groundY[j] >= 0) continue;
      groundY[j] = gy; zOf[j] = z; topOf[j] = z === h ? 1 : 0;
    }
  }

  const { side, south, dais, runner, piers } = PLAN;
  // ------------------------------------------------ the floor
  /**
   * Marble in slabs two tiles square, laid from the nave's axis out and from the bays' lines, a tone each in turn and
   * a few a step darker with wear; a small slate lozenge where four meet; a travertine kerb along the walls.
   */
  const floor = (x: number, gy: number): number => {
    const f = mx.fold(x);
    if (gy >= runner.y0 && x >= runner.x0 && x < runner.x1) return runnerColour(x, gy);
    const kerb = Math.min(f - side[1], gy - PLAN.north.y1, south.y0 - 1 - gy);
    if (kerb < 8) return kerb === 7 ? STONE[1] : kerb === 0 ? STONE[5] : STONE[3];
    const col = Math.floor((runner.x0 - 1 - f) / 50), u = runner.x0 - 1 - f - col * 50;
    const row = Math.floor((gy - piers.y0) / 50), v = gy - piers.y0 - row * 50;
    // Lozenges at the corners: a diamond five pixels across on each crossing.
    const du = Math.min(u, 49 - u), dv = Math.min(v, 49 - v);
    if (du + dv <= 2 && du <= 2 && dv <= 2) return du + dv === 2 ? SLATE[3] : SLATE[1];
    if (u === 49 || v === 49) return MARBLE[4];
    const worn = !flat && hash(col * 2 + (x + 0.5 > AX ? 1 : 0), row, 83) < 0.12 ? 1 : 0;
    const tone = ((col + row) & 1 ? 2 : 1) + worn;
    // Each slab's near and west edges catch the light; its inset line three pixels in.
    if (v === 0 || u === 0) return MARBLE[tone - 1];
    if (u === 3 || u === 46 || v === 3 || v === 46) return (u >= 3 && u <= 46 && v >= 3 && v <= 46) ? MARBLE[tone + 1] : MARBLE[tone];
    return MARBLE[tone];
  };
  /** The runner from the door to the dais: a red field, a gold border with lozenges, a dark guard. */
  const runnerColour = (x: number, gy: number): number => {
    const inset = mx.fold(x) - runner.x0;
    if (inset === 0) return TERRA[5];
    if (inset === 1) return GOLD[4];
    if (inset === 2 || inset === 6) return GOLD[3];
    if (inset >= 3 && inset <= 5) return Math.abs(((gy - runner.y0) % 12) - 6) + Math.abs(inset - 4) < 2.5 ? GOLD[2] : TERRA[4];
    if (inset === 7) return TERRA[4];
    // The field: a chevron of a step darker every two tiles up the nave, pointing to the dais.
    const k = (gy - runner.y0 + (runner.x1 - runner.x0) / 2 - Math.abs(x + 0.5 - AX) * 0.5) % 50;
    return k < 3 ? TERRA[3] : TERRA[2];
  };

  // ------------------------------------------------ the walls
  /** Ashlar: courses `ch` high, blocks `bw` long, staggered, a tone a block. */
  const ashlar = (u: number, z: number, ch: number, bw: number, seed: number) => {
    const course = Math.floor(z / ch), uu = u + (course % 2 ? bw >> 1 : 0);
    if (z % ch === ch - 1 || uu % bw === 0) return STONE[4];
    return hash(Math.floor(uu / bw), course, seed) < 0.3 ? STONE[3] : STONE[2];
  };
  /** A square-wave fret, 6 rows high, folded about the axis so it mirrors. */
  const fret = (rz: number, f: number) => {
    const px = (f + 2) % 8;
    return px === 0 || px === 4 || (rz === 1 && px > 0 && px < 4) || (rz === 4 && px > 4);
  };
  /**
   * The north wall's face: a skirting, ashlar, a string course, a cornice and a frieze with the coliseum's blue
   * fret; pilasters either side of an arched niche, dark and deep, framed in voussoirs, where our banner hangs.
   */
  const northFace = (x: number, z: number): number => {
    const f = mx.fold(x), d = Math.abs(x + 0.5 - AX), n = NICHE;
    // The niche: inside, dark, deeper toward its head; its frame, voussoirs round the arch and jambs down its sides.
    const inArch = (w: number) => d < w && z >= n.sill && (z < n.spring || ((z - n.spring) / (n.rise * (w / n.half))) ** 2 + (d / w) ** 2 < 1);
    if (inArch(n.half)) {
      // Its sill, lit along the top; the reveal down its east side catching the key light; the rest in shadow.
      if (z < n.sill + 2) return z === n.sill ? STONE[4] : STONE[1];
      if (x + 0.5 > AX && d > n.half - 2.5 && z < n.spring) return STONE[4];
      return -1;
    }
    if (inArch(n.half + 4)) {
      if (z < n.spring) return d > n.half + 2.5 ? STONE[3] : STONE[1];
      const a = Math.atan2(d, z - n.spring), k = Math.round((a / Math.PI) * 15);
      if (Math.abs(a) < 0.1) return STONE[0];
      return k % 2 ? STONE[1] : STONE[2];
    }
    if (z < 3) return z === 2 ? STONE[3] : STONE[5];
    if (z === 3) return STONE[1];
    // Pilasters: one either side of the niche, one either side of the dais's ends.
    for (const p of [n.half + 13, 150]) {
      const o = Math.abs(d - p);
      if (o < 5) {
        if (z >= 128 && z < 134) return z === 128 ? STONE[4] : z === 133 ? STONE[0] : STONE[1];
        if (z < 9) return z === 8 ? STONE[2] : STONE[3];
        const west = x + 0.5 < AX ? d > p : d < p;
        return o > 4 - 0.5 ? (west ? STONE[1] : STONE[4]) : STONE[2];
      }
    }
    if (z >= 135) {
      // Cornice, then the frieze.
      if (z < 139) return [STONE[4], STONE[2], STONE[1], STONE[0]][z - 135];
      const rz = z - 141;
      if (z === 139 || z === 147) return STONE[3];
      if (rz >= 0 && rz <= 5) return rz === 0 || rz === 5 ? STONE[3] : fret(rz, f) ? BLUE[2] : STONE[1];
      return z === 148 ? STONE[1] : STONE[2];
    }
    if (z >= 100 && z < 103) return z === 102 ? STONE[1] : z === 101 ? STONE[2] : STONE[4];
    return ashlar(f, z - 4, 9, 28, 91);
  };
  /** A pier's south face: a base, a plain shaft lit down its west edge, a capital under the wall's top. */
  const pierFaceColour = (x: number, z: number): number => {
    const f = mx.fold(x), o = f - side[1], west = x + 0.5 < AX;
    if (z >= 140) return z === WALL_H - 1 ? STONE[0] : z === 140 ? STONE[4] : STONE[1];
    if (z >= 132) return z === 132 ? STONE[3] : STONE[2];
    if (z < 7) return z === 6 ? STONE[2] : STONE[4];
    // The west side catches the key light, the east falls off.
    const edgeW = west ? o === 0 : o === piers.w - 1, edgeE = west ? o === piers.w - 1 : o === 0;
    return edgeW ? STONE[1] : edgeE ? STONE[4] : z % 30 === 29 ? STONE[3] : STONE[2];
  };

  const out = new Raster(CW, CH), cast = new Uint8Array(N), ground = new Uint8Array(N);
  for (let sy = 0; sy < CH; sy++) for (let x = 0; x < CW; x++) {
    const j = sy * CW + x, gy = groundY[j];
    if (gy < 0) { out.set(x, sy, DARK[4]); continue; }
    const part = parts[gy * CW + x] as Part, z = zOf[j], top = !!topOf[j], f = mx.fold(x);
    let c: number;
    switch (part) {
      case Part.Floor: c = floor(x, gy); break;
      case Part.Dais: {
        if (top) {
          // Slabs a tile wide, a lit nosing along each step's front, a bronze strip let in behind the front one.
          const front = gy === dais.step - 1 || gy === dais.y1 - 1;
          c = front ? STONE[1] : gy === dais.y1 - 4 ? BRONZE[2] : (f - dais.x0) % 25 === 24 ? STONE[4] : STONE[2];
          if (f === dais.x0) c = STONE[1];
        } else c = z === 0 ? STONE[5] : z === (gy < dais.step ? DAIS_H[0] : DAIS_H[1]) - 1 ? STONE[2] : STONE[3];
        break;
      }
      case Part.Wall: {
        if (top) {
          // Coping along the walls' tops, its inner edge lit, a joint each tile.
          const inner = gy === PLAN.north.y1 - 1 || f === side[1] - 1, outer = f === side[0] || gy === PLAN.north.y0;
          const along = gy < PLAN.north.y1 ? f : gy;
          c = inner ? STONE[0] : outer ? STONE[3] : along % 25 === 0 ? STONE[3] : STONE[1];
        } else if (gy === PLAN.north.y1 - 1) c = northFace(x, z);
        else c = ashlar(f, z, 9, 28, 92);
        break;
      }
      case Part.Pier: c = top ? (f === side[1] + piers.w - 1 ? STONE[0] : STONE[1]) : pierFaceColour(x, z); break;
      case Part.Low: c = top ? (gy === south.y0 ? STONE[1] : x % 25 === 0 ? STONE[3] : STONE[2]) : z === LOW_H - 1 ? STONE[2] : z === 0 ? STONE[5] : ashlar(f, z, 6, 16, 93); break;
      default: c = DARK[4];
    }
    // The niche's dark: deeper toward its head, dithered, the key light reaching only its foot.
    if (c === -1) {
      const v = 1 + (z - NICHE.sill) / (NICHE.spring + NICHE.rise - NICHE.sill) * 2.2 + bayer(Math.round(Math.abs(x + 0.5 - AX) - 0.5), sy) - 0.5;
      out.set(x, sy, [DARK[0], DARK[1], DARK[2], DARK[3]][Math.max(0, Math.min(3, Math.round(v)))]);
      ground[j] = 0;
      continue;
    }
    // Shadow on the floor is marked and darkened after, so its edges can soften; on stone above it, two steps.
    if (top && z === 0) ground[j] = 1;
    if (!flat && shadowed(x, gy, top ? z + 1 : z)) {
      if (top && z === 0) cast[j] = 1;
      else c = darker(c, 2);
    }
    out.set(x, sy, c);
  }
  // Cast shadows on the floor as the war room's are: translucent dark, half as dark in a penumbra two pixels wide.
  if (!flat) {
    const R = 2;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const i = y * CW + x;
      if (!cast[i]) continue;
      let edge = false;
      for (let dy = -R; dy <= R && !edge; dy++) for (let dx = -R; dx <= R; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= CW || yy >= CH) continue;
        const k = yy * CW + xx;
        if (ground[k] && !cast[k]) { edge = true; break; }
      }
      out.rgb[i] = mixColor(out.rgb[i], 0x0a0b10, edge ? 0.16 : 0.32);
    }
  }

  // ------------------------------------------------ the night's ambient: all the stone, none of the void
  const ambient = document.createElement('canvas');
  ambient.width = CW; ambient.height = CH;
  {
    const ctx = ambient.getContext('2d')!, img = ctx.createImageData(CW, CH);
    for (let j = 0; j < N; j++) {
      if (groundY[j] < 0) continue;
      const v = parts[groundY[j] * CW + (j % CW)] === Part.Floor && topOf[j] ? 235 : 255;
      img.data[j * 4] = img.data[j * 4 + 1] = img.data[j * 4 + 2] = v; img.data[j * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  // ------------------------------------------------ the low south wall, lifted to sort with the sprites
  const occluders: Lifted[] = [];
  {
    const y0 = south.y0 - LOW_H - 2, h = south.y1 - y0, o = new Raster(CW, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < CW; x++) {
      const i = (y0 + y) * CW + x, gy = groundY[i];
      if (gy >= south.y0 && gy < south.y1 && parts[gy * CW + x] === Part.Low) o.set(x, y, out.rgb[i]);
    }
    occluders.push({ canvas: o.canvas(), x0: 0, y0, north: south.y0 });
  }
  // ------------------------------------------------ the side walls and piers, banded, for the shadows' cuts
  const BAND = 5, bands = Math.ceil((south.y1 - PLAN.north.y1) / BAND);
  const bandOf = new Int16Array(N).fill(-1), box = Array.from({ length: bands }, () => ({ x0: CW, y0: CH, x1: -1, y1: -1 }));
  for (let j = 0; j < N; j++) {
    const gy = groundY[j], x = j % CW;
    if (gy < PLAN.north.y1 || gy >= south.y1) continue;
    const p = parts[gy * CW + x];
    if (!(p === Part.Pier || (p === Part.Wall && mx.fold(x) < side[1]))) continue;
    const k = Math.floor((gy - PLAN.north.y1) / BAND), b = box[k], y = Math.floor(j / CW);
    bandOf[j] = k;
    b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
  }
  const standing: Lifted[] = [];
  box.forEach((b, k) => {
    if (b.x1 < 0) return;
    const r = new Raster(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (bandOf[y * CW + x] === k) r.set(x - b.x0, y - b.y0, 0xffffff);
    standing.push({ canvas: r.canvas(), x0: b.x0, y0: b.y0, north: PLAN.north.y1 + k * BAND });
  });
  return { base: out.canvas(), ambient, groundY, z: zOf, top: topOf, occluders, standing };
}

/** Steps darker on whichever ramp the colour is from. */
const RAMPS = [STONE, MARBLE, SLATE, GOLD, TERRA, BLUE, DARK, BRONZE];
function darker(c: number, steps: number): number {
  for (const r of RAMPS) { const i = r.indexOf(c); if (i >= 0) return r[Math.min(r.length - 1, i + steps)]; }
  return c;
}
