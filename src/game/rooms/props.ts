import type { Frame } from '../atlas';
import { periodicFbm } from '../noise';
import { despeckle, ellipseRows, inEllipse, Raster } from '../pixelart';
import { BRONZE, DARK, GOLD, MARBLE, TERRA } from './amphitheatre';

/**
 * Props painted in code, one texel to an art pixel. Each is drawn symmetric in form and lit from the west after.
 * Odd-width props are anchored on their middle texel's left edge, even-width ones on the edge between their middle
 * texels: `placeX` puts either on the art grid, mirror images on mirror-image pixels.
 */

/** Where a prop's anchor goes for a point `v` art pixels across: the pixel holding it for odd widths, its nearest edge for even. */
export const placeX = (v: number, width: number) => (width % 2 ? Math.floor(v) : Math.round(v));
/** A prop's anchor column: its middle texel's left edge, or the edge between its middle two. */
export const middle = (width: number) => Math.floor(width / 2);

/** A bronze brazier on a tripod, 13 by 16 art pixels, its feet's middle at (6, 15). */
export function brazier(): Raster {
  const r = new Raster(13, 16), c = 6;
  // Coals in the bowl, under where the fire stands.
  for (let x = 3; x <= 9; x++) r.set(x, 3, BRONZE[5]);
  // The lip: lit along its west half, a glint on it.
  for (let x = 0; x <= 12; x++) r.set(x, 4, x === 0 || x === 12 ? GOLD[3] : x < 3 ? GOLD[1] : x < 5 ? GOLD[0] : x < c + 3 ? GOLD[1] : GOLD[2]);
  // The bowl: an ellipse's lower half, 11 wide, banded by its facing.
  const W = 11, H = 8, rows = ellipseRows(W, H);
  for (let y = 0; y < 4; y++) for (let x = 0; x < W; x++) {
    if (!inEllipse(rows, W, H, x, y + H / 2)) continue;
    const o = x - (W - 1) / 2, band = o < -2 ? 1 : o <= 1 ? 2 : 3;
    r.set(x + 1, 5 + y, BRONZE[band + (y === 3 ? 1 : 0)]);
  }
  // Its stem, then three legs: the middle one straight down, the outer two splayed in even runs of two.
  r.set(c, 9, BRONZE[3]);
  for (let y = 10; y < 16; y++) {
    const out = 1 + ((y - 10) >> 1);
    r.set(c - out, y, BRONZE[2]); r.set(c, y, BRONZE[3]); r.set(c + out, y, BRONZE[4]);
  }
  return r;
}

/** A fire's loop of frames, `w` by `h` art pixels (11 by 15 for a brazier), rising from its base's middle. */
const FLAME = [0xfff8d8, 0xffe27a, 0xffb43a, 0xf2702a, 0xb8361f];
export function flameFrames(n: number, seed: number, w = 11, h = 15): Raster[] {
  const mid = (w - 1) / 2;
  return Array.from({ length: n }, (_, f) => {
    const bands = new Int32Array(w * h).fill(-1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const up = (h - 1 - y) / (h - 1), width = (mid + 0.2) * (1 - up) ** 0.8 + 0.4;
      const d = Math.abs(x - mid) / width;
      if (d > 1.2) continue;
      // Noise scrolling up through one period over the loop, so the last frame runs into the first.
      const n0 = periodicFbm(x / 4, ((y + (f / n) * 8) / 4) * (15 / h) + seed, 2, seed, 3);
      const v = (1 - d) * (1.25 - up) + (n0 - 0.5) * 0.9 - up * 0.25;
      if (v < 0.08) continue;
      bands[y * w + x] = v > 0.75 ? 0 : v > 0.55 ? 1 : v > 0.36 ? 2 : v > 0.2 ? 3 : 4;
    }
    // A band's lone pixel is noise, not a lick of flame.
    despeckle(bands, w, h, 2);
    const r = new Raster(w, h);
    for (let i = 0; i < w * h; i++) if (bands[i] >= 0) r.set(i % w, (i / w) | 0, FLAME[bands[i]]);
    return r;
  });
}

/**
 * A torch, 6 art pixels wide, anchored at its middle (3): an iron cup on a wooden haft `haft` long, its top `y` 0.
 * `bracket`: a sconce's ring and arm, for one on a wall; otherwise a foot, for one standing. Unlit, the cup holds
 * charred pitch.
 */
