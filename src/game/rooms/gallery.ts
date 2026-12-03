import { bayer } from '../fx/pixel';
import { hash } from '../noise';
import { despeckle, edgeOf, ellipseRows, inEllipse, Mirror, Raster, SUN, sunShadows, type SunRay } from '../pixelart';
import { BLUE, BRONZE, DARK, GOLD, GROUND_SHADOW, MARBLE, SLATE, STONE, TERRA } from './amphitheatre';
import { tablet } from './props';

/**
 * The museum painted as pixel art at the ground's 25 art pixels a tile: a heightfield of thin walls, a raised dais
 * and floors, drawn column by column from the front in the game's projection (a height of z draws z higher), as the
 * amphitheatre is. Only south faces show; walls are 3 tiles high and 0.6 thick, so each one's top is a narrow cap
 * over its face. The plan is symmetric about the middle of tile 10: every pattern is painted on the west half and
 * folded, and lit after.
 */
export const P = 25;
/** Canvas, tiles. */
export const W = 21, H = 30;
const AX = (W / 2) * P, mx = new Mirror(AX);
/** Wall height and thickness, art pixels; the cut-away south wall's height. */
const WALL_H = 75, LOW_H = 12;
/** The dais's step, art pixels. */
const DAIS_H = 4;

/**
 * The plan in art pixels, ground coordinates: walls (`Wall`, `Low`) and floors. The hall is x 1-20 by y 4-20.4 tiles,
 * behind a wall at 20.4-21 whose doorway (x 8-13) leads south into the foyer (x 6-15), which opens through the low
 * south wall's door (x 9-12) at y 29.
 */
const Band = { Void: 0, Hall: 1, Dais: 2, Sill: 3, Foyer: 4, Mat: 5, Wall: 6, Low: 7 } as const;
type Band = (typeof Band)[keyof typeof Band];
const inX = (x: number, a: number, b: number) => x >= a && x < b;
function bandAt(x: number, gy: number): Band {
  if (x < 0 || gy < 0 || x >= W * P || gy >= H * P) return Band.Void;
  if (inX(gy, 85, 100) && inX(x, 10, 515)) return Band.Wall;
  if (inX(gy, 85, 525) && (inX(x, 10, 25) || inX(x, 500, 515))) return Band.Wall;
  if (inX(gy, 510, 525) && (inX(x, 10, 200) || inX(x, 325, 515))) return Band.Wall;
  if (inX(gy, 525, 725) && (inX(x, 135, 150) || inX(x, 375, 390))) return Band.Wall;
  if (inX(gy, 710, 725) && (inX(x, 150, 225) || inX(x, 300, 375))) return Band.Low;
  if (inX(gy, 100, 510) && inX(x, 25, 500)) return inX(x, 100, 425) && gy < DAIS_FRONT ? Band.Dais : Band.Hall;
  if (inX(gy, 510, 525) && inX(x, 200, 325)) return Band.Sill;
  if (inX(gy, 525, 725) && inX(x, 150, 375)) return inX(gy, 698, 725) && inX(x, 225, 300) ? Band.Mat : Band.Foyer;
  return Band.Void;
}
const heightOf = (b: Band) => (b === Band.Wall ? WALL_H : b === Band.Low ? LOW_H : b === Band.Dais ? DAIS_H : b === Band.Void ? -1 : 0);
const isWall = (b: Band) => b === Band.Wall || b === Band.Low;

/** The dais's front edge, and where the runner starts and ends (ground rows), and its columns (folded). */
const DAIS_FRONT = 175;
const RUG = { x0: 237, y0: 180, y1: 696 };
/** Pilasters along the north wall (their middle columns, folded), and the bays between them. */
const PILASTERS = [44, 132, 218];
/** Bays' middles (folded): banners in the outer ones, paintings in the next, the niche on the axis. */
export const BAYS = { banner: 88, painting: 175 };
/** The niche behind the altar: half-width, springing and rise, art pixels. */
const NICHE = { half: 26, spring: 44, rise: 14 };
/** The doorway's lintel, from this height up. */
export const DOOR_TOP = 58;
/** The pink of the gem in the niche, lightest first. */
const GEM = [0xffe6fa, 0xffb3ee, 0xf07bd9, 0xc94fb6, 0x8d3289, 0x4f1d55];

/** Ground rows of each wall's face: the north wall's, and the doorway wall's. */
export const NORTH_FACE = 99, SILL_FACE = 524;

export interface Gallery {
  /** Everything but the lintel. */
  base: HTMLCanvasElement;
  /** The wall over the doorway, drawn over whoever walks under it. */
  lintel: HTMLCanvasElement;
}

