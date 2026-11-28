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
