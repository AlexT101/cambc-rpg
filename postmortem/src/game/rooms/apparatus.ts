import { hash } from '../noise';
import { despeckle, ellipseRows, inEllipse, pxDist, Raster, ringCount } from '../pixelart';
import { BLUE, BRONZE, DARK, GOLD, MARBLE, SLATE, STONE, TERRA } from './amphitheatre';
import { WOOD } from './chamber';

/**
 * The lab's props, painted in code one texel to an art pixel (the ground's 25 a tile): glassware for the benches and
 * shelves, crates and a barrel, a Tesla coil, hanging lamps, and the machine at the room's middle with the parts that
 * move while it runs (gears, a piston, a gauge's needle, a lever, the liquid in its vat, tube and flask). Light comes
 * from the upper west, as on the islands; the light map darkens it all after.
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

/**
 * The machine, its static body 121 by 136, anchored at its foot's middle (60, 135): a riveted iron cabinet with a
 * gauge, two lamps and a lever on its front; on its top a glass vat of the gems' essence between copper caps with two
 * electrodes over it, a plate of gears to the west with a flue behind, a piston and a tube coiling down into a flask
 * to the east. `MACHINE` gives where its moving parts go, in the body's pixels.
 */
export const MACHINE = {
  w: 121, h: 136, c: 60,
  /** The cabinet: its top surface's rows and its front face's. */
  top: { y0: 72, y1: 107 }, front: { y0: 108, y1: 135 },
  gauge: { x: 60, y: 121, d: 23 },
  lamps: [{ x: 33, y: 118, colour: 'fail' as const }, { x: 87, y: 118, colour: 'pass' as const }],
  lever: { x: 104, y: 113 },
  /** The vat: glass from row y0 to y1, x from x0 to x1 (inclusive), its liquid's surface at `level` (row). */
  vat: { x0: 44, x1: 76, y0: 30, y1: 86, level: 40 },
  electrodes: [{ x: 52, y: 6 }, { x: 68, y: 6 }],
  gears: [{ x: 25, y: 46, d: 31, teeth: 12 }, { x: 10, y: 66, d: 19, teeth: 8 }],
  piston: { x: 90, y0: 60, y1: 84 },
  flask: { x: 108, y: 88, d: 17 },
  flue: { x: 7, y: 6 },
};

const CAB = { x0: 2, x1: 118 };

export interface MachineArt {
  body: Raster;
  /** The vat's glass over its liquid: highlights, a bead of condensation. */
  vatFront: Raster;
  /** The tube's inside, as pixels in order along it from the vat to the flask. */
  tube: [number, number][];
  /** The flask's inside, bottom row first. */
  flask: [number, number][][];
}

