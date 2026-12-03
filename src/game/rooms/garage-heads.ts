import { Raster } from '../pixelart';
import { BLUE, BRONZE, DARK, GOLD, TERRA } from './amphitheatre';
import { GEM } from './apparatus';
import { BENCH, CHROME, RED, YELLOW } from './garage';

/**
 * The shelf of heads: one for each of our main bots, west to east in the order they led, each dearer than the last.
 * A dented tin can with bolts for eyes; a box of primer-red sheet steel with portholes; a riveted brass dome with
 * lenses and gauges for ears; polished chrome with a visor lit across it; and gold, with gem eyes, a crest, on a
 * velvet cushion under a glass dome. Painted, lit from the upper west; each stands on its own foot, its middle column
 * `c`. `glow` the pixels that light themselves (eyes, the visor), and their colour.
 */
export interface Head { r: Raster; c: number; glow: { x: number; y: number }[]; light: number; name: string }

type Ramp = readonly number[];
const at = (ramp: Ramp, i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(i)))];

/** A shape filled by `inside`, shaded across by its facing (lit west), its edge a step dark on the east and foot. */
function body(r: Raster, x0: number, y0: number, w: number, h: number, inside: (u: number, v: number) => boolean, ramp: Ramp, base: number) {
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    if (!inside(u, v)) continue;
    const s = (u + 0.5) / w, edgeE = !inside(u + 1, v), edgeS = !inside(u, v + 1), edgeW = !inside(u - 1, v), edgeN = !inside(u, v - 1);
    let i = base + (s < 0.3 ? -1 : s > 0.72 ? 1 : 0);
    if (edgeE || edgeS) i++;
    if ((edgeW || edgeN) && !(edgeE || edgeS)) i--;
    r.set(x0 + u, y0 + v, at(ramp, i));
  }
}

/** The first: a tin can, dented, a seam up its side, bolts for eyes, a slot for a mouth, a bent wire for an antenna. */
function tinCan(): Head {
  const w = 15, h = 24, r = new Raster(w, h), x0 = 2, y0 = 7, bw = 11, bh = 15;
  const TIN = [0xe6e8e4, 0xc9ccc6, 0xa9ada6, 0x8a8e88, 0x6c706b, 0x4f534f];
  // A dent in its west shoulder.
  body(r, x0, y0, bw, bh, (u, v) => u >= 0 && v >= 0 && u < bw && v < bh && !(u === 0 && v < 3) && !(u === bw - 1 && v === 0), TIN, 2);
  // Its rims, top and foot, a step lit and dark.
  for (let u = 1; u < bw - 1; u++) { r.set(x0 + u, y0, TIN[1]); r.set(x0 + u, y0 + bh - 1, TIN[4]); }
  for (let v = 2; v < 6; v++) r.set(x0 + 1, y0 + v, TIN[3]);
  // The seam.
  for (let v = 1; v < bh - 1; v++) r.set(x0 + 8, y0 + v, TIN[3]);
  // Rust weeping from under one bolt.
  for (const [u, v] of [[3, 7], [3, 8], [4, 9], [3, 10]]) r.set(x0 + u, y0 + v, BRONZE[3]);
  // Bolts for eyes: hex heads, a glint.
  for (const ex of [3, 7]) { r.set(x0 + ex, y0 + 4, DARK[2]); r.set(x0 + ex + 1, y0 + 4, DARK[1]); r.set(x0 + ex, y0 + 5, DARK[1]); r.set(x0 + ex + 1, y0 + 5, DARK[3]); }
  r.set(x0 + 3, y0 + 4, 0xf2f4f0);
  // The mouth: a slot.
  for (let u = 3; u < 8; u++) r.set(x0 + u, y0 + 10, DARK[3]);
  // The antenna: a bent wire from its top, a blob of solder at its tip.
  for (const [x, y] of [[8, 6], [8, 5], [9, 4], [9, 3], [10, 2], [11, 2], [12, 1]]) r.set(x, y, TIN[3]);
  r.set(12, 0, RED[2]); r.set(13, 0, RED[3]);
  // Stands on the bare shelf: a shadow under it.
  for (let u = 1; u < bw - 1; u++) r.set(x0 + u, h - 2, DARK[2]);
  return { r, c: x0 + 5, glow: [], light: 0, name: 'aphelios' };
}

