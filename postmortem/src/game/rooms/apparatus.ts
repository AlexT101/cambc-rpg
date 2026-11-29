import { hash } from '../noise';
import { despeckle, ellipseRows, inEllipse, onStroke, pxDist, Raster } from '../pixelart';
import { BLUE, BRONZE, DARK, GOLD, MARBLE, SLATE, STONE, TERRA } from './amphitheatre';
import { WOOD } from './chamber';

/**
 * The lab's props, painted in code one texel to an art pixel (the ground's 25 a tile): glassware for the benches and
 * shelves, crates and a barrel, a Tesla coil, hanging lamps, and the machine at the room's middle with the parts that
 * move at rest or while it runs (gears, a piston, a governor, a gauge's and a dial's needles, a lever, lamps, the fire
 * behind its grate, the orb in its bell jar, the liquid in its vat, tube and flask). Light comes from the upper west,
 * as on the islands; the light map darkens it all after.
 */

/** Iron, palest first: the islands' slate, with the night's darks under it. */
export const IRON = [...SLATE, DARK[1], DARK[3]];
/** The visualiser's gem pink, as the cave's crystals: what the machine distils. */
export const GEM = [0x4a2152, 0x6e3373, 0x9d4b9f, 0xc063c3, 0xfc86ff, 0xffd9ff];
/** A glowing green from the meadow's and snow's bush and wall colours. */
export const GREEN = [0x05332a, 0x395125, 0x4f7a35, 0x6f9a52, 0xa9c98f, 0xe6f0c8];
/** The cave's gold, as amber. */
export const AMBER = [0x4f2d0e, 0x7a4512, 0x9f5b14, 0xce7313, 0xffb700, 0xfff1c4];
/** The slate islands' bush violet-blue. */
export const VIOLET = [0x13182b, 0x2c3466, 0x4a559a, 0x6677b9, 0xa3b0e5, 0xe3e8ff];
/** Glass: a pale rim, its highlight, the empty inside (drawn translucent). */
export const GLASS = { rim: BLUE[1], lit: BLUE[0], shade: BLUE[3], spec: 0xffffff, empty: BLUE[4] };
const EMPTY_ALPHA = 110;

/** A prop and the pixels of it that glow (liquids, bulbs), which light themselves over the dark. */
export interface Glowing { r: Raster; glow: [number, number][] }

/** Fills a circle `d` pixels across with its top-left corner at (x0, y0): ellipseRows' runs, so it reads round. */
function disc(r: Raster, x0: number, y0: number, d: number, colour: (x: number, y: number, u: number, v: number) => number) {
  const rows = ellipseRows(d, d);
  for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
    if (!inEllipse(rows, d, d, x, y)) continue;
    // u, v from -1 to 1 across it, for shading.
    const u = (x + 0.5 - d / 2) / (d / 2), v = (y + 0.5 - d / 2) / (d / 2);
    const c = colour(x, y, u, v);
    if (c >= 0) r.set(x0 + x, y0 + y, c);
  }
}
const discEdge = (d: number, x: number, y: number) => {
  const rows = ellipseRows(d, d), inside = (i: number, j: number) => inEllipse(rows, d, d, i, j);
  return inside(x, y) && !(inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1));
};

/** Index into a ramp, clamped. */
const at = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(i)))];

// ---------------------------------------------------------------- glassware

/** A round-bottomed flask, 11 by 16: a long neck, the bulb `fill` full of `liquid`. */
export function roundFlask(liquid: number[], fill = 0.6): Glowing {
  const r = new Raster(11, 16), glow: [number, number][] = [];
  // Neck and lip.
  for (let y = 0; y < 6; y++) for (let x = 3; x <= 7; x++) {
    if (y === 0) { r.set(x, y, x === 3 || x === 7 ? GLASS.shade : GLASS.rim); continue; }
    if (x < 4 || x > 6) continue;
    r.set(x, y, x === 4 ? GLASS.rim : x === 6 ? GLASS.shade : GLASS.empty, x === 5 ? EMPTY_ALPHA : 255);
  }
  const top = 5 + Math.round((1 - fill) * 10);
  disc(r, 0, 5, 11, (x, y, u, v) => {
    const sy = y + 5;
    if (discEdge(11, x, y)) return u < 0 && v < 0.2 ? GLASS.rim : GLASS.shade;
    if (sy < top) return -1;
    const c = sy === top ? liquid[4] : at(liquid, 3.4 - (u + 1) * 1.1 - (v < -0.2 ? 0 : 0.6));
    glow.push([x, sy]);
    return c;
  });
  // The empty glass above the liquid, drawn translucent.
  for (let y = 6; y < top; y++) for (let x = 1; x < 10; x++) if (r.get(x, y) < 0 && inEllipse(ellipseRows(11, 11), 11, 11, x, y - 5)) r.set(x, y, GLASS.empty, EMPTY_ALPHA);
  r.set(3, 8, GLASS.spec); r.set(2, 9, GLASS.spec);
  return { r, glow };
}

/** A conical flask, 11 by 13: a narrow neck, sides sloping out to a flat foot. */
export function conicalFlask(liquid: number[], fill = 0.5): Glowing {
  const r = new Raster(11, 13), glow: [number, number][] = [];
  const top = 12 - Math.round(fill * 7);
  for (let y = 0; y < 13; y++) {
    // Half-width: the neck's 2 to row 4, then a pixel out every other row... down to 5 at the foot.
    const half = y < 4 ? 1 : Math.min(5, 1 + Math.ceil((y - 3) / 2));
    for (let x = 5 - half; x <= 5 + half; x++) {
      const edge = x === 5 - half || x === 5 + half || y === 12;
      if (y === 0) { r.set(x, y, GLASS.rim); continue; }
      if (edge) { r.set(x, y, x < 5 ? GLASS.rim : GLASS.shade); continue; }
      if (y >= top) { r.set(x, y, y === top ? liquid[4] : at(liquid, x < 5 ? 3 : 2)); glow.push([x, y]); }
      else r.set(x, y, GLASS.empty, EMPTY_ALPHA);
    }
  }
  r.set(4, 5, GLASS.spec);
  return { r, glow };
}

/** A tall graduated cylinder, 5 by 15, on a foot 7 wide. */
export function cylinder(liquid: number[], fill = 0.7): Glowing {
  const r = new Raster(7, 15), glow: [number, number][] = [];
  const top = 1 + Math.round((1 - fill) * 12);
  for (let y = 0; y < 14; y++) for (let x = 1; x <= 5; x++) {
    if (x === 1 || x === 5) { r.set(x, y, x === 1 ? GLASS.rim : GLASS.shade); continue; }
    if (y === 0) continue;
    if (y >= top) { r.set(x, y, y === top ? liquid[4] : at(liquid, x === 2 ? 3 : 2)); glow.push([x, y]); }
    else r.set(x, y, GLASS.empty, EMPTY_ALPHA);
    // Graduations on the glass.
    if (x === 4 && y % 3 === 1 && y < top) r.set(x, y, GLASS.rim);
  }
  for (let x = 0; x < 7; x++) r.set(x, 14, x < 3 ? GLASS.rim : GLASS.shade);
  return { r, glow };
}

/** A stoppered jar, 11 by 14, holding something pickled: a curled shape in murky `liquid`. */
export function specimenJar(liquid: number[], seed: number): Glowing {
  const r = new Raster(11, 14), glow: [number, number][] = [];
  // A cork lid.
  for (let x = 2; x <= 8; x++) { r.set(x, 0, x < 5 ? WOOD[2] : WOOD[3]); r.set(x, 1, x < 5 ? WOOD[3] : WOOD[4]); }
  for (let y = 2; y < 14; y++) for (let x = 0; x < 11; x++) {
    if ((y === 2 || y === 13) && (x === 0 || x === 10)) continue;
    const edge = x === 0 || x === 10 || y === 2 || y === 13;
    if (edge) { r.set(x, y, x === 0 || y === 2 ? GLASS.rim : GLASS.shade); continue; }
    const c = y === 3 ? liquid[3] : at(liquid, x < 4 ? 2 : 1);
    r.set(x, y, c);
    glow.push([x, y]);
  }
  // The specimen: a curled tail of noise round the jar's middle, in the liquid's dark.
  for (let y = 5; y < 12; y++) for (let x = 2; x < 9; x++) {
    const d = Math.hypot(x - 5, (y - 8) * 1.1), a = Math.atan2(y - 8, x - 5);
    if (Math.abs(d - (2.2 + a * 0.35 + hash(seed, 0, 5))) < 0.75 && d < 3.6) r.set(x, y, liquid[0]);
  }
  r.set(1, 4, GLASS.spec); r.set(1, 5, GLASS.lit);
  return { r, glow };
}

