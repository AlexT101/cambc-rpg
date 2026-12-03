import { Container, Graphics, Sprite } from 'pixi.js';
import type { Atlases } from '../atlas';
import { B, type Foliage } from '../foliage';
import { dot, snap, stepped } from '../fx/pixel';
import { hash, mixColor, scaleColor } from '../noise';
import { despeckle, Mirror, Raster } from '../pixelart';
import type { Theme } from '../themes';
import type { Point } from '../world';
import { BRONZE, GOLD, STONE } from './amphitheatre';
import { GEM } from './cavern';
import { middle, placeX } from './props';
import { packTextures } from '../sheet';

/**
 * Mementos of the fights won outside the coliseum, each a sculpture on a plinth with a plaque read with E: a pair of
 * leaping fish in bronze where Intercontinental Fish waited, and a cat in black stone where BattleCats banked. Each is
 * modelled as a few rounded forms, shaded by their facing in whole ramp steps, and drawn on its place's art grid.
 */

// ---------------------------------------------------------------- plaques

/**
 * The plaques, read with E. Sources: research/notes/ladder-scrims-2026-11-06/README.md (the ladder on 6 November),
 * references/EXPERIMENTS.md (Fish's fights 2026-11-11, their Vesper 2026-11-13, the scrims 2026-11-11; BattleCats
 * reverse-engineered 2026-11-12), references/CHANGES.md 464 (their turn order in ours, from
 * research/fish-2026-11-05/TEAM.md 1d: "held out ... 52.9% ... of 40,960"). Fish's placing (third) is the team's own account; the repo does not record it.
 */
export const FISH_PLAQUE = {
  label: 'Intercontinental Fish Monument',
  lines: [
    'Intercontinental Fish placed 3rd at Cambridge Battlecode Autumn 2026.',
    'They were at the top of the ladder for most of the season and won the international qualifier, as well as all of the sprint tournaments.',
    'They played Cassi & Issac in 97% of the ranked games we sampled.',
    'Their champions fought as a group. Just before their first hit, an average of 1.65 of their champions were within four tiles of the target. Our bot at the time: 0.83.',
    'We copied their turn order. Once an enemy is in reach, a champion takes the last turn of one round and the first of the next to get two turns in a row. That change won 52.9% of 40,960 games against our bot without it.',
  ],
};

export const CAT_PLAQUE = {
  label: 'BattleCats Monument',
  lines: [
    'BattleCats\' Prism kept every gem she collected, 476 a game, and only went to the altar once she had enough to win outright.',
    'That tribute took a median of 57 turns, starting around round 702, with one escort. Against us it finished 19% of the time, against Fish 28%, against Mite 38%, and against other teams half the time.',
    'Their draft was a fixed table for each map and side, used in 99.4% of their latest version\'s ranked games.',
    'They won 29.5% of 2,100 games against us. In those wins we died 10.3 times a game.',
  ],
};

// ---------------------------------------------------------------- forms

type Vec = [number, number, number];
const norm = (v: Vec): Vec => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * A piece of a sculpture: at a point (art pixels, y down the screen), the way its surface faces (x east, y down, z
 * toward the viewer), or null outside it. The piece with the higher `z` covers the other where they overlap.
 */
interface Form { z: number; at(x: number, y: number): Vec | null }

/** A rounded lump: an ellipse seen face on, bulging toward the viewer. */
const lump = (cx: number, cy: number, rx: number, ry: number, z: number, depth = 1): Form => ({
  z,
  at(x, y) {
    const u = (x - cx) / rx, v = (y - cy) / ry, r = u * u + v * v;
    return r > 1 ? null : norm([u, v, depth * Math.sqrt(1 - r)]);
  },
});

/** Points along a quadratic Bézier, with their tangents. */
function bezier(p0: number[], p1: number[], p2: number[], n: number) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
    const x = a * p0[0] + b * p1[0] + c * p2[0], y = a * p0[1] + b * p1[1] + c * p2[1];
    const dx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]), dy = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
    const l = Math.hypot(dx, dy) || 1;
    return { t, x, y, tx: dx / l, ty: dy / l };
  });
}

/** The nearest point of a sampled curve to (x, y): its parameter, distance, and which side (+1 left of travel). */
function nearest(curve: ReturnType<typeof bezier>, x: number, y: number) {
  let best = curve[0], d = Infinity;
  for (const p of curve) { const e = Math.hypot(x - p.x, y - p.y); if (e < d) { d = e; best = p; } }
  const side = Math.sign(best.tx * (y - best.y) - best.ty * (x - best.x)) || 1;
  return { p: best, d, side };
}

/** A body round a curve, `radius(t)` thick: a tube, rounded across. */
const tube = (curve: ReturnType<typeof bezier>, radius: (t: number) => number, z: number): Form => ({
  z,
  at(x, y) {
    const { p, d } = nearest(curve, x, y), r = radius(p.t);
    if (d > r || (p.t === 0 && (x - p.x) * p.tx + (y - p.y) * p.ty < -0.01) || (p.t === 1 && (x - p.x) * p.tx + (y - p.y) * p.ty > 0.01)) return null;
    const ox = (x - p.x) / r, oy = (y - p.y) / r;
    return norm([ox, oy, Math.sqrt(Math.max(0, 1 - ox * ox - oy * oy)) * 1.1]);
  },
});

/** A flat fin facing the viewer, turned a little toward `(tx, ty)`. */
const fin = (inside: (x: number, y: number) => boolean, z: number, tx = 0, ty = 0): Form => ({
  z, at: (x, y) => (inside(x, y) ? norm([tx, ty, 1]) : null),
});