/** `flat`: no light, for the audit's symmetry checks. */
export function paintGallery(flat = false): Gallery {
  const w = W * P, h = H * P, N = w * h;
  const hmap = new Int16Array(N), band = new Uint8Array(N);
  for (let gy = 0; gy < h; gy++) for (let x = 0; x < w; x++) {
    const b = bandAt(x, gy);
    band[gy * w + x] = b;
    hmap[gy * w + x] = heightOf(b);
  }
  // Front to back, each ground pixel takes the screen pixels from its top down to its foot that nothing nearer took.
  const own = new Int32Array(N).fill(-1), top = new Uint8Array(N);
  for (let x = 0; x < w; x++) for (let gy = h - 1; gy >= 0; gy--) {
    const i = gy * w + x, hh = hmap[i];
    if (hh < 0) continue;
    for (let sy = Math.max(0, gy - hh); sy <= gy; sy++) {
      const j = sy * w + x;
      if (own[j] >= 0) continue;
      own[j] = i;
      top[j] = sy === gy - hh ? 1 : 0;
    }
  }

  const img = new ImageData(w, h), lintel = new ImageData(w, h);
  const put = (im: ImageData, j: number, c: number) => {
    im.data[j * 4] = (c >> 16) & 255; im.data[j * 4 + 1] = (c >> 8) & 255; im.data[j * 4 + 2] = c & 255; im.data[j * 4 + 3] = 255;
  };
  const step = (ramp: number[], idx: number) => ramp[Math.max(0, Math.min(ramp.length - 1, idx))];

  /** Floor patterns, at a ground pixel folded onto the west half. */
  const floor = (b: Band, xf: number, gy: number): [number[], number] => {
    if (inRug(xf, gy) && b !== Band.Mat) return rug(xf, gy);
    if (b === Band.Dais) return dais(xf, gy);
    if (b === Band.Sill) return gy === 524 || gy === 510 ? [MARBLE, 3] : [MARBLE, 1];
    if (b === Band.Mat) {
      // A coir mat: a border, then a weave of two-pixel checks.
      if (xf < 227 || gy < 700 || gy > 722) return [BRONZE, 4];
      return [BRONZE, (gy >> 1) & 1 ? 3 : 2];
    }
    if (b === Band.Foyer) {
      // Octagons a tile across with slate diamonds where four meet; joints on the folded grid.
      const u = (xf - 150) % P, v = (gy - 525) % P, du = Math.min(u, P - u), dv = Math.min(v, P - v), d = du + dv;
      if (d < 6) return [SLATE, d === 5 ? 3 : 2];
      if (d === 6 || u === 0 || v === 0) return [MARBLE, 3];
      return [MARBLE, 1];
    }
    // The hall: a slate border round the walls, then slabs a tile square with slate dots where their corners meet.
    if (xf < 37 || gy < 112) return xf === 36 && gy >= 112 ? [MARBLE, 4] : gy === 111 && xf >= 36 ? [MARBLE, 4] : [SLATE, 3];
    const cu = Math.round(xf / P) * P, du = Math.abs(xf - cu), cv = Math.round(gy / P) * P, dv = Math.abs(gy - cv);
    if (du + dv <= 1) return [SLATE, 2];
    if (du === 0 || dv === 0) return [MARBLE, 2];
    return [MARBLE, 1];
  };
  const inRug = (xf: number, gy: number) => xf >= RUG.x0 && gy >= RUG.y0 && gy <= RUG.y1;
  /** The runner: a gold border, a red field, a chain of lozenges down its middle, fringed at both ends. */
  const rug = (xf: number, gy: number): [number[], number] => {
    if (gy < RUG.y0 + 3 || gy > RUG.y1 - 3) return (xf - RUG.x0) % 2 ? [MARBLE, 0] : [MARBLE, 2];
    const e = xf - RUG.x0;
    if (e === 0) return [TERRA, 5];
    if (e <= 2) return [GOLD, e === 1 ? 4 : 3];
    if (e === 5) return [GOLD, 4];
    const dx = AX - 0.5 - xf, cy = Math.round((gy - 12) / P) * P + 12, dy = Math.abs(gy - cy);
    const loz = dx / 11 + dy / 9;
    if (loz < 1) return loz >= 0.84 ? [GOLD, 4] : loz < 0.3 ? [GOLD, 3] : [TERRA, 4];
    return [TERRA, 3];
  };
  /** The dais: wide pale slabs and, under the altar, a medallion of slate and gold. */
  const MED = { w: 41, h: 29, cx: 262, cy: 137 }, medRows = ellipseRows(MED.w, MED.h), medIn = ellipseRows(33, 21), medCore = ellipseRows(11, 7);
  const inMed = (rows: number[], mw: number, mh: number) => (xf: number, gy: number) => inEllipse(rows, mw, mh, xf - (MED.cx - (mw - 1) / 2), gy - (MED.cy - (mh - 1) / 2));
  const med = inMed(medRows, MED.w, MED.h), medI = inMed(medIn, 33, 21), medC = inMed(medCore, 11, 7);
  const dais = (xf: number, gy: number): [number[], number] => {
    if (gy === DAIS_FRONT - 1 || xf === 100) return [MARBLE, 0];
    // The fold leaves the medallion's east half to its mirror image.
    if (med(xf, gy)) {
      if (edgeOf(med, xf, gy)) return [SLATE, 3];
      if (!medI(xf, gy)) return [SLATE, 2];
      if (edgeOf(medI, xf, gy)) return [GOLD, 2];
      if (medC(xf, gy)) return [GOLD, edgeOf(medC, xf, gy) ? 4 : 2];
      return [SLATE, 1];
    }
    if (xf === 101 || (xf - 100) % 50 === 0 || (gy - 100) % 25 === 0) return [MARBLE, 2];
    return [MARBLE, 1];
  };

  /** A wall's top, seen from above: its edges catch the light or fall off by the way they face. */
  const cap = (x: number, gy: number): number => {
    const open = (dx: number, dy: number) => !isWall(bandAt(x + dx, gy + dy) as Band);
    if (open(0, 1) || open(-1, 0)) return STONE[0];
    if (open(1, 0) || open(0, -1)) return STONE[3];
    return STONE[1];
  };

  /** Courses of dressed stone on a face the sun reaches outside, under the same cornice as the walls inside. */
  const ashlar = (xf: number, z: number, hh: number): number => {
    const t = hh - 1 - z;
    if (hh > 20 && t < 4) return STONE[[0, 1, 4, 2][t]];
    if (z === 0) return STONE[4];
    if (z < 3) return STONE[3];
    if (z === 3) return STONE[1];
    const c = Math.floor((z - 4) / 9), r = (z - 4) % 9, joint = r === 8 || (xf + (c % 2 ? 12 : 0)) % 24 === 0;
    return STONE[joint ? 5 : 3];
  };

  /**
   * A face inside, bottom up: a skirting, a panelled dado and its rail, a blue field between travertine pilasters,
   * a dentilled frieze and a cornice. `x` is unfolded, for the light; `pc`, pilasters' middles on this face.
   */
  const inside = (x: number, xf: number, z: number, pcs: number[], niche: boolean): number => {
    const flip = mx.flipped(x);
    if (z <= 2) return STONE[z === 0 ? 5 : 4];
    if (z <= 15) {
      // Panels recessed a pixel: shadowed along the top and the west, lit along the bottom and the east.
      const p = (xf - 25) % 25, west = p === 3, east = p === 21;
      if ((z === 13 && p >= 3 && p <= 21) || (p === 3 && z >= 5 && z <= 13)) return flip && west ? STONE[1] : STONE[3];
      if ((z === 5 && p >= 3 && p <= 21) || (east && z >= 5 && z <= 13)) return flip && east ? STONE[3] : STONE[1];
      return STONE[2];
    }
    if (z <= 18) return STONE[[4, 1, 0][z - 16]];
    if (z >= 67) {
      const t = z - 67;
      if (t === 1 || t === 2) return xf % 3 === 0 ? STONE[3] : STONE[1];
      return STONE[[4, 0, 0, 2, 4, 2, 1, 0][t]];
    }
    for (const pc of pcs) {
      const o = xf - pc, lit = flip ? -o : o;
      if (Math.abs(o) <= 5 && (z <= 20 || z >= 63)) return STONE[z === 20 || z === 64 ? 1 : z >= 65 ? 0 : 2];
      if (Math.abs(o) <= 4) return STONE[lit <= -4 ? 0 : lit <= -1 ? 1 : lit <= 2 ? 2 : 3];
    }
    if (niche) {
      const d = AX - 0.5 - xf, inArch = (half: number) => d <= half && (z < NICHE.spring || ((z - NICHE.spring) / (NICHE.rise * (half / NICHE.half))) ** 2 + (d / half) ** 2 < 1);
      if (inArch(NICHE.half)) {
        const g = gem(d, z);
        if (g >= 0) return g;
        // Deeper toward its head, dithered; folded columns keep the dither symmetric.
        if (z === 19) return STONE[1];
        return DARK[Math.max(0, Math.min(DARK.length - 1, Math.round(0.4 + ((z - 19) / (NICHE.spring + NICHE.rise - 19)) * 1.8 + bayer(xf, z) - 0.5)))];
      }
      if (inArch(NICHE.half + 2)) return STONE[z > NICHE.spring && d < 1.5 ? 0 : flip ? 2 : 1];
    }
    // The field: a row of shade under the frieze.
    return BLUE[z >= 65 ? 4 : 3];
  };

  /** The gem in the niche, a brilliant seen face on: crown, girdle and pavilion, lit from the west. `d` from the axis. */
  const GEM_Z = 44;
  const gem = (d: number, z: number): number => {
    // Columns from the axis each row reaches: the crown widening to the girdle, the pavilion narrowing to a point.
    const row = GEM_Z - z, k = row < 4 ? 3 + row : row === 4 ? 6 : 10 - row;
    if (row < 0 || row > 10 || d > k) return -1;
    if (d === k || row === 0) return GEM[row <= 4 ? 3 : 5];
    if (row < 4) return d < 2 ? GEM[0] : GEM[1];
    if (row === 4) return GEM[2];
    return d < 1 ? GEM[2] : GEM[4];
  };

  for (let j = 0; j < N; j++) {
    const i = own[j];
    if (i < 0) continue;
    const x = j % w, sy = (j / w) | 0, gy = (i / w) | 0, b = band[i] as Band, z = gy - sy, xf = mx.fold(x);
    let c: number;
    if (top[j]) {
      if (isWall(b)) c = cap(x, gy);
      else {
        const [ramp, idx] = floor(b, xf, gy);
        c = step(ramp, idx + (flat ? 0 : shade(x, xf, gy, b)));
      }
    } else if (b === Band.Dais) c = MARBLE[[4, 3, 2, 0][z]];
    else if (b === Band.Low) c = z >= LOW_H - 2 ? STONE[z === LOW_H - 1 ? 0 : 1] : ashlar(xf, z, LOW_H);
    else {
      const out = bandAt(x, gy + 1) === Band.Void;
      if (out) {
        // Outside the light, the wall's two lowest courses sink a step each into the dark round the building.
        const fall = z < 13 ? 2 : z < 22 ? 1 : 0;
        c = STONE[Math.min(STONE.length - 1, STONE.indexOf(ashlar(xf, z, WALL_H)) + fall)];
      }
      else if (gy === NORTH_FACE) c = inside(x, xf, z, PILASTERS, true);
      else c = inside(x, xf, z, [], false);
    }
    put(img, j, c);
  }

  /** Contact shade where the floor meets a wall or the dais's step, a step darker, dithered out over 4 pixels. */
  function shade(x: number, xf: number, gy: number, b: Band) {
    if (b === Band.Mat) return 0;
    for (let k = 1; k <= 4; k++) {
      const near = [bandAt(x - k, gy), bandAt(x + k, gy), bandAt(x, gy - k)].some(n => isWall(n as Band) || (b !== Band.Dais && n === Band.Dais));
      if (near) return k <= 2 || bayer(xf, gy) > 0.5 ? 1 : 0;
    }
    return 0;
  }

  // The doorway's lintel: the wall's face from the doorway's head up, and its cap, over the opening.
  for (let x = 200; x < 325; x++) {
    const xf = mx.fold(x);
    for (let z = DOOR_TOP; z < WALL_H; z++) {
      const sy = SILL_FACE - z;
      // The architrave's soffit edge, then two fasciae, under the frieze and cornice the walls share.
      const c = z < 67 ? (z === DOOR_TOP ? STONE[4] : z === 62 ? STONE[3] : z < 62 ? STONE[2] : STONE[1]) : inside(x, xf, z, [], false);
      put(lintel, sy * w + x, c);
    }
    for (let gy = 510; gy < 525; gy++) put(lintel, (gy - WALL_H) * w + x, gy === 524 ? STONE[0] : STONE[1]);
  }

  const toCanvas = (im: ImageData) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d')!.putImageData(im, 0, 0);
    return c;
  };
  const base = toCanvas(img), over = toCanvas(lintel);
  // The doorway's tablet, centred on the axis over the opening.
  const tab = tablet('MUSEUM');
  over.getContext('2d')!.drawImage(tab.canvas(), Math.round(AX - 0.5) - (tab.w - 1) / 2, SILL_FACE - 73);
  const tab2 = tablet('PANTHEON');
  base.getContext('2d')!.drawImage(tab2.canvas(), Math.round(AX - 0.5) - (tab2.w - 1) / 2, NORTH_FACE - 72);
  return { base, lintel: over };
}