export function torch(haft: number, bracket: boolean): Raster {
  const r = new Raster(6, haft + 5);
  for (let x = 0; x < 6; x++) r.set(x, 0, x === 0 ? BRONZE[3] : x === 5 ? BRONZE[5] : x < 3 ? DARK[3] : DARK[4]);
  for (let x = 0; x < 6; x++) r.set(x, 1, x < 2 ? BRONZE[3] : x < 4 ? BRONZE[4] : BRONZE[5]);
  for (let x = 1; x < 5; x++) r.set(x, 2, x < 3 ? BRONZE[4] : BRONZE[5]);
  for (let y = 3; y < 3 + haft; y++) { r.set(2, y, BRONZE[2]); r.set(3, y, BRONZE[4]); }
  if (bracket) {
    const y = 3 + Math.floor(haft * 0.45);
    for (let x = 1; x < 5; x++) r.set(x, y, x < 3 ? DARK[0] : DARK[2]);
    r.set(4, y + 1, DARK[2]);
  } else for (let x = 1; x < 5; x++) r.set(x, 3 + haft, x < 3 ? BRONZE[3] : BRONZE[5]);
  return r;
}

/** A hanging banner 9 by 27 art pixels: its colour bordered white, a gold disc, cut in a swallowtail. Hung from (4, 0). */
export function banner(color: number[]): Raster {
  const r = new Raster(9, 27);
  for (let x = 0; x < 9; x++) r.set(x, 0, GOLD[x < 4 ? 1 : 3]);
  for (let y = 1; y < 27; y++) for (let x = 0; x < 9; x++) {
    const o = Math.abs(x - 4);
    if (y > 21 && o < y - 21) continue;
    const edge = x === 0 || x === 8 || (y > 21 && o === y - 21), disc = Math.hypot(x - 4, y - 11) < 2.6;
    // The disc lit at its upper west.
    const c = edge ? MARBLE[x === 8 ? 3 : 1] : disc ? (x <= 4 && y <= 11 && Math.hypot(x - 4, y - 11) < 1.5 ? GOLD[0] : GOLD[2]) : y === 4 || y === 18 ? MARBLE[2] : color[x < 3 ? 2 : x < 6 ? 3 : 4];
    r.set(x, y, c);
  }
  return r;
}

const LETTERS: Record<string, string[]> = {
  P: ['11110', '10001', '11110', '10000', '10000'], A: ['01110', '10001', '11111', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001'], T: ['11111', '00100', '00100', '00100', '00100'],
  H: ['10001', '10001', '11111', '10001', '10001'], E: ['11111', '10000', '11110', '10000', '11111'],
  O: ['01110', '10001', '10001', '10001', '01110'], M: ['10001', '11011', '10101', '10001', '10001'],
  U: ['10001', '10001', '10001', '10001', '01110'], S: ['01111', '10000', '01110', '00001', '11110'],
};

/** A bronze tablet with a word cut in gold, odd in width so it centres on a pixel. */
export function tablet(word: string): Raster {
  const w = word.length * 6 + 7, h = 11, r = new Raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
    r.set(x, y, edge ? (x === 0 || y === 0 ? BRONZE[1] : BRONZE[4]) : BRONZE[2]);
  }
  // Cut letters: each casts a dark edge down and to the east, then the gold goes on top.
  const letters = (dx: number, c: number) => [...word].forEach((ch, n) => LETTERS[ch].forEach((row, y) => [...row].forEach((bit, x) => {
    if (bit === '1') r.set(4 + n * 6 + x + dx, 3 + y + dx, c);
  })));
  letters(1, BRONZE[4]);
  letters(0, GOLD[1]);
  return r;
}

/**
 * The loge's canopy: slim gold columns at its corners and a striped awning, `w` art pixels wide (odd, to centre on
 * the room's axis); the front columns stand `depth` art pixels in front of the back ones and `tall` high. Anchored
 * at the front columns' feet, at its middle.
 */