/** A dark bottle, 7 by 13, with a paper label. */
export function bottle(glass: number[], seed: number): Raster {
  const r = new Raster(7, 13);
  for (let y = 0; y < 13; y++) {
    const half = y < 1 ? 1 : y < 4 ? 1 : y < 5 ? 2 : 3;
    for (let x = 3 - half; x <= 3 + half; x++) {
      if (y === 0) { r.set(x, y, WOOD[3]); continue; }
      const edge = x === 3 - half || x === 3 + half;
      r.set(x, y, edge ? (x < 3 ? glass[2] : glass[0]) : x < 3 ? glass[2] : glass[1]);
    }
  }
  // A label, its corner peeling on some.
  for (let y = 7; y < 11; y++) for (let x = 1; x <= 5; x++) r.set(x, y, y === 7 ? MARBLE[2] : x === 5 ? MARBLE[4] : MARBLE[3]);
  if (hash(seed, 1, 7) < 0.5) r.set(5, 7, glass[1]);
  r.set(2, 5, glass[3]);
  return r;
}

/** A rack of four test tubes, 15 by 11, each holding a different liquid. */
export function testTubes(liquids: number[][]): Glowing {
  const r = new Raster(15, 11), glow: [number, number][] = [];
  liquids.slice(0, 4).forEach((l, i) => {
    const x0 = 1 + i * 4, top = 2 + ((i * 3) % 4);
    for (let y = 0; y < 9; y++) for (let x = x0; x < x0 + 3; x++) {
      if (y === 8 && x !== x0 + 1) continue;
      if (x === x0 || x === x0 + 2) { r.set(x, y, x === x0 ? GLASS.rim : GLASS.shade); continue; }
      if (y >= top) { r.set(x, y, y === top ? l[4] : l[3]); glow.push([x, y]); }
      else r.set(x, y, GLASS.empty, EMPTY_ALPHA);
    }
  });
  // The rack's wooden rail across them and its feet.
  for (let x = 0; x < 15; x++) { r.set(x, 5, WOOD[1]); r.set(x, 6, WOOD[3]); }
  for (const x of [0, 14]) for (let y = 7; y < 11; y++) r.set(x, y, x ? WOOD[4] : WOOD[2]);
  for (let x = 0; x < 15; x++) r.set(x, 10, x < 7 ? WOOD[3] : WOOD[4]);
  return { r, glow };
}

/** A retort on a ring stand over a spirit burner, 19 by 22: the bulb's beak runs off to the east, dripping. */
export function retort(liquid: number[]): Glowing {
  const r = new Raster(19, 22), glow: [number, number][] = [];
  // The stand: an iron rod at the west and a ring under the bulb.
  for (let y = 2; y < 21; y++) r.set(1, y, y < 3 ? IRON[1] : IRON[3]);
  for (let x = 0; x < 13; x++) r.set(x, 21, x < 5 ? IRON[2] : IRON[4]);
  for (let x = 1; x < 12; x++) r.set(x, 12, x === 1 ? IRON[3] : IRON[2]);
  // The bulb, 9 across, sitting in the ring.
  disc(r, 2, 4, 9, (x, y, u, v) => {
    if (discEdge(9, x, y)) return u < 0 && v < 0.2 ? GLASS.rim : GLASS.shade;
    if (y < 4) return -1;
    glow.push([x + 2, y + 4]);
    return y === 4 ? liquid[4] : at(liquid, 3.2 - (u + 1) * 1.1);
  });
  for (let y = 5; y < 8; y++) for (let x = 3; x < 10; x++) if (r.get(x, y) < 0 && inEllipse(ellipseRows(9, 9), 9, 9, x - 2, y - 4)) r.set(x, y, GLASS.empty, EMPTY_ALPHA);
  r.set(4, 6, GLASS.spec);
  // Its beak: from the bulb's top-east, one pixel per column, falling a pixel every three.
  for (let x = 9; x < 19; x++) { const y = 4 + Math.floor((x - 9) / 3); r.set(x, y, GLASS.rim); r.set(x, y + 1, GLASS.shade); }
  // The burner: a squat brass lamp under the ring; its flame is lit separately.
  for (let y = 17; y < 21; y++) for (let x = 4; x < 10; x++) r.set(x, y, y === 17 ? GOLD[2] : x < 6 ? GOLD[2] : x > 7 ? GOLD[4] : GOLD[3]);
  for (const x of [6, 7]) r.set(x, 16, IRON[3]);
  return { r, glow };
}

/** A stack of two old books, 15 by 7. */
export function books(): Raster {
  const r = new Raster(15, 7);
  const book = (x0: number, w: number, y0: number, ramp: number[]) => {
    for (let y = y0; y < y0 + 3; y++) for (let x = x0; x < x0 + w; x++) {
      const pages = y === y0 + 1 && x > x0 && x < x0 + w - 1;
      r.set(x, y, pages ? MARBLE[2] : y === y0 ? ramp[1] : x === x0 ? ramp[2] : ramp[3]);
    }
  };
  book(0, 15, 4, TERRA);
  book(2, 12, 1, BLUE);
  r.set(9, 0, GOLD[2]); r.set(9, 1, GOLD[3]);
  return r;
}

// ---------------------------------------------------------------- crates, barrels

/** A wooden crate, 23 by 24: a lid seen from above over a planked face with a cross brace. */
export function crate(seed: number): Raster {
  const r = new Raster(23, 24), lid = 9;
  for (let y = 0; y < 24; y++) for (let x = 0; x < 23; x++) {
    if (y < lid) {
      const edge = y === 0 || x === 0 || x === 22 || y === lid - 1;
      r.set(x, y, edge ? (y === 0 || x === 0 ? WOOD[1] : WOOD[3]) : (x - 1) % 7 === 6 ? WOOD[4] : WOOD[2]);
      continue;
    }
    const fy = y - lid, edge = x < 2 || x > 20 || fy < 2 || fy > 12;
    // A brace from corner to corner, a pixel per column.
    const brace = !edge && Math.abs(fy - 2 - Math.round(((x - 2) * 10) / 18)) < 1;
    r.set(x, y, edge ? (x < 2 ? WOOD[3] : x > 20 ? WOOD[5] : fy < 2 ? WOOD[3] : WOOD[5]) : brace ? WOOD[3] : fy % 4 === 1 ? WOOD[5] : WOOD[4]);
  }
  // Stencilled mark: a ring, as on shipping crates.
  if (hash(seed, 2, 9) < 0.6) for (const [x, y] of [[15, 13], [16, 13], [14, 14], [17, 14], [14, 15], [17, 15], [15, 16], [16, 16]]) r.set(x, y, WOOD[6]);
  return r;
}

/** An iron-hooped barrel, 17 by 22, its top seen from above, a dark drip down its side. */
export function barrel(): Raster {
  const r = new Raster(17, 22), top = ellipseRows(17, 7);
  for (let y = 0; y < 22; y++) for (let x = 0; x < 17; x++) {
    const inTop = inEllipse(top, 17, 7, x, y), below = y >= 3 && y < 19;
    const foot = y >= 19 && inEllipse(top, 17, 7, x, y - 15);
    if (!inTop && !below && !foot) continue;
    if (inTop) {
      const rim = !inEllipse(top, 17, 7, x - 1, y) || !inEllipse(top, 17, 7, x + 1, y) || !inEllipse(top, 17, 7, x, y - 1) || !inEllipse(top, 17, 7, x, y + 1);
      r.set(x, y, rim ? IRON[2] : (x + y) % 4 === 0 ? WOOD[3] : WOOD[2]);
      continue;
    }
    const u = (x + 0.5) / 17, hoop = y === 6 || y === 7 || y === 15 || y === 16;
    const band = u < 0.2 ? 1 : u < 0.55 ? 2 : u < 0.85 ? 3 : 4;
    r.set(x, y, hoop ? at(IRON, band + 1) : at(WOOD, band + 1));
  }
  for (let y = 8; y < 15; y++) r.set(12, y, y < 12 ? GREEN[2] : GREEN[1]);
  return r;
}

/** A carboy, 17 by 23: a big glass jug of `liquid` with a corked neck, its lower half in a wicker basket. */
export function carboy(liquid: number[]): Glowing {
  const r = new Raster(17, 23), glow: [number, number][] = [], body = ellipseRows(17, 17);
  for (let y = 0; y < 23; y++) for (let x = 0; x < 17; x++) {
    const u = x - 8;
    // The neck and its cork.
    if (y < 6) {
      if (Math.abs(u) > (y < 2 ? 2 : 1)) continue;
      r.set(x, y, y < 2 ? (u < 0 ? WOOD[2] : WOOD[3]) : u < 0 ? GLASS.rim : u > 0 ? GLASS.shade : GLASS.lit);
      continue;
    }
    if (!inEllipse(body, 17, 17, x, y - 6)) continue;
    // Wicker over the lower half: a weave of offset stitches.
    if (y >= 14) {
      const weave = (x + (y % 2) * 2) % 4 < 2;
      r.set(x, y, y === 14 ? WOOD[2] : at(WOOD, (weave ? 2 : 3) + (u > 3 ? 1 : 0) + (y > 20 ? 1 : 0)));
      continue;
    }
    const rim = !inEllipse(body, 17, 17, x - 1, y - 6) || !inEllipse(body, 17, 17, x + 1, y - 6) || !inEllipse(body, 17, 17, x, y - 7);
    if (rim) { r.set(x, y, u < 0 ? GLASS.rim : GLASS.shade); continue; }
    if (y < 9) { r.set(x, y, GLASS.empty, EMPTY_ALPHA); continue; }
    r.set(x, y, y === 9 ? liquid[4] : at(liquid, u < -3 ? 3 : u < 3 ? 2 : 1));
    glow.push([x, y]);
  }
  r.set(4, 10, GLASS.spec); r.set(4, 11, GLASS.lit);
  return { r, glow };
}

