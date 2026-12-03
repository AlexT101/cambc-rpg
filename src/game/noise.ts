/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Value noise in [0, 1]. */
export function valueNoise(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = smooth(x - xi), yf = smooth(y - yi);
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

export function fbm(x: number, y: number, seed = 0, octaves = 4): number {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x, y, seed + o * 101);
    norm += amp;
    x *= 2; y *= 2; amp *= 0.5;
  }
  return sum / norm;
}

/**
 * `fbm` over a grid, `out[j * xs.length + i] = fbm(xs[i], ys[j], seed, octaves)` to the bit: each column's lattice
 * cell and weight are found once, and each row's lattice hashes once, rather than per point.
 */
export function fbmGrid(xs: ArrayLike<number>, ys: ArrayLike<number>, seed: number, octaves: number, out: Float64Array): Float64Array {
  const W = xs.length, cols: { xi: Int32Array; xf: Float64Array; lo: number; h0: Float64Array; h1: Float64Array }[] = [];
  for (let o = 0, k = 1; o < octaves; o++, k *= 2) {
    const xi = new Int32Array(W), xf = new Float64Array(W);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < W; i++) {
      const x = xs[i] * k, f = Math.floor(x);
      xi[i] = f; xf[i] = smooth(x - f);
      lo = Math.min(lo, f); hi = Math.max(hi, f);
    }
    cols.push({ xi, xf, lo, h0: new Float64Array(hi - lo + 2), h1: new Float64Array(hi - lo + 2) });
  }
  for (let j = 0; j < ys.length; j++) {
    const yfs: number[] = [];
    for (let o = 0, k = 1; o < octaves; o++, k *= 2) {
      const y = ys[j] * k, yi = Math.floor(y), c = cols[o], s = seed + o * 101;
      yfs.push(smooth(y - yi));
      for (let x = 0; x < c.h0.length; x++) { c.h0[x] = hash(c.lo + x, yi, s); c.h1[x] = hash(c.lo + x, yi + 1, s); }
    }
    for (let i = 0, n = j * W; i < W; i++, n++) {
      let sum = 0, amp = 0.5, norm = 0;
      for (let o = 0; o < octaves; o++) {
        const c = cols[o], q = c.xi[i] - c.lo, xf = c.xf[i], yf = yfs[o];
        const a = c.h0[q], b = c.h0[q + 1], cc = c.h1[q], d = c.h1[q + 1];
        sum += amp * (a + (b - a) * xf + (cc - a) * yf + (a - b - cc + d) * xf * yf);
        norm += amp;
        amp *= 0.5;
      }
      out[n] = sum / norm;
    }
  }
  return out;
}

/** fbm that wraps with period `p` (in lattice cells at the first octave), for seamless tiling textures. */
export function periodicFbm(x: number, y: number, p: number, seed = 0, octaves = 4): number {
  let sum = 0, amp = 0.5, norm = 0, period = p;
  for (let o = 0; o < octaves; o++) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = smooth(x - xi), yf = smooth(y - yi);
    const w = (v: number) => ((v % period) + period) % period;
    const s = seed + o * 101;
    const a = hash(w(xi), w(yi), s), b = hash(w(xi + 1), w(yi), s);
    const c = hash(w(xi), w(yi + 1), s), d = hash(w(xi + 1), w(yi + 1), s);
    sum += amp * (a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf);
    norm += amp;
    x *= 2; y *= 2; amp *= 0.5; period *= 2;
  }
  return sum / norm;
}

export const lerp =(a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function mixColor(a: number, b: number, t: number): number {
  let out = 0;
  for (const s of [16, 8, 0]) out |= Math.round(lerp((a >> s) & 255, (b >> s) & 255, t)) << s;
  return out;
}

export function scaleColor(c: number, f: number): number {
  let out = 0;
  for (const s of [16, 8, 0]) out |= clamp(Math.round(((c >> s) & 255) * f), 0, 255) << s;
  return out;
}