/** The second: a box of sheet steel in red primer, riveted at its corners, portholes for eyes, a grille for a mouth. */
function primerBox(): Head {
  const w = 19, h = 24, r = new Raster(w, h), x0 = 2, y0 = 5, bw = 15, bh = 15;
  const PRIMER = [TERRA[1], TERRA[2], TERRA[3], 0x75352a, TERRA[4], TERRA[5]];
  body(r, x0, y0, bw, bh, (u, v) => u >= 0 && v >= 0 && u < bw && v < bh, PRIMER, 2);
  // Its top lit, the lid's seam.
  for (let u = 0; u < bw; u++) { r.set(x0 + u, y0, PRIMER[0]); r.set(x0 + u, y0 + 3, PRIMER[3]); }
  // Ear cans on its sides.
  for (const [ex, k] of [[0, 1], [w - 2, 4]] as const) for (let v = 7; v < 12; v++) { r.set(ex, y0 + v - 2, CHROME[k]); r.set(ex + 1, y0 + v - 2, CHROME[k + 1]); }
  // Rivets at its corners.
  for (const [u, v] of [[1, 1], [bw - 2, 1], [1, bh - 2], [bw - 2, bh - 2]]) r.set(x0 + u, y0 + v, u < 4 ? PRIMER[0] : PRIMER[1]);
  // Portholes: chrome rings round dim yellow glass.
  const glow: Head['glow'] = [];
  for (const ex of [4, 10]) {
    for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
      const d = Math.hypot(u, v);
      if (d > 2.5) continue;
      const x = x0 + ex + u, y = y0 + 7 + v;
      if (d > 1.5) r.set(x, y, u + v < 0 ? CHROME[1] : CHROME[4]);
      else { r.set(x, y, u < 0 && v < 0 ? YELLOW[0] : YELLOW[2]); glow.push({ x, y }); }
    }
  }
  // The grille: three slats.
  for (let k = 0; k < 3; k++) for (let u = 4; u < 11; u++) r.set(x0 + u, y0 + 11 + k, k % 2 ? PRIMER[4] : DARK[2]);
  // On a folded rag.
  for (let u = 0; u < bw + 2; u++) { r.set(x0 - 1 + u, h - 4, 0xc9bfa8); r.set(x0 - 1 + u, h - 3, 0xb4a88f); r.set(x0 - 1 + u, h - 2, 0x968a72); }
  return { r, c: x0 + 7, glow, light: 0.25, name: 'hyperion' };
}