/** A gas cylinder, 9 by 30: a tall iron bottle with a brass valve, a band of paint round its shoulder. */
export function gasCylinder(band: number[]): Raster {
  const r = new Raster(9, 30);
  for (let y = 0; y < 30; y++) for (let x = 0; x < 9; x++) {
    const u = x - 4;
    if (y < 3) { if (Math.abs(u) <= 1) r.set(x, y, y === 0 ? GOLD[1] : u < 0 ? GOLD[2] : GOLD[3]); continue; }
    if (y < 5) { if (Math.abs(u) <= 2 + (y - 3)) r.set(x, y, u < 0 ? IRON[2] : IRON[4]); continue; }
    const shade = u < -2 ? 1 : u < 1 ? 2 : u < 3 ? 3 : 4;
    r.set(x, y, y >= 7 && y < 10 ? at(band, shade) : y === 29 ? IRON[5] : at(IRON, shade + 1));
  }
  r.set(7, 1, GOLD[2]); r.set(8, 1, GOLD[3]);
  return r;
}

// ---------------------------------------------------------------- lamps

/** A hanging lamp, 15 by 10: a tin shade over a bulb; the bulb glows. */
export function hangingLamp(): Glowing {
  const r = new Raster(15, 10), glow: [number, number][] = [];
  for (let y = 0; y < 7; y++) {
    const half = 1 + Math.floor(y * 1.1);
    for (let x = 7 - half; x <= 7 + half; x++) {
      const edge = y === 6;
      r.set(x, y, edge ? (x < 7 ? IRON[1] : IRON[3]) : x < 6 ? IRON[2] : x > 8 ? IRON[4] : IRON[3]);
    }
  }
  for (const [x, y, c] of [[6, 7, GOLD[0]], [7, 7, 0xffffff], [8, 7, GOLD[0]], [6, 8, GOLD[1]], [7, 8, GOLD[0]], [8, 8, GOLD[1]], [7, 9, GOLD[1]]] as const) {
    r.set(x, y, c);
    glow.push([x, y]);
  }
  return { r, glow };
}

// ---------------------------------------------------------------- the Tesla coil

/** A Tesla coil, 21 by 54: a copper winding on a stepped iron base, a toroid on top. Anchored at its foot's middle. */
export function teslaCoil(): Raster {
  const W = 21, Hh = 54, r = new Raster(W, Hh), c = 10;
  // The base: two steps.
  for (let y = 46; y < 54; y++) for (let x = 0; x < W; x++) {
    const step = y < 50 ? 3 : 0;
    if (x < step || x >= W - step) continue;
    const u = x - step, w = W - 2 * step;
    r.set(x, y, y === 46 || y === 50 ? IRON[1] : u === 0 ? IRON[2] : u === w - 1 ? IRON[5] : IRON[3]);
  }
  // The winding: copper turns a pixel apart on a dark core, lit down its west side.
  for (let y = 14; y < 46; y++) for (let x = c - 4; x <= c + 4; x++) {
    const u = x - c, turn = y % 2 === 0;
    r.set(x, y, turn ? at(BRONZE, u < -2 ? 0 : u < 1 ? 1 : u < 3 ? 2 : 3) : at(BRONZE, u < -2 ? 3 : 4));
  }
  // Caps either end of the winding.
  for (const y of [13, 46]) for (let x = c - 5; x <= c + 5; x++) r.set(x, y, x < c - 2 ? IRON[1] : x > c + 2 ? IRON[4] : IRON[2]);
  // The toroid: a flattened ring, lit on its upper west.
  const tw = 21, th = 9, rows = ellipseRows(tw, th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    if (!inEllipse(rows, tw, th, x, y)) continue;
    const u = (x + 0.5 - tw / 2) / (tw / 2), v = (y + 0.5 - th / 2) / (th / 2);
    r.set(x, y + 3, at(IRON, 2.2 + u * 1.4 + v * 1.4 - (y === 0 ? 1 : 0)));
  }
  for (let y = 0; y < 3; y++) r.set(c, y, y === 0 ? IRON[0] : IRON[2]);
  return r;
}

// ---------------------------------------------------------------- the machine

/** A gear's axle (in the machine's body pixels), its teeth (a multiple of 4) and the holes through its web. */
interface GearSpec { x: number; y: number; teeth: number; holes: number }
/** A gear of a meshing pair: its pitch radius, its raster's size (odd, the axle on the middle pixel), and its turn. */
export interface Gear extends GearSpec {
  r: number; d: number;
  /** Which way it turns as the pair advances (+1 or -1), and its angle at the start. */
  dir: number; phase: number;
}
/**
 * Tooth heights above and below the pitch circle, the flanks' slope and the play: squarer than a real gear's, so a
 * tooth 3 pixels wide still has a flat top.
 */
const ADDENDUM = 1.5, DEDENDUM = 1.75, FLANK = 0.12, BACKLASH = 0.25;

/**
 * Two gears that mesh: one tooth pitch for both, set so their axles stand one sum of pitch radii apart; the second
 * turns the other way, and starts with a gap on the line of centres where the first has a tooth. Advanced by the
 * same number of teeth, each frame, they stay engaged.
 */
function meshed(a: GearSpec, b: GearSpec): [Gear, Gear] {
  const pitch = (2 * Math.PI * Math.hypot(b.x - a.x, b.y - a.y)) / (a.teeth + b.teeth);
  const gear = (g: GearSpec, dir: number, phase: number): Gear => {
    const r = (g.teeth * pitch) / (2 * Math.PI);
    return { ...g, r, d: 2 * Math.ceil(r + ADDENDUM - 0.5) + 1, dir, phase };
  };
  // Where the line of centres crosses each, in teeth from a gap's middle: a's plus b's must be half a tooth.
  const toward = Math.atan2(b.y - a.y, b.x - a.x), ua = toward / ((2 * Math.PI) / a.teeth);
  return [gear(a, 1, 0), gear(b, -1, toward + Math.PI - (0.5 - ua) * ((2 * Math.PI) / b.teeth))];
}

/**
 * The machine, its static body 121 by 156, anchored at its foot's middle (60, 155). A riveted iron cabinet on squat
 * legs, a gauge, two lamps, a lever and a schematic taped to its front. On its top: a glass vat of the gems' essence
 * between copper caps, two electrodes over it; west of it a riveted boiler carrying the gears, a pressure dial and a
 * sight glass on its face, a governor, a whistle and a stack wound with a copper coil on its dome; east of it a
 * piston, a tube coiling down into a flask, and a bell jar with an orb in it; along the top's front a console of lamps
 * and a pipe with a valve wheel. `MACHINE` gives where its moving parts go, in the body's pixels.
 */
export const MACHINE = {
  w: 121, h: 156, c: 60,
  /** The cabinet: its top surface's rows and its front face's. */
  top: { y0: 92, y1: 127 }, front: { y0: 128, y1: 155 },
  gauge: { x: 60, y: 141, d: 23 },
  lamps: [{ x: 33, y: 138, colour: 'fail' as const }, { x: 87, y: 138, colour: 'pass' as const }],
  /** The lever's boss, in the middle of its slot. */
  lever: { x: 104, y: 140 },
  /** The firebox door under the boiler, on the front's west half: its columns and rows. */
  firebox: { x0: 8, x1: 26, y0: 133, y1: 148 },
  /** The vat: glass from row y0 to y1, x from x0 to x1 (inclusive), its liquid's surface at `level` (row). */
  vat: { x0: 44, x1: 76, y0: 50, y1: 106, level: 60 },
  electrodes: [{ x: 52, y: 26 }, { x: 68, y: 26 }],
  gears: meshed({ x: 26, y: 82, teeth: 12, holes: 4 }, { x: 14, y: 102, teeth: 8, holes: 0 }),
  piston: { x: 90, y0: 80, y1: 104 },
  flask: { x: 108, y: 108, d: 17 },
  /** The boiler: its shell's columns, its rows from the dome's foot to its own, and its dome's top row. */
  boiler: { x0: 2, x1: 36, y0: 46, y1: 112, dome: 34 },
  /** The stack's axis and its mouth's row. */
  flue: { x: 12, y: 1 },
  /** Where the governor's spindle stands on its pedestal, on the dome's east shoulder; the whistle's mouth, on its west. */
  governor: { x: 30, y: 33 },
  whistle: { x: 5, y: 36 },
  /** The boiler's pressure dial, and its sight glass's inside. */
  dial: { x: 12, y: 54, d: 11 },
  sight: { x0: 5, x1: 7, y0: 63, y1: 90 },
  /** The console's lamps, each 2 by 2 from its top-left. */
  console: { y: 118, lamps: [{ x: 8, ramp: 'amber' }, { x: 15, ramp: 'green' }, { x: 22, ramp: 'amber' }, { x: 29, ramp: 'red' }] as const },
  /** The bell jar: its axis and foot, and its orb's middle. */
  jar: { x: 91, foot: 125, orb: { x: 91, y: 110, d: 5 } },
};

