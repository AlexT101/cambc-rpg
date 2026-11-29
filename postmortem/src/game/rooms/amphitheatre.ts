import { bayer } from '../fx/pixel';
import { fbm, hash } from '../noise';

/**
 * An amphitheatre painted as pixel art: a heightfield of rings round an elliptical floor (a podium wall, stepped
 * tiers, an arcaded outer gallery, a plaza and the cliff under it), drawn column by column from the front in the
 * game's projection (a height of z draws z higher on screen), lit by the visualiser's sun with cast shadows. The
 * coliseum room and the building outside are both painted here, at their own scales.
 *
 * Rings are similar ellipses: a point's plane radius is hypot(dx, dy / k), so the floor reads as a circle seen at
 * an angle and each tier keeps its depth all the way round.
 */

/** Ramps, lightest first; each darkens toward a cool violet-grey, as the cliffs' rock does. */
export const MARBLE = [0xe6e1d8, 0xd7d1c6, 0xc6bfb3, 0xb1aa9f, 0x9a9389, 0x827c75, 0x6a6562, 0x535056, 0x3d3b43, 0x2a2931];
/** Travertine for everything built round the floor: warmer and a little darker than its marble, so the two part. */
export const STONE = [0xcfc4b1, 0xbdb09b, 0xaa9c85, 0x958871, 0x7f7362, 0x6a6056, 0x57504c, 0x454047, 0x34313a, 0x25232b];
/** Slate inlay in the floor. */
const SLATE = [0x9aa4ae, 0x818c99, 0x6a7584, 0x566070, 0x434b5a, 0x323845];
export const GOLD = [0xfff2b3, 0xf3d272, 0xd9a948, 0xae7d33, 0x7c5728, 0x4d361d];
export const TERRA = [0xf0b18a, 0xd8845c, 0xb55d3e, 0x8c412e, 0x642c24, 0x3f1c1a];
export const BLUE = [0xbfd3e4, 0x92b0cd, 0x6888ae, 0x4b6791, 0x344a6d, 0x23324c];
export const BRONZE = [0xe7b77e, 0xc48d55, 0x99663a, 0x6e4628, 0x472d1c, 0x2a1b13];
export const DARK = [0x3d3949, 0x2c2937, 0x201e29, 0x16151d, 0x0f0e14];
const ROCK = [0x857870, 0x695e60, 0x504851, 0x3b3541, 0x292530, 0x17151d];
const SOIL = [0xa47d52, 0x8a6444, 0x6e4d38, 0x543830, 0x382527, 0x1c1416];
/** A full stand seen from afar: tunics, skin, hair. */
const CROWD = [0xc98f6e, 0x8fa3b8, 0xd9c48a, 0xdcc0a2, 0x9a5a46, 0x6d7f99, 0xe8e2d6, 0x8c8f62, 0xa8735a, 0x6b5a4c];

const Band = { Void: 0, Floor: 1, Podium: 2, Tier: 3, Gallery: 4, Plaza: 5, Passage: 6, Box: 7, Yard: 8 } as const;

export interface Geometry {
  /** Art pixels a tile. */
  P: number;
  /** The canvas, in tiles, and the floor's centre in it. */
  width: number;
  height: number;
  cx: number;
  cy: number;
  /** Depth over width of every ring. */
  k: number;
  /** Plane radius of the floor, and the depth of each ring outside it, in tiles. */
  floor: number;
  podium: number;
  tiers: number;
  tier: number;
  gallery: number;
  plaza: number;
  /** Heights, in tiles on screen. */
  podiumH: number;
  tierH: number;
  galleryH: number;
  /**
   * The outer wall's height over the side toward the camera, as a game's cutaway: lower than `galleryH`, the near
   * stands show over it. Its full-height stretches end in pylons a little south of east and west.
   */
  nearGalleryH?: number;
  /** Depth of the cliff under the south rim, tiles; 0 makes the plaza a shadow catcher on the ground instead. */
  cliff: number;
  /** Half-widths, tiles: the passage cut south through the stands, the loge over the north gate, the gate itself. */
  passage?: number;
  box?: number;
  gate?: number;
  seed: number;
}

export interface Style {
  /** The building's small arena: crowds as specks of colour, a plain floor. */
  mini: boolean;
  /** Facade storeys from the ground up, art pixels; whatever is left under the wall's top is the attic. */
  storeys: number[];
  /** Bay pitches of the facade's and the gallery's arcades, plane tiles. */
  bay: number;
  galleryBay: number;
  /** Degrees between aisles, 0 for none. */
  aisles: number;
  /** A wide, lit gate in the facade's front bay. */
  mainGate?: boolean;
}

/** The sine of the angle past east and west where the near wall drops to its cutaway height. */
const NEAR_SIN = 0.34;
/** Sun: toward it is west, south and up, as the visualiser lights its scene; heights climb SUN art pixels a step. */
const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
const AMBIENT = 0.2, TOP_LIGHT = AMBIENT + (1 - AMBIENT) * LIGHT[2];
const SUN = 1.05;
/** Ramp steps a face loses from full sun to none. */
const SHADE_SPAN = 3.8;
/** Plane depth of a building's plinth, tiles. */
const PLINTH = 0.1;
/** The share of the night's ambient the fighting ground gets: darker than the stands round it. */
const NIGHT_FLOOR = 0.7;
/** How much of the fires' light on the ground a surface takes at night: the ground, a step's top, a wall's face. */
const FIRE_TAKEN = { ground: 255, top: 150, face: 105 };

export interface Rings {
  R0: number; R1: number; R2: number; R3: number; R4: number;
  /** Heights in art pixels: the podium's, tier i's tread, and the outer wall's at a plane angle. */
  hp: number;
  tierTop(i: number): number;
  wallTop(th: number): number;
}

