import { Texture } from 'pixi.js';

/**
 * Helpers for art painted in code, so it holds to the rules a pixel artist works by (README, "Pixel art in code"):
 * strokes a whole number of pixels across, with no gaps and no doubles; shapes symmetric to the pixel; curves whose
 * runs only lengthen or shorten, never lump; no stray single pixels; and an audit that checks all of it.
 */

/** A ray toward the sun: art pixels west a step up the projection's rows, and the rise's stretch (a longer ray rises slower). */
export interface SunRay { length: number; east: number }
/** The islands' sun as the buildings' faces take it. */
export const SUN: SunRay = { length: 1, east: 1 };

/**
 * A painter's cast shadows: whether a ray from a voxel toward the sun, stepped half a pixel at a time (west by
 * `east`, south 0.8, up 1 / `length` a step) as each painter marches it, meets `occ` before rising past `top`.
 * `occ` must be empty outside x in [0, w), y in [0, d); ground starts (z 0) span x in [0, x1), y in [y0, d).
 *
 * `occ` is asked once a voxel, into a grid the rays then step through. From a whole voxel a ray visits the same
 * offsets whichever voxel it starts on, so the ground's shadow is cast the other way: each solid voxel marks the
 * ground starts whose rays pass through it, the same samples and the same answer as marching every start. Rays it
 * can't take so (a fractional start, an offset a hair from a whole pixel) are marched as the painters did.
 */
export function sunShadows(occ: (x: number, y: number, z: number) => unknown, top: number, box: { w: number; d: number; x1: number; y0: number }) {
  const { w, d, x1, y0 } = box, h = Math.ceil(top) + 2;
  // Filled on the first ray, so a painter that casts none (flat, for the audit) asks nothing.
  let grid: Uint8Array | undefined;
  const made = new Map<SunRay, (x: number, y: number, z: number) => boolean>();
  const make = (ray: SunRay) => {
    if (!grid) {
      grid = new Uint8Array(w * d * h);
      for (let z = 0, i = 0; z < h; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++, i++) grid[i] = occ(x, y, z) ? 1 : 0;
    }
    const L = ray.length, E = ray.east, g = grid;
    const march = (x: number, y: number, z: number) => {
      for (let t = 1; z + t / L < top; t += 0.5)
        if (occ(Math.floor(x + 0.5 - E * t), Math.floor(y + 0.5 + 0.8 * t), Math.floor(z + 0.5 + t / L))) return true;
      return false;
    };
    // Each step's offsets from a whole voxel, as many as a march from the ground takes. An offset adds to a whole
    // start as the march's sum would only if it isn't a hair from a whole number.
    const n = Math.max(0, Math.ceil((top * L - 1) * 2) + 2), ox = new Int32Array(n), oy = new Int32Array(n), oz = new Int32Array(n);
    const exact = (v: number) => v === Math.floor(v) || Math.abs(v - Math.round(v)) > 1e-9;
    for (let k = 0; k < n; k++) {
      const t = 1 + 0.5 * k, a = 0.5 - E * t, b = 0.5 + 0.8 * t, c = 0.5 + t / L;
      if (!exact(a) || !exact(b) || !exact(c) || c < 0) return march;
      ox[k] = Math.floor(a); oy[k] = Math.floor(b); oz[k] = Math.floor(c);
    }
    // The ground's starts, marked from the solids (its rays' steps from z 0 run while t / L < top).
    const GW = x1, GD = d - y0, ground = new Uint8Array(GW * GD);
    for (let k = 0; k < n && 0 + (1 + 0.5 * k) / L < top; k++) {
      const Z = oz[k];
      if (Z >= h) continue;
      for (let Y = 0; Y < d; Y++) {
        const gy = Y - oy[k] - y0;
        if (gy < 0 || gy >= GD) continue;
        for (let X = 0, i = (Z * d + Y) * w; X < w; X++, i++) {
          if (!g[i]) continue;
          const gx = X - ox[k];
          if (gx >= 0 && gx < GW) ground[gy * GW + gx] = 1;
        }
      }
    }
    return (x: number, y: number, z: number) => {
      if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) return march(x, y, z);
      if (z === 0 && x >= 0 && x < GW && y >= y0 && y < d) return ground[(y - y0) * GW + x] === 1;
      for (let k = 0; z + (1 + 0.5 * k) / L < top; k++) {
        if (k >= n) return march(x, y, z);
        const X = x + ox[k], Y = y + oy[k], Z = z + oz[k];
        if (X >= 0 && X < w && Y >= 0 && Y < d && Z >= 0 && (Z < h ? g[(Z * d + Y) * w + X] === 1 : !!occ(X, Y, Z))) return true;
      }
      return false;
    };
  };
  return (x: number, y: number, z: number, ray: SunRay) => {
    let f = made.get(ray);
    if (!f) made.set(ray, f = make(ray));
    return f(x, y, z);
  };
}