const CAB = { x0: 2, x1: 118 };
/** The cabinet's legs, 7 wide from these columns, mirrored about its middle. */
const LEGS = [4, 57, 110];
/** The pipe from the boiler into the vat, and the one along the top's front: their top rows. */
const FEED_Y = 54, MAIN_Y = 121;
/** The firebox grate's slots: their top rows from the door's top, each two rows tall. */
const GRATE = [4, 8, 12];

export interface MachineArt {
  body: Raster;
  /** The glass over what's inside it (the vat's liquid, the jar's orb): highlights, grime, a crack. */
  vatFront: Raster;
  /** The tube's inside, as pixels in order along it from the vat to the flask. */
  tube: [number, number][];
  /** The flask's inside, bottom row first. */
  flask: [number, number][][];
}

/** A line one pixel per step along its longer axis, from (x0, y0) to (x1, y1). */
function line(r: Raster, x0: number, y0: number, x1: number, y1: number, c: number) {
  const n = Math.max(Math.round(Math.abs(x1 - x0)), Math.round(Math.abs(y1 - y0)), 1);
  for (let i = 0; i <= n; i++) r.set(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), c);
}

export function machine(): MachineArt {
  const { w, h, c, top, front, vat, gauge, flask, piston, boiler: bo, flue, dial, sight, jar } = MACHINE;
  const r = new Raster(w, h);
  // ------------------------------------------------ the cabinet
  for (let y = top.y0; y <= front.y1; y++) for (let x = CAB.x0; x <= CAB.x1; x++) {
    if (y <= top.y1) {
      // Its top: plates in two rows, their seams and rivets, lit along the back edge.
      const fy = y - top.y0, fx = x - CAB.x0;
      const edge = fy === 0 || x === CAB.x0 || x === CAB.x1;
      const seam = fy === 18 || (fx % 39 === 38);
      r.set(x, y, edge ? (fy === 0 || x === CAB.x0 ? IRON[0] : IRON[3]) : seam ? IRON[3] : fy > 30 ? IRON[2] : IRON[1]);
      continue;
    }
    // Its front: a lit lip, a plate inset with rivets, a dark lip at its foot over squat legs, the deck in shadow
    // between them.
    const fy = y - front.y0, fx = x - CAB.x0, fw = CAB.x1 - CAB.x0;
    let col: number;
    if (fy >= 25) {
      const leg = LEGS.find(l => x >= l && x < l + 7);
      if (leg === undefined) continue;
      col = fy === 27 ? IRON[6] : x === leg ? IRON[2] : x === leg + 6 ? IRON[5] : IRON[3];
    } else if (fy === 0) col = IRON[0];
    else if (fy === 1) col = IRON[2];
    else if (fy === 24) col = IRON[4];
    else if (fx < 2 || fx > fw - 2) col = fx < 2 ? IRON[2] : IRON[5];
    else if (fx === 3 || fy === 3) col = IRON[2];
    else if (fx === fw - 3 || fy === 23) col = IRON[5];
    else col = IRON[3];
    r.set(x, y, col);
  }
  // Rivets along the front plate.
  for (let x = CAB.x0 + 6; x <= CAB.x1 - 6; x += 9) for (const y of [front.y0 + 5, front.y0 + 21]) {
    if (Math.abs(x - c) < 15 || Math.abs(x - 33) < 6 || Math.abs(x - 87) < 6 || (x > 96 && y < front.y0 + 20)) continue;
    r.set(x, y, IRON[1]); r.set(x + 1, y + 1, IRON[5]);
  }
  // The firebox door: an iron plate in a frame lit on its top and west, hinged on its west, a brass latch on its east,
  // and a grate of slots dark until the fire behind them is drawn.
  const fb = MACHINE.firebox;
  for (let y = fb.y0; y <= fb.y1; y++) for (let x = fb.x0; x <= fb.x1; x++) {
    const slot = GRATE.some(k => y - fb.y0 === k || y - fb.y0 === k + 1) && x >= fb.x0 + 3 && x <= fb.x1 - 3;
    r.set(x, y, slot ? DARK[3] : y === fb.y0 || x === fb.x0 ? IRON[1] : y === fb.y1 || x === fb.x1 ? IRON[5] : IRON[2]);
  }
  for (const y of [fb.y0 + 2, fb.y1 - 3]) for (let k = 0; k < 2; k++) { r.set(fb.x0 - 1, y + k, IRON[1]); r.set(fb.x0 - 2, y + k, IRON[4]); }
  for (let y = fb.y0 + 6; y <= fb.y0 + 8; y++) for (let x = fb.x1 - 1; x <= fb.x1 + 1; x++) r.set(x, y, at(GOLD, (x < fb.x1 ? 1 : x > fb.x1 ? 3 : 2) + (y === fb.y0 + 8 ? 1 : 0)));
  // The lever's slot, centred on its boss.
  const lv = MACHINE.lever;
  for (let y = lv.y - 7; y <= lv.y + 7; y++) for (let x = lv.x - 3; x <= lv.x + 3; x++) r.set(x, y, x === lv.x - 3 || y === lv.y - 7 ? DARK[2] : x === lv.x + 3 ? IRON[2] : DARK[3]);
  // A schematic taped beside it: a box, a wire to a coil, notes, its lower corner curling off the plate.
  const sheet = { x0: 91, x1: 99, y0: front.y0 + 3, y1: front.y0 + 18 };
  for (let y = sheet.y0; y <= sheet.y1; y++) for (let x = sheet.x0; x <= sheet.x1; x++) r.set(x, y, MARBLE[3]);
  for (let x = 93; x <= 97; x++) for (const y of [sheet.y0 + 2, sheet.y0 + 5]) r.set(x, y, IRON[4]);
  for (let y = sheet.y0 + 2; y <= sheet.y0 + 5; y++) { r.set(93, y, IRON[4]); r.set(97, y, IRON[4]); }
  for (let y = sheet.y0 + 6; y <= sheet.y0 + 8; y++) r.set(95, y, IRON[4]);
  for (let x = 92; x <= 98; x++) r.set(x, sheet.y0 + 9 + (x % 2), IRON[4]);
  for (const [x0, x1, y] of [[92, 94, sheet.y0 + 12], [96, 98, sheet.y0 + 12], [92, 96, sheet.y0 + 14]]) for (let x = x0; x <= x1; x++) r.set(x, y, IRON[5]);
  for (const x of [sheet.x0, sheet.x0 + 1, sheet.x1 - 1, sheet.x1]) r.set(x, sheet.y0, MARBLE[0]);
  r.set(sheet.x1, sheet.y1, IRON[3]);
  for (const [x, y] of [[sheet.x1 - 1, sheet.y1], [sheet.x1 - 1, sheet.y1 - 1], [sheet.x1, sheet.y1 - 1]]) r.set(x, y, MARBLE[5]);

  // The gauge: a brass bezel round a cream face, red to the west of the top and green to the east.
  const g0 = gauge.x - (gauge.d - 1) / 2, gy0 = gauge.y - (gauge.d - 1) / 2;
  disc(r, g0, gy0, gauge.d, (_x, _y, u, v) => {
    const dd = Math.hypot(u, v) * (gauge.d / 2);
    if (dd > gauge.d / 2 - 2) return at(GOLD, 1 + (u + v + 1) * 1.1);
    const a = Math.atan2(u, -v);
    // Bands of the dial: a coloured arc inside the bezel, ticks every 30 degrees.
    if (dd > gauge.d / 2 - 4.2 && Math.abs(a) < GAUGE_SWING + 0.05) return a < -0.06 ? TERRA[2] : a > 0.06 ? GREEN[3] : MARBLE[6];
    if (dd > gauge.d / 2 - 5.5 && Math.abs(a) < GAUGE_SWING + 0.05 && Math.abs(((a / (Math.PI / 6)) % 1 + 1) % 1 - 0.5) > 0.38) return DARK[1];
    return v > 0.55 ? MARBLE[3] : MARBLE[1];
  });
  // Its pin is drawn with the needle.

  // The lamps' brass rims (their glass is drawn lit or dark over them).
  for (const l of MACHINE.lamps) disc(r, l.x - 3, l.y - 3, 7, (x, y, u, v) => (discEdge(7, x, y) ? at(GOLD, 2 + (u + v) * 0.9) : DARK[2]));

  // ------------------------------------------------ the boiler, west of the vat, carrying the gears
  const bw = bo.x1 - bo.x0 + 1;
  /** A drum's tone across it, lit from the west: a pale band a third of the way in, darkening east. */
  const drum = (x: number, base: number) => {
    const u = (x - bo.x0 + 0.5) / bw;
    return at(IRON, base + (u < 0.1 ? 1 : u < 0.35 ? 0 : u < 0.65 ? 1 : u < 0.88 ? 2 : 3));
  };
  // The stack out of the dome's crown: sooty iron under a flared cap, its mouth dark.
  const fx = flue.x, fy = flue.y;
  for (let y = fy + 5; y < bo.dome + 4; y++) for (let x = fx - 3; x <= fx + 3; x++) r.set(x, y, at(IRON, [2, 1, 1, 2, 3, 4, 5][x - fx + 3] + (y < fy + 9 ? 2 : 0)));
  for (let x = fx - 3; x <= fx + 3; x++) { r.set(x, fy - 1, IRON[2]); r.set(x, fy + 4, IRON[4]); }
  for (const [y, half] of [[fy, 4], [fy + 1, 5]]) for (let x = fx - half; x <= fx + half; x++) r.set(x, y, Math.abs(x - fx) < half ? DARK[3] : x < fx ? IRON[1] : IRON[3]);
  for (let x = fx - 5; x <= fx + 5; x++) r.set(x, fy + 2, x < fx ? IRON[1] : IRON[2]);
  for (let x = fx - 4; x <= fx + 4; x++) r.set(x, fy + 3, x < fx - 2 ? IRON[2] : x > fx + 2 ? IRON[4] : IRON[3]);
  // A copper coil wound round its foot: each turn a stair rising east across its front, its underside shadowed.
  for (let k = 0; k < 4; k++) for (let x = fx - 4; x <= fx + 4; x++) {
    const y = bo.dome - 16 + 4 * k + Math.floor((fx + 4 - x) / 3);
    r.set(x, y, at(BRONZE, x < fx - 2 ? 1 : x < fx + 1 ? 0 : x < fx + 3 ? 2 : 3));
    r.set(x, y + 1, at(BRONZE, x < fx ? 3 : 4));
  }
  // The dome, its rows an ellipse's so it rounds evenly; paler on top, which faces the light.
  const domeRows = ellipseRows(bw, 2 * (bo.y0 - bo.dome));
  for (let y = bo.dome; y < bo.y0; y++) {
    const k = (bw - domeRows[y - bo.dome]) / 2;
    for (let x = bo.x0 + k; x <= bo.x1 - k; x++) r.set(x, y, drum(x, y < bo.dome + 3 ? 0 : 1));
  }
  // The shell: lap seams (a dark lip over a lit edge) with rivets close along them, rust run from some; a flange at
  // its foot.
  const seams = [bo.y0, 64, 98];
  for (let y = bo.y0; y <= bo.y1; y++) for (let x = bo.x0 - 2; x <= bo.x1 + 2; x++) {
    const foot = bo.y1 - y;
    if (foot <= 4) { r.set(x, y, foot === 4 ? drum(x, 0) : foot === 0 ? IRON[6] : drum(x, 2)); continue; }
    if (x < bo.x0 || x > bo.x1) continue;
    const seam = seams.find(s => y === s || y === s + 1);
    r.set(x, y, seam === undefined ? drum(x, 1) : drum(x, y === seam ? 3 : 0));
  }
  // (Not along the dome's joint, where the dial would cut the row into stubs.)
  for (const s of seams.slice(1)) for (let x = bo.x0 + 2; x < bo.x1 - 1; x += 2) {
    r.set(x, s + 3, IRON[0]); r.set(x + 1, s + 4, IRON[5]);
    if (s > bo.y0 && hash(x, s, 41) < 0.12) for (let y = s + 5; y < s + 8 + Math.floor(hash(x, s, 42) * 5); y++) r.set(x + 1, y, TERRA[4]);
  }
  // A whistle on the dome's shoulder: a brass bell over a slotted pipe.
  const wx = MACHINE.whistle.x, wy = MACHINE.whistle.y;
  for (let y = wy + 1; y <= wy + 8; y++) for (let x = wx - 2; x <= wx + 2; x++) {
    const bell = y <= wy + 2;
    if (!bell && Math.abs(x - wx) > 1) continue;
    r.set(x, y, y === wy + 4 ? DARK[2] : at(GOLD, (x < wx ? 2 : x === wx ? 3 : 4) - (y === wy + 1 ? 1 : 0)));
  }
  // A collar on the crown, where the hose down the wall plugs in.
  for (let x = 21; x <= 26; x++) { r.set(x, bo.dome - 2, x < 24 ? IRON[1] : IRON[2]); r.set(x, bo.dome - 1, x < 24 ? IRON[3] : IRON[4]); }
  // The governor's pedestal (the governor turns on it).
  const gx = MACHINE.governor.x, gy = MACHINE.governor.y;
  for (let y = gy + 1; y <= gy + 3; y++) for (let x = gx - 2; x <= gx + 2; x++) r.set(x, y, y === gy + 1 ? GOLD[1] : at(GOLD, x < gx ? 2 : x === gx ? 3 : 4));
  // The pressure dial: a brass rim round a cream face, red toward its stop (its needle drawn apart).
  disc(r, dial.x - (dial.d - 1) / 2, dial.y - (dial.d - 1) / 2, dial.d, (x, y, u, v) => {
    if (discEdge(dial.d, x, y)) return at(GOLD, 1.5 + (u + v) * 1.1);
    const a = Math.atan2(u, -v);
    if (Math.hypot(u, v) * (dial.d / 2) > dial.d / 2 - 2.4 && a > GAUGE_SWING * 0.4 && a < GAUGE_SWING + 0.1) return TERRA[2];
    return v > 0.5 ? MARBLE[3] : MARBLE[1];
  });
  // The sight glass: a column of glass between brass fittings, dark behind (its water is drawn apart).
  for (let y = sight.y0 - 2; y <= sight.y1 + 2; y++) for (let x = sight.x0 - 2; x <= sight.x1 + 2; x++) {
    const end = y < sight.y0 ? y - sight.y0 + 2 : y > sight.y1 ? y - sight.y1 - 1 : -1;
    if (end >= 0) { r.set(x, y, at(GOLD, (end ? 3 : 1) + (x > sight.x1 ? 1 : 0))); continue; }
    if (x < sight.x0 - 1 || x > sight.x1 + 1) continue;
    r.set(x, y, x < sight.x0 ? GLASS.rim : x > sight.x1 ? GLASS.shade : DARK[2]);
  }
  // A pipe from the boiler into the vat, flanged at both ends.
  for (let x = bo.x1 + 1; x < vat.x0; x++) for (let k = 0; k < 3; k++) r.set(x, FEED_Y + k, BRONZE[[1, 2, 4][k]]);
  for (const x of [bo.x1 + 1, vat.x0 - 1]) for (let y = FEED_Y - 1; y <= FEED_Y + 3; y++) r.set(x, y, y === FEED_Y - 1 ? BRONZE[1] : y === FEED_Y + 3 ? BRONZE[4] : BRONZE[3]);

  // ------------------------------------------------ the vat
  // Copper caps either end of the glass, lit on the west, the top domed; the glass's inside dark behind the liquid.
  const vw = vat.x1 - vat.x0 + 1;
  const cylinderTone = (x: number, ramp: number[], base = 1) => {
    const u = (x - vat.x0 + 0.5) / vw;
    return at(ramp, base + (u < 0.15 ? 0 : u < 0.4 ? -1 : u < 0.7 ? 0 : u < 0.9 ? 1 : 2));
  };
  for (let y = vat.y0; y <= vat.y1; y++) for (let x = vat.x0; x <= vat.x1; x++) {
    const edge = x === vat.x0 || x === vat.x1;
    r.set(x, y, edge ? (x === vat.x0 ? GLASS.rim : GLASS.shade) : GLASS.empty, edge ? 255 : EMPTY_ALPHA);
  }
  // The bottom collar.
  for (let y = vat.y1 + 1; y <= vat.y1 + 9; y++) for (let x = vat.x0 - 2; x <= vat.x1 + 2; x++) {
    r.set(x, y, y === vat.y1 + 1 || y === vat.y1 + 6 ? cylinderTone(x, BRONZE, 0) : y === vat.y1 + 9 ? BRONZE[5] : cylinderTone(x, BRONZE, 2));
  }
  // The top cap: a band, then a dome narrowing in whole runs.
  for (let y = vat.y0 - 8; y < vat.y0; y++) {
    const inset = y < vat.y0 - 5 ? [7, 4, 2][y - (vat.y0 - 8)] : 0;
    for (let x = vat.x0 - 2 + inset; x <= vat.x1 + 2 - inset; x++) r.set(x, y, y === vat.y0 - 1 ? BRONZE[4] : y === vat.y0 - 4 ? cylinderTone(x, BRONZE, 0) : cylinderTone(x, BRONZE, 1.5));
  }
  // The electrodes: brass rods out of the cap, splaying apart toward their tips.
  for (const [k, e] of MACHINE.electrodes.entries()) {
    const base = k ? c + 4 : c - 4;
    for (let y = e.y; y < vat.y0 - 8; y++) {
      const t = (y - e.y) / (vat.y0 - 8 - e.y), x = Math.round(e.x + (base - e.x) * t);
      r.set(x, y, GOLD[2]); r.set(x + 1, y, GOLD[4]);
    }
    for (let x = e.x - 1; x <= e.x + 2; x++) for (let y = e.y - 2; y <= e.y; y++) r.set(x, y, x < e.x + 1 ? GOLD[1] : GOLD[3]);
  }

  // ------------------------------------------------ the piston's cylinder: bronze bands either end, cooling fins
  // between them standing out of the bore's casing.
  for (let y = piston.y0; y <= piston.y1; y++) {
    const band = y <= piston.y0 + 1 || y >= piston.y1 - 1, fin = !band && (y - piston.y0) % 3 === 0, half = band || fin ? 7 : 5;
    for (let x = piston.x - half; x <= piston.x + half; x++) {
      const u = x - piston.x;
      r.set(x, y, band ? at(BRONZE, (u < -3 ? 1 : u < 2 ? 2 : 4) + (y === piston.y1 ? 1 : 0))
        : at(IRON, (u < -4 ? 1 : u < 0 ? 2 : u < 4 ? 3 : 4) + (fin ? -1 : 1)));
    }
  }
  for (let x = piston.x - 2; x <= piston.x + 2; x++) r.set(x, piston.y0, DARK[2]);

  // ------------------------------------------------ the flask's stand, and the tube
  for (let y = flask.y + 8; y < top.y0 + 26; y++) for (let x = flask.x - 7; x <= flask.x + 7; x++) {
    if (y > flask.y + 9 && Math.abs(x - flask.x) < 6) continue;
    r.set(x, y, y === flask.y + 8 ? IRON[1] : x < flask.x ? IRON[2] : IRON[4]);
  }
  const fr = (flask.d - 1) / 2, fx0 = flask.x - fr, fy0 = flask.y - fr;
  const flaskInside: [number, number][][] = [];
  disc(r, fx0, fy0, flask.d, (x, y, u, v) => {
    if (discEdge(flask.d, x, y)) return u < 0 && v < 0.2 ? GLASS.rim : GLASS.shade;
    (flaskInside[flask.d - 1 - y] ??= []).push([fx0 + x, fy0 + y]);
    return GLASS.empty;
  });
  for (const row of flaskInside) for (const [x, y] of row ?? []) r.set(x, y, GLASS.empty, EMPTY_ALPHA);
  // The flask's neck.
  for (let y = fy0 - 9; y < fy0 + 1; y++) for (let x = flask.x - 2; x <= flask.x + 2; x++) {
    const edge = x === flask.x - 2 || x === flask.x + 2;
    r.set(x, y, edge ? (x < flask.x ? GLASS.rim : GLASS.shade) : GLASS.empty, edge ? 255 : EMPTY_ALPHA);
    if (!edge) (flaskInside[flask.d - 1 - (y - fy0)] ??= []).push([x, y]);
  }
  // The tube: from the vat cap's east, out and over the piston, then coiling down into the neck. Its inside runs
  // along a path one pixel wide; its walls a pixel either side of it.
  const path: [number, number][] = [];
  const add = (x: number, y: number) => { const l = path[path.length - 1]; if (!l || l[0] !== x || l[1] !== y) path.push([x, y]); };
  // Up out of the cap and arcing east: a quarter circle sampled a pixel per step along the run that changes faster.
  const ax = vat.x1 - 4, ay = vat.y0 - 10, R1 = 14;
  for (let k = 0; k <= 60; k++) { const t = (k / 60) * (Math.PI / 2); add(Math.round(ax + R1 - R1 * Math.cos(t)), Math.round(ay - R1 * Math.sin(t) + R1 * 0)); }
  // Along east above the piston.
  const ex = ax + R1;
  // Then a descending coil: three loops of a helix seen from the side, a sine across the tube's way down.
  for (let k = 0; k <= 400; k++) {
    const t = k / 400, y = ay - R1 + t * (fy0 - 10 - (ay - R1)), sx = ex + (flask.x - ex) * Math.min(1, t * 3);
    add(Math.round(sx + Math.sin(t * Math.PI * 6) * 4 * Math.min(1, t * 4)), Math.round(y));
  }
  // Stitch any diagonal skips so the inside is one 8-connected run, then draw walls round it.
  const tube: [number, number][] = [];
  for (const p of path) {
    const l = tube[tube.length - 1];
    if (l && Math.max(Math.abs(p[0] - l[0]), Math.abs(p[1] - l[1])) > 1) {
      const n = Math.max(Math.abs(p[0] - l[0]), Math.abs(p[1] - l[1]));
      for (let i = 1; i < n; i++) tube.push([Math.round(l[0] + ((p[0] - l[0]) * i) / n), Math.round(l[1] + ((p[1] - l[1]) * i) / n)]);
    }
    if (!l || l[0] !== p[0] || l[1] !== p[1]) tube.push(p);
  }
  const inTube = new Set(tube.map(([x, y]) => y * w + x));
  for (const [x, y] of tube) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const nx = x + dx, ny = y + dy;
    if (inTube.has(ny * w + nx) || r.get(nx, ny) === GLASS.rim) continue;
    r.set(nx, ny, dx < 0 || dy < 0 ? GLASS.rim : GLASS.shade);
  }
  for (const [x, y] of tube) r.set(x, y, GLASS.empty, EMPTY_ALPHA);

  // ------------------------------------------------ along the top's front: the console, a pipe and its valve wheel
  const con = { x0: 3, x1: 39, y0: 115, y1: 126 }, ly = MACHINE.console.y;
  for (let y = con.y0; y <= con.y1; y++) for (let x = con.x0; x <= con.x1; x++)
    r.set(x, y, y === con.y0 ? IRON[0] : y === con.y1 ? IRON[5] : x === con.x0 ? IRON[1] : x === con.x1 ? IRON[4] : IRON[2]);
  for (const l of MACHINE.console.lamps) {
    // A lamp in its bezel, dark until lit; a toggle under it.
    for (let y = ly - 1; y <= ly + 2; y++) for (let x = l.x - 1; x <= l.x + 2; x++) r.set(x, y, IRON[5]);
    for (let y = ly; y <= ly + 1; y++) for (let x = l.x; x <= l.x + 1; x++) r.set(x, y, DARK[1]);
    for (let x = l.x; x <= l.x + 1; x++) { r.set(x, ly + 4, IRON[0]); r.set(x, ly + 5, DARK[2]); }
  }
  // A knob at its east end, its pointer lit.
  disc(r, 34, ly - 1, 4, (_x, _y, u, v) => (u + v < 0 ? DARK[0] : DARK[2]));
  for (const y of [ly - 1, ly]) r.set(35, y, IRON[1]);
  for (let x = con.x1 + 1; x < jar.x - 7; x++) for (let k = 0; k < 3; k++) r.set(x, MAIN_Y + k, BRONZE[[1, 2, 4][k]]);
  for (const x of [con.x1 + 1, c - 9, c + 9, jar.x - 8]) for (let y = MAIN_Y - 1; y <= MAIN_Y + 3; y++) r.set(x, y, y === MAIN_Y - 1 ? BRONZE[1] : y === MAIN_Y + 3 ? BRONZE[4] : BRONZE[3]);
  // The valve wheel over the pipe's middle, on a stem: a red rim and four spokes, open between them.
  for (let x = c - 1; x <= c + 1; x++) r.set(x, MAIN_Y - 1, IRON[3]);
  disc(r, c - 3, MAIN_Y - 8, 7, (x, y, u, v) => (discEdge(7, x, y) ? at(TERRA, 1.5 + (u + v) * 0.9) : x === 3 || y === 3 ? TERRA[3] : -1));

  // ------------------------------------------------ the bell jar, east: an orb on a brass post under a glass dome
  const jx = jar.x, jf = jar.foot, JW = 13, jTop = jf - 21, jDome = ellipseRows(JW, 8);
  for (let y = jf - 3; y <= jf; y++) for (let x = jx - 7; x <= jx + 7; x++)
    r.set(x, y, y === jf - 3 ? WOOD[1] : y === jf ? WOOD[5] : x === jx - 7 ? WOOD[2] : x === jx + 7 ? WOOD[5] : WOOD[3]);
  const jHalf = (k: number) => (k < 4 ? (jDome[k] - 1) / 2 : (JW - 1) / 2);
  for (let y = jTop; y < jf - 3; y++) {
    const k = y - jTop, half = jHalf(k);
    for (let x = jx - half; x <= jx + half; x++) {
      const edge = Math.abs(x - jx) === half || k === 0 || Math.abs(x - jx) > jHalf(k - 1);
      r.set(x, y, edge ? (x <= jx ? GLASS.rim : GLASS.shade) : GLASS.empty, edge ? 255 : EMPTY_ALPHA);
    }
  }
  for (let x = jx - 1; x <= jx + 1; x++) r.set(x, jTop - 1, x > jx ? GLASS.shade : GLASS.rim);
  r.set(jx, jTop - 2, GLASS.rim);
  // Inside: a brass post on a foot, the orb on it (dim; lit apart).
  const orb = jar.orb;
  for (let y = orb.y + 3; y < jf - 4; y++) for (let x = jx - 1; x <= jx + 1; x++) r.set(x, y, GOLD[x < jx ? 1 : x > jx ? 4 : 2]);
  for (let x = jx - 3; x <= jx + 3; x++) r.set(x, jf - 4, at(GOLD, x < jx ? 2 : 3));
  disc(r, orb.x - (orb.d - 1) / 2, orb.y - (orb.d - 1) / 2, orb.d, (_x, _y, u, v) => at(VIOLET, 2.4 - (u + v) * 0.7));

  // ------------------------------------------------ the glass over its contents
  const vatFront = new Raster(w, h);
  for (let y = vat.y0; y <= vat.y1; y++) {
    vatFront.set(vat.x0 + 3, y, GLASS.spec, y % 9 === 4 ? 0 : 150);
    vatFront.set(vat.x0 + 4, y, GLASS.lit, 90);
    vatFront.set(vat.x1 - 3, y, GLASS.lit, 60);
  }
  // Grime on the glass, low down, and a crack across it to the east.
  for (let y = vat.y1 - 5; y <= vat.y1; y++) for (let x = vat.x0 + 1; x < vat.x1; x++) if (hash(x, y, 31) < 0.5 - (vat.y1 - y) * 0.08) vatFront.set(x, y, STONE[7], 120);
  for (let k = 0; k < 9; k++) vatFront.set(vat.x1 - 2 - k, vat.y0 + 14 + Math.round(k * 0.6 + Math.sin(k) * 0.6), GLASS.lit, 200);
  // The jar's: a streak down its west side and over its shoulder, a fainter one east.
  for (let y = jTop + 4; y < jf - 6; y++) { vatFront.set(jx - 4, y, GLASS.spec, 130); vatFront.set(jx + 4, y, GLASS.lit, 60); }
  for (const x of [jx - 3, jx - 2]) vatFront.set(x, jTop + 2, GLASS.spec, 130);
  // The disc's edge rows hold no inside: drop the gaps they leave.
  return { body: r, vatFront, tube, flask: flaskInside.filter(row => row) };
}