export function machine(): MachineArt {
  const { w, h, c, top, front, vat, gauge, flask, piston, flue } = MACHINE;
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
    // Its front: a lit lip, a plate inset with rivets, a dark kick at its foot.
    const fy = y - front.y0, fx = x - CAB.x0, fw = CAB.x1 - CAB.x0;
    let col: number;
    if (fy === 0) col = IRON[0];
    else if (fy === 1) col = IRON[2];
    else if (fy >= 25) col = fy === 25 ? IRON[4] : IRON[6];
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
  // Feet at its corners.
  for (const x0 of [CAB.x0 + 2, CAB.x1 - 9]) for (let x = x0; x < x0 + 8; x++) r.set(x, front.y1, x < x0 + 3 ? IRON[3] : IRON[5]);
  // A vent grille in the front's west half.
  for (let k = 0; k < 4; k++) for (let x = 10; x < 24; x++) { r.set(x, front.y0 + 8 + 3 * k, DARK[3]); r.set(x, front.y0 + 9 + 3 * k, IRON[2]); }
  // The lever's slot.
  for (let y = front.y0 + 4; y < front.y0 + 20; y++) for (let x = 101; x < 108; x++) r.set(x, y, x === 101 || y === front.y0 + 4 ? DARK[2] : x === 107 ? IRON[2] : DARK[3]);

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

  // ------------------------------------------------ on top: the gear plate and the flue
  // A riveted plate stood at the top's back, west of the vat, carrying the gears.
  for (let y = 30; y < top.y0 + 14; y++) for (let x = 0; x < 40; x++) {
    const edge = x === 0 || x === 39 || y === 30;
    const cut = x > 32 && y < 46;
    if (cut) continue;
    r.set(x, y, edge ? (x === 0 || y === 30 ? IRON[1] : IRON[4]) : (y >= top.y0 + 10 ? IRON[4] : IRON[3]));
  }
  // The flue, a copper pipe up from behind the plate, its cap.
  for (let y = flue.y + 3; y < 30; y++) for (let x = flue.x - 3; x <= flue.x + 3; x++) r.set(x, y, at(BRONZE, x < flue.x - 1 ? 1 : x < flue.x + 2 ? 2 : 4) );
  for (let x = flue.x - 5; x <= flue.x + 5; x++) { r.set(x, flue.y, x < flue.x ? BRONZE[1] : BRONZE[3]); r.set(x, flue.y + 1, BRONZE[2]); r.set(x, flue.y + 2, BRONZE[4]); }
  for (let x = flue.x - 2; x <= flue.x + 2; x++) r.set(x, flue.y - 1, DARK[3]);
  // Axles for the gears: brass bosses, drawn under them.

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

  // ------------------------------------------------ the piston's cylinder
  for (let y = piston.y0; y <= piston.y1; y++) for (let x = piston.x - 6; x <= piston.x + 6; x++) {
    const u = x - piston.x;
    const band = y === piston.y0 || y === piston.y0 + 1 || y === piston.y1 - 1;
    r.set(x, y, band ? at(BRONZE, u < -3 ? 1 : u < 2 ? 2 : 4) : at(IRON, u < -4 ? 1 : u < 0 ? 2 : u < 4 ? 3 : 4));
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

  // ------------------------------------------------ the vat's glass, over its liquid
  const vatFront = new Raster(w, h);
  for (let y = vat.y0; y <= vat.y1; y++) {
    vatFront.set(vat.x0 + 3, y, GLASS.spec, y % 9 === 4 ? 0 : 150);
    vatFront.set(vat.x0 + 4, y, GLASS.lit, 90);
    vatFront.set(vat.x1 - 3, y, GLASS.lit, 60);
  }
  // Grime on the glass, low down, and a crack across it to the east.
  for (let y = vat.y1 - 5; y <= vat.y1; y++) for (let x = vat.x0 + 1; x < vat.x1; x++) if (hash(x, y, 31) < 0.5 - (vat.y1 - y) * 0.08) vatFront.set(x, y, STONE[7], 120);
  for (let k = 0; k < 9; k++) vatFront.set(vat.x1 - 2 - k, vat.y0 + 14 + Math.round(k * 0.6 + Math.sin(k) * 0.6), GLASS.lit, 200);
  // The disc's edge rows hold no inside: drop the gaps they leave.
  return { body: r, vatFront, tube, flask: flaskInside.filter(row => row) };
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

/** A gear `d` across with `teeth` (a multiple of 4), turned `turn` of a tooth: brass, a hub and four holes. */
export function gearFrames(d: number, teeth: number, n: number, ramp: number[]): Raster[] {
  teeth = ringCount(teeth);
  const c = (d - 1) / 2, outer = d / 2 - 0.25, root = outer - 2.5, pitch = (2 * Math.PI) / teeth;
  return Array.from({ length: n }, (_, k) => {
    const turn = (k / n) * pitch, r = new Raster(d, d);
    const inside = (x: number, y: number) => {
      let hits = 0;
      // Four samples a pixel, so a tooth's flanks fall on whole pixels as its shape turns.
      for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const px = x + sx - 0.5 - c, py = y + sy - 0.5 - c, rr = Math.hypot(px, py), a = Math.atan2(py, px) - turn;
        const f = (((a / pitch) % 1) + 1) % 1, tooth = Math.abs(f - 0.5) < 0.24;
        // Four holes through the web on big gears, turning with it.
        const hole = d > 24 && [0, 1, 2, 3].some(j => {
          const ha = turn + Math.PI / 4 + (j * Math.PI) / 2;
          return Math.hypot(px - Math.cos(ha) * c * 0.5, py - Math.sin(ha) * c * 0.5) < c * 0.17;
        });
        if (rr <= (tooth ? outer : root) && rr > 1.6 && !hole) hits++;
      }
      return hits >= 2;
    };
    for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
      if (!inside(x, y)) continue;
      const px = x - c, py = y - c, rr = Math.hypot(px, py);
      const edge = !(inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1));
      // Lit from the upper west: the rim by its facing, the web flat, a groove ring.
      const facing = rr > 0 ? (-px - py) / (rr * Math.SQRT2) : 0;
      const tone = edge ? (facing > 0.2 ? 1 : facing < -0.3 ? 4 : 3) : Math.abs(rr - root + 1.2) < 0.6 ? 3 : Math.abs(rr - 3.2) < 0.6 ? 1 : 2;
      r.set(x, y, at(ramp, tone));
    }
    // The hub's pin.
    r.set(Math.floor(c), Math.floor(c), DARK[3]);
    return r;
  });
}

/** The lever at `n` angles from up (0) to thrown down (1): an iron arm out of its slot with a red knob. */
export function leverFrames(n: number): Raster[] {
  const w = 17, h = 17, ox = 3, oy = 13;
  return Array.from({ length: n }, (_, k) => {
    const t = k / (n - 1), a = -1.05 + t * 1.9, r = new Raster(w, h), len = 11;
    const sx = Math.cos(a), sy = Math.sin(a);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x - ox, py = y - oy, along = px * sx + py * sy, f = -px * sy + py * sx;
      if (along >= 0 && along <= len && onStrokeAt(f, -sy, sx)) r.set(x, y, along < 3 ? IRON[3] : IRON[1]);
    }
    const kx = Math.round(ox + sx * (len + 1)), ky = Math.round(oy + sy * (len + 1));
    for (const [dx, dy, col] of [[0, 0, TERRA[1]], [1, 0, TERRA[2]], [0, 1, TERRA[2]], [1, 1, TERRA[3]], [-1, 0, TERRA[2]], [0, -1, TERRA[1]], [1, -1, TERRA[2]], [-1, 1, TERRA[3]]] as const) r.set(kx + dx, ky + dy, col);
    r.set(ox, oy, IRON[0]); r.set(ox + 1, oy, IRON[2]); r.set(ox, oy + 1, IRON[2]); r.set(ox + 1, oy + 1, IRON[4]);
    return r;
  });
}
const onStrokeAt = (f: number, fx: number, fy: number) => { const d = pxDist(f, fx, fy); return d >= -1 && d < 1; };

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
