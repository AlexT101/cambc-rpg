import { Texture } from 'pixi.js';

/**
 * Helpers for art painted in code, so it holds to the rules a pixel artist works by (README, "Pixel art in code"):
 * strokes a whole number of pixels across, with no gaps and no doubles; shapes symmetric to the pixel; curves whose
 * runs only lengthen or shorten, never lump; no stray single pixels; and an audit that checks all of it.
 */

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
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i / w) | 0;
      cluster.push(i);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[j] && labels[j] === label) { seen[j] = 1; stack.push(j); }
      }
    }
    if (cluster.length >= min || keep(label)) continue;
    const votes = new Map<number, number>();
    for (const i of cluster) {
      const x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, l = labels[ny * w + nx];
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && l !== label && l >= 0) votes.set(l, (votes.get(l) ?? 0) + 1);
      }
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