/** The third: a riveted brass dome, blue lenses for eyes, gauges for ears, a vent for a mouth, on an oak block. */
function brassDome(): Head {
  const w = 21, h = 24, r = new Raster(w, h), x0 = 3, y0 = 2, bw = 15, bh = 15;
  const dome = (u: number, v: number) => {
    if (u < 0 || v < 0 || u >= bw || v >= bh) return false;
    if (v < 7) return Math.hypot((u + 0.5 - bw / 2) / (bw / 2), (v + 0.5 - 7) / 7) < 1;
    return v < bh - 1 || (u > 1 && u < bw - 2);
  };
  body(r, x0, y0, bw, bh, dome, BRONZE, 1);
  // Bands of rivets round it.
  for (const v of [7, 12]) for (let u = 1; u < bw - 1; u++) r.set(x0 + u, y0 + v, u % 3 === 1 ? BRONZE[0] : at(BRONZE, u < bw / 2 ? 2 : 3));
  // A highlight on the dome's upper west.
  r.set(x0 + 4, y0 + 2, GOLD[0]); r.set(x0 + 5, y0 + 2, GOLD[0]); r.set(x0 + 4, y0 + 3, GOLD[1]);
  // Lenses.
  const glow: Head['glow'] = [];
  for (const ex of [4, 10]) {
    for (let v = -2; v <= 1; v++) for (let u = -1; u <= 2; u++) {
      const x = x0 + ex + u - 1, y = y0 + 9 + v;
      const rim = v === -2 || v === 1 || u === -1 || u === 2;
      if (rim) r.set(x, y, v === -2 ? BRONZE[0] : BRONZE[4]);
      else { r.set(x, y, u === 0 && v === -1 ? BLUE[0] : BLUE[2]); glow.push({ x, y }); }
    }
  }
  // The vent.
  for (let u = 5; u < 10; u++) r.set(x0 + u, y0 + 13, BRONZE[5]);
  // Gauges for ears: a cream face, a needle.
  for (const [ex, lit] of [[x0 - 2, true], [x0 + bw - 1, false]] as const) for (let v = 0; v < 4; v++) for (let u = 0; u < 3; u++) {
    const edge = u === 0 || v === 0 || u === 2 || v === 3;
    r.set(ex + u, y0 + 7 + v, edge ? (lit ? BRONZE[1] : BRONZE[4]) : u === 1 && v === 1 ? DARK[2] : 0xf3e7c4);
  }
  // On a block of oak.
  for (let v = 0; v < 5; v++) for (let u = 0; u < bw + 2; u++) r.set(x0 - 1 + u, h - 6 + v, v === 0 ? BENCH[1] : u === 0 ? BENCH[2] : u === bw + 1 || v === 4 ? BENCH[5] : BENCH[3]);
  return { r, c: x0 + 7, glow, light: 0.3, name: 'astraeus' };
}

/** The fourth: polished chrome, rounded, a visor lit cyan across its face, two antennae with tips, on a turned stand. */
function chromeVisor(): Head {
  const w = 21, h = 24, r = new Raster(w, h), x0 = 2, y0 = 3, bw = 17, bh = 14;
  const shape = (u: number, v: number) => u >= 0 && v >= 0 && u < bw && v < bh && Math.hypot(Math.max(0, Math.abs(u + 0.5 - bw / 2) - 4) / 4.5, Math.max(0, Math.abs(v + 0.5 - bh / 2) - 3) / 4) < 1;
  body(r, x0, y0, bw, bh, shape, CHROME, 2);
  // Chrome: a hard highlight and a dark band of reflection.
  for (let u = 3; u < 7; u++) r.set(x0 + u, y0 + 2, CHROME[0]);
  for (let u = 2; u < bw - 2; u++) if (shape(u, 11)) r.set(x0 + u, y0 + 11, u < 6 ? CHROME[3] : CHROME[4]);
  // The visor: a band of cyan, its upper edge brightest.
  const glow: Head['glow'] = [];
  for (let u = 2; u < bw - 2; u++) for (let v = 5; v < 8; v++) {
    const x = x0 + u, y = y0 + v;
    r.set(x, y, v === 5 ? 0xd8fbff : v === 6 ? 0x7fe6f2 : 0x3fb6cc);
    glow.push({ x, y });
  }
  // Antennae, a lamp at each tip.
  for (const [ax, dx] of [[x0 + 3, -1], [x0 + bw - 4, 1]] as const) {
    for (let k = 0; k < 3; k++) r.set(ax + (k === 2 ? dx : 0), y0 - 1 - k, CHROME[3]);
    r.set(ax + dx, y0 - 4 + 0, RED[1]);
    glow.push({ x: ax + dx, y: y0 - 4 });
  }
  // The neck and a turned steel stand.
  for (let v = 0; v < 2; v++) for (let u = 6; u < 11; u++) r.set(x0 + u, y0 + bh + v, u < 8 ? CHROME[3] : CHROME[4]);
  for (let v = 0; v < 5; v++) {
    const half = v < 2 ? 3 : v < 4 ? 5 : 7;
    for (let u = -half; u <= half; u++) r.set(x0 + 8 + u, h - 6 + v, v === 4 ? CHROME[5] : u < -half / 3 ? CHROME[1] : u > half / 2 ? CHROME[4] : CHROME[2]);
  }
  return { r, c: x0 + 8, glow, light: 0.55, name: 'ocean' };
}