// ---------------------------------------------------------------- props

/**
 * A plinth `w` wide (odd), anchored at its front foot's middle: a top `top` rows deep seen from above, a moulded cap,
 * a die `die` high with a bronze plate, and a base. Its top's middle, where an exhibit stands, is row `stand`.
 */
export function plinth(w: number, top: number, die: number, plate = true): { raster: Raster; stand: number } {
  const hh = top + 2 + die + 3, r = new Raster(w, hh);
  for (let y = 0; y < top; y++) for (let x = 0; x < w; x++)
    r.set(x, y, y === top - 1 ? MARBLE[0] : y === 0 ? MARBLE[3] : x === 0 ? MARBLE[0] : x === w - 1 ? MARBLE[2] : MARBLE[1]);
  for (let x = 0; x < w; x++) { r.set(x, top, MARBLE[2]); r.set(x, top + 1, MARBLE[4]); }
  const d0 = top + 2;
  for (let y = d0; y < d0 + die; y++) for (let x = 2; x < w - 2; x++)
    r.set(x, y, y === d0 ? MARBLE[4] : x === 2 ? MARBLE[1] : x === w - 3 ? MARBLE[4] : x === w - 4 ? MARBLE[3] : MARBLE[2]);
  if (plate && die >= 8) {
    // A bronze plate, bevelled, a line of gilt lettering too small to read.
    const pw = Math.min(11, w - 10) | 1, px0 = (w - pw) / 2, py0 = d0 + Math.round((die - 5) / 2);
    for (let y = 0; y < 5; y++) for (let x = 0; x < pw; x++)
      r.set(px0 + x, py0 + y, y === 0 || x === 0 ? BRONZE[2] : y === 4 || x === pw - 1 ? BRONZE[4] : y === 2 && x >= 2 && x <= pw - 3 ? GOLD[3] : BRONZE[3]);
  }
  const b0 = d0 + die;
  for (let x = 1; x < w - 1; x++) r.set(x, b0, MARBLE[1]);
  for (let x = 0; x < w; x++) { r.set(x, b0 + 1, MARBLE[3]); r.set(x, b0 + 2, MARBLE[5]); }
  return { raster: r, stand: Math.floor(top / 2) };
}