/** The governor's frames: half turns (its two balls swap places each half), and spreads, from at rest to flung out. */
export const GOVERNOR = { turns: 12, spreads: 6, w: 17, h: 21 };

/**
 * The governor, `[spread][turn]`: a spindle under a brass knob, two arms hung from its top with a brass ball on each,
 * and the sleeve their links ride on, rising as the balls fly out. Drawn far to near, so the nearer ball and arm pass
 * over the spindle and the farther behind it.
 */
export function governorFrames(): Raster[][] {
  const { turns, spreads, w, h } = GOVERNOR, cx = (w - 1) / 2, py = 3, len = 7;
  return Array.from({ length: spreads }, (_, si) => Array.from({ length: turns }, (_, ti) => {
    const r = new Raster(w, h), s = si / (spreads - 1), th = 0.2 + 0.95 * s, phi = (ti / turns) * Math.PI;
    const sleeve = Math.round(py + 13 - 4 * s);
    // Toward the viewer is +sin: the far ball first.
    const balls = [phi, phi + Math.PI].map(a => ({ x: cx + len * Math.sin(th) * Math.cos(a), y: py + len * Math.cos(th), near: Math.sin(a) }))
      .sort((a, b) => a.near - b.near);
    const arm = (b: { x: number; y: number; near: number }) => {
      const far = b.near < 0 ? 1 : 0;
      // From a pixel off the pivot, which the spindle covers.
      const l = Math.hypot(b.x - cx, b.y - py);
      line(r, cx + (b.x - cx) / l, py + (b.y - py) / l, b.x, b.y, IRON[2 * far]);
      line(r, b.x > cx ? cx + 1 : cx - 1, sleeve, (cx + b.x) / 2, (py + b.y) / 2, IRON[2 + far]);
      disc(r, Math.round(b.x - 1.5), Math.round(b.y - 1.5), 4, (_x, _y, u, v) => GOLD[(u + v < 0 ? 1 : 2) + far]);
    };
    arm(balls[0]);
    for (let y = py - 1; y < h; y++) r.set(cx, y, IRON[1]);
    for (let x = cx - 1; x <= cx + 1; x++) { r.set(x, 1, GOLD[2]); r.set(x, sleeve, GOLD[2]); r.set(x, sleeve + 1, GOLD[3]); }
    r.set(cx, 0, GOLD[2]);
    arm(balls[1]);
    return r;
  }));
}