/**
 * The fifth: gold, its face sleek, its eyes the gems' pink, a crest down its crown, inlay round its jaw; on a velvet
 * cushion with tassels, under a glass dome. The dome's glass is drawn as its outline and a highlight, so it reads
 * without hiding the head.
 */
function goldGem(): Head {
  const w = 25, h = 30, r = new Raster(w, h), cx = 12, x0 = cx - 7, y0 = 7, bw = 15, bh = 14;
  const VELVET = [0x8e5ab0, 0x744596, 0x5c3479, 0x45265e, 0x311b44];
  // The cushion, plump, a tassel at each corner.
  for (let v = 0; v < 4; v++) for (let u = -10; u <= 10; u++) {
    if (Math.abs(u) > 10 - (v === 0 || v === 3 ? 1 : 0)) continue;
    r.set(cx + u, h - 7 + v, v === 0 ? VELVET[0] : u < -4 ? VELVET[1] : u > 5 || v === 3 ? VELVET[3] : VELVET[2]);
  }
  for (const tx of [cx - 10, cx + 10]) { r.set(tx, h - 4, GOLD[2]); r.set(tx, h - 3, GOLD[3]); }
  // The head: a shield-like face narrowing to the chin.
  const shape = (u: number, v: number) => {
    if (u < 0 || v < 0 || u >= bw || v >= bh) return false;
    const half = v < 8 ? bw / 2 - (v < 2 ? 2 - v : 0) * 1.5 : bw / 2 - (v - 7) * 0.75;
    return Math.abs(u + 0.5 - bw / 2) < half;
  };
  body(r, x0, y0, bw, bh, shape, GOLD, 2);
  // The crest down its crown.
  for (let v = -3; v < 3; v++) { r.set(cx, y0 + v, v < 0 ? GOLD[0] : GOLD[1]); if (v > -2) r.set(cx + 1, y0 + v, GOLD[3]); }
  // Inlay: a line round the jaw in bronze, a highlight on the brow.
  for (let u = 2; u < bw - 2; u++) if (shape(u, 10) && shape(u, 11)) r.set(x0 + u, y0 + 10, BRONZE[3]);
  for (let u = 3; u < 7; u++) r.set(x0 + u, y0 + 2, GOLD[0]);
  // Gem eyes: faceted, lit pink.
  const glow: Head['glow'] = [];
  for (const ex of [4, 9]) for (const [u, v, k] of [[0, 0, 5], [1, 0, 4], [0, 1, 4], [1, 1, 3], [-1, 1, 3], [2, 1, 3]] as const) {
    const x = x0 + ex + u, y = y0 + 6 + v;
    r.set(x, y, GEM[k]);
    glow.push({ x, y });
  }
  // A gem at its brow.
  r.set(cx, y0 + 3, GEM[5]); glow.push({ x: cx, y: y0 + 3 });
  // The neck, into the cushion.
  for (let v = 0; v < 2; v++) for (let u = -3; u <= 3; u++) r.set(cx + u, y0 + bh + v, u < 0 ? GOLD[2] : GOLD[3]);
  // The glass dome: its outline in pale blue, a highlight down its west side.
  const dr = 11, dy = h - 8;
  for (let a = 0; a <= 64; a++) {
    const t = (a / 64) * Math.PI, x = Math.round(cx + Math.cos(t) * dr), y = Math.round(dy - Math.sin(t) * (dr + 6));
    if (y >= 0 && r.get(x, y) < 0) r.set(x, y, BLUE[1], 150);
  }
  for (let v = 0; v < 6; v++) r.set(cx - 8, dy - 8 - v, 0xffffff, 200);
  // Its base ring.
  for (let u = -dr - 1; u <= dr + 1; u++) { r.set(cx + u, h - 3, u < 0 ? CHROME[2] : CHROME[3]); r.set(cx + u, h - 2, CHROME[4]); }
  return { r, c: cx, glow, light: 0.9, name: 'charybdis' };
}

export function heads(): Head[] {
  return [tinCan(), primerBox(), brassDome(), chromeVisor(), goldGem()];
}