/** A glass cloche 21 by 24 on a bronze ring, anchored at its foot's middle (10, 23): drawn over what it covers. */
export function cloche(): Raster {
  const w = 21, hh = 24, rows = ellipseRows(w, 12), r = new Raster(w, hh);
  const inside = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < 22 && (y >= 6 || inEllipse(rows, w, 12, x, y));
  for (let y = 0; y < 22; y++) for (let x = 0; x < w; x++) {
    if (!inside(x, y)) continue;
    if (edgeOf(inside, x, y)) r.set(x, y, x < w / 2 ? 0xf4faff : 0xaac3da, x < w / 2 ? 210 : 150);
    else r.set(x, y, 0xd8ecff, 34);
  }
  // A reflection down its west side and round its shoulder.
  for (let y = 5; y < 16; y++) r.set(3, y, 0xffffff, 120);
  for (const [x, y] of [[4, 3], [5, 2], [6, 2]]) r.set(x, y, 0xffffff, 120);
  for (let x = 0; x < w; x++) { r.set(x, 22, x < 3 ? BRONZE[1] : BRONZE[2]); r.set(x, 23, BRONZE[4]); }
  return r;
}

/** A velvet cushion 13 by 4 for a small exhibit, anchored at its foot's middle (6, 3). */
export function cushion(): Raster {
  const r = new Raster(13, 4);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 13; x++) {
    if ((y === 0 || y === 3) && (x === 0 || x === 12)) continue;
    r.set(x, y, y === 0 ? TERRA[1] : y === 3 ? TERRA[4] : x < 2 ? TERRA[1] : TERRA[2]);
  }
  return r;
}

/**
 * An hourglass 11 by 19 in bronze, gilt sand run half through it, anchored at its foot's middle (5, 18): `n` frames
 * of the grains falling through the neck.
 */
export function hourglassFrames(n = 3): Raster[] {
  // Half-widths of the glass, top bulb to the neck; the bottom bulb mirrors it.
  const half = [3, 3, 3, 2, 2, 1, 1, 0];
  return Array.from({ length: n }, (_, f) => {
    const r = new Raster(11, 19);
    for (const y of [0, 17]) for (let x = 0; x < 11; x++) r.set(x, y, x === 0 ? BRONZE[1] : BRONZE[2]);
    for (const y of [1, 18]) for (let x = 0; x < 11; x++) r.set(x, y, BRONZE[4]);
    for (let y = 2; y <= 16; y++) { r.set(1, y, BRONZE[2]); r.set(9, y, BRONZE[4]); }
    for (let y = 2; y <= 16; y++) {
      const k = y <= 9 ? y - 2 : 16 - y, hw = half[Math.min(7, k)];
      for (let dx = -hw; dx <= hw; dx++) {
        const x = 5 + dx, edge = Math.abs(dx) === hw;
        // Sand: the top bulb's lower half, the bottom bulb's mound.
        const sand = (y >= 6 && y <= 8) || (y >= 14) || (y === 13 && Math.abs(dx) <= 1);
        if (sand) r.set(x, y, dx < 0 ? GOLD[1] : GOLD[2]);
        else r.set(x, y, edge ? (dx < 0 ? 0xf0f8ff : 0xb4cce0) : 0xd8ecff, edge ? 190 : 50);
      }
    }
    // Grains falling through the neck to the mound.
    for (let y = 9; y <= 12; y++) if ((y + f) % n !== 0) r.set(5, y, GOLD[1]);
    return r;
  });
}

/** A manual's leaves, lit to their edges, and its ink. */
const LEAVES = [0xf6edd2, 0xe8dcba, 0xd2c39c], INK = 0x7d6c52;

/**
 * The rules manual, 18 by 16: spiral-bound in our blue, propped open on a bronze stand, its leaves ruled as YAML (keys
 * in blue, indented values in ink), two dividers' tabs out of its east edge. Anchored at its stand's foot (8, 15).
 */
export function manual(): Raster {
  const r = new Raster(18, 16);
  // The cover, a pixel round the leaves: lit to the west, shadowed east and under.
  for (let y = 0; y <= 9; y++) for (let x = 0; x <= 16; x++)
    r.set(x, y, y === 9 ? BLUE[5] : x === 0 ? BLUE[2] : x === 16 ? BLUE[4] : y === 0 ? BLUE[2] : BLUE[3]);
  // The leaves, the west page lit and the east one turned a little from the light, their edges along the foot.
  for (let y = 1; y <= 8; y++) for (let x = 1; x <= 15; x++) if (x !== 8) r.set(x, y, y === 8 ? LEAVES[2] : x < 8 ? LEAVES[0] : LEAVES[1]);
  // The spiral: three wire loops two rows deep, the gutter dark between them.
  for (let y = 1; y <= 8; y++) {
    if (y % 3) { r.set(7, y, MARBLE[3]); r.set(8, y, MARBLE[0]); r.set(9, y, MARBLE[4]); } else r.set(8, y, DARK[1]);
  }
  // Lines of YAML: [row, key from, key to, value to] on each page.
  for (const [y, k0, k1, v1] of [[2, 2, 4, 6], [4, 3, 4, 6], [6, 3, 5, 5], [2, 10, 12, 14], [4, 11, 12, 14], [6, 10, 11, 13]]) {
    for (let x = k0; x <= v1; x++) r.set(x, y, x <= k1 ? BLUE[3] : INK);
  }
  // Dividers' tabs out of the east edge.
  for (const [y0, c] of [[1, TERRA], [4, GOLD]] as const) for (let y = y0; y <= y0 + 1; y++) r.set(17, y, c[2]);
  // The stand: a ledge under the book, a stem, a foot.
  for (let x = 0; x <= 16; x++) r.set(x, 10, BRONZE[1]);
  for (let x = 1; x <= 15; x++) r.set(x, 11, BRONZE[3]);
  for (let y = 12; y <= 13; y++) { r.set(7, y, BRONZE[2]); r.set(8, y, BRONZE[3]); r.set(9, y, BRONZE[4]); }
  for (let x = 4; x <= 12; x++) { r.set(x, 14, BRONZE[2]); r.set(x, 15, BRONZE[5]); }
  return r;
}

/**
 * A sword and an axe crossed over a round shield, a trophy of arms on a post and base, 25 by 27. The shield is our blue
 * in a gilt rim, lit from the north-west. The sword runs up to the north-east, in front: a gilt pommel, a leather grip,
 * a gilt guard, a blade lit along its west edge. The axe runs up to the north-west behind it, its haft lit on its
 * east side, its bearded blade facing out to the south-west with a honed edge, a spike behind. Both are outlined dark,
 * as the characters are, and the sword darkens the axe where it crosses it. Anchored at its base's middle (12, 26).
 */