/** A canvas as a texture sampled nearest, so its art pixels stay crisp at any scale. */
export function canvasTexture(c: HTMLCanvasElement): Texture {
  const t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  return t;
}

// ---------------------------------------------------------------- strokes

/**
 * Pixels from a smooth field's zero along the pixel axis closer to the field's gradient (`fx`, `fy`: the field's
 * change per pixel). A stroke cut from it is exactly as many pixels across in every column (or row) as it is wide:
 * what Bresenham's and the midpoint algorithms draw, for any curve, so it never breaks or doubles up on a diagonal
 * as a Euclidean distance does.
 */
export const pxDist = (f: number, fx: number, fy: number) => f / Math.max(Math.abs(fx), Math.abs(fy), 1e-12);

/** On a stroke `w` pixels wide centred on the zero, given `pxDist`. Half-open, so a tie goes to one side only. */
export const onStroke = (d: number, w = 1) => d >= -w / 2 && d < w / 2;

// ---------------------------------------------------------------- symmetry

/**
 * A mirror axis at `axis` (in pixel edges: 512.5 is pixel 512's middle, 102 the edge between 101 and 102). Mirror
 * images must come from the same arithmetic, not two float computations that may round apart, so painters fold a
 * pixel onto one side, paint it there and mirror it. An odd-width object needs its axis on a pixel's middle and an
 * even one on an edge, or it can't be symmetric at all.
 */
export class Mirror {
  constructor(readonly axis: number) {
    if (!Number.isInteger(axis * 2)) throw new Error(`mirror axis ${axis} is off the half-pixel grid`);
  }
  /** The pixel's mirror image. */
  image(x: number) { return 2 * this.axis - 1 - x; }
  /** The pixel, folded onto the low side (its mirror image if it lies past the axis), and whether it was folded. */
  fold(x: number) { return x + 0.5 > this.axis ? this.image(x) : x; }
  flipped(x: number) { return x + 0.5 > this.axis; }
  /** `v` rounded to whole pixels away from the axis, ties away from it too, so mirror images snap alike. */
  snap(v: number) { const o = v - this.axis; return this.axis + Math.sign(o) * Math.round(Math.abs(o)); }
}

/** The nearest multiple of 4, at least 4: a count of things round a ring that is symmetric about both its axes. */
export const ringCount = (n: number) => Math.max(4, 4 * Math.round(n / 4));

// ---------------------------------------------------------------- shapes

/**
 * A `w` by `h` ellipse's rows, top half first to the middle row: each row's width in pixels, centred, of the same
 * parity as `w` (so it is symmetric about its own middle). Sampled at pixel centres, then the run each row adds is
 * sorted so runs only shorten from the top toward the side: no lumps (5 2 1 2 1 where 5 2 2 1 1 reads round).
 */
export function ellipseRows(w: number, h: number): number[] {
  const rows: number[] = [], half = Math.ceil(h / 2);
  for (let j = 0; j < half; j++) {
    const y = (j + 0.5 - h / 2) / (h / 2), hw = (w / 2) * Math.sqrt(Math.max(0, 1 - y * y));
    rows.push(w % 2 ? 2 * Math.floor(hw) + 1 : 2 * Math.floor(hw + 0.5));
  }
  const steps = rows.slice(1).map((r, j) => r - rows[j]).sort((a, b) => b - a);
  for (let j = 1; j < half; j++) rows[j] = rows[j - 1] + steps[j - 1];
  return rows;
}