/**
 * Shades forms into ramp steps: each pixel takes the nearest form there, its facing to `light` and its gleam (the
 * highlight a polished surface shows); the silhouette's
 * edges toward the light a step lighter, those away from it a step darker, and a form's edge a step darker where a
 * nearer one overlaps it. With `mirror` the forms are drawn west of the axis and folded, then lit, so the shape is
 * exact and only the light differs side to side. Returns each pixel's step (-1 clear) and form.
 */
function shade(w: number, h: number, forms: Form[], light: Vec, tone: (lit: number, gleam: number) => number, mirror?: Mirror) {
  const step = new Int32Array(w * h).fill(-1), owner = new Int32Array(w * h).fill(-1);
  const L = norm(light), half = norm([L[0], L[1], L[2] + 1]);
  const lit = new Float32Array(w * h), gleam = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = mirror ? mirror.fold(x) : x, flip = mirror?.flipped(x) ? -1 : 1;
    let n: Vec | null = null, k = -1, z = -Infinity;
    forms.forEach((f, i) => {
      if (f.z <= z) return;
      // A quarter pixel in from the centre on the folded side, so curves don't end in nubs.
      const v = f.at(fx + 0.5, y + 0.5);
      if (v) { n = v; k = i; z = f.z; }
    });
    if (!n) continue;
    const v = n as Vec;
    owner[y * w + x] = k;
    lit[y * w + x] = v[0] * flip * L[0] + v[1] * L[1] + v[2] * L[2];
    // A polished surface's highlight, where it turns the light toward the viewer.
    gleam[y * w + x] = Math.max(0, v[0] * flip * half[0] + v[1] * half[1] + v[2] * half[2]) ** 12;
  }
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : owner[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = owner[i];
    if (o < 0) continue;
    let s = tone(lit[i], gleam[i]);
    // Toward the light's side on screen: west and up.
    const sunward = at(x - 1, y) < 0 || at(x, y - 1) < 0, away = at(x + 1, y) < 0 || at(x, y + 1) < 0;
    if (away) s += 1;
    else if (sunward) s -= 1;
    else if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const q = at(x + dx, y + dy); return q >= 0 && forms[q].z > forms[o].z; })) s += 1;
    step[i] = Math.max(0, s);
  }
  return { step, owner };
}

// ---------------------------------------------------------------- carvings

/**
 * A sculpture and its plinth, a ramp step per pixel: repainted with a shine (a diagonal band lifting the sculpture's
 * steps) without touching the stone it stands on.
 */
export class Carving {
  readonly ramp: Int8Array;
  readonly step: Int8Array;
  readonly shiny: Uint8Array;
  constructor(readonly w: number, readonly h: number, readonly ramps: number[][]) {
    this.ramp = new Int8Array(w * h).fill(-1);
    this.step = new Int8Array(w * h);
    this.shiny = new Uint8Array(w * h);
  }
  set(x: number, y: number, ramp: number, step: number, shiny = false) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x, r = this.ramps[ramp];
    this.ramp[i] = ramp;
    this.step[i] = Math.max(0, Math.min(r.length - 1, step));
    this.shiny[i] = shiny ? 1 : 0;
  }
  /** Painted, a shine band at `band` along x + y/2 (none by default). */
  raster(band = -999): Raster {
    const r = new Raster(this.w, this.h);
    for (let i = 0; i < this.w * this.h; i++) {
      if (this.ramp[i] < 0) continue;
      const x = i % this.w, y = (i / this.w) | 0, along = Math.abs(x + y * 0.5 - band);
      const lift = this.shiny[i] ? (along < 1.5 ? 2 : along < 3 ? 1 : 0) : 0;
      r.set(x, y, this.ramps[this.ramp[i]][Math.max(0, this.step[i] - lift)]);
    }
    return r;
  }
  /** The shine's frames: the plain carving, then the band a pixel further along in each. */
  shineFrames(): Raster[] {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < this.w * this.h; i++) if (this.shiny[i]) { const v = (i % this.w) + ((i / this.w) | 0) * 0.5; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return [this.raster(), ...Array.from({ length: Math.max(0, Math.ceil(hi - lo) + 7) }, (_, n) => this.raster(lo - 3 + n))];
  }
}

/**
 * A plinth `w` wide (odd) with its top face's front edge at row `y0`: the top seen from above `top` rows deep, a
 * cornice, a die with a bronze plaque of gilt lines too small to read, and a base; west-lit, its stone `shift` steps
 * darker. Ramps: 0 stone, 1 bronze, 2 gold. Returns the row its base ends on.
 */