export function weaponTrophy(): Raster {
  const w = 25, h = 27, r = new Raster(w, h);
  // The stand: a post down from behind the shield to a moulded base.
  for (let y = 19; y <= 23; y++) { r.set(11, y, BRONZE[1]); r.set(12, y, BRONZE[2]); r.set(13, y, BRONZE[4]); }
  for (let x = 7; x <= 17; x++) { r.set(x, 24, BRONZE[1]); r.set(x, 25, BRONZE[3]); }
  for (let x = 6; x <= 18; x++) r.set(x, 26, BRONZE[5]);
  // The shield.
  const cx = 12.5, cy = 13.5, rad = 7.3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy);
    if (d > rad) continue;
    const lit = (dx + dy) / rad;
    if (d > rad - 1.3) r.set(x, y, lit < -0.35 ? GOLD[1] : lit < 0.45 ? GOLD[2] : GOLD[3]);
    else r.set(x, y, lit < -0.45 ? BLUE[1] : lit < 0.35 ? BLUE[2] : BLUE[3]);
  }
  // The axe, along x - y = -1 (C) from its head at the top-left (D = x + y small) to its butt.
  const axe = new Set<number>(), sword = new Set<number>();
  const put = (set: Set<number>, x: number, y: number, c: number) => { if (x >= 0 && y >= 0 && x < w && y < h) { r.set(x, y, c); set.add(y * w + x); } };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const C = x - y, D = x + y;
    // The haft, its butt capped.
    if ((C === -1 || C === 0) && D >= 9 && D <= 41) put(axe, x, y, D >= 39 ? SLATE[3] : C === 0 ? BRONZE[1] : BRONZE[3]);
    // The head's socket round the haft's top.
    if (C >= -1 && C <= 0 && D >= 7 && D <= 9) put(axe, x, y, SLATE[2]);
    // The blade, flaring from its neck at the haft to its edge.
    if (C <= -2 && C >= -8) {
      const k = (-2 - C) * 0.7, lo = 11 - k, hi = 15 + k;
      if (D >= lo && D <= hi) put(axe, x, y, C <= -7 ? MARBLE[0] : D <= lo + 1 ? SLATE[1] : D >= hi - 1 ? SLATE[3] : SLATE[2]);
    }
    // The spike behind.
    if ((C >= 1 && C <= 2 && D >= 12 && D <= 14) || (C === 3 && D === 13)) put(axe, x, y, C === 1 ? SLATE[2] : SLATE[3]);
  }
  // The sword, along x + y = 25 (S) from its pommel at the bottom-left (A = x - y small) to its point.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const S = x + y, A = x - y;
    if (A >= -7 && A <= 15 && S >= 24 && S <= 26) put(sword, x, y, S === 24 ? MARBLE[0] : S === 25 ? SLATE[0] : SLATE[3]);
    if (A === 16 && (S === 24 || S === 26)) put(sword, x, y, S === 24 ? MARBLE[0] : SLATE[2]);
    if (A === 17 && S === 25) put(sword, x, y, MARBLE[1]);
    if ((A === -8 || A === -9) && S >= 21 && S <= 29) put(sword, x, y, A === -8 ? GOLD[1] : GOLD[3]);
    if (A >= -15 && A <= -10 && S >= 24 && S <= 26) put(sword, x, y, (A + (S === 26 ? 1 : 0)) % 2 ? TERRA[4] : TERRA[3]);
    if (A >= -18 && A <= -16 && S >= 23 && S <= 27) put(sword, x, y, S <= 24 ? GOLD[1] : GOLD[2]);
  }
  // Outlines: round both weapons where nothing of theirs is, and on the axe where the sword lies over it.
  const near = (set: Set<number>, x: number, y: number) =>
    [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([u, v]) => x + u >= 0 && x + u < w && y + v >= 0 && y + v < h && set.has((y + v) * w + x + u));
  const dark: [number, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (sword.has(i)) continue;
    if (axe.has(i) ? near(sword, x, y) : near(sword, x, y) || near(axe, x, y)) dark.push([x, y]);
  }
  for (const [x, y] of dark) r.set(x, y, DARK[1]);
  return r;
}

/** The curator's desk, 45 by 23, a marble top over panelled wood with a ledger open on it; anchored at (22, 22). */
export function desk(): Raster {
  const w = 45, top = 9, front = 14, r = new Raster(w, top + front);
  for (let y = 0; y < top; y++) for (let x = 0; x < w; x++)
    r.set(x, y, y === top - 1 ? MARBLE[0] : y === 0 ? MARBLE[3] : x === 0 ? MARBLE[0] : x === w - 1 ? MARBLE[2] : MARBLE[1]);
  for (let y = top; y < top + front; y++) for (let x = 1; x < w - 1; x++) {
    const z = y - top;
    let c = z === 0 ? BRONZE[4] : z === front - 1 ? BRONZE[5] : x === 1 ? BRONZE[2] : x === w - 2 ? BRONZE[4] : BRONZE[3];
    // Two recessed panels: shadowed along the top and west, lit along the bottom and east.
    const p = x < w / 2 ? x - 4 : x - 24, inPanel = p >= 0 && p <= 16 && z >= 3 && z <= front - 4;
    if (inPanel) c = p === 0 || z === 3 ? BRONZE[4] : p === 16 || z === front - 4 ? BRONZE[2] : BRONZE[3];
    r.set(x, y, c);
  }
  // The ledger: two pages either side of its spine, ruled.
  for (let y = 2; y <= 6; y++) for (let x = 16; x <= 28; x++) {
    const spine = x === 22, edge = y === 6 || x === 16 || x === 28;
    r.set(x, y, spine ? MARBLE[4] : edge ? MARBLE[3] : y % 2 === 0 && x !== 17 && x !== 27 && x !== 21 && x !== 23 ? MARBLE[2] : MARBLE[0]);
  }
  return r;
}

/** A gallery bench, 41 by 14: a red cushion on a wooden frame, anchored at (20, 13). */
export function bench(): Raster {
  const w = 41, r = new Raster(w, 14);
  for (let y = 0; y < 7; y++) for (let x = 0; x < w; x++) {
    // Buttoned: a dimple every eight pixels along its middle row.
    const button = y === 3 && x >= 4 && x <= w - 5 && (x - 4) % 8 === 0;
    r.set(x, y, y === 0 ? TERRA[3] : y === 6 ? TERRA[1] : x === 0 ? TERRA[1] : x === w - 1 ? TERRA[3] : button ? TERRA[4] : TERRA[2]);
  }
  for (let y = 7; y < 11; y++) for (let x = 0; x < w; x++) r.set(x, y, y === 7 ? BRONZE[2] : y === 10 ? BRONZE[5] : x === 0 ? BRONZE[2] : BRONZE[3]);
  for (let y = 11; y < 14; y++) for (const x of [2, 3, w - 4, w - 3]) r.set(x, y, x === 2 || x === w - 4 ? BRONZE[3] : BRONZE[5]);
  return r;
}