/** Whether pixel (x, y) of a `w` by `h` box lies in the ellipse filling it. */
export function inEllipse(rows: number[], w: number, h: number, x: number, y: number) {
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const r = rows[Math.min(y, h - 1 - y)];
  return Math.abs(x + 0.5 - w / 2) < r / 2;
}

/** A shape's edge: its pixels with a side (not just a corner) on the outside, a line one pixel wide with no doubles. */
export function edgeOf(inside: (x: number, y: number) => boolean, x: number, y: number) {
  return inside(x, y) && !(inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1));
}

// ---------------------------------------------------------------- painting

/** A small canvas painted pixel by pixel, for sprites. */
export class Raster {
  readonly rgb: Int32Array;
  readonly alpha: Uint8Array;
  constructor(readonly w: number, readonly h: number) {
    this.rgb = new Int32Array(w * h).fill(-1);
    this.alpha = new Uint8Array(w * h);
  }
  set(x: number, y: number, c: number, a = 255) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || !Number.isInteger(x) || !Number.isInteger(y)) return;
    this.rgb[y * this.w + x] = c;
    this.alpha[y * this.w + x] = a;
  }
  get(x: number, y: number) { return x < 0 || y < 0 || x >= this.w || y >= this.h || !this.alpha[y * this.w + x] ? -1 : this.rgb[y * this.w + x]; }
  /** Copies the left half onto the right, mirrored: for shapes symmetric in form whose light comes from one side, mirror the form first and light it after. */
  mirrorX() {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w >> 1; x++) {
      const a = y * this.w + x, b = y * this.w + this.w - 1 - x;
      this.rgb[b] = this.rgb[a]; this.alpha[b] = this.alpha[a];
    }
  }
  image(): ImageData {
    const img = new ImageData(this.w, this.h);
    for (let i = 0; i < this.w * this.h; i++) {
      if (!this.alpha[i]) continue;
      const c = this.rgb[i];
      img.data[i * 4] = (c >> 16) & 255; img.data[i * 4 + 1] = (c >> 8) & 255; img.data[i * 4 + 2] = c & 255; img.data[i * 4 + 3] = this.alpha[i];
    }
    return img;
  }
  canvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.w; c.height = this.h;
    c.getContext('2d')!.putImageData(this.image(), 0, 0);
    return c;
  }
  texture(): Texture { return canvasTexture(this.canvas()); }
}

// ---------------------------------------------------------------- cleaning

/**
 * Merges every cluster of fewer than `min` pixels of one label (8-connected) into the label most of its neighbours
 * have, so noise-cut regions keep no stray specks: noise decides where, clusters decide what shows. `keep` marks
 * labels to leave alone (lines and inlay drawn on purpose).
 */
export function despeckle(labels: Int32Array, w: number, h: number, min: number, keep: (label: number) => boolean = () => false) {
  const seen = new Uint8Array(w * h), stack: number[] = [], cluster: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || labels[start] < 0) continue;
    const label = labels[start];
    cluster.length = 0;
    stack.push(start);
    seen[start] = 1;
    // The 8 neighbours in rows north to south, each west to east, the order the clusters' votes depend on.
    while (stack.length) {
      const i = stack.pop()!, y = (i / w) | 0, x = i - y * w;
      cluster.push(i);
      const x0 = x > 0 ? -1 : 0, x1 = x < w - 1 ? 1 : 0;
      for (let dy = y > 0 ? -1 : 0, dy1 = y < h - 1 ? 1 : 0; dy <= dy1; dy++) for (let dx = x0; dx <= x1; dx++) {
        const j = i + dy * w + dx;
        if (!seen[j] && labels[j] === label) { seen[j] = 1; stack.push(j); }
      }
    }
    if (cluster.length >= min || keep(label)) continue;
    const votes = new Map<number, number>();
    const vote = (l: number) => { if (l !== label && l >= 0) votes.set(l, (votes.get(l) ?? 0) + 1); };
    for (const i of cluster) {
      const y = (i / w) | 0, x = i - y * w;
      if (x + 1 < w) vote(labels[i + 1]);
      if (x > 0) vote(labels[i - 1]);
      if (y + 1 < h) vote(labels[i + w]);
      if (y > 0) vote(labels[i - w]);
    }
    let best = -1, most = 0;
    for (const [l, n] of votes) if (n > most) { most = n; best = l; }
    if (best >= 0) for (const i of cluster) labels[i] = best;
  }
}