function plinth(c: Carving, x0: number, y0: number, w: number, top: number, die: number, shift = 0): number {
  const stone = (x: number, y: number, s: number) => c.set(x0 + x, y, 0, s + shift);
  for (let y = 0; y < top; y++) for (let x = 1; x < w - 1; x++) stone(x, y0 - top + y, y === 0 ? 2 : x === 1 ? 1 : y === top - 1 ? 0 : 1);
  let y = y0;
  [1, 3, 5].forEach((s, j) => { for (let x = 0; x < w; x++) stone(x, y + j, s); });
  y += 3;
  for (let j = 0; j < die; j++) for (let x = 2; x < w - 2; x++) stone(x, y + j, x === 2 ? 1 : x >= w - 4 ? 4 : 3);
  const pw = Math.min(13, w - 10) | 1, px0 = x0 + (w - pw) / 2, py0 = y + Math.max(1, Math.round((die - 6) / 2)), ph = Math.min(6, die - 2);
  for (let j = 0; j < ph; j++) for (let x = 0; x < pw; x++) c.set(px0 + x, py0 + j, 1, x === 0 || j === 0 ? 1 : x === pw - 1 || j === ph - 1 ? 4 : 2);
  for (let j = 2; j < ph - 1; j += 2) for (let x = 2; x < pw - 2; x++) if (((x * 7 + j * 3) % 5) !== 0) c.set(px0 + x, py0 + j, 2, 2);
  y += die;
  [0, 2, 4, 6].forEach((s, j) => { for (let x = 0; x < w; x++) stone(x, y + j, s); });
  return y + 3;
}

/** A carving's raster, anchored at its plinth's front foot's middle, and the top face's middle row (where it stands). */
export interface Statue { carving: Carving; ax: number; ay: number; /** Its plinth's width. */ foot?: number }

// ---------------------------------------------------------------- the fish

/**
 * Cast bronze, lightest first: a hot highlight, gold-lit metal, ochre in the middle, shadows sinking into olive as old
 * bronze darkens. Yellower than the autumn ground's red-orange and its red-brown soil, so it parts from both.
 */
export const CAST_BRONZE = [0xffeed0, 0xf0c584, 0xcf9a4e, 0xa47334, 0x775627, 0x52411f, 0x342d18, 0x1f1b12];
/** The same, with verdigris in its three deepest steps: the patina that gathers where bronze is never touched. */
const PATINA = [...CAST_BRONZE.slice(0, 5), 0x4d5d45, 0x3a5246, 0x283a32];

/** One fish: its spine from mouth to tail root, how deep its body, and which side its back is on (+1 left of travel). */
interface FishShape { p0: number[]; p1: number[]; p2: number[]; depth: number; back: number; z: number }

/**
 * A carp's forms: body, forked tail, dorsal, pectoral, pelvic and anal fins; its grooves (gill, mouth, fin rays, and
 * the scales' arcs) and its eye.
 */
function fishForms(f: FishShape) {
  const N = 120, spine = bezier(f.p0, f.p1, f.p2, N);
  let len = 0;
  for (let i = 1; i < spine.length; i++) len += Math.hypot(spine[i].x - spine[i - 1].x, spine[i].y - spine[i - 1].y);
  const D = f.depth;
  // Deepest a third of the way back, a blunt snout, a slim wrist before the tail.
  const radius = (t: number) => (t < 0.33 ? D * (0.42 + 0.58 * Math.sin((t / 0.33) * Math.PI / 2)) : D * (1 - 0.7 * ((t - 0.33) / 0.67) ** 1.25));
  const end = spine[N], ang = Math.atan2(end.ty, end.tx), z = f.z;
  const polar = (x: number, y: number) => {
    const dx = x - end.x, dy = y - end.y;
    return { d: Math.hypot(dx, dy), a: Math.atan2(Math.sin(Math.atan2(dy, dx) - ang), Math.cos(Math.atan2(dy, dx) - ang)) };
  };
  const L = D * 2.3, spread = 0.62;
  // The tail: two broad lobes swept back either side to points, a notch between them.
  const tail = fin((x, y) => {
    const { d, a } = polar(x, y);
    if (d < 0.3 || d > L) return false;
    const off = Math.abs(a);
    if (off > spread + 0.5) return false;
    const lobe = Math.abs(off - spread) * d < Math.max(0.7, D * 0.75 * (1 - (0.8 * d) / L));
    return lobe || (off < spread && d < L * 0.45 + off * 1.6);
  }, z - 0.2, end.tx * 0.3, end.ty * 0.3);
  const near = (x: number, y: number) => nearest(spine, x, y);
  /** A fin along the spine on one side, from t0 to t1, standing `h` past the body at its peak. */
  const along = (back: boolean, t0: number, t1: number, h: number, lean = 0.3) => fin((x, y) => {
    const { p, d, side } = near(x, y);
    if ((side === f.back) !== back || p.t < t0 || p.t > t1) return false;
    // Raked back: tallest near its front, sloping to the rear.
    const u = (p.t - t0) / (t1 - t0);
    return d < radius(p.t) + h * Math.sin(Math.PI * Math.min(1, u * 1.25)) ** 0.6 * (1 - u * lean);
  }, z - 0.3);
  const dorsal = along(true, 0.4, 0.74, D * 0.8), pelvic = along(false, 0.4, 0.5, D * 0.6, 0), anal = along(false, 0.66, 0.78, D * 0.5, 0);
  const body = tube(spine, radius, z);
  // The pectoral fin lies on the body behind the gill, swept back toward the belly.
  const pectoral = fin((x, y) => {
    const { p, d, side } = near(x, y);
    const u = (p.t * len - D * 1.6) / (D * 1.5);
    if (u < 0 || u > 1 || side === f.back) return false;
    return d > radius(p.t) * (0.15 + 0.55 * u) && d < radius(p.t) * (0.55 + 0.5 * u) + D * 0.2;
  }, z + 0.1, -end.tx * 0.2, 0.55);
  /** How many steps a point is cut: the gill's arc, the mouth's line, the fins' rays, the scales' arcs. */
  const groove = (x: number, y: number) => {
    if (pectoral.at(x, y)) return 0;
    if (body.at(x, y)) {
      const { p, d, side } = near(x, y), s = p.t * len, r = radius(p.t), o = (d / r) * side * f.back;
      if (Math.abs(s - D * 1.35 - (1 - Math.abs(o)) * D * 0.25) < 0.55 && Math.abs(o) < 0.85) return 1;
      if (s < D * 0.6 && Math.abs(o + 0.12) * r < 0.5) return 1;
      // Scales, in staggered rows from behind the gill to the wrist: each the lower arc of a ring.
      if (s > D * 1.9 && p.t < 0.86 && Math.abs(o) < 0.8) {
        const k = 2.6, row = Math.round(o * r / k), sx = s - (row & 1) * k * 0.5, cx = (Math.round(sx / k) + 0.5) * k;
        if (Math.abs(Math.hypot(sx - cx, o * r - row * k) - k * 0.55) < 0.4 && sx > cx) return 1;
      }
      return 0;
    }
    if (tail.at(x, y)) {
      const { d, a } = polar(x, y);
      return d > D * 0.5 && [0, spread * 0.55, -spread * 0.55].some(r => Math.abs(Math.sin(a - r) * d) < 0.45) ? 1 : 0;
    }
    if (dorsal.at(x, y)) {
      const { p } = near(x, y);
      return Math.abs(((p.t * len) % (D * 0.55)) - D * 0.275) < 0.35 ? 1 : 0;
    }
    return 0;
  };
  const e = spine[Math.round(((D * 0.7) / len) * N)];
  const eye = [e.x - e.ty * f.back * D * 0.22, e.y + e.tx * f.back * D * 0.22];
  return { forms: [tail, dorsal, pelvic, anal, body, pectoral], groove, eye, body };
}