/** Leaves, lightest first: a clipped bay in a planter. Natural detail: the audit's symmetry checks skip them. */
export const LEAF = [0xa9c766, 0x7ea444, 0x5a8232, 0x3e6127, 0x27401d];

/** A travertine planter with a clipped bay tree, 19 by 34, anchored at its foot's middle (9, 33). */
export function planter(seed: number): Raster {
  const w = 19, r = new Raster(w, 34);
  // The ball of leaves, 17 by 15, shaded toward the north-west and broken into leafy clusters.
  const bw = 17, bh = 15, rows = ellipseRows(bw, bh), labels = new Int32Array(bw * bh).fill(-1);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    if (!inEllipse(rows, bw, bh, x, y)) continue;
    const nx = (x + 0.5 - bw / 2) / (bw / 2), ny = (y + 0.5 - bh / 2) / (bh / 2), lit = -0.6 * nx - 0.7 * ny;
    const leaf = hash(x >> 1, y >> 1, seed) - 0.5;
    labels[y * bw + x] = Math.max(0, Math.min(4, Math.round(2 - lit * 1.6 + leaf * 1.3)));
  }
  despeckle(labels, bw, bh, 3);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const l = labels[y * bw + x];
    if (l < 0) continue;
    const rim = edgeOf((a, b) => inEllipse(rows, bw, bh, a, b), x, y) && (x > bw / 2 || y > bh / 2);
    r.set(x + 1, y, LEAF[rim ? Math.max(l, 3) : l]);
  }
  for (let y = bh; y < 20; y++) { r.set(9, y, BRONZE[3]); r.set(10, y, BRONZE[4]); }
  // The box: soil inside its rim, then its front.
  for (let y = 18; y < 25; y++) for (let x = 0; x < w; x++) {
    if (r.get(x, y) >= 0 && y < 20) continue;
    r.set(x, y, y === 18 || y === 24 || x === 0 || x === w - 1 ? (y === 24 ? STONE[0] : x === w - 1 ? STONE[3] : STONE[1]) : DARK[1]);
  }
  for (let y = 25; y < 34; y++) for (let x = 0; x < w; x++)
    r.set(x, y, y === 25 ? STONE[4] : y === 33 ? STONE[5] : x === 0 ? STONE[1] : x === w - 1 ? STONE[4] : y === 28 || y === 31 ? STONE[3] : STONE[2]);
  return r;
}

/** A gilt stanchion 7 by 17, anchored at its foot's middle (3, 16); a rope hangs from its top (3, 1). */
export function stanchion(): Raster {
  const r = new Raster(7, 17);
  for (let x = 2; x <= 4; x++) { r.set(x, 0, x === 2 ? GOLD[0] : GOLD[2]); r.set(x, 1, x === 2 ? GOLD[1] : GOLD[3]); }
  for (let y = 2; y < 14; y++) { r.set(2, y, GOLD[1]); r.set(3, y, GOLD[2]); r.set(4, y, GOLD[4]); }
  for (let x = 1; x <= 5; x++) r.set(x, 14, x === 1 ? GOLD[1] : GOLD[2]);
  for (let x = 0; x <= 6; x++) { r.set(x, 15, x === 0 ? GOLD[2] : GOLD[3]); r.set(x, 16, GOLD[5]); }
  return r;
}

/** A velvet rope hung between two posts `span` pixels apart, sagging `sag`: two pixels thick, one per column. */
export function rope(span: number, sag: number): Raster {
  const r = new Raster(span + 1, sag + 2), m = new Mirror((span + 1) / 2);
  for (let x = 0; x <= span; x++) {
    const xf = m.fold(x), t = xf / span, y = Math.round(sag * 4 * t * (1 - t));
    r.set(x, y, TERRA[2]);
    r.set(x, y + 1, TERRA[4]);
  }
  return r;
}

/**
 * A fluted marble column `h` high, 15 wide, anchored at its foot's middle (7, h - 1): plinth, torus, a shaft of
 * eleven columns shaded as a cylinder lit from the west with three flutes, an echinus and abacus.
 */
export function column(h: number): Raster {
  const r = new Raster(15, h);
  const shaft = [2, 1, 1, 0, 1, 2, 2, 2, 4, 3, 4];
  for (let y = 0; y < h; y++) {
    const z = h - 1 - y;
    if (z <= 2) { for (let x = 0; x < 15; x++) r.set(x, y, MARBLE[z === 2 ? 1 : z === 1 ? 3 : 4]); continue; }
    if (z <= 4) { for (let x = 1; x < 14; x++) r.set(x, y, MARBLE[z === 4 ? 1 : x < 4 ? 2 : 3]); continue; }
    if (z >= h - 2) { for (let x = 0; x < 15; x++) r.set(x, y, MARBLE[z === h - 1 ? 0 : 2]); continue; }
    if (z >= h - 4) { for (let x = 1; x < 14; x++) r.set(x, y, MARBLE[z === h - 3 ? 1 : x < 5 ? 2 : 3]); continue; }
    for (let x = 2; x < 13; x++) r.set(x, y, MARBLE[shaft[x - 2] + (z === h - 5 ? 1 : 0)]);
  }
  return r;
}

/** A gilt frame round a `w` by `h` picture, three pixels thick, lit from the north-west; its middle left clear. */
export function frame(w: number, h: number): Raster {
  const fw = w + 6, fh = h + 6, r = new Raster(fw, fh);
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const d = Math.min(x, y, fw - 1 - x, fh - 1 - y);
    if (d >= 3) continue;
    // Whichever edge the pixel is nearest: the top and west catch the light.
    const litSide = Math.min(x, y) <= Math.min(fw - 1 - x, fh - 1 - y);
    r.set(x, y, d === 0 ? GOLD[4] : d === 1 ? GOLD[litSide ? 1 : 3] : GOLD[litSide ? 3 : 2]);
  }
  return r;
}

/**
 * The museum from outside, on its 5 by 3 tile footprint at the characters' 40 art pixels a tile, as the coliseum's
 * building is: a travertine hall with a flat roof behind a balustrade and a glazed lantern over the exhibits, fronted
 * by a marble portico of four columns on steps, its frieze carrying the name and its pediment the gem in relief.
 * Painted by casting each screen pixel's ray into the solids below, lit by the islands' sun (from the west, south and
 * above) with cast shadows. `body` is anchored at the footprint's north-west corner on the ground, `FACADE.oy` rows
 * down; `shadow` likewise at `FACADE.shadowOy`.
 */