// ---------------------------------------------------------------- audit

const colourAt = (img: ImageData, i: number) => (img.data[i * 4 + 3] ? (img.data[i * 4] << 16) | (img.data[i * 4 + 1] << 8) | img.data[i * 4 + 2] : -1);

/**
 * Orphans: opaque pixels with no 8-neighbour of their own colour. Those repeating two pixels off along at least two
 * of the four directions are left out, as an ordered dither's or a row of dentils' pixels: a pattern, not noise. A
 * few orphans are details placed on purpose (a glint, an eye, a star's tip); many mean noise. `region` limits the
 * count to pixels it accepts.
 */
export function orphans(img: ImageData, region: (x: number, y: number) => boolean = () => true): [number, number][] {
  const { width: w, height: h } = img, out: [number, number][] = [];
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? colourAt(img, y * w + x) : -1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = at(x, y);
    if (c < 0 || !region(x, y)) continue;
    let alone = true;
    for (let dy = -1; dy <= 1 && alone; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(x + dx, y + dy) === c) { alone = false; break; }
    if (!alone) continue;
    if (+(at(x - 2, y) === c) + +(at(x + 2, y) === c) + +(at(x, y - 2) === c) + +(at(x, y + 2) === c) >= 2) continue;
    out.push([x, y]);
  }
  return out;
}

/**
 * Pixels that differ from their mirror image about the column `axis` (pixel edges), or with `axisY` their image
 * turned half round that point: in colour, or with `shape`, in coverage only. Each pair counts once.
 */
export function asymmetry(img: ImageData, axis: number, opts: { axisY?: number; shape?: boolean; region?: (x: number, y: number, c: number) => boolean } = {}): number {
  const { width: w, height: h } = img, mx = new Mirror(axis), my = opts.axisY === undefined ? null : new Mirror(opts.axisY);
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xm = mx.image(x), ym = my ? my.image(y) : y;
    if (ym * w + xm <= y * w + x || xm < 0 || xm >= w || ym < 0 || ym >= h) continue;
    const a = colourAt(img, y * w + x), b = colourAt(img, ym * w + xm);
    if (opts.region && !(opts.region(x, y, a) && opts.region(xm, ym, b))) continue;
    if (opts.shape ? (a < 0) !== (b < 0) : a !== b) n++;
  }
  return n;
}

/**
 * Doubles in a one-pixel line of colour `c`: 2 by 2 blocks with three of its pixels, an L where the line turns a
 * corner it should cut diagonally.
 */
export function doubles(img: ImageData, c: number): number {
  const { width: w, height: h } = img;
  let n = 0;
  for (let y = 0; y + 1 < h; y++) for (let x = 0; x + 1 < w; x++) {
    const k = +(colourAt(img, y * w + x) === c) + +(colourAt(img, y * w + x + 1) === c) + +(colourAt(img, (y + 1) * w + x) === c) + +(colourAt(img, (y + 1) * w + x + 1) === c);
    if (k === 3) n++;
  }
  return n;
}

/** 8-connected pieces of colour `c`: a closed ring drawn without gaps is one. */
export function pieces(img: ImageData, c: number): number {
  const { width: w, height: h } = img, labels = new Int32Array(w * h).fill(-1);
  for (let i = 0; i < w * h; i++) labels[i] = colourAt(img, i) === c ? 0 : -1;
  const seen = new Uint8Array(w * h);
  let n = 0;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || labels[s] < 0) continue;
    n++;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[j] && labels[j] === 0) { seen[j] = 1; stack.push(j); }
      }
    }
  }
  return n;
}