export function rings(g: Geometry): Rings {
  const R0 = g.floor, R1 = R0 + g.podium, R2 = R1 + g.tiers * g.tier, R3 = R2 + g.gallery, R4 = R3 + g.plaza;
  const hp = Math.round(g.podiumH * g.P);
  const tierTop = (i: number) => Math.round(hp + (i + 1) * g.tierH * g.P);
  const top = tierTop(g.tiers - 1), far = Math.round(top + g.galleryH * g.P), near = Math.round(top + (g.nearGalleryH ?? g.galleryH) * g.P);
  return { R0, R1, R2, R3, R4, hp, tierTop, wallTop: th => (Math.sin(th) > NEAR_SIN ? near : far) };
}

export interface Painted {
  /** Everything, opaque where there is stone. */
  base: HTMLCanvasElement;
  /** The south half's structures alone, drawn over whatever stands on the floor behind them. */
  front: HTMLCanvasElement;
  /** Cast shadow and contact shade on the ground round a building (no cliff). */
  shadow: HTMLCanvasElement;
  /** The outer wall carried over the south passage, from the arch up. */
  bridge: HTMLCanvasElement;
  /** Where night falls: white on stone, grey on the ground fought over, clear elsewhere. */
  night: HTMLCanvasElement;
  /** Per pixel, for lighting it from points on the ground: red, how much light it takes; green, its height in art pixels. */
  lit: ImageData;
}

interface Mat { ramp: number[]; idx: number; lit?: boolean; dither?: boolean; color?: number }