export function canopy(w: number, depth: number, tall: number): Raster {
  const h = tall + depth + 8, r = new Raster(w, h), c = (w - 1) / 2;
  const frontFoot = h - 1, backFoot = h - 1 - depth, roofFront = frontFoot - tall, roofBack = backFoot - tall;
  for (const [x, foot, top] of [[2, backFoot, roofBack], [w - 3, backFoot, roofBack], [1, frontFoot, roofFront], [w - 2, frontFoot, roofFront]] as const)
    for (let y = top; y <= foot; y++) { r.set(x - 1, y, GOLD[1]); r.set(x, y, GOLD[2]); r.set(x + 1, y, GOLD[4]); }
  for (let y = roofBack - 3; y <= roofFront; y++) for (let x = 0; x < w; x++) {
    // Stripes five wide, one centred on the axis.
    const f = (y - (roofBack - 3)) / Math.max(1, roofFront - (roofBack - 3)), stripe = Math.floor((Math.abs(x - c) + 2.5) / 5) % 2, light = 1 - f;
    r.set(x, y, stripe ? TERRA[light > 0.5 ? 2 : 3] : MARBLE[light > 0.5 ? 1 : 3]);
  }
  // A scalloped valance, its scallops mirrored about the axis.
  for (let x = 0; x < w; x++) {
    const o = Math.abs(x - c) % 4;
    r.set(x, roofFront + 1, GOLD[1]);
    if (o !== 2) r.set(x, roofFront + 2, GOLD[2]);
    if (o === 0) r.set(x, roofFront + 3, GOLD[3]);
  }
  return r;
}

/**
 * A character's frame recut in marble at `scale` of its size, on its own (the characters') grid: each pixel takes
 * the share of the frame it covers, solid where at least half is, its light averaged and set on the marble ramp,
 * its outline kept dark, and lone pixels folded into their neighbours. Resampling nearest-neighbour instead would
 * drop and double the frame's pixels unevenly.
 */
export function statue(frame: Frame, scale: number): { raster: Raster; ax: number; ay: number } {
  const src = frame.texture.source.resource as CanvasImageSource, f = frame.texture.frame;
  const c = document.createElement('canvas');
  c.width = f.width; c.height = f.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, f.x, f.y, f.width, f.height, 0, 0, f.width, f.height);
  const d = ctx.getImageData(0, 0, f.width, f.height).data;
  const w = Math.round(f.width * scale), h = Math.round(f.height * scale), sx = f.width / w, sy = f.height / h;
  const idx = new Int32Array(w * h).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let cover = 0, lum = 0, area = 0;
    for (let v = Math.floor(y * sy); v < Math.ceil((y + 1) * sy); v++) for (let u = Math.floor(x * sx); u < Math.ceil((x + 1) * sx); u++) {
      const a = (Math.min(u + 1, (x + 1) * sx) - Math.max(u, x * sx)) * (Math.min(v + 1, (y + 1) * sy) - Math.max(v, y * sy));
      if (a <= 0) continue;
      const i = (v * f.width + u) * 4, al = d[i + 3] / 255;
      area += a; cover += a * al; lum += a * al * (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    }
    if (cover / area < 0.5) continue;
    idx[y * w + x] = Math.max(0, Math.min(8, Math.round((1 - lum / cover) * 7.5 - 0.6)));
  }
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && idx[y * w + x] >= 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (solid(x, y) && !(solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1))) idx[y * w + x] = Math.max(idx[y * w + x], 6);
  despeckle(idx, w, h, 2, l => l >= 6);
  const raster = new Raster(w, h);
  for (let i = 0; i < w * h; i++) if (idx[i] >= 0) raster.set(i % w, (i / w) | 0, MARBLE[idx[i]]);
  return { raster, ax: Math.round(frame.anchorX * scale), ay: Math.round(frame.anchorY * scale) };
}

/** A pennant's loop of frames, 9 by 12 art pixels at the building's scale: a pole and a flag rippling off it. */
export function pennantFrames(n: number, color: number[]): Raster[] {
  return Array.from({ length: n }, (_, f) => {
    const r = new Raster(9, 12);
    for (let y = 0; y < 12; y++) r.set(0, y, y === 0 ? GOLD[1] : GOLD[3]);
    for (let x = 1; x < 9; x++) {
      const wave = Math.round(Math.sin((x / 8) * 2.4 * Math.PI - (f / n) * 2 * Math.PI) * (x / 8) * 1.4);
      const len = 5 - Math.floor(x / 4);
      for (let j = 0; j < len; j++) r.set(x, 1 + wave + j + Math.floor(x / 5), color[j === 0 ? 1 : j === len - 1 ? 3 : 2]);
    }
    return r;
  });
}