/** The boiler dial's needle at `n` angles across the main gauge's swing: a dark line one pixel per step. */
export function dialNeedles(n: number): Raster[] {
  const d = MACHINE.dial.d, c = (d - 1) / 2, len = c - 1.6;
  return Array.from({ length: n }, (_, k) => {
    const a = -GAUGE_SWING + (2 * GAUGE_SWING * k) / (n - 1), r = new Raster(d, d);
    line(r, c, c, c + Math.sin(a) * len, c - Math.cos(a) * len, DARK[3]);
    return r;
  });
}

/** A console lamp lit, 2 by 2, in its ramp: its top row the paler. */
export function consoleLamp(ramp: 'amber' | 'green' | 'red'): Raster {
  const [hi, lo] = ramp === 'amber' ? [AMBER[5], AMBER[4]] : ramp === 'green' ? [GREEN[5], GREEN[4]] : [TERRA[0], TERRA[1]];
  const r = new Raster(2, 2);
  for (let x = 0; x < 2; x++) { r.set(x, 0, hi); r.set(x, 1, lo); }
  return r;
}

/** The fire behind the firebox grate, the door's size: amber in the slots, hotter low down where the coals are. */
export function fireGrate(): Raster {
  const fb = MACHINE.firebox, r = new Raster(fb.x1 - fb.x0 + 1, fb.y1 - fb.y0 + 1);
  GRATE.forEach((k, i) => {
    for (let x = 3; x <= r.w - 4; x++) for (const dy of [0, 1]) r.set(x, k + dy, i === GRATE.length - 1 && dy ? AMBER[5] : AMBER[dy ? 4 : 3]);
  });
  return r;
}

