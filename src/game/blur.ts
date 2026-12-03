/**
 * A Gaussian blur of an alpha plane done in JavaScript, as Chrome's 2D canvas does `filter = 'blur(σpx)'` on the CPU
 * (Skia, on a canvas read back): three box blurs of width d = floor(σ · 3 · sqrt(2π) / 4 + 0.5), each pass summed
 * exactly and rounded to a byte with Skia's 32-bit fixed point, across the rows first and then down the columns,
 * with transparency past the edges. For an odd d the boxes are centred; for an even one, two of d sit half a pixel
 * off either way and one of d + 1 is centred (as `fog.ts`'s GPU mask does them). Measured against Chromium's canvas:
 * byte for byte where d is even; where it is odd, Skia rounds a few sums up where this rounds them down, so about one
 * pixel in a thousand (14 of the land mask's 1.6 million) comes out a level lower.
 *
 * The canvas filter can't be relied on everywhere: Safari went years without `CanvasRenderingContext2D.filter`, and
 * has ignored it on a canvas outside the document, so a blur drawn with it comes out sharp there. Where a blur decides
 * a shape that must match something made elsewhere (the coast, against the baked grounds), it is done here instead,
 * the same in every browser; where it only softens a look (the wall shadows, WebGL1's fog), `canvasBlurWorks` says
 * whether the canvas does it, and this stands in where not.
 */
export function blurAlpha(src: ArrayLike<number>, w: number, h: number, sigma: number): Uint8Array {
  const d = Math.floor(sigma * 3 * Math.sqrt(2 * Math.PI) / 4 + 0.5);
  const out = new Uint8Array(w * h);
  if (d < 1) { for (let i = 0; i < w * h; i++) out[i] = src[i]; return out; }
  // Each box's reach before and after a pixel: [lo, hi] offsets, inclusive.
  const boxes: [number, number][] = d % 2
    ? [[-(d - 1) / 2, (d - 1) / 2], [-(d - 1) / 2, (d - 1) / 2], [-(d - 1) / 2, (d - 1) / 2]]
    : [[-d / 2, d / 2 - 1], [-d / 2 + 1, d / 2], [-d / 2, d / 2]];
  const divisor = boxes.reduce((p, [lo, hi]) => p * (hi - lo + 1), 1);
  // round(2^32 / divisor): a sum times it, plus a half, the top 32 bits of the 64 (exact in doubles: under 2^53).
  const weight = Math.round(2 ** 32 / divisor);
  const round = (sum: number) => Math.floor((sum * weight + 2 ** 31) / 2 ** 32);
  // The three boxes' reach together, so a line is padded with zeros that far each way.
  const pad = boxes.reduce((p, [lo, hi]) => p + Math.max(-lo, hi), 0);
  const n = Math.max(w, h), line = new Float64Array(n + 2 * pad), a = new Float64Array(n + 2 * pad), b = new Float64Array(n + 2 * pad);
  const mid = new Uint8Array(w * h);
  // One line (len pixels, read and written at `at + k * step`) through the three boxes, by running sums.
  const pass = (from: ArrayLike<number>, to: Uint8Array, at: number, step: number, len: number) => {
    const L = len + 2 * pad;
    line.fill(0, 0, L);
    for (let k = 0; k < len; k++) line[pad + k] = from[at + k * step];
    let cur = line, next = a;
    for (const [lo, hi] of boxes) {
      // next[i] = sum of cur[i + lo .. i + hi], zero outside 0..L-1.
      let s = 0;
      for (let j = lo; j <= hi; j++) if (j >= 0 && j < L) s += cur[j];
      for (let i = 0; i < L; i++) {
        next[i] = s;
        const add = i + hi + 1, drop = i + lo;
        if (add < L) s += cur[add];
        if (drop >= 0) s -= cur[drop];
      }
      cur = next;
      next = next === a ? b : a;
    }
    for (let k = 0; k < len; k++) to[at + k * step] = round(cur[pad + k]);
  };
  for (let y = 0; y < h; y++) pass(src, mid, y * w, 1, w);
  for (let x = 0; x < w; x++) pass(mid, out, x, w, h);
  return out;
}

let works: boolean | null = null;

/**
 * Whether this browser's 2D canvas blurs with `filter`: one opaque pixel drawn blurred into a canvas outside the
 * document (as every canvas blurred here is) must spread to its neighbour. Asked once.
 */
export function canvasBlurWorks(): boolean {
  if (works !== null) return works;
  try {
    const src = Object.assign(document.createElement('canvas'), { width: 9, height: 9 });
    src.getContext('2d')!.fillRect(4, 4, 1, 1);
    const c = Object.assign(document.createElement('canvas'), { width: 9, height: 9 });
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.filter = 'blur(2px)';
    ctx.drawImage(src, 0, 0);
    works = ctx.getImageData(5, 4, 1, 1).data[3] > 0;
  } catch {
    works = false;
  }
  return works;
}