/**
 * Two carp in bronze leaping from a wave, mirror images: Cassi & Issac, one pick and two bodies. Their heads rise to meet
 * over the middle, their backs arch outward, their tails sweep down to the water. On a travertine plinth, as the
 * trophy's, at the ground's 25 art pixels a tile (larger than life), lit by the islands' sun (west, up, south).
 */
export function fishStatue(): Statue {
  const W = 63, GH = 58, mx = new Mirror(W / 2);
  /** Laid out from the axis, x west negative. */
  const X = (v: number) => W / 2 + v;
  const fish = fishForms({ p0: [X(-4), 9], p1: [X(-30), 14], p2: [X(-19), 37], depth: 7.2, back: 1, z: 2 });
  // The wave they leap from: a swell across the plinth, scalloped as water is drawn in bronze and lacquer.
  const swell = { cy: 53.2, rx: 27, ry: 4.8 };
  const wave = lump(W / 2, swell.cy, swell.rx, swell.ry, 3, 0.7);
  const forms = [...fish.forms, wave];
  // Most of the surface in the warm middle; the hot highlight only where it turns the sun to the eye.
  const g = shade(W, GH, forms, [-1, -1, 0.8], (l, g) => (g > 0.5 ? 0 : Math.max(2, Math.round(4.4 - 2.7 * l))), mx);
  /** A step cut in the swell: the top of a ring, in a row along it. */
  const curl = (x: number, y: number) => {
    const cy = swell.cy - swell.ry * 0.1, cx = W / 2 + (Math.round((x - W / 2) / 9 - 0.5) + 0.5) * 9;
    return y < cy && Math.abs(Math.hypot(x - cx, (y - cy) * 1.1) - 4) < 0.5 ? 1 : 0;
  };
  const topRows = 10, front = GH + 3, die = 10, pw = 47;
  const c = new Carving(W, front + 3 + die + 4, [STONE, BRONZE, GOLD, CAST_BRONZE, PATINA]);
  const labels = new Int32Array(W * GH).fill(-1), hollow = new Uint8Array(W * GH);
  const waveFrom = fish.forms.length;
  for (let i = 0; i < W * GH; i++) {
    if (g.owner[i] < 0) continue;
    const x = i % W, y = (i / W) | 0, fx = mx.fold(x) + 0.5, fy = y + 0.5;
    const cut = g.owner[i] < waveFrom ? fish.groove(fx, fy) : curl(fx, fy);
    hollow[i] = +(g.owner[i] >= waveFrom && cut > 0);
    labels[i] = Math.max(0, Math.min(7, g.step[i] + cut));
  }
  // Its outline on the shadowed side (east and below) sunk deep, so it parts from the ground behind.
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < GH && labels[y * W + x] >= 0;
  for (let i = 0; i < W * GH; i++) {
    const x = i % W, y = (i / W) | 0;
    if (labels[i] >= 0 && (!solid(x + 1, y) || !solid(x, y + 1))) labels[i] = Math.max(labels[i], 6);
  }
  despeckle(labels, W, GH, 2, l => l === 0);
  // The eye: a dark pupil with its rim lit above it.
  const ex = Math.floor(fish.eye[0]), ey = Math.floor(fish.eye[1]);
  for (const x of [ex, mx.image(ex)]) {
    labels[ey * W + x] = 7;
    if (labels[(ey - 1) * W + x] >= 0) labels[(ey - 1) * W + x] = 1;
  }
  plinth(c, (W - pw) / 2, front, pw, topRows, die);
  for (let i = 0; i < W * GH; i++) {
    const l = labels[i];
    if (l < 0) continue;
    // Verdigris only down in the wave's hollows, where water would lie.
    c.set(i % W, (i / W) | 0, hollow[i] && l >= 5 ? 4 : 3, l, true);
  }
  return { carving: c, ax: Math.floor(W / 2), ay: c.h - 1, foot: pw };
}