/** The jar's orb lit: a violet ball, palest to its upper west. */
export function orbLit(): Raster {
  const d = MACHINE.jar.orb.d, r = new Raster(d, d);
  disc(r, 0, 0, d, (_x, _y, u, v) => at(VIOLET, 4.6 - Math.max(0, u + v) * 1.2));
  return r;
}

/** How far the gauge's needle swings either side of straight up, radians: 50% is straight up. */
export const GAUGE_SWING = (Math.PI * 3) / 4;
/** The win rates at the needle's two stops. */
export const GAUGE_RANGE = [30, 70];

/** The needle at `n` angles across its swing: a dark line one pixel per column or row, a red tip, and its pin. */
export function needleFrames(n: number): Raster[] {
  const d = MACHINE.gauge.d, c = (d - 1) / 2, len = c - 3.2;
  return Array.from({ length: n }, (_, k) => {
    const a = -GAUGE_SWING + (2 * GAUGE_SWING * k) / (n - 1), r = new Raster(d, d);
    const sx = Math.sin(a), sy = -Math.cos(a);
    for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
      const px = x - c, py = y - c, along = px * sx + py * sy;
      if (along < -1 || along > len) continue;
      // Distance across the line, in pixels along the axis nearer its normal.
      const f = px * -sy + py * sx;
      if (Math.abs(pxDist(f, -sy, sx)) < 0.5) r.set(x, y, along > len - 2.5 ? TERRA[2] : DARK[3]);
    }
    for (const [x, y, col] of [[c, c, GOLD[1]], [c + 1, c, GOLD[3]], [c, c + 1, GOLD[3]], [c + 1, c + 1, GOLD[4]]] as const) r.set(x, y, col);
    return r;
  });
}

/** A win rate's angle on the gauge, clamped to its stops. */
export function gaugeAngle(rate: number): number {
  const t = (rate - 50) / ((GAUGE_RANGE[1] - GAUGE_RANGE[0]) / 2);
  return Math.max(-1, Math.min(1, t)) * GAUGE_SWING;
}

/**
 * A gear of a meshing pair turning through one period of its symmetry (a tooth, or with holes the teeth between two
 * holes), `n` frames a tooth: brass lit from the upper west, a hub, a groove inside the teeth, and its holes.
 * Frame k is turned k / n of a tooth from the gear's phase, its way, so the period loops without a seam. Each hole is
 * one stamp placed on whole pixels, so it keeps its shape at every angle.
 */