export function paintAmphitheatre(g: Geometry, st: Style): Painted {
  const { P, k } = g, W = Math.round(g.width * P), H = Math.round(g.height * P), N = W * H;
  const r = rings(g), { R0, R1, R2, R3, R4, hp } = r;
  const tierDepth = g.tier, nTiers = g.tiers;
  const boxRows = 2;
  const band = new Uint8Array(N), tierOf = new Int8Array(N), aisle = new Uint8Array(N), hmap = new Int16Array(N).fill(-1);
  const S = new Float32Array(N), T = new Float32Array(N);
  let hmax = 0;
  const aisleStep = st.aisles ? (st.aisles * Math.PI) / 180 : 0;

  // ---------------------------------------------------------------- the heightfield
  for (let gy = 0; gy < H; gy++) for (let x = 0; x < W; x++) {
    const i = gy * W + x, tx = (x + 0.5) / P - g.cx, ty = (gy + 0.5) / P - g.cy, u = tx, v = ty / k;
    const s = Math.hypot(u, v), th = Math.atan2(v, u);
    S[i] = s; T[i] = th;
    let b: number = Band.Void, h = -1;
    if (s < R0) { b = Band.Floor; h = 0; }
    else if (s < R1) { b = Band.Podium; h = hp; }
    else if (s < R2) {
      const t = Math.min(nTiers - 1, Math.floor((s - R1) / tierDepth));
      b = Band.Tier; h = r.tierTop(t); tierOf[i] = t;
      if (aisleStep) {
        const a = th - aisleStep / 2, off = a - Math.round(a / aisleStep) * aisleStep;
        // Stairs: each tier split into two steps.
        if (Math.abs(off) * s < 0.32 && Math.abs(tx) > (g.passage ?? 0) + 0.6 && Math.abs(tx) > (g.box ?? 0) + 0.4) {
          aisle[i] = 1;
          if ((s - R1) / tierDepth - t < 0.5) h -= Math.round((g.tierH * P) / 2);
        }
      }
    } else if (s < R3) { b = Band.Gallery; h = r.wallTop(th); }
    // A building stands on a low plinth, a step proud of the ground.
    else if (!g.cliff && s < R3 + PLINTH) { b = Band.Plaza; h = Math.round(P * 0.07); }
    else if (s < R4) { b = g.cliff ? Band.Plaza : Band.Yard; h = 0; }
    if (g.passage && v > 0 && s >= R0 && s < R4 && Math.abs(tx) < g.passage) { b = Band.Passage; h = 0; }
    if (g.box && v < 0 && Math.abs(tx) < g.box && s >= R1 && s < R1 + boxRows * tierDepth) { b = Band.Box; h = r.tierTop(boxRows - 1); }
    band[i] = b;
    hmap[i] = h;
    if (h > hmax) hmax = h;
  }

  /** The cliff's depth under each column: slabs of their own depth, each ending in a point. */
  const cliffDepth = new Int16Array(W);
  if (g.cliff) {
    let x = 0, n = 0;
    while (x < W) {
      const w = 5 + Math.floor(hash(n, 1, g.seed) * 5), d = g.cliff * P * (0.55 + 0.45 * hash(n, 2, g.seed));
      for (let j = 0; j < w && x + j < W; j++) {
        const edge = Math.min(j, w - 1 - j) / (w / 2);
        cliffDepth[x + j] = Math.round(d * (0.75 + 0.25 * Math.sqrt(edge)));
      }
      x += w; n++;
    }
  }

  // ---------------------------------------------------------------- painting, front to back
  const own = new Int32Array(N).fill(-1), topPx = new Uint8Array(N);
  for (let x = 0; x < W; x++) {
    for (let gy = H - 1; gy >= 0; gy--) {
      const i = gy * W + x, h = hmap[i];
      if (h < 0) continue;
      const t = gy - h;
      let b = gy;
      const southEdge = gy + 1 >= H || hmap[i + W] < 0;
      if (g.cliff && southEdge && band[i] !== Band.Floor) b = gy + cliffDepth[x];
      for (let sy = Math.max(0, t); sy <= Math.min(H - 1, b); sy++) {
        const j = sy * W + x;
        if (own[j] >= 0) continue;
        own[j] = i;
        topPx[j] = sy === t ? 1 : 0;
      }
    }
  }

  const hAt = (x: number, gy: number) => (x < 0 || gy < 0 || x >= W || gy >= H ? -1 : hmap[(gy | 0) * W + (x | 0)]);
  /** Whether a point (art pixels; z up) has stone between it and the sun. */
  const shadowed = (x: number, gy: number, z: number) => {
    const dy = 0.8 * k;
    z += 0.6;
    for (;;) {
      x -= 1; gy += dy; z += SUN;
      if (z > hmax) return false;
      const h = hAt(x, gy);
      if (h > z) return true;
      if (x < 0 || gy >= H) return false;
    }
  };
  /** Ramp steps a surface loses to its facing and to shadow. */
  const shade = (nx: number, ny: number, nz: number, inShadow: boolean) => {
    const lam = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
    return (1 - (AMBIENT + (1 - AMBIENT) * (inShadow ? 0 : lam)) / TOP_LIGHT) * SHADE_SPAN;
  };

  // Pixel scales: art pixels per plane tile along the ring and across it, at plane angle th.
  const along = (th: number) => P * Math.sqrt(Math.sin(th) ** 2 + k * k * Math.cos(th) ** 2);
  const across = (th: number) => P * Math.sqrt(Math.cos(th) ** 2 + k * k * Math.sin(th) ** 2);
  /** Art pixels from a point to the arc of radius r0. */
  const arc = (s: number, th: number, r0: number) => Math.abs(s - r0) * across(th);
  /** Art pixels from a point to the ray at angle a0. */
  const ray = (s: number, th: number, a0: number) => (Math.cos(th - a0) < 0 ? 1e9 : s * Math.abs(Math.sin(th - a0)) * along(th));
  /** The nearest of n evenly spaced rays (offset by half a step with `half`): its index and the distance to it. */
  const rays = (s: number, th: number, n: number, half = 0) => {
    const step = (2 * Math.PI) / n, q = Math.round(th / step - half), a0 = (q + half) * step;
    return { q: ((q % n) + n) % n, d: ray(s, th, a0) };
  };
  /** Along-ring position in art pixels from the nearest bay centre (bays of `pitch` plane tiles at radius rr). */
  const bay = (th: number, rr: number, pitch: number) => {
    const n = Math.max(4, Math.round((2 * Math.PI * rr) / pitch)), f = (th * n) / (2 * Math.PI);
    const q = Math.round(f);
    return { q: ((q % n) + n) % n, d: (f - q) * ((2 * Math.PI * rr) / n) * along(th), half: 0.5 * ((2 * Math.PI * rr) / n) * along(th) };
  };

  // ---------------------------------------------------------------- materials
  const M = (ramp: number[], idx: number, extra: Partial<Mat> = {}): Mat => ({ ramp, idx, lit: true, ...extra });

  const meander = (s: number, th: number, r0: number, r1: number): boolean => {
    // A Greek key: hooks rising from the band's inner border, curling over, on a 6 by 6 grid, lines 2 apart.
    const mid = (r0 + r1) / 2, n = Math.round((2 * Math.PI * mid) / ((r1 - r0) * 1.05));
    const fa = (((th / (2 * Math.PI)) * n) % 1 + 1) % 1 * 6, fr = ((s - r0) / (r1 - r0)) * 6;
    const ua = ((2 * Math.PI * mid) / n / 6) * along(th) * (s / mid), ur = ((r1 - r0) / 6) * across(th);
    const seg = (a0: number, r0_: number, a1: number, r1_: number) => {
      // Distance in art pixels from the point to a grid segment (axis-aligned), wrapping along the band.
      let best = 1e9;
      for (const wrap of [-6, 0, 6]) {
        const ca = Math.max(Math.min(a0, a1), Math.min(Math.max(a0, a1), fa + wrap)), cr = Math.max(Math.min(r0_, r1_), Math.min(Math.max(r0_, r1_), fr));
        best = Math.min(best, Math.hypot((fa + wrap - ca) * ua, (fr - cr) * ur));
      }
      return best;
    };
    const w = 0.95;
    return seg(0, 0, 6, 0) < w || seg(0, 6, 6, 6) < w || seg(0, 0, 0, 4) < w || seg(0, 4, 4, 4) < w || seg(4, 4, 4, 2) < w || seg(4, 2, 2, 2) < w;
  };

  /** Where a star's edge crosses the ray at angle a: tips at `tips` radius alternating with `valley`. */
  const starEdge = (a: number, points: number, long: number, short: number, valley: number) => {
    const step = (2 * Math.PI) / points, q = Math.floor(a / step), base = q * step, f = a - base;
    // Between tip q (at base) and tip q+1, through the valley at the middle.
    const tipR = (n: number) => ((((n % points) + points) % points) % 2 === 0 ? long : short);
    const [a0, r0, a1, r1] = f < step / 2 ? [base, tipR(q), base + step / 2, valley] : [base + step / 2, valley, base + step, tipR(q + 1)];
    const Tx = r0 * Math.cos(a0), Ty = r0 * Math.sin(a0), Vx = r1 * Math.cos(a1) - Tx, Vy = r1 * Math.sin(a1) - Ty;
    const dx = Math.cos(a), dy = Math.sin(a);
    return { r: (Tx * Vy - Ty * Vx) / (dx * Vy - dy * Vx), tip: f < step / 2 ? q : q + 1, side: f < step / 2 ? 1 : -1 };
  };

  /**
   * The floor, inlaid in greys and slate from the rim in: a dark kerb, slabs with inset borders, a Greek key, a
   * band of lozenges, rings of bordered slabs, an interlaced guilloche, and a sixteen-point star round a dark boss.
   */
  const floorRoom = (s: number, th: number, u: number, v: number): Mat => {
    const R = R0, ps = across(th);
    /** Inside a cell of `aw` by `rw` art pixels at (fa, fr) in [0, 1): an inset line `inset` pixels in. */
    const insetLine = (fa: number, fr: number, aw: number, rw: number, inset: number) => {
      const e = Math.min(fa * aw, (1 - fa) * aw, fr * rw, (1 - fr) * rw);
      return Math.abs(e - inset) < 0.5;
    };
    /** n cells round the ring: this point's cell, the position in it, and the cell's width in art pixels. */
    const cells = (n: number, offset = 0) => {
      const f = ((th / (2 * Math.PI)) * n + offset) % n, fa = ((f % 1) + 1) % 1;
      return { q: Math.floor((f + n) % n), fa, aw: ((2 * Math.PI * s) / n) * along(th) };
    };
    let m: Mat;
    if (s >= R - 0.5) {
      const c = cells(Math.round((2 * Math.PI * R) / 2));
      m = M(MARBLE, arc(s, th, R - 0.5) < 0.5 || c.fa * c.aw < 0.5 ? 6 : 4);
    } else if (s >= R - 1.6) {
      const r0 = R - 1.6, rw = 1.1 * ps, fr = (s - r0) / 1.1, c = cells(Math.round((2 * Math.PI * (R - 1.05)) / 1.5), 0.5);
      if (fr * rw < 0.5 || c.fa * c.aw < 0.5) m = M(MARBLE, 4.6);
      else m = M(MARBLE, insetLine(c.fa, fr, c.aw, rw, 2.5) ? 3 : c.q % 2 ? 2 : 1);
    } else if (s >= R - 2.75) {
      const r0 = R - 2.65, r1 = R - 1.7;
      if (arc(s, th, R - 2.75) < 0.5 || arc(s, th, R - 1.6) < 0.5) m = M(MARBLE, 4.6);
      else if (s < r0 || s > r1) m = M(MARBLE, 1);
      else m = meander(s, th, r0, r1) ? M(SLATE, 0.9) : M(MARBLE, 1);
    } else if (s >= R - 3.75) {
      // Lozenges: a diamond in each cell, alternately dark and light, outlined.
      const r0 = R - 3.75, rw = 1 * ps, fr = (s - r0) / 1, c = cells(Math.round((2 * Math.PI * (R - 3.25)) / 1.1));
      const d = Math.abs(c.fa - 0.5) * c.aw / (c.aw / 2) + Math.abs(fr - 0.5) * rw / (rw / 2), edge = Math.min(c.aw, rw) / 2;
      if (arc(s, th, R - 3.75) < 0.5) m = M(MARBLE, 4.6);
      else if (Math.abs(d - 0.86) * edge < 0.6) m = M(MARBLE, 3.4);
      else if (d < 0.86) m = c.q % 2 ? M(SLATE, 0.6) : M(MARBLE, 2.4);
      else m = M(MARBLE, d > 1.6 ? 1 : 2);
    } else if (s >= 4.7) {
      // Rings of slabs, staggered, each with an inset border; alternate rings a step darker.
      const ringW = 1.25, ring = Math.floor((s - 4.7) / ringW), fr = (s - 4.7) / ringW - ring, rw = ringW * ps;
      const c = cells(Math.max(8, Math.round((2 * Math.PI * (4.7 + (ring + 0.5) * ringW)) / 1.7)), ring % 2 ? 0.5 : 0);
      if (fr * rw < 0.5 || c.fa * c.aw < 0.5) m = M(MARBLE, 4);
      else if (insetLine(c.fa, fr, c.aw, rw, 3)) m = M(MARBLE, 3);
      else m = M(MARBLE, (ring + c.q) % 2 ? 2 : 1);
      const slab = hash(c.q, ring, g.seed);
      if (slab < 0.4 && Math.abs(fbm(u * 1.6 + 5, v * 1.6, g.seed + 17, 3) - 0.5) < 0.014) m.idx += 1;
    } else if (s >= 3.6) {
      // A guilloche: two cords crossing over and under each other round the medallion.
      const mid = 4.15, amp = 0.32, n = 24, ph = th * n;
      const c1 = mid + amp * Math.sin(ph), c2 = mid - amp * Math.sin(ph), over = Math.cos(ph) > 0;
      const d1 = Math.abs(s - c1) * ps, d2 = Math.abs(s - c2) * ps;
      if (arc(s, th, 3.6) < 0.5 || arc(s, th, 4.7) < 0.5) m = M(MARBLE, 4.6);
      else if ((over ? d1 : d2) < 1.6) m = M(SLATE, (over ? d1 : d2) < 0.6 ? 0.4 : 1.4);
      else if ((over ? d2 : d1) < 1.6) m = M(SLATE, (over ? d2 : d1) < 0.6 ? 1 : 2);
      else m = M(MARBLE, (s - c2) * (s - c1) < 0 ? 2 : 1);
    } else {
      // A sixteen-point star, long and short points, each split along its ridge into a lit and a shaded facet.
      const e = starEdge(th, 16, 3.45, 2.3, 1.15);
      if (s < 0.7) m = arc(s, th, 0.7) < 0.6 || arc(s, th, 0.35) < 0.5 ? M(MARBLE, 3) : M(MARBLE, s < 0.35 ? 4 : 6);
      else if (Math.abs(s - e.r) * ps < 0.7) m = M(MARBLE, 5);
      else if (s < e.r) {
        const ridge = ray(s, th, (e.tip * 2 * Math.PI) / 16) < 0.5, long = e.tip % 2 === 0;
        m = ridge ? M(MARBLE, 4) : long ? M(MARBLE, e.side > 0 ? 1 : 3) : M(SLATE, e.side > 0 ? 0.8 : 1.9);
      } else m = M(MARBLE, arc(s, th, 2.6) < 0.5 ? 3.6 : 2);
    }
    // Wear: dust in the low spots and hairline cracks.
    if (fbm(u * 0.35 + 3, v * 0.35, g.seed + 31, 4) > 0.68) m.idx += 0.35;
    if (Math.abs(fbm(u * 0.9, v * 0.9, g.seed + 41, 3) - 0.5) < 0.008 && fbm(u * 0.3, v * 0.3, g.seed + 43, 2) > 0.62) m.idx = Math.max(m.idx, 3.4);
    return m;
  };

  const floorMini = (s: number, th: number, u: number, v: number): Mat => {
    if (s < 0.06) return M(GOLD, 1.5);
    if (arc(s, th, R0 * 0.62) < 0.6 || arc(s, th, R0 - 0.04) < 0.6) return M(MARBLE, 3.2);
    const dust = fbm(u * 3, v * 3, g.seed + 5, 3) > 0.6;
    return M(MARBLE, dust ? 1.4 : 0.4);
  };

  /** People in pairs of pixels, with gaps. */
  const crowd = (x: number, y: number) => {
    const n = hash(x >> 1, y, g.seed + 77);
    return n < 0.4 ? CROWD[Math.floor(hash(x >> 1, y, g.seed + 78) * CROWD.length)] : -1;
  };

  /** One storey of arcade: piers with engaged columns of the storey's order between round-headed openings. */
  const arcade = (zs: number, Hs: number, d: number, half: number, order: number, x: number): Mat => {
    const t = Hs - 1 - zs;
    // A short storey gets a three-row entablature: lip, cornice, shadow.
    const ent = Hs >= 22 ? [0.2, 1.1, x & 1 ? 0.8 : 2.7, 1.7, 3.1] : [0.2, 1.3, 3.1];
    if (t < ent.length) return M(MARBLE, ent[t]);
    if (zs === 0) return M(MARBLE, 2.8);
    const wo = half * 0.6, rise = Math.min(wo * 0.8, Hs * 0.3), spring = Hs - ent.length - 1 - rise;
    const inArch = (dd: number) => (zs < spring ? Math.abs(d) < dd : ((zs - spring) / (rise * (dd / wo))) ** 2 + (d / dd) ** 2 < 1);
    if (zs >= 2 && Math.abs(d) < wo && inArch(wo)) {
      const rev = Math.max(1.2, wo * 0.2);
      if (d > wo - rev) return M(MARBLE, 2.4, { lit: false });
      if (zs < 3) return M(DARK, 0.2, { lit: false });
      return M(DARK, 1 + (1.8 * (zs - 2)) / Math.max(1, spring + rise - 2), { lit: false, dither: true });
    }
    if (zs >= spring && Math.abs(d) < wo + 1.6 && inArch(wo + 1.6)) return M(MARBLE, Math.abs(d) < 1.2 && zs > spring + rise - 1 ? 0.1 : 0.7);
    const o = d > 0 ? d - half : d + half, cw = Math.max(1.3, half * 0.17);
    if (Math.abs(o) < cw + 1.2 && zs >= spring - 2 && zs <= spring) {
      if (order === 1 && Math.abs(o) > cw) return M(MARBLE, 3.6);
      if (order === 2) return M(MARBLE, (zs + Math.round(o)) & 1 ? 0.5 : 1.9);
      return M(MARBLE, 0.4);
    }
    if (Math.abs(o) < cw + 1 && zs <= 2) return M(MARBLE, 0.8);
    if (Math.abs(o) < cw) return M(MARBLE, o < -cw / 3 ? 0.6 : o > cw / 3 ? 2.4 : 1.1);
    return M(MARBLE, 1.6);
  };

  /** The attic: a solid band with pilasters, small windows and bronze shields in turn. */
  const attic = (zs: number, Hs: number, d: number, half: number, q: number): Mat => {
    const t = Hs - 1 - zs;
    if (t === 0) return M(MARBLE, 0.2);
    if (t === 1) return M(MARBLE, 1.2);
    if (t === 2) return M(MARBLE, 3.2);
    const o = d > 0 ? d - half : d + half, cw = Math.max(1.3, half * 0.14);
    if (Math.abs(o) < cw) return M(MARBLE, o < 0 ? 0.7 : 2.2);
    const mid = Math.round((Hs - 3) / 2);
    // Small windows, each with a lit sill, and blue roundels ringed in gold, in turn.
    if (q % 2 === 0 && !st.mini && Math.abs(d) < 2.5 && zs > mid - 3 && zs < mid + 3) return zs === mid - 2 ? M(MARBLE, 0.2) : M(DARK, zs > mid + 1 ? 2.6 : 1.4, { lit: false });
    if (q % 2 === 1) {
      const rr = Math.hypot(d, zs - mid), sr = Math.max(2.2, Math.min(4.2, Hs * 0.2));
      if (rr < sr) return rr < 1.1 ? M(GOLD, 1) : rr > sr - 1 ? M(GOLD, d < 0 && zs > mid ? 1.5 : 3) : M(BLUE, d < 0 && zs > mid ? 1.5 : 3);
    }
    return M(MARBLE, zs < 1 ? 2.6 : 1.5);
  };

  /** The main gate: a tall arch through the front bay, torchlight inside, bronze doors folded back. */
  const mainGate = (z: number, d: number, half: number): Mat | null => {
    const wo = half * 0.82, spring = st.storeys[0] + st.storeys[1] * 0.35, rise = wo * 0.9;
    const inside = (w: number) => Math.abs(d) < w && (z < spring || ((z - spring) / (rise * (w / wo))) ** 2 + (d / w) ** 2 < 1);
    if (z >= 1 && inside(wo)) {
      if (Math.abs(d) > wo - 1.6) return M(BRONZE, d < 0 ? 1 : 2.4, { lit: false });
      return M(GOLD, 1.6 + (z / (spring + rise)) * 2.6, { lit: false, dither: true });
    }
    if (inside(wo + 1.8)) return M(MARBLE, Math.abs(d) < 1.2 && z > spring ? 0 : 0.6);
    return null;
  };

  /** The outer wall's face, bottom up. */
  const facade = (z: number, top: number, th: number, x: number): Mat => {
    const b = bay(th, R3, st.bay);
    if (st.mainGate && Math.abs(Math.cos(th)) * R3 < st.bay * 0.75 && Math.sin(th) > 0) {
      const m = mainGate(z, (x + 0.5 - g.cx * P), b.half);
      if (m) return m;
    }
    let base = 0;
    for (let j = 0; j < st.storeys.length; j++) {
      const hs = st.storeys[j], atticFrom = top - Math.max(12, Math.round(hs * 0.7));
      if (base + hs > atticFrom) break;
      if (z < base + hs) return arcade(z - base, hs, b.d, b.half, Math.min(j, 2), x);
      base += hs;
    }
    return attic(z - base, top - base, b.d, b.half, b.q);
  };

  /** The podium's face: a plinth, panels between pilasters with a bronze shield in every other, a fret, a cornice. */
  const podiumFace = (z: number, th: number, tx: number, x: number): Mat => {
    const t = hp - 1 - z;
    if (g.gate && Math.abs(tx) < g.gate) {
      // The north gate: a dark arch barred by a portcullis, framed in voussoirs.
      const w = (g.gate - 0.2) * P, d = tx * P, spring = hp * 0.45, rise = hp * 0.42;
      const inside = (ww: number) => Math.abs(d) < ww && (z < spring || ((z - spring) / (rise * (ww / w))) ** 2 + (d / ww) ** 2 < 1);
      if (inside(w)) {
        const bar = ((Math.round(d) % 5) + 5) % 5, rail = z % 6;
        if (bar === 0 || rail === 4) return M(BRONZE, 3.4, { lit: false });
        if (bar === 1) return M(BRONZE, 2.2, { lit: false });
        return M(DARK, 1.5 + z / hp, { lit: false, dither: true });
      }
      if (inside(w + 3)) return M(MARBLE, Math.abs(d) < 1.5 && z > spring + rise ? 0 : (Math.floor(Math.atan2(z - spring, d) * 5) & 1 ? 0.6 : 1.6));
    }
    if (t === 0) return M(MARBLE, 0.2);
    if (t === 1) return M(MARBLE, 1.2);
    if (t === 2) return M(MARBLE, 3.1);
    if (z === 0) return M(MARBLE, 3.6);
    if (z <= 2) return M(MARBLE, z === 2 ? 1.8 : 2.8);
    // The fret: a square wave between two lines, in blue.
    const f0 = hp - 9;
    if (z >= f0 && z <= f0 + 5) {
      const rz = z - f0, px = ((x % 6) + 6) % 6;
      if (rz === 0 || rz === 5) return M(MARBLE, 3.2);
      // Up at 2, along the top to 5, down at 5, along the bottom round to 2.
      const on = px === 2 || px === 5 || (rz === 1 && px > 2 && px < 5) || (rz === 4 && (px > 5 || px < 2));
      return on ? M(BLUE, 2.3) : M(MARBLE, 0.7);
    }
    const b = bay(th, R0, 1.9), o = b.d > 0 ? b.d - b.half : b.d + b.half;
    if (Math.abs(o) < 2.5) return M(MARBLE, o < -1.2 ? 0.3 : o > 1.2 ? 2.6 : 1.0);
    const top = f0 - 2, bot = 3, edge = Math.abs(o) < 4;
    if (z > top) return M(MARBLE, 1.6);
    if (z === top || (edge && o < 0)) return M(MARBLE, 3.1);
    if (z === bot || (edge && o > 0)) return M(MARBLE, 0.9);
    return M(MARBLE, 2.0);
  };

  /** The gallery's inner face: an arcade under a dentilled cornice, statues' niches dark between the piers. */
  const galleryFace = (z: number, Hs: number, th: number, x: number): Mat => {
    const b = bay(th, R2, st.galleryBay);
    if (z < 2) return M(MARBLE, z === 0 ? 3.4 : 2.4);
    return arcade(z - 2, Hs - 2, b.d, b.half, 1, x);
  };

  /** The loge's front: a red drape in folds under a gold rail, a laurel at its middle. */
  const boxFace = (z: number, Hs: number, tx: number, x: number): Mat => {
    const t = Hs - 1 - z;
    if (t === 0) return M(GOLD, 0.6);
    if (t === 1) return M(GOLD, 2.2);
    if (t === 2) return M(GOLD, 3.6);
    const d = tx * P, mid = Hs * 0.45, rr = Math.hypot(d, (z - mid) * 1.1);
    if (rr > 3.2 && rr < 5.2 && !(z < mid - 2 && Math.abs(d) < 2)) return M(GOLD, (Math.round(rr * 2 + Math.atan2(z - mid, d) * 3) & 1) ? 1.2 : 2.6, { lit: false });
    if (z <= 1) return M(GOLD, (x & 3) === 0 ? 1.5 : 4.4, { lit: false });
    const fold = Math.sin((x / 7) * Math.PI * 2);
    return M(TERRA, 2 + fold * 0.9, { lit: false });
  };

  const riser = (z: number, base: number, Hs: number, s: number, th: number, t: number): Mat => {
    const zl = z - base;
    if (st.mini) return M(MARBLE, zl === Hs - 1 ? 3.6 : zl === 0 ? 3 : 2.2);
    if (zl >= Hs - 1) return M(MARBLE, 4);
    if (zl === 0) return M(MARBLE, 3.6);
    const seats = Math.round((2 * Math.PI * s) / 1.6);
    if (rays(s, th, seats, t % 2 ? 0.5 : 0).d < 0.5) return M(MARBLE, 3.6);
    // Each seat's riser in two blocks, their joint offset from the tier below's.
    if (zl > 1 && rays(s, th, seats, t % 2 ? 0 : 0.5).d < 0.5) return M(MARBLE, 3.2);
    return M(MARBLE, 2.6);
  };

  const tread = (s: number, th: number, t: number, i: number, x: number, gy: number): Mat => {
    const s0 = R1 + t * tierDepth, s1 = s0 + tierDepth, px = across(th);
    if (aisle[i]) {
      const f = (s - s0) / tierDepth;
      return M(MARBLE, (f < 0.5 ? s - s0 : s - s0 - tierDepth / 2) * px < 1 ? 1.2 : 2.4);
    }
    if (g.passage && Math.abs(S[i] * Math.cos(T[i])) < g.passage + 0.3 && Math.sin(T[i]) > 0) return M(MARBLE, Math.abs(S[i] * Math.cos(T[i])) < g.passage + 0.08 ? 3.4 : 0.4);
    if (st.mini) {
      const c = crowd(x, gy);
      if (c >= 0) return { ramp: MARBLE, idx: 0, color: c, lit: true };
    }
    if ((s - s0) * px < 1.2) return M(MARBLE, 0.3);
    if ((s1 - s) * px < 1.2) return M(MARBLE, 2.7);
    if (rays(s, th, Math.round((2 * Math.PI * s) / 1.6), t % 2 ? 0.5 : 0).d < 0.5) return M(MARBLE, 2.6);
    return M(MARBLE, 1.4);
  };

  const plaza = (x: number, gy: number, s: number, th: number): Mat => {
    const px = across(th);
    if (st.mini) return M(MARBLE, (s - R3) * px < 1 ? 3 : 1.4);
    if ((R4 - s) * px < 1.5) return M(MARBLE, 0.4);
    if ((s - R3) * px < 1) return M(MARBLE, 3.6);
    const sx = x / (0.8 * P), sy = gy / (0.8 * P * k) + (Math.floor(sx) % 2) * 0.5;
    if (x % Math.round(0.8 * P) === 0 || Math.abs(sy - Math.round(sy)) * 0.8 * P * k < 0.5) return M(MARBLE, 3.6);
    return M(MARBLE, 1.6 + (hash(Math.floor(sx), Math.floor(sy), g.seed + 9) > 0.6 ? 0.8 : 0));
  };

  const passage = (x: number, gy: number, tx: number): Mat => {
    const w = g.passage! * P, d = tx * P;
    if (w - Math.abs(d) < 1) return M(MARBLE, 3.4);
    const lane = Math.floor((d + w) / (w / 3)), sy = gy / (0.9 * P) + lane * 0.37;
    if (Math.abs(((d + w) % (w / 3))) < 0.5 || Math.abs(sy - Math.round(sy)) * 0.9 * P < 0.5) return M(MARBLE, 3.2);
    // Worn smoother down the middle, where the fighters walk.
    return M(MARBLE, Math.abs(d) < w * 0.3 && fbm(x * 0.1, gy * 0.1, g.seed + 3, 2) > 0.55 ? 0.6 : 1.4);
  };

  const cliff = (zc: number, x: number, depth: number): Mat => {
    if (zc < 4) return M(SOIL, zc < 1 ? 1 : 2 + (hash(x, zc, g.seed) > 0.7 ? 1 : 0));
    const slab = Math.floor((x + Math.floor(fbm(x * 0.05, 1, g.seed, 2) * 6)) / 7), joint = (zc + Math.floor(hash(slab, 5, g.seed) * 9)) % 10 === 0;
    let idx = 0.6 + (zc / depth) * 3.6 + (joint ? 1 : 0);
    if (zc >= depth - 2) idx = 5;
    return M(ROCK, idx, { lit: false, dither: true });
  };

  // ---------------------------------------------------------------- shading
  const base = new ImageData(W, H), front = new ImageData(W, H), shadowImg = new ImageData(W, H), night = new ImageData(W, H), lit = new ImageData(W, H);
  const put = (img: ImageData, j: number, c: number, a = 255) => {
    img.data[j * 4] = (c >> 16) & 255; img.data[j * 4 + 1] = (c >> 8) & 255; img.data[j * 4 + 2] = c & 255; img.data[j * 4 + 3] = a;
  };
  const colorOf = (m: Mat, x: number, y: number) => {
    if (m.color !== undefined) return m.color;
    const n = m.ramp.length - 1, v = m.dither ? m.idx + bayer(x, y) - 0.5 : m.idx;
    return m.ramp[Math.max(0, Math.min(n, Math.round(v)))];
  };

  for (let j = 0; j < N; j++) {
    const i = own[j];
    if (i < 0) continue;
    const x = j % W, sy = (j / W) | 0, gy = (i / W) | 0, b = band[i], s = S[i], th = T[i];
    const u = s * Math.cos(th), v = s * Math.sin(th), tx = (x + 0.5) / P - g.cx;
    const h = hmap[i], z = gy - sy;
    let m: Mat;
    if (!st.mini && b !== Band.Yard) {
      const ground = b === Band.Floor || b === Band.Passage, grey = ground ? Math.round(NIGHT_FLOOR * 255) : 255;
      put(night, j, grey * 0x010101);
      put(lit, j, ((ground ? FIRE_TAKEN.ground : topPx[j] ? FIRE_TAKEN.top : FIRE_TAKEN.face) << 16) | (Math.max(0, Math.min(255, z)) << 8));
    }
    if (topPx[j]) {
      if (b === Band.Yard) {
        const sh = shadowed(x + 0.5, gy + 0.5, 0), ao = (s - R3) * across(th) < 2.5;
        if (sh || ao) put(shadowImg, j, 0x0a0d10, sh ? 82 : 56);
        continue;
      }
      switch (b) {
        case Band.Floor: m = st.mini ? floorMini(s, th, u, v) : floorRoom(s, th, u, v); break;
        case Band.Podium: m = M(MARBLE, (s - R0) * across(th) < 1.2 ? 0.1 : 1.2); break;
        case Band.Tier: m = tread(s, th, tierOf[i], i, x, gy); break;
        case Band.Gallery: m = M(MARBLE, (R3 - s) * across(th) < 1.2 ? 0.4 : (s - R2) * across(th) < 1.2 ? 0.1 : 1.3); break;
        case Band.Plaza: m = plaza(x, gy, s, th); break;
        case Band.Passage: m = passage(x, gy, tx); break;
        case Band.Box: m = (s - R1) * across(th) < 1.5 ? M(GOLD, 1.4) : Math.abs(tx) < g.box! - 0.6 ? M(TERRA, Math.abs(tx) > g.box! - 0.75 ? 1.2 : 2.4) : M(MARBLE, 1.2); break;
        default: m = M(MARBLE, 1);
      }
      if (m.lit !== false) m.idx += shade(0, 0, 1, shadowed(x + 0.5, gy + 0.5, h));
    } else {
      // A face: inward on the far half, outward on the near one.
      const out = v > 0 || z < 0, len = Math.max(1e-6, s), nx = (out ? u : -u) / len, ny = (out ? v : -v) / len;
      if (z < 0) m = cliff(-z, x, cliffDepth[x]);
      else if (out && (b === Band.Gallery || b === Band.Plaza)) m = facade(z, h, th, x);
      else if (b === Band.Podium) m = podiumFace(z, th, tx, x);
      else if (b === Band.Box) m = boxFace(z - hp, h - hp, tx, x);
      else if (b === Band.Tier) {
        const t = tierOf[i], lo = aisle[i] && (s - R1) / tierDepth - t >= 0.5 ? h - Math.round((g.tierH * P) / 2) : t === 0 ? hp : r.tierTop(t - 1);
        m = riser(z, lo, h - lo, s, th, t);
      } else if (b === Band.Gallery) {
        const lo = r.tierTop(nTiers - 1);
        m = galleryFace(z - lo, h - lo, th, x);
      } else m = M(MARBLE, 2);
      if (m.lit !== false) {
        const lam = nx * LIGHT[0] + ny * LIGHT[1];
        m.idx += shade(nx, ny, 0, lam > 0 && shadowed(x + 0.5, gy + 1, z));
      }
    }
    if (b !== Band.Floor && m.ramp === MARBLE) m.ramp = STONE;
    const c = colorOf(m, x, sy);
    put(base, j, c);
    if (!st.mini && b !== Band.Floor && v > 0) put(front, j, c);
  }

  // ---------------------------------------------------------------- the bridge over the passage
  const bridge = new ImageData(W, H);
  if (g.passage) {
    const w = g.passage * P, spring = Math.round(1.3 * P), rise = w * 0.8;
    const archTop = (d: number) => spring + rise * Math.sqrt(Math.max(0, 1 - (d / w) ** 2));
    const done = new Uint8Array(N);
    for (let x = 0; x < W; x++) {
      const d = (x + 0.5) - g.cx * P;
      if (Math.abs(d) >= w) continue;
      for (let gy = H - 1; gy >= 0; gy--) {
        const i = gy * W + x, s = S[i], th = T[i];
        if (s < R2 || s >= R3 || Math.sin(th) <= 0) continue;
        const h = r.wallTop(th), lo = Math.ceil(archTop(d));
        for (let sy = Math.max(0, gy - h); sy <= gy - lo; sy++) {
          const j = sy * W + x;
          if (done[j]) continue;
          done[j] = 1;
          const z = gy - sy, top = sy === gy - h;
          let m: Mat;
          if (top) m = M(MARBLE, (R3 - s) * across(th) < 1.2 ? 0.4 : 1.3);
          else if (z < lo + 3) m = M(MARBLE, Math.abs(d) < 1.6 ? 0 : (Math.floor(Math.atan2(z - spring, d) * 6) & 1 ? 0.6 : 1.7));
          else m = facade(z, h, th, x);
          if (m.lit !== false) m.idx += top ? shade(0, 0, 1, false) : shade(0, 1, 0, false);
          if (m.ramp === MARBLE) m.ramp = STONE;
          put(bridge, j, colorOf(m, x, sy));
          put(night, j, 0xffffff);
        }
      }
    }
  }

  const canvas = (img: ImageData) => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    c.getContext('2d')!.putImageData(img, 0, 0);
    return c;
  };
  return { base: canvas(base), front: canvas(front), shadow: canvas(shadowImg), bridge: canvas(bridge), night: canvas(night), lit };
}