// ---------------------------------------------------------------- the cat

/** Black stone, polished: the shaft's light runs off its top in a pale sheen, the rest near black. */
export const BASALT = [0x77748a, 0x4a4856, 0x33313c, 0x25232c, 0x19181f, 0x100f14];

/**
 * A cat sitting upright, in polished black stone, front on: ears up, front legs together, haunches round either side,
 * a pink gem at its throat and two for eyes. For BattleCats, who kept every gem their Prism carried. At the room's 25
 * art pixels a tile, lit from above (the shaft).
 * Returns the gems' pixels too, which light themselves.
 */
export function catStatue(tail = true): Statue & { eyes: [number, number][]; gem: [number, number] } {
  /** Laid out 25 wide; drawn larger, as a monument. */
  const S = 1.3, W = 33, GH = 43, mx = new Mirror(W / 2);
  const X = (v: number) => W / 2 + (v - 12.5) * S, Y = (v: number) => v * S;
  const ear = fin((x, y) => {
    const tipX = X(5.2), tipY = Y(0.4), base = Y(7.5), f = (y - tipY) / (base - tipY);
    return y <= base && y >= tipY && x > tipX + (X(3.4) - tipX) * f && x < tipX + (X(11) - tipX) * f;
  }, 1, -0.3, -0.7);
  const blob = (x: number, y: number, rx: number, ry: number, z: number) => lump(X(x), Y(y), rx * S, ry * S, z);
  const forms = [
    ear,
    // Haunches, the body behind the legs, the chest.
    blob(6.4, 27.4, 5.4, 5.6, 1.2), blob(12.5, 22, 7.4, 10, 1.5), blob(12.5, 16.8, 5.2, 4.4, 1.7),
    // Head: cranium, cheeks, muzzle.
    blob(12.5, 8.6, 6.4, 5, 3), blob(8.6, 10.4, 3.4, 2.6, 3.05), blob(12.5, 12, 2.6, 1.9, 3.1),
    // Front legs together down the middle, paws.
    blob(10.6, 24.5, 2.1, 7.2, 2.2), blob(10.4, 31, 2.4, 1.6, 2.4),
  ];
  const light: Vec = [-0.45, -1, 0.55], tone = (l: number, g: number) => (g > 0.6 ? 0 : Math.round(3.3 - 3.4 * l));
  const g = shade(W, GH, forms, light, tone, mx);
  const labels = new Int32Array(W * GH).fill(-1);
  for (let i = 0; i < W * GH; i++) if (g.owner[i] >= 0) labels[i] = Math.max(0, Math.min(5, g.step[i]));
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= GH ? -1 : labels[y * W + x]);
  const mid = Math.floor(W / 2);
  // The ears' insides a step deeper.
  for (let y = 0; y < Y(7.5); y++) for (let x = 0; x < W; x++) {
    const fx = mx.fold(x) + 0.5;
    if (g.owner[y * W + x] === 0 && at(x - 1, y) >= 0 && at(x + 1, y) >= 0 && fx > X(5.6) && fx < X(9) - (Y(7.5) - y) * 0.45) labels[y * W + x] = 5;
  }
  // The parting between the front legs; the nose.
  for (let y = Math.round(Y(19.5)); y < GH; y++) if (labels[y * W + mid] >= 0) labels[y * W + mid] = Math.min(5, labels[y * W + mid] + 2);
  labels[Math.floor(Y(11.2)) * W + mid] = 5;
  despeckle(labels, W, GH, 2, l => l === 5);
  if (tail) {
    // The tail, curled round the paws from the east: one side only, so it is shaded on its own after the fold, and
    // where it lies over the body its upper edge is cut a step.
    const curve = bezier([X(21), Y(29.5)], [X(21.5), Y(33.8)], [X(12.5), Y(32.4)], 40), form = tube(curve, t => (1.55 - 0.5 * t) * S, 2.6);
    const t = shade(W, GH, [form], light, tone);
    for (let i = 0; i < W * GH; i++) {
      if (t.owner[i] < 0) continue;
      const over = labels[i - W] >= 0 && t.owner[i - W] < 0;
      labels[i] = Math.min(5, t.step[i] + (over ? 1 : 0));
    }
  }
  const topRows = 7, front = GH + 2, die = 10, pw = W + 8;
  const c = new Carving(pw, front + 3 + die + 4, [STONE, BRONZE, GOLD, BASALT, GEM]);
  const ox = 4;
  // A darker stone than the fish's, under the shaft's glare.
  plinth(c, 0, front, pw, topRows, die, 2);
  for (let i = 0; i < W * GH; i++) if (labels[i] >= 0) c.set(ox + (i % W), (i / W) | 0, 3, labels[i], true);
  // Eyes: almonds of gem, lit from the west; a gem at the throat.
  const eyes: [number, number][] = [], ey = Math.floor(Y(9.4));
  const x0 = Math.floor(X(7.9));
  [4, 4, 2].forEach((s, k) => { for (const x of [x0 + k, mx.image(x0 + 2 - k)]) { c.set(ox + x, ey, 4, x === x0 + k ? s : [4, 4, 2][k]); eyes.push([ox + x, ey]); } });
  const gem: [number, number] = [ox + mid, Math.round(Y(15))];
  c.set(gem[0], gem[1], 4, 4);
  c.set(gem[0], gem[1] + 1, 4, 2);
  return { carving: c, ax: Math.floor(c.w / 2), ay: c.h - 1, eyes, gem };
}