export function gearFrames(g: Gear, n: number, ramp: number[]): Raster[] {
  const { d, r: R, teeth } = g, c = (d - 1) / 2, pitch = (2 * Math.PI) / teeth, arc = R * pitch;
  const outer = R + ADDENDUM, root = R - DEDENDUM, period = g.holes ? teeth / g.holes : 1;
  // The holes ring the web between the hub and the groove.
  const rh = (root + 2) / 2, groove = root - 1.2;
  return Array.from({ length: n * period }, (_, k) => {
    const turn = g.phase + (g.dir * k * pitch) / n, r = new Raster(d, d);
    /** Within the gear's outline at (px, py) from the axle: the web, or a tooth (tapered, a gap's middle at 0). */
    const body = (px: number, py: number) => {
      const rr = Math.hypot(px, py);
      if (rr <= root) return true;
      if (rr > outer) return false;
      const f = ((((Math.atan2(py, px) - turn) / pitch) % 1) + 1) % 1;
      return Math.abs(f - 0.5) * pitch * rr < arc / 4 - BACKLASH / 2 - (rr - R) * FLANK;
    };
    const solid = new Uint8Array(d * d);
    for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
      // Covered by half its area, on a 4 by 4 grid, so flanks fall on whole pixels evenly as the shape turns.
      let hits = 0;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) hits += +body(x + (i + 0.5) / 4 - 0.5 - c, y + (j + 0.5) / 4 - 0.5 - c);
      solid[y * d + x] = +(hits >= 8);
    }
    // No spurs: a pixel held by one neighbour (a tooth's tip caught by a corner) goes.
    const held = (x: number, y: number) => +(solid[y * d + x - 1] === 1) + +(solid[y * d + x + 1] === 1) + +(y > 0 && solid[(y - 1) * d + x] === 1) + +(y < d - 1 && solid[(y + 1) * d + x] === 1);
    for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) if (solid[y * d + x] && held(x, y) < 2) solid[y * d + x] = 0;
    // The holes: a round stamp 5 across, on the pixel nearest each hole's middle.
    for (let j = 0; j < g.holes; j++) {
      const ha = turn + (Math.PI / g.holes) * (1 + 2 * j);
      const hx = c + Math.round(rh * Math.cos(ha)), hy = c + Math.round(rh * Math.sin(ha));
      for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) if (Math.abs(u) + Math.abs(v) < 4) solid[(hy + v) * d + hx + u] = 0;
    }
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < d && y < d && solid[y * d + x] === 1;
    const edge = (x: number, y: number) => inside(x, y) && !(inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1));
    const tones = new Int8Array(d * d).fill(-1);
    for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
      if (!inside(x, y)) continue;
      const rr = Math.hypot(x - c, y - c);
      if (!edge(x, y)) {
        tones[y * d + x] = Math.abs(rr - groove) < 0.6 ? 3 : Math.abs(rr - 3.2) < 0.6 ? 1 : 2;
        continue;
      }
      // An edge lit by how it faces the upper west, its facing taken from the open pixels round it: rim, teeth and
      // holes alike, whatever the angle.
      let nx = 0, ny = 0;
      for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) if ((u || v) && !inside(x + u, y + v)) { nx += u / (u * u + v * v); ny += v / (u * u + v * v); }
      const facing = (-nx - ny) / (Math.hypot(nx, ny) * Math.SQRT2 || 1);
      tones[y * d + x] = facing > 0.2 ? 1 : facing < -0.3 ? 4 : 3;
    }
    for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
      let t = tones[y * d + x];
      if (t < 0) continue;
      // A lone pixel of its tone on the rim (where the light turns, or a tooth's corner) takes its neighbours' along it.
      if (edge(x, y)) {
        const near: number[] = [], along: number[] = [];
        for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
          if (!(u || v) || !inside(x + u, y + v)) continue;
          near.push(tones[(y + v) * d + x + u]);
          if (edge(x + u, y + v)) along.push(tones[(y + v) * d + x + u]);
        }
        const from = along.length ? along : near, count = (k: number) => from.filter(n => n === k).length;
        if (!near.includes(t)) t = [1, 3, 4].reduce((best, k) => (count(k) > count(best) ? k : best), from[0] ?? t);
      }
      r.set(x, y, at(ramp, t));
    }
    // The axle in its bore.
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) r.set(c + u, c + v, u || v ? DARK[2] : DARK[4]);
    return r;
  });
}

/**
 * The lever: a boss in its slot, an iron arm to a red knob `len` out, swinging `swing` either side of level from up to
 * thrown down. It turns in the front's plane, as the projection draws the front square on: an arm turning out of it
 * would fold onto its boss halfway. Each frame is sized to the whole swing, the boss's middle at (`ox`, `oy`); there
 * are enough frames that the knob steps a pixel at a time.
 */
export const LEVER = (() => {
  const len = 10, swing = Math.PI / 3, hub = 5, knob = 4;
  const ox = (hub - 1) / 2, oy = Math.ceil(len * Math.sin(swing) + knob / 2) + 1;
  return { len, swing, hub, knob, ox, oy, w: ox + Math.ceil(len + knob / 2) + 2, h: 2 * oy + 1, frames: Math.ceil(2 * swing * len) + 1 };
})();
/** The knob's ball in TERRA's steps, lit from above and the west the same at every angle. */
const KNOB = ['.01.', '1012', '1223', '.33.'];

/** The lever at `n` angles from up (0) to thrown down (n - 1). */
export function leverFrames(n = LEVER.frames): Raster[] {
  const { len, swing, hub, knob, ox, oy, w, h } = LEVER;
  return Array.from({ length: n }, (_, k) => {
    const a = (2 * (k / (n - 1)) - 1) * swing, b = Math.abs(a), up = a < 0, r = new Raster(w, h);
    const cos = Math.cos(b), sin = Math.sin(b);
    // The arm's line, worked out pointing down and mirrored up, so the two halves of the throw match.
    const arm: [number, number][] = [];
    for (let y = oy; y < h; y++) for (let x = ox; x < w; x++) {
      const px = x - ox, py = y - oy, along = px * cos + py * sin;
      if (along > 0 && along <= len && onStroke(pxDist(-px * sin + py * cos, -sin, cos))) arm.push([x, up ? 2 * oy - y : y]);
    }
    // Lit along its top: a second line under it, or beside it once steep, on the side away from the light.
    const [sx, sy] = sin > cos ? [up ? 1 : -1, 0] : [0, 1];
    for (const [x, y] of arm) r.set(x + sx, y + sy, IRON[4]);
    for (const [x, y] of arm) r.set(x, y, IRON[1]);
    disc(r, ox - (hub - 1) / 2, oy - (hub - 1) / 2, hub, (x, y, u, v) => {
      if (!discEdge(hub, x, y)) return IRON[2];
      const lit = u + 2 * v;
      return lit < -0.5 ? IRON[0] : lit > 0.5 ? IRON[5] : IRON[2];
    });
    // The knob, its top-left on whole pixels from its middle, mirrored up as the arm is.
    const kx = Math.round(ox + 0.5 + len * cos - knob / 2), ky = Math.round(oy + 0.5 + len * sin - knob / 2);
    const top = up ? 2 * oy - (ky + knob - 1) : ky;
    KNOB.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') r.set(kx + x, top + y, TERRA[+c]); }));
    return r;
  });
}

/** The piston's rod, 5 wide, with a crosshead: drawn `len` long out of its cylinder. */
export function pistonRod(len: number): Raster {
  const r = new Raster(9, len + 4);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 9; x++) r.set(x, y, y === 0 ? GOLD[1] : x < 4 ? GOLD[2] : GOLD[4]);
  for (let y = 3; y < len + 4; y++) for (let x = 2; x <= 6; x++) r.set(x, y, x === 2 ? IRON[0] : x === 3 ? IRON[1] : x === 6 ? IRON[4] : IRON[2]);
  return r;
}

/** Bulbs of the machine's lamps, 5 across: dark, or lit red or green. */
export function lampBulb(colour: 'pass' | 'fail' | 'off'): Raster {
  const r = new Raster(5, 5), ramp = colour === 'pass' ? GREEN : colour === 'fail' ? TERRA : IRON;
  disc(r, 0, 0, 5, (_x, _y, u, v) => {
    if (colour === 'off') return at(IRON, 4 + (u + v) * 0.5);
    if (colour === 'pass') return u + v < -0.6 ? GREEN[5] : u + v < 0.4 ? GREEN[4] : GREEN[3];
    return u + v < -0.6 ? TERRA[0] : u + v < 0.4 ? TERRA[1] : TERRA[2];
  });
  void ramp;
  return r;
}

/** A jagged arc of electricity from (x0, y0) to (x1, y1), in a raster `w` by `h`: a white core with a violet fringe. */
export function arc(w: number, h: number, x0: number, y0: number, x1: number, y1: number, seed: number, jag = 3): Raster {
  const r = new Raster(w, h), n = Math.max(4, Math.round(Math.hypot(x1 - x0, y1 - y0) / 4));
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, off = i === 0 || i === n ? 0 : (hash(i, seed, 13) - 0.5) * 2 * jag;
    const nx = -(y1 - y0), ny = x1 - x0, l = Math.hypot(nx, ny) || 1;
    pts.push([x0 + (x1 - x0) * t + (nx / l) * off, y0 + (y1 - y0) * t + (ny / l) * off]);
  }
  const core: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], m = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
    for (let s = 0; s <= m; s++) core.push([Math.round(ax + ((bx - ax) * s) / m), Math.round(ay + ((by - ay) * s) / m)]);
  }
  for (const [x, y] of core) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (r.get(x + dx, y + dy) < 0) r.set(x + dx, y + dy, VIOLET[4], 170);
  for (const [x, y] of core) r.set(x, y, 0xffffff);
  return r;
}

/** Floor props' and the shelves' glassware, despeckled where noise cut it. */
export function cleanSpecks(r: Raster) {
  const labels = new Int32Array(r.w * r.h);
  for (let i = 0; i < r.w * r.h; i++) labels[i] = r.alpha[i] ? r.rgb[i] : -1;
  despeckle(labels, r.w, r.h, 2);
  for (let i = 0; i < r.w * r.h; i++) if (labels[i] >= 0) r.rgb[i] = labels[i];
}