export const FACADE = { P: 40, w: 200, d: 120, oy: 56, shadowW: 300, shadowOy: 84 };
export function paintFacade(flat = false): { body: Raster; shadow: Raster } {
  const { w: FW, d: FD, oy: OY } = FACADE, fm = new Mirror(FW / 2);
  /** The hall: its plinth, walls and balustrade, art pixels. */
  const HALL = { x: 8, y0: 24, y1: 90, base: 6, h: 64, rail: 69 };
  /** The portico: floor and steps, column base, shaft and capital, architrave, frieze and cornice, its eaves. */
  const PORCH = { x: 42, y0: 88, front: 111, floor: 9 };
  const SHAFT = 12, CAP = 56, ARCH = 60, FRIEZE = 64, CORNICE = 75, EAVE = 79;
  /** The pediment rises a pixel every three from its eaves, 59 pixels out from the axis. */
  const RAKE = 59, ridge = (d: number) => EAVE + Math.floor((RAKE - d) / 3);
  /** Column middles (folded, between two pixels) and their row; the middle opening wider, for the door. */
  const COLS = [55.5, 81.5], COL_Y = 104, COL_R = 5;
  /** The door, the windows either side of it (folded middle, half-width, sill, springing), the lantern. */
  const DOOR = { half: 9, top: 40 }, WIN = { x: 25, half: 6, sill: 16, spring: 36 }, LANTERN = { x: 60, y0: 34, y1: 58, mid: 46, curb: 67 };
  const Part = { None: 0, Hall: 1, Lantern: 2, Floor: 3, Shaft: 4, Capital: 5, Entablature: 6, Roof: 7 } as const;

  const inWindow = (xf: number, z: number) => {
    const dx = Math.abs(xf + 0.5 - WIN.x);
    if (z < WIN.sill || dx > WIN.half) return false;
    return z < WIN.spring || (z - WIN.spring + 0.5) ** 2 + dx * dx <= WIN.half * WIN.half;
  };
  const lanternTop = (gy: number) => LANTERN.curb + Math.floor((12 - Math.abs(gy - LANTERN.mid)) / 2);
  const solid = (x: number, gy: number, z: number): number => {
    if (x < 0 || x >= FW || gy < 0 || gy >= FD || z < 0) return Part.None;
    const xf = fm.fold(x), d = FW / 2 - 1 - xf;
    // The portico's roof and pediment, the raking cornice standing proud of the tympanum.
    if (xf >= PORCH.x - 2 && gy >= PORCH.y0 - 2 && gy <= PORCH.front + 1 && z >= EAVE) {
      const top = ridge(d);
      return z <= top && (gy <= PORCH.front - 2 || z >= top - 3) ? Part.Roof : Part.None;
    }
    if (xf >= PORCH.x - 1 && gy >= PORCH.y0 && gy <= PORCH.front + 1 && z >= CORNICE && z < EAVE) return Part.Entablature;
    if (xf >= PORCH.x && gy >= PORCH.y0 && gy <= PORCH.front && z >= ARCH && z < CORNICE) return Part.Entablature;
    for (const c of COLS) {
      const dx = xf + 0.5 - c, dy = gy + 0.5 - COL_Y - 0.5, r2 = dx * dx + dy * dy;
      if (z >= CAP && z < ARCH && Math.abs(dx) <= COL_R + 1 && Math.abs(dy) <= COL_R + 1) return Part.Capital;
      if (z >= PORCH.floor && z < SHAFT && r2 <= (COL_R + 1) ** 2) return Part.Capital;
      if (z >= SHAFT && z < CAP && r2 <= COL_R * COL_R) return Part.Shaft;
    }
    // The hall, with its doorway and windows cut back into the front wall, and the balustrade round its roof.
    if (xf >= HALL.x && gy >= HALL.y0 && gy <= HALL.y1) {
      const front = gy > HALL.y1 - 4;
      if (front && d <= DOOR.half && z >= PORCH.floor && z < DOOR.top) return Part.None;
      if (front && gy > HALL.y1 - 3 && inWindow(xf, z)) return Part.None;
      if (z < HALL.h) return Part.Hall;
      const rim = xf < HALL.x + 4 || gy < HALL.y0 + 4 || gy > HALL.y1 - 4;
      if (rim && z < HALL.rail) return Part.Hall;
      if (xf >= LANTERN.x && gy >= LANTERN.y0 && gy <= LANTERN.y1 && z < lanternTop(gy)) return Part.Lantern;
      return Part.None;
    }
    if (xf >= PORCH.x && gy > HALL.y1 && gy <= PORCH.front + 6) {
      // The portico's floor, then two steps down to the ground.
      const h = gy <= PORCH.front ? PORCH.floor : gy <= PORCH.front + 3 ? 6 : 3;
      if (z < h) return Part.Floor;
    }
    if (xf >= HALL.x - 2 && gy >= HALL.y0 - 2 && gy <= HALL.y1 + 1 && z < HALL.base) return Part.Hall;
    return Part.None;
  };
  // Toward the sun: west, south and up, as the islands are lit.
  const shadows = sunShadows(solid, ridge(0) + 2, { w: FW, d: FD, x1: FACADE.shadowW, y0: -FACADE.shadowOy });
  const shadowed = (x: number, gy: number, z: number, ray: SunRay = SUN) => !flat && shadows(x, gy, z, ray);
  const step = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))];

  /** A surface's colour: its ramp and step lit, then two steps darker in shadow. */
  const colour = (part: number, x: number, gy: number, z: number, top: boolean): number => {
    const xf = fm.fold(x), d = FW / 2 - 1 - xf, west = x < FW / 2;
    let ramp = STONE, i = 1;
    switch (part) {
      case Part.Hall: {
        if (top) {
          if (z === HALL.rail - 1 || z < HALL.h - 1) { i = 0; break; }
          // The roof's lead, laid in sheets with rolled seams.
          ramp = SLATE; i = xf % 12 === 8 ? 3 : 2;
          break;
        }
        // The doorway's back and the windows' glass, set back in the wall.
        if (d <= DOOR.half && z >= PORCH.floor && z < DOOR.top) {
          const t = (z - PORCH.floor) / (DOOR.top - PORCH.floor) + (bayer(xf, z) - 0.5) * 0.2;
          return t < 0.2 ? GOLD[2] : t < 0.45 ? BRONZE[2] : t < 0.7 ? BRONZE[4] : DARK[1];
        }
        if (gy <= HALL.y1 - 3 && inWindow(xf, z)) {
          const mullion = Math.abs(xf + 0.5 - WIN.x) < 1 || z === WIN.spring - 6;
          return mullion ? STONE[4] : BLUE[z > WIN.spring - 6 ? 4 : 5];
        }
        if (z < HALL.base) { i = 3; break; }
        if (d <= DOOR.half + 3 && z < DOOR.top + 3) { ramp = MARBLE; i = d > DOOR.half + 1 || z >= DOOR.top + 1 ? 1 : 3; break; }
        if (z >= HALL.h) { i = z === HALL.rail - 1 ? 1 : xf % 4 === 1 ? 2 : 5; break; }
        if (z >= HALL.h - 6) { i = z === HALL.h - 1 ? 0 : z >= HALL.h - 3 ? 1 : z === HALL.h - 4 ? (xf % 4 < 2 ? 4 : 2) : 2; break; }
        if (z === 31 || z === 30) { i = z === 31 ? 1 : 3; break; }
        const course = Math.floor((z - HALL.base) / 6), joint = (z - HALL.base) % 6 === 5 || (xf + (course % 2 ? 8 : 0)) % 16 === 0;
        i = joint ? 3 : 2;
        break;
      }
      case Part.Lantern: {
        if (!top || z < LANTERN.curb) { i = top ? 1 : 2; break; }
        // Glass in bronze glazing bars, the south pane toward the sun.
        if ((xf - LANTERN.x) % 8 === 0) return BRONZE[gy >= LANTERN.mid ? 2 : 3];
        ramp = BLUE; i = gy >= LANTERN.mid ? 1 : 3;
        break;
      }
      case Part.Floor: {
        ramp = MARBLE;
        i = top ? (gy <= PORCH.front && (xf % 13 === 3 || (gy - HALL.y1) % 11 === 0) ? 2 : 1) : 3;
        break;
      }
      case Part.Shaft: {
        // A cylinder lit from the west: the light falls off across it on the unfolded side.
        const c = COLS.reduce((a, b) => (Math.abs(xf + 0.5 - b) < Math.abs(xf + 0.5 - a) ? b : a)), cx = west ? c : FW - c;
        ramp = MARBLE; i = [2, 1, 0, 0, 1, 1, 2, 2, 3, 4][Math.floor(x + 0.5 - cx + COL_R)] ?? 2;
        break;
      }
      case Part.Capital: ramp = MARBLE; i = top ? 0 : z === CAP + 2 || z === SHAFT - 1 ? 1 : 2; break;
      case Part.Entablature: {
        ramp = MARBLE;
        if (top) { i = 0; break; }
        if (z >= CORNICE) { i = z === EAVE - 1 ? 0 : z === EAVE - 2 ? 1 : z === CORNICE ? (xf % 4 < 2 ? 4 : 2) : 2; break; }
        if (z >= FRIEZE) {
          // The frieze: the interior's blue, a gilt roundel over each outer column.
          const r = Math.abs(xf + 0.5 - COLS[0]) <= 1.5 && Math.abs(z - (FRIEZE + 5)) <= 1;
          if (r) return GOLD[(xf + 0.5 < COLS[0] === west ? 1 : 3) + (z === FRIEZE + 4 ? 1 : 0)];
          ramp = BLUE; i = z === CORNICE - 1 ? 4 : 3;
          break;
        }
        i = z === ARCH + 3 ? 0 : z === ARCH ? 3 : 2;
        break;
      }
      case Part.Roof: {
        if (gy >= PORCH.front - 1) { i = top ? 0 : z === ridge(d) ? 0 : z === ridge(d) - 1 ? 1 : z === ridge(d) - 3 ? 4 : 2; ramp = MARBLE; break; }
        if (!top) { ramp = BLUE; i = 3; break; }
        // Slates: a course every three rows, the west slope toward the sun, a capped ridge.
        ramp = SLATE;
        i = d <= 1 ? 1 : (west ? 1 : 3) + (gy % 3 === 0 ? 1 : 0);
        break;
      }
    }
    // A top is lit from its upper face, so stair-steps don't shade the slope they make.
    return step(ramp, i + (shadowed(x, gy, top ? z + 1 : z) ? 2 : 0));
  };

  const body = new Raster(FW, OY + FD);
  for (let sy = 0; sy < OY + FD; sy++) for (let x = 0; x < FW; x++) {
    const y = sy - OY;
    for (let gy = FD - 1; gy >= 0; gy--) {
      const z = gy - y;
      if (z < 0) break;
      const part = solid(x, gy, z);
      if (!part) continue;
      body.set(x, sy, colour(part, x, gy, z, !solid(x, gy, z + 1)));
      break;
    }
  }
  // The name on the frieze, and the gem in the pediment, cut as a brilliant lit from the west.
  const sign = tablet('MUSEUM');
  for (let y = 0; y < sign.h; y++) for (let x = 0; x < sign.w; x++) {
    const c = sign.get(x, y);
    if (c >= 0) body.set(FW / 2 - (sign.w >> 1) + x, OY + PORCH.front - (CORNICE - 1) + y, c);
  }
  const GEM_ROWS = [3, 4, 5, 5, 4, 3, 2, 1, 0], gemTop = OY + PORCH.front - 2 - (EAVE + 13);
  GEM_ROWS.forEach((half, row) => {
    for (let dx = -half - 1; dx <= half; dx++) {
      const edge = dx === -half - 1 || dx === half || row === 0, west = dx < 0;
      const c = row <= 2 ? (edge ? GEM[3] : west ? GEM[0] : GEM[1]) : row === 3 ? GEM[2] : edge ? GEM[5] : west ? GEM[3] : GEM[4];
      body.set(FW / 2 + dx, gemTop + row, c);
    }
  });
  // Gilt finials on the pediment's apex and its two feet.
  const apex = OY + PORCH.front + 1 - ridge(0) - 1;
  for (let y = apex - 3; y <= apex; y++) for (const x of [FW / 2 - 1, FW / 2]) body.set(x, y, GOLD[y === apex - 3 ? 1 : 2]);
  for (const x of [FW / 2 - 2, FW / 2 + 1]) body.set(x, apex - 1, GOLD[3]);
  for (const side of [PORCH.x - 2, FW - PORCH.x + 1]) for (const y of [OY + PORCH.front + 1 - EAVE - 1, OY + PORCH.front + 1 - EAVE - 2]) body.set(side, y, GOLD[2]);

  // The cast shadow on the ground round it, and a contact shade along its foot.
  const shadow = new Raster(FACADE.shadowW, FACADE.shadowOy + FD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < shadow.w; x++) {
    const gy = sy - FACADE.shadowOy;
    if (solid(x, gy, 0)) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    const near = [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => solid(x + dx, gy + dy, 0));
    if (near) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  return { body, shadow };
}