// ---------------------------------------------------------------- arrivals

export interface Memento {
  /** The tile it stands on. */
  readonly tile: Point;
  /** Starts its arrival; `landed` runs once it stands. */
  arrive(time: number, landed: () => void): void;
  /** Stands already arrived, quietly: a win kept from an earlier visit. */
  stand(time: number): void;
  update(time: number, dt: number): void;
  /** Where the camera should look while it arrives and settles, or null. */
  framing(time: number): Point | null;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** A time not yet come: an arrival's start, its landing. */
const NONE = -Infinity;

/** Seconds between the shine's passes, and one pass. */
const SHINE = 1.1, SHINE_EVERY = 6;

/** A shine running over a carving now and then, eased, a pixel a frame of the band; starts once `begin` is called. */
function shiner(carving: Carving, sprite: Sprite) {
  const frames = packTextures(carving.shineFrames().map(r => r.texture()));
  sprite.texture = frames[0];
  let next = Infinity;
  return {
    begin(time: number) { next = time + 1.2; },
    update(time: number) {
      if (time < next) return;
      const p = (time - next) / SHINE;
      if (p >= 1) { sprite.texture = frames[0]; next = time + SHINE_EVERY * (0.8 + Math.random() * 0.4); }
      else sprite.texture = frames[1 + Math.min(frames.length - 2, Math.floor(smooth(p) * (frames.length - 1)))];
    },
  };
}

/** Half a building's length, leaning more north and lighter: props whose full cast would read as a slab beside them. */
export const SOFT_SHADOW = { sun: 2.1, east: 0.6, alpha: 48 };

/**
 * Its shadow cast by the islands' sun onto the ground, as the buildings' are: each pixel `z` rows above the foot
 * thrown z/1.05 east and 0.8 of that north, from a silhouette standing on its front line. One texel a pixel. A
 * larger `sun` shortens it, a smaller `east` leans it less, and `alpha` lightens it, for slight things whose full
 * shadow would outweigh them.
 */
export function castShadow(r: Raster, ay: number, { sun = 1.05, east = 1, north = 0.8, alpha = 82 } = {}): { raster: Raster; ox: number; oy: number } {
  const reach = Math.ceil((east * r.h) / sun), w = r.w + reach + 1, h = Math.ceil((north * r.h) / sun) + 3;
  const out = new Raster(w, h), oy = h - 2;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    if (r.get(x, y) < 0) continue;
    const z = ay - y;
    if (z < 0) continue;
    out.set(Math.floor(x + (east * z) / sun), oy - Math.floor((north * z) / sun), 0x0a0d10, alpha);
  }
  // A contact shade along the foot.
  for (let x = 0; x < r.w; x++) if (r.get(x, ay) >= 0) out.set(x, oy + 1, 0x0a0d10, Math.round((alpha * 56) / 82));
  return { raster: out, ox: 0, oy };
}

type Blade = Foliage['blades'][number];

/**
 * The fish rise where Intercontinental Fish waited: the ground in the clearing shudders, the thicket round it shivers
 * and sheds leaves, the earth heaves open, and the statue grinds up out of it, throwing clods and dust, until it stands
 * with a thud and a gust of leaves. A shine runs over the bronze now and then. All on the ground's art grid.
 */
export function fishMemento(o: {
  atlases: Atlases; sorted: Container; shadows: Container; tile: Point; theme: Theme; blades: Blade[]; claim(b: Blade): void; shake(amount: number): void;
}): Memento {
  const { tile, theme } = o, GP = B / 25;
  const statue = fishStatue(), carving = statue.carving, H = carving.h;
  // Its foot's middle on the ground's grid, a little in front of the tile's middle.
  const at = { x: placeX((tile.x + 0.5) * 25, carving.w) * GP, y: Math.round((tile.y + 0.86) * 25) * GP };
  const body = new Container(), sprite = new Sprite();
  sprite.anchor.set(statue.ax / carving.w, statue.ay / H);
  sprite.scale.set(GP);
  body.addChild(sprite);
  body.position.set(at.x, at.y);
  body.zIndex = at.y;
  body.visible = false;
  const shine = shiner(carving, sprite);
  // Under the ground it rises from, nothing shows.
  const mask = new Graphics().rect(at.x - 3 * B, at.y - 5 * B, 6 * B, 5 * B + GP).fill(0xffffff);
  body.mask = mask;
  o.sorted.addChild(mask, body);

  const cast = castShadow(carving.raster(), statue.ay, SOFT_SHADOW), shadow = new Sprite(cast.raster.texture());
  shadow.anchor.set(statue.ax / cast.raster.w, cast.oy / cast.raster.h);
  shadow.scale.set(GP);
  shadow.position.set(at.x, at.y);
  shadow.alpha = 0;
  o.shadows.addChild(shadow);

  // The heaved earth: a hole the plinth's footprint, a ring of clods round it, its front lip drawn over the foot.
  const dirt = theme.palette, SOIL = [mixColor(dirt.dirtDusty, dirt.highlight, 0.22), dirt.dirtDusty, dirt.dirt, dirt.dirtDark, scaleColor(dirt.dirtDark, 0.62)];
  const fw = (statue.foot ?? carving.w) | 1, fd = 9, rim = 4;
  const ew = fw + 2 * rim, eh = fd + 2 * rim;
  const hole = new Raster(ew, eh), back = new Raster(ew, eh), lip = new Raster(ew, eh);
  {
    const labels = new Int32Array(ew * eh).fill(-1), m = new Mirror(ew / 2);
    for (let y = 0; y < eh; y++) for (let x = 0; x < ew; x++) {
      // The ring round the footprint, rounder at its corners, ragged at its outer edge.
      const fx = m.fold(x), dx = Math.max(0, rim - fx - 0.5), dy = Math.max(0, rim - y - 0.5, y + 0.5 - (rim + fd));
      const out = Math.hypot(dx, dy * 1.2), rag = hash(fx >> 1, y >> 1, 517) * 1.6;
      if (out > rim - 0.6 - rag * 0.6) continue;
      if (dx === 0 && dy === 0) { hole.set(x, y, SOIL[4]); continue; }
      // Clods in clusters: lit on top, dark at their feet; a step lighter toward the hole's lip, where they were torn.
      const n = hash(fx >> 1, (y + (fx & 1)) >> 1, 521), near = out < 1.4 ? -1 : 0;
      labels[y * ew + x] = Math.max(0, Math.min(4, (n < 0.33 ? 1 : n < 0.72 ? 2 : 3) + near));
    }
    despeckle(labels, ew, eh, 3);
    for (let y = 0; y < eh; y++) for (let x = 0; x < ew; x++) {
      const l = labels[y * ew + x];
      if (l < 0) continue;
      // A clod's foot falls in the shade of the one above it.
      const s = y + 1 < eh && labels[(y + 1) * ew + x] < 0 && l < 3 ? l + 1 : l;
      (y >= rim + fd - 1 ? lip : back).set(x, y, SOIL[s]);
    }
  }
  const earth = (r: Raster, parent: Container, z?: number) => {
    const s = new Sprite(r.texture());
    // The footprint's front edge at the plinth's foot.
    s.anchor.set(middle(ew) / ew, (rim + fd) / eh);
    s.scale.set(GP);
    s.position.set(at.x, at.y + GP);
    s.alpha = 0;
    if (z !== undefined) s.zIndex = z;
    parent.addChild(s);
    return s;
  };
  const holeS = earth(hole, o.shadows), backS = earth(back, o.shadows), lipS = earth(lip, o.sorted, at.y + 0.5);

  // The thicket round the clearing: its blades shiver, and leaves fall from it.
  const near = o.blades.filter(b => b.inBush && Math.hypot(b.x / B - tile.x - 0.5, b.y / B - tile.y - 0.5) < 7);
  const shakes = new Map<Blade, { age: number; power: number; phase: number }>();
  const shiver = (power: number) => {
    for (const b of near) {
      const d = Math.hypot(b.x / B - tile.x - 0.5, b.y / B - tile.y - 0.5);
      const p = power * Math.max(0.15, 1 - d / 7.5), s = shakes.get(b);
      if (!s || s.power * Math.exp(-s.age * 3) < p) shakes.set(b, { age: 0, power: p, phase: Math.random() * 6.3 });
    }
  };
  interface Bit { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; floor: number; leaf: boolean; phase: number }
  const bits: Bit[] = [];
  const leaf = (x: number, y: number, vx: number, vy: number) => {
    const c = mixColor(theme.bushTintMin, theme.bushTintMax, Math.random()), s = dot(mixColor(c, theme.bushBase, 0.2), Math.random() < 0.35 ? 2 : 1);
    s.zIndex = y + B * 0.5;
    o.sorted.addChild(s);
    bits.push({ s, x, y: y - B * 0.3, vx, vy, age: 0, life: 1.6 + Math.random() * 1.4, floor: y + B * (0.1 + Math.random() * 0.5), leaf: true, phase: Math.random() * 6.3 });
  };
  const shed = (n: number, gust: number) => {
    for (let i = 0; i < n && near.length; i++) {
      const b = near[Math.floor(Math.random() * near.length)], dx = b.x - at.x, dy = b.y - at.y, d = Math.hypot(dx, dy) || 1;
      leaf(b.x + (Math.random() - 0.5) * B * 0.4, b.y, (dx / d) * gust * B * (0.6 + Math.random()), -B * (0.4 + Math.random() * 0.8) * (0.4 + gust));
    }
  };
  const clod = () => {
    // Off the hole's rim, flung out and up.
    const side = Math.random() < 0.5 ? -1 : 1, x = at.x + side * (fw / 2 + Math.random() * 1.5) * GP * (0.4 + Math.random() * 0.6), y = at.y - Math.random() * fd * GP;
    const s = dot(SOIL[1 + Math.floor(Math.random() * 3)], Math.random() < 0.4 ? 2 : 1);
    s.zIndex = y + 1;
    o.sorted.addChild(s);
    bits.push({ s, x, y: y - B * 0.1, vx: side * B * (0.3 + Math.random() * 1.1), vy: -B * (1.6 + Math.random() * 1.6), age: 0, life: 0.9 + Math.random() * 0.6, floor: y + B * (0.1 + Math.random() * 0.3), leaf: false, phase: 0 });
  };
  const dust: { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; base: number }[] = [];
  const smoke = [0, 1, 2, 3].map(r => o.atlases.sprite('effects', 'smoke', r));
  const DUST = mixColor(dirt.dirtDusty, 0xe8d6bc, 0.55);
  const puff = (x: number, y: number, vx: number, vy: number, size: number, life: number) => {
    const s = new Sprite(smoke[Math.floor(Math.random() * 4)].texture);
    s.anchor.set(0.5, 0.8);
    s.tint = DUST;
    s.zIndex = y + (vy > 0 ? 1 : -1);
    o.sorted.addChild(s);
    dust.push({ s, x, y, vx, vy, age: 0, life, base: (B / 40) * size });
  };

  /** The tufts where the earth heaves are torn up with it, flung as leaves as it rises. */
  const tear = (fling: boolean) => {
    for (let i = o.blades.length - 1; i >= 0; i--) {
      const b = o.blades[i];
      if (b.inBush || Math.abs(b.x - at.x) > (ew / 2) * GP || b.y < at.y - (rim + fd) * GP || b.y > at.y + rim * GP) continue;
      b.sprite.destroy();
      o.blades.splice(i, 1);
      if (fling) leaf(b.x, b.y, (Math.random() - 0.5) * B, -B * (1 + Math.random()));
    }
  };

  // Unset times are NONE, not -1: one stood from the start dates its arrival before the clock's 0.
  let arriveAt = NONE, landedAt = NONE, onLand: (() => void) | null = null, rumble = 0, nextClod = 0, nextPuff = 0;
  const LEAD = 1.1, RISE = 1.7, sink = H * GP;
  return {
    tile,
    framing(time) {
      if (arriveAt === NONE || (landedAt !== NONE && time > landedAt + 1.8)) return null;
      return { x: at.x, y: at.y - sink * 0.45 };
    },
    arrive(time, landed) {
      if (arriveAt !== NONE) return;
      arriveAt = time;
      onLand = landed;
      shiver(0.5);
      shed(6, 0.2);
      tear(true);
    },
    stand(time) {
      if (arriveAt !== NONE) return;
      landedAt = time - 2;
      arriveAt = landedAt - LEAD - RISE;
      tear(false);
      body.visible = true;
      body.position.y = at.y;
      body.mask = null;
      mask.destroy();
      holeS.visible = false;
      backS.alpha = lipS.alpha = shadow.alpha = 1;
      shine.begin(time);
    },
    update(time, dt) {
      for (const [b, s] of shakes) {
        s.age += dt;
        const e = s.power * Math.exp(-s.age * 2.4);
        o.claim(b);
        b.sprite.skew.x += e * 0.3 * Math.sin(s.age * 22 + s.phase);
        if (e < 0.01) shakes.delete(b);
      }
      for (let i = bits.length - 1; i >= 0; i--) {
        const p = bits[i];
        p.age += dt;
        if (p.leaf) {
          // A leaf tops out, then sails down swinging side to side.
          p.vy = Math.min(p.vy + B * 5 * dt, B * 0.45);
          p.x += (p.vx * Math.exp(-p.age * 2) + Math.sin(p.age * 7 + p.phase) * B * 0.35) * dt;
        } else {
          p.vy += B * 9 * dt;
          p.x += p.vx * dt;
        }
        p.y = Math.min(p.y + p.vy * dt, p.floor);
        p.s.position.set(snap(p.x), snap(p.y));
        p.s.alpha = stepped((p.life - p.age) / 0.35, 3);
        if (p.age >= p.life) { p.s.destroy(); bits.splice(i, 1); }
      }
      for (let i = dust.length - 1; i >= 0; i--) {
        const p = dust[i];
        p.age += dt;
        const n = p.age / p.life;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= Math.exp(-dt * 4); p.vy *= Math.exp(-dt * 4);
        p.s.position.set(snap(p.x), snap(p.y));
        p.s.scale.set(p.base * (1 + 0.8 * n));
        p.s.alpha = 0.7 * stepped(1 - n, 3);
        if (n >= 1) { p.s.destroy(); dust.splice(i, 1); }
      }
      if (arriveAt === NONE) return;
      const t = time - arriveAt;
      if (landedAt === NONE) {
        // The ground shudders, harder as the stone nears the surface.
        rumble += dt;
        if (rumble > 0.09) { rumble = 0; o.shake(0.02 + 0.03 * smooth(t / LEAD)); }
        const open = smooth(t / LEAD);
        holeS.alpha = backS.alpha = lipS.alpha = open;
        if (Math.random() < dt * 4) shed(1, 0.1);
      }
      if (t < LEAD) return;
      body.visible = true;
      const f = Math.min(1, (t - LEAD) / RISE), e = smooth(f);
      body.position.y = at.y + sink * (1 - e);
      shadow.alpha = e * e;
      if (landedAt === NONE && f < 1) {
        if (time >= nextClod) { nextClod = time + 0.05 + Math.random() * 0.08; clod(); }
        if (time >= nextPuff) {
          nextPuff = time + 0.12;
          const side = Math.random() < 0.5 ? -1 : 1;
          puff(at.x + side * Math.random() * fw * 0.5 * GP, at.y + GP, side * B * 0.5, -B * 0.15, 0.55 + Math.random() * 0.3, 0.7);
        }
      }
      if (f >= 1 && landedAt === NONE) {
        landedAt = time;
        body.position.y = at.y;
        body.mask = null;
        mask.destroy();
        holeS.visible = false;
        o.shake(0.14);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
          puff(at.x + Math.cos(a) * B * 0.6, at.y - B * 0.1 + Math.sin(a) * B * 0.25, Math.cos(a) * B * 1.6, Math.sin(a) * B * 0.6 - B * 0.12, 0.6 + Math.random() * 0.35, 0.55 + Math.random() * 0.25);
        }
        // The thud shakes the thicket, and a gust strips it.
        shiver(1.2);
        shed(26, 1);
        shine.begin(time);
        onLand?.();
      }
      if (landedAt !== NONE) shine.update(time);
    },
  };
}
