import { bayer } from '../fx/pixel';
import { fbm, hash, rng } from '../noise';
import { despeckle, ellipseRows, inEllipse, Mirror, onStroke, pxDist, ringCount } from '../pixelart';

/**
 * An amphitheatre painted as pixel art: a heightfield of rings round an elliptical floor (a podium wall, stepped
 * tiers, an arcaded outer gallery, a plaza and the cliff under it), drawn column by column from the front in the
 * game's projection (a height of z draws z higher on screen), lit by the visualiser's sun with cast shadows. The
 * coliseum room and the building outside are both painted here, at their own scales.
 *
 * Rings are similar ellipses: a point's plane radius is hypot(dx, dy / k), so the floor reads as a circle seen at
 * an angle and each tier keeps its depth all the way round.
 *
 * Its art keeps the rules in `pixelart.ts`: the plan is painted on the west half and mirrored, and the floor's
 * inlay on one quadrant (or half, for its patterns with a handedness); lines are strokes a whole number of pixels
 * across; counts round a ring are multiples of 4; materials sit on whole ramp steps, so light shifts every detail
 * of a surface together.
 */

/** Ramps, lightest first; each darkens toward a cool violet-grey, as the cliffs' rock does. */
export const MARBLE = [0xe6e1d8, 0xd7d1c6, 0xc6bfb3, 0xb1aa9f, 0x9a9389, 0x827c75, 0x6a6562, 0x535056, 0x3d3b43, 0x2a2931];
/** Travertine for everything built round the floor: warmer and a little darker than its marble, so the two part. */
export const STONE = [0xcfc4b1, 0xbdb09b, 0xaa9c85, 0x958871, 0x7f7362, 0x6a6056, 0x57504c, 0x454047, 0x34313a, 0x25232b];
/** Slate inlay in the floor. */
export const SLATE = [0x9aa4ae, 0x818c99, 0x6a7584, 0x566070, 0x434b5a, 0x323845];
export const GOLD = [0xfff2b3, 0xf3d272, 0xd9a948, 0xae7d33, 0x7c5728, 0x4d361d];
export const TERRA = [0xf0b18a, 0xd8845c, 0xb55d3e, 0x8c412e, 0x642c24, 0x3f1c1a];
export const BLUE = [0xbfd3e4, 0x92b0cd, 0x6888ae, 0x4b6791, 0x344a6d, 0x23324c];
export const BRONZE = [0xe7b77e, 0xc48d55, 0x99663a, 0x6e4628, 0x472d1c, 0x2a1b13];
export const DARK = [0x3d3949, 0x2c2937, 0x201e29, 0x16151d, 0x0f0e14];
/** Colours of natural detail, random by design: the audit's symmetry checks skip them. */
export const NATURAL = () => [...ROCK, ...SOIL, ...CROWD];
const ROCK = [0x857870, 0x695e60, 0x504851, 0x3b3541, 0x292530, 0x17151d];
const SOIL = [0xa47d52, 0x8a6444, 0x6e4d38, 0x543830, 0x382527, 0x1c1416];
/** A full stand seen from afar: tunics, skin, hair. */
const CROWD = [0xc98f6e, 0x8fa3b8, 0xd9c48a, 0xdcc0a2, 0x9a5a46, 0x6d7f99, 0xe8e2d6, 0x8c8f62, 0xa8735a, 0x6b5a4c];

const Band = { Void: 0, Floor: 1, Podium: 2, Tier: 3, Gallery: 4, Plaza: 5, Passage: 6, Box: 7, Yard: 8 } as const;

export interface Geometry {
  /** Art pixels a tile. */
  P: number;
  /** The canvas, in tiles, and the floor's centre in it: `cx * P` and `cy * P` must be whole or half pixels. */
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
/**
 * The ray a building's ground shadow is traced along, against the sun's own (which still lights its faces): 0.75 its
 * length, leaning 0.8 as far east, and lighter, so the shadow doesn't outweigh the building. Halfway to `SOFT_SHADOW`.
 */
export const GROUND_SHADOW = { length: 0.75, east: 0.8, alpha: 65, contact: 44 };
const SUN_RAY = { length: 1, east: 1 };
/** Ramp steps a face loses from full sun to none. */
const SHADE_SPAN = 3.8;
/** Plane depth of a building's plinth, tiles. */
const PLINTH = 0.1;
/** The share of the night's ambient the fighting ground gets: darker than the stands round it. */
const NIGHT_FLOOR = 0.7;
/** How much of the fires' light on the ground a surface takes at night: the ground, a step's top, a wall's face. */
const FIRE_TAKEN = { ground: 255, top: 150, face: 105 };
/** Hairline cracks in the floor, and plane tiles a crack runs between turns. */
/** Half a bay's width (art pixels) under which an arcade or attic drops its small details: they'd break into single pixels. */
const FINE_BAY = 6;
const CRACKS = 18, CRACK_STEP = 0.3;
const QUARTER = 0.25;
/** The share of the floor's slabs a step darker, worn or replaced. */
const WORN = 0.12;
/** The loge's wreath, w by h art pixels, a ring two pixels thick. */
const WREATH = { w: 11, h: 9, outer: ellipseRows(11, 9), inner: ellipseRows(7, 5) };
/** The smallest patch of dust or wear, in pixels: anything smaller is a speck. */
const MIN_PATCH = 24;

/** Bays round a ring of plane radius `rr` at about `pitch` tiles apart: a multiple of 4, so they mirror. */
export const ringBays = (rr: number, pitch: number) => ringCount((2 * Math.PI * rr) / pitch);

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
  /**
   * The north gate's portcullis, apart from the base (which shows the dark opening behind it), and the opening's
   * shape, both cropped to the opening, whose top-left is art pixel (x0, y0); null without a gate.
   */
  gate: { bars: HTMLCanvasElement; mask: HTMLCanvasElement; x0: number; y0: number } | null;
}

/**
 * A material: a ramp and a whole step on it (fractional only where `dither` cuts a gradient into an ordered
 * dither). `fill`: a surface's open field, which wear may darken, unlike its lines and inlay. `dx`: the column the
 * dither pattern takes, measured from a mirror axis, so a dithered shape stays symmetric.
 */
interface Mat { ramp: number[]; idx: number; lit?: boolean; dither?: boolean; color?: number; fill?: boolean; dx?: number }

/** A point on the plane and its change per pixel: plane radius `s` and angle `th`, for strokes along rings and rays. */
interface Pt { u: number; v: number; s: number; th: number; sx: number; sy: number; tx: number; ty: number }

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** `flat`: for audits, no light and no wear, so what is drawn symmetric can be checked to be. */
export function paintAmphitheatre(g: Geometry, st: Style, flat = false): Painted {
  const { P, k } = g, W = Math.round(g.width * P), H = Math.round(g.height * P), N = W * H;
  const r = rings(g), { R0, R1, R2, R3, R4, hp } = r;
  const tierDepth = g.tier, nTiers = g.tiers;
  const boxRows = 2;
  const AX = g.cx * P, AY = g.cy * P, mx = new Mirror(AX), my = new Mirror(AY);
  const band = new Uint8Array(N), tierOf = new Int8Array(N), aisle = new Uint8Array(N), hmap = new Int16Array(N).fill(-1);
  const S = new Float32Array(N), T = new Float32Array(N);
  let hmax = 0;
  const aisleStep = st.aisles ? (st.aisles * Math.PI) / 180 : 0;

  /**
   * The plane point under pixel offset (dx, dy) from the floor's middle, art pixels, taken a quarter pixel toward
   * it: round-number radii would otherwise put a ring's extremes on pixel centres or edges, a tie that leaves a
   * one-pixel nub on the flat run there.
   */
  const pt = (dx: number, dy: number, cached = -1): Pt => {
    dx -= Math.sign(dx) * QUARTER; dy -= Math.sign(dy) * QUARTER;
    const u = dx / P, v = dy / (P * k), s = cached >= 0 ? ptS[cached] : Math.max(1e-9, Math.sqrt(u * u + v * v));
    return { u, v, s, th: cached >= 0 ? ptTh[cached] : Math.atan2(v, u), sx: u / (s * P), sy: v / (s * P * k), tx: -v / (s * s * P), ty: u / (s * s * P * k) };
  };
  /**
   * The heightfield's `pt` per pixel, its radius and angle, for `pt(dx, dy, i)` at that pixel's own offsets. Exact only
   * while both loops pass the same offsets: change one call's fold or shift and change the other's with it.
   */
  const ptS = new Float64Array(N), ptTh = new Float64Array(N);
  /** Pixels from the ring of radius r0 (outward positive), and from the ray at angle a (counter-clockwise positive). */
  const arcD = (p: Pt, r0: number) => pxDist(p.s - r0, p.sx, p.sy);
  const rayD = (p: Pt, a: number) => pxDist(-p.u * Math.sin(a) + p.v * Math.cos(a), -Math.sin(a) / P, Math.cos(a) / (P * k));

  // ---------------------------------------------------------------- the heightfield, west half mirrored east
  /**
   * The plane radius past which nothing stands: the outer ring, or a narrow yard's plinth. Pixels past it get no angle,
   * so anything new standing further out must widen this, or it is shaded and faceted as if at angle 0.
   */
  const drawnR = g.cliff ? R4 : Math.max(R4, R3 + PLINTH);
  for (let gy = 0; gy < H; gy++) for (let x = 0; x < W; x++) {
    const i = gy * W + x, xf = mx.fold(x), dx = xf + 0.5 - AX, tx = dx / P;
    // `pt`'s radius and angle, as its mirror image's if that came first; no angle past all that is drawn, where none is read.
    const dy = gy + 0.5 - AY, v = (dy - Math.sign(dy) * QUARTER) / (P * k), m = gy * W + xf;
    let s: number, th: number;
    if (xf < x && xf >= 0) { s = ptS[m]; th = ptTh[m]; }
    else {
      const u = (dx - Math.sign(dx) * QUARTER) / P;
      s = Math.max(1e-9, Math.sqrt(u * u + v * v));
      th = s >= drawnR ? 0 : Math.atan2(v, u);
    }
    ptS[i] = s; ptTh[i] = th;
    S[i] = s;
    T[i] = mx.flipped(x) ? (th > 0 ? Math.PI - th : -Math.PI - th) : th;
    let b: number = Band.Void, h = -1;
    if (s < R0) { b = Band.Floor; h = 0; }
    else if (s < R1) { b = Band.Podium; h = hp; }
    else if (s < R2) {
      const t = Math.min(nTiers - 1, Math.floor((s - R1) / tierDepth));
      b = Band.Tier; h = r.tierTop(t); tierOf[i] = t;
      if (aisleStep) {
        const a = th - aisleStep / 2, off = a - Math.round(a / aisleStep) * aisleStep;
        // Stairs: each tier split into two steps.
        if (Math.abs(off) * s < 0.32 && -tx > (g.passage ?? 0) + 0.6 && -tx > (g.box ?? 0) + 0.4) {
          aisle[i] = 1;
          if ((s - R1) / tierDepth - t < 0.5) h -= Math.round((g.tierH * P) / 2);
        }
      }
    } else if (s < R3) { b = Band.Gallery; h = r.wallTop(th); }
    // A building stands on a low plinth, a step proud of the ground.
    else if (!g.cliff && s < R3 + PLINTH) { b = Band.Plaza; h = Math.round(P * 0.07); }
    else if (s < R4) { b = g.cliff ? Band.Plaza : Band.Yard; h = 0; }
    if (g.passage && v > 0 && s >= R0 && s < R4 && -tx < g.passage) { b = Band.Passage; h = 0; }
    if (g.box && v < 0 && -tx < g.box && s >= R1 && s < R1 + boxRows * tierDepth) { b = Band.Box; h = r.tierTop(boxRows - 1); }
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

  /**
   * For a ray toward the sun, a bound per pixel on the stone it can still meet from there, less what it climbs to get
   * to it. A step takes it at most a column west and a row south (`east` and the row step under 1), rising `dz`: so a
   * pixel's bound is its own height, or the next steps' pixels' bounds less `dz`, whichever is higher. A ray at
   * height z meets no more stone once that bound, plus a margin for rounding, is under z. Kept per ray, as made; null
   * for a ray that steps further, or doesn't step west or climb, which then marches its whole way, as slow as before.
   */
  const reach = new Map<{ length: number; east: number }, Float64Array | null>();
  const reachOf = (ray: { length: number; east: number }) => {
    if (reach.has(ray)) return reach.get(ray)!;
    const dz = SUN / ray.length, still = ray.east < 1;
    const t = !(ray.east > 0 && ray.east <= 1 && dz > 0 && 0.8 * k < 1) ? null : new Float64Array(N);
    if (t) for (let x = 0; x < W; x++) for (let gy = H - 1; gy >= 0; gy--) {
      const i = gy * W + x;
      let next = -Infinity;
      if (x > 0) next = gy < H - 1 ? Math.max(t[i - 1], t[i - 1 + W]) : t[i - 1];
      if (still && gy < H - 1) next = Math.max(next, t[i + W]);
      t[i] = Math.max(hmap[i], next - dz);
    }
    reach.set(ray, t);
    return t;
  };
  /**
   * Whether a point (art pixels; z up) has stone between it and the sun. A face's point passes `own`: its band and
   * plane angle and its panel's angular width. The ray from a face whose foot steps rows between columns grazes its
   * own wall's next column, so stone of the same band within the panel doesn't count. The ray stops once it has
   * risen past all the stone it can still meet (`reachOf`).
   */
  const shadowed = (x: number, gy: number, z: number, own?: { b: number; th: number; span: number }, ray = SUN_RAY) => {
    const dy = 0.8 * k, dz = SUN / ray.length, bound = reachOf(ray);
    z += 0.6;
    for (;;) {
      x -= ray.east; gy += dy; z += dz;
      if (z > hmax) return false;
      const inside = x >= 0 && gy >= 0 && x < W && gy < H, i = (gy | 0) * W + (x | 0);
      if (inside && bound && bound[i] + 0.01 <= z) return false;
      const h = inside ? hmap[i] : -1;
      if (h > z && own) {
        if (band[i] === own.b && Math.abs(mod(T[i] - own.th + Math.PI, 2 * Math.PI) - Math.PI) < own.span) continue;
      }
      if (h > z) return true;
      if (x < 0 || gy >= H) return false;
    }
  };
  /** Whole ramp steps a surface loses to its facing and to shadow. */
  const shade = (nx: number, ny: number, nz: number, inShadow: boolean) => {
    if (flat) return 0;
    const lam = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
    return Math.round((1 - (AMBIENT + (1 - AMBIENT) * (inShadow ? 0 : lam)) / TOP_LIGHT) * SHADE_SPAN);
  };

  /**
   * The nearest of `n` marks round a ring of radius `rr` (at angles (q + phase) 2π/n) to a pixel in column `x` at
   * plane angle `th`: its index, and the pixel's columns from it, the mark snapped to a column symmetric with its
   * mirror image's. `half`: half the columns between marks there; `span`: half the plane length between them, in art
   * pixels, for heights that shouldn't shrink as the ring turns away; `y`: the ground row under the mark.
   */
  const mark = (x: number, th: number, rr: number, n: number, phase = 0) => {
    const step = (2 * Math.PI) / n, q = mod(Math.round(th / step - phase), n), qm = mod(n / 2 - 2 * phase - q, n);
    // Mirror images are measured from one of them, so they snap alike.
    const a = (Math.min(q, qm) + phase) * step, c = Math.cos(a) * (q <= qm ? 1 : -1), sn = Math.abs(Math.sin(a));
    const at = mx.snap(AX + rr * c * P);
    return { q, d: x + 0.5 - at, half: Math.max(0.5, (rr * step * sn * P) / 2), span: (rr * step * P) / 2, y: Math.round(AY + rr * Math.sin(a) * k * P) };
  };
  /**
   * The plane angle of the flat panel a face pixel lies on, between `n` joints round radius `rr` at phase `joint`:
   * a curved wall lit per pixel breaks into single-pixel tone changes where it turns edge-on, so each panel takes one
   * tone, changing at its joint's column.
   */
  const facet = (x: number, th: number, rr: number, n: number, joint: number) => {
    const step = (2 * Math.PI) / n, d = mark(x, th, rr, n, joint).d, a = (Math.round(th / step - joint) + joint) * step;
    // Of the panels either side of the nearest joint, the one whose middle is on the pixel's side of the joint's
    // column (by the snapped column, so the tone changes on the joint line); the one on the pixel's half if both are.
    const side = Math.sign(d) || Math.sign(Math.cos(th) - Math.cos(a));
    const ok = (b: number) => Math.sign(Math.cos(b) - Math.cos(a)) === side;
    const lo = a - step / 2, hi = a + step / 2;
    if (ok(lo) && ok(hi)) return Math.sin(lo) * Math.sin(th) > 0 ? lo : hi;
    return ok(lo) ? lo : ok(hi) ? hi : th;
  };

  // ---------------------------------------------------------------- the floor's inlay
  const R = R0;
  const ZONE = { kerb: R - 0.5, slab: R - 1.5, key: R - 2.85, loz: R - 3.75, rings: 4.7, guil: 3.6, star: 2.6 };
  // The key's 2-pixel rails sit 4 pixels (foreshortened) inside the band's borders: two clear pixels, so the lines
  // never touch at a corner where they step.
  const KEY_IN = ZONE.key + 0.2, KEY_OUT = ZONE.slab - 0.2, LOZ_R = (ZONE.loz + ZONE.key) / 2;
  const nKerb = ringCount((2 * Math.PI * R) / 2), nSlab = ringCount((2 * Math.PI * (ZONE.kerb + ZONE.slab) / 2) / 1.5);
  const nKey = ringCount((2 * Math.PI * (KEY_IN + KEY_OUT) / 2) / ((KEY_OUT - KEY_IN) * 1.05)), nLoz = ringCount((2 * Math.PI * LOZ_R) / 1.1);
  const RING_W = 1.25, nRing = (ring: number) => ringCount((2 * Math.PI * (ZONE.rings + (ring + 0.5) * RING_W)) / 1.7);
  /** The floor's point under a pixel folded into its north-west quadrant (`mirror`), or its north half turned (`turn`), for patterns with a handedness. */
  const folded = (x: number, gy: number, how: 'mirror' | 'turn'): Pt => {
    let dx = x + 0.5 - AX, dy = gy + 0.5 - AY;
    if (how === 'mirror') { dx = mx.fold(x) + 0.5 - AX; dy = my.fold(gy) + 0.5 - AY; }
    else if (dy > 0 || (dy === 0 && dx > 0)) { dx = -dx; dy = -dy; }
    return pt(dx, dy);
  };
  /** n cells round the ring centred at (q + phase) 2π/n: the cell, and pixels to its nearer joint. */
  const cellAt = (p: Pt, n: number, phase = 0) => {
    const step = (2 * Math.PI) / n, f = p.th / step - phase, q = Math.round(f), fa = f - q;
    const joint = rayD(p, (q + phase + (fa < 0 ? -0.5 : 0.5)) * step);
    return { q: mod(q, n), joint, centre: (q + phase) * step };
  };
  /** A cell's inset line, `inset` pixels in from the lines round it (given their distances). */
  const insetAt = (inset: number, ...lines: number[]) => {
    const e = Math.min(...lines.map(Math.abs));
    return e >= inset - 0.5 && e < inset + 0.5;
  };

  /** Inside the lozenge of the cell at angle `c` (a diamond on the plane, its points on the cell's middle lines). */
  const inLozenge = (x: number, gy: number) => {
    const p = folded(x, gy, 'mirror');
    if (p.s < ZONE.loz || p.s >= ZONE.key) return -1;
    const { q, centre } = cellAt(p, nLoz), rc = LOZ_R;
    const ox = p.u - rc * Math.cos(centre), oy = p.v - rc * Math.sin(centre);
    const along = -ox * Math.sin(centre) + oy * Math.cos(centre), across = ox * Math.cos(centre) + oy * Math.sin(centre);
    const ha = ((Math.PI * rc) / nLoz) * 0.86, hr = ((ZONE.key - ZONE.loz) / 2) * 0.86;
    return Math.abs(along) / ha + Math.abs(across) / hr < 1 ? q : -1;
  };

  /** Where a star's edge crosses the ray at angle a: tips at `long` and `short` radii in turn, `valley` between. */
  const starEdge = (a: number, points: number, long: number, short: number, valley: number) => {
    const step = (2 * Math.PI) / points, q = Math.floor(a / step), base = q * step, f = a - base;
    const tipR = (n: number) => (mod(n, points) % 2 === 0 ? long : short);
    const [a0, r0, a1, r1] = f < step / 2 ? [base, tipR(q), base + step / 2, valley] : [base + step / 2, valley, base + step, tipR(q + 1)];
    const Tx = r0 * Math.cos(a0), Ty = r0 * Math.sin(a0), Vx = r1 * Math.cos(a1) - Tx, Vy = r1 * Math.sin(a1) - Ty;
    const dx = Math.cos(a), dy = Math.sin(a);
    return { r: (Tx * Vy - Ty * Vx) / (dx * Vy - dy * Vx), tip: f < step / 2 ? q : q + 1, side: f < step / 2 ? 1 : -1 };
  };
  const STAR = [16, 3.45, 2.3, 1.15] as const;
  const inStar = (x: number, gy: number) => { const p = folded(x, gy, 'turn'); return p.s < starEdge(p.th, ...STAR).r; };
  const inDisc = (r0: number) => (x: number, gy: number) => folded(x, gy, 'mirror').s < r0;
  const BOSS = inDisc(0.7), BOSS_IN = inDisc(0.35);
  /** On a filled shape's edge: inside, with a side (not just a corner) outside. One pixel wide, no doubles. */
  const edge = (inside: (x: number, gy: number) => boolean, x: number, gy: number) =>
    inside(x, gy) && !(inside(x - 1, gy) && inside(x + 1, gy) && inside(x, gy - 1) && inside(x, gy + 1));

  /** A Greek key round its band: hooks rising from the inner rail and curling over, on a 6 by 6 grid, strokes 2 pixels. */
  const meander = (p: Pt) => {
    const scale = 6 / (KEY_OUT - KEY_IN), fr = (p.s - KEY_IN) * scale, frx = p.sx * scale, fry = p.sy * scale;
    const per = (nKey * 6) / (2 * Math.PI), fa = mod(p.th * per, 6), fax = p.tx * per, fay = p.ty * per;
    const ra = Math.max(Math.abs(fax), Math.abs(fay)), rr = Math.max(Math.abs(frx), Math.abs(fry));
    /** Along the band at fr = c, from fa a0 to a1 (wrapping), stroked and capped square. */
    const run = (c: number, a0: number, a1: number) => {
      if (!onStroke(pxDist(fr - c, frx, fry), 2)) return false;
      const lo = a0 - ra, hi = a1 + ra;
      return [fa - 6, fa, fa + 6].some(f => f >= lo && f < hi);
    };
    /** Across the band at fa = c, from fr r0 to r1. */
    const rise = (c: number, r0: number, r1: number) => {
      const off = mod(fa - c + 3, 6) - 3;
      return onStroke(pxDist(off, fax, fay), 2) && fr >= r0 - rr && fr < r1 + rr;
    };
    return run(0, 0, 6) || run(6, 0, 6) || rise(0, 0, 4) || run(4, 0, 4) || rise(4, 2, 4) || run(2, 2, 4);
  };

  /**
   * The floor, inlaid in greys and slate from the rim in: a dark kerb, slabs with inset borders, a Greek key, a
   * band of lozenges, rings of bordered slabs, an interlaced guilloche, and a sixteen-point star round a dark boss.
   */
  const floorRoom = (x: number, gy: number): Mat => {
    const F = (ramp: number[], idx: number, fill = false): Mat => ({ ramp, idx, lit: true, fill });
    const p = folded(x, gy, 'mirror'), s = p.s;
    /** A slab's own tone: a few of them a step darker, worn or replaced, picked per slab (not mirrored). */
    const slab = (idx: number, q: number, ring: number) =>
      F(MARBLE, idx + (!flat && hash(q * 4 + (x + 0.5 > AX ? 1 : 0) + (gy + 0.5 > AY ? 2 : 0), ring, g.seed + 61) < WORN ? 1 : 0), true);
    // Each zone's border: one stroke centred on it.
    if (s >= ZONE.guil - 0.2) for (const [rz, idx] of [[ZONE.kerb, 6], [ZONE.slab, 5], [ZONE.key, 5], [ZONE.loz, 5], [ZONE.rings, 5], [ZONE.guil, 5]]) {
      if (Math.abs(s - rz) < 0.2 && onStroke(arcD(p, rz))) return F(MARBLE, idx);
    }
    if (s >= ZONE.kerb) {
      const c = cellAt(p, nKerb, 0.5);
      return onStroke(c.joint) ? F(MARBLE, 6) : F(MARBLE, 4, true);
    }
    if (s >= ZONE.slab) {
      const c = cellAt(p, nSlab);
      if (onStroke(c.joint)) return F(MARBLE, 5);
      if (insetAt(3, c.joint, arcD(p, ZONE.kerb), arcD(p, ZONE.slab))) return F(MARBLE, 3);
      return slab(c.q % 2 ? 2 : 1, c.q, -1);
    }
    if (s >= ZONE.key) return meander(folded(x, gy, 'turn')) ? F(SLATE, 1) : F(MARBLE, 1, true);
    if (s >= ZONE.loz) {
      const q = inLozenge(x, gy);
      if (q < 0) return F(MARBLE, 1, true);
      if (edge((xx, yy) => inLozenge(xx, yy) === q, x, gy)) return F(MARBLE, 3);
      return q % 2 ? F(SLATE, 1, true) : F(MARBLE, 2, true);
    }
    if (s >= ZONE.rings) {
      // Rings of slabs, each with an inset border, every other ring a step darker and set half a slab round.
      const ring = Math.floor((s - ZONE.rings) / RING_W), r0 = ZONE.rings + ring * RING_W, c = cellAt(p, nRing(ring), ring % 2 ? 0.5 : 0);
      if (onStroke(arcD(p, r0)) || onStroke(c.joint)) return F(MARBLE, 4);
      if (insetAt(3, c.joint, arcD(p, r0), arcD(p, Math.min(ZONE.loz, r0 + RING_W)))) return F(MARBLE, 3);
      return slab(ring % 2 ? 2 : 1, c.q, ring);
    }
    if (s >= ZONE.guil) {
      // A guilloche: two cords crossing over and under each other round the medallion, each lit down its middle.
      const t = folded(x, gy, 'turn'), mid = 4.15, amp = 0.32, n = 24, ph = t.th * n, sw = amp * Math.sin(ph), cw = amp * n * Math.cos(ph);
      const cord = (sg: number) => pxDist(t.s - mid - sg * sw, t.sx - sg * cw * t.tx, t.sy - sg * cw * t.ty);
      const d1 = cord(1), d2 = cord(-1), over = Math.cos(ph) > 0, top = over ? d1 : d2, under = over ? d2 : d1;
      if (onStroke(top, 3)) return F(SLATE, onStroke(top) ? 0 : 1);
      // The cord underneath stops a pixel short of the one over it.
      if (onStroke(under, 3)) return onStroke(top, 5) ? F(SLATE, 3) : F(SLATE, onStroke(under) ? 1 : 2);
      return F(MARBLE, (t.s - mid - sw) * (t.s - mid + sw) < 0 ? 2 : 1);
    }
    // A sixteen-point star, long and short points, each split along its ridge into a lit and a shaded facet.
    if (BOSS(x, gy)) {
      if (edge(BOSS, x, gy)) return F(MARBLE, 3);
      if (BOSS_IN(x, gy)) return F(MARBLE, edge(BOSS_IN, x, gy) ? 3 : 4);
      return F(MARBLE, 6);
    }
    if (inStar(x, gy)) {
      if (edge(inStar, x, gy)) return F(MARBLE, 5);
      const t = folded(x, gy, 'turn'), e = starEdge(t.th, ...STAR), long = e.tip % 2 === 0;
      if (onStroke(rayD(t, (e.tip * 2 * Math.PI) / 16))) return F(MARBLE, 4);
      return long ? F(MARBLE, e.side > 0 ? 1 : 3) : F(SLATE, e.side > 0 ? 1 : 2);
    }
    if (Math.abs(s - ZONE.star) < 0.2 && onStroke(arcD(p, ZONE.star))) return F(MARBLE, 4);
    return F(MARBLE, 2);
  };

  const floorMini = (x: number, gy: number): Mat => {
    const p = folded(x, gy, 'mirror');
    if (p.s < 0.06) return { ramp: GOLD, idx: 2, lit: true };
    if (onStroke(arcD(p, R0 * 0.62)) || onStroke(arcD(p, R0 - 0.06))) return { ramp: MARBLE, idx: 3, lit: true };
    return { ramp: MARBLE, idx: 0, lit: true, fill: true };
  };

  /** People in pairs of pixels, with gaps. */
  const crowd = (x: number, y: number) => {
    const n = hash(x >> 1, y, g.seed + 77);
    return n < 0.4 ? CROWD[Math.floor(hash(x >> 1, y, g.seed + 78) * CROWD.length)] : -1;
  };

  const M = (ramp: number[], idx: number, extra: Partial<Mat> = {}): Mat => ({ ramp, idx, lit: true, ...extra });

  /** Voussoirs round an arch springing at `spring`, `n` to its half-turn, the keystone on its axis: which stone. */
  const voussoir = (z: number, d: number, spring: number, n: number) => Math.round((Math.atan2(Math.abs(d), z - spring) / Math.PI) * n) & 1;

  /**
   * One storey of arcade: piers with engaged columns of the storey's order between round-headed openings. `d`:
   * columns from the bay's middle, `o` from its pier's middle, both whole (or both half) pixels.
   */
  const arcade = (zs: number, Hs: number, d: number, o: number, half: number, span: number, order: number): Mat => {
    const t = Hs - 1 - zs;
    // A short storey gets a three-row entablature: lip, cornice, shadow; a tall one dentils too.
    const ent = Hs >= 22 ? [0, 1, Math.abs(d) % 2 || half < FINE_BAY ? 1 : 3, 2, 3] : [0, 1, 3];
    if (t < ent.length) return M(MARBLE, ent[t]);
    if (zs === 0) return M(MARBLE, 3);
    const wo = half * 0.6, rise = Math.min(span * 0.6 * 0.8, Hs * 0.3), spring = Hs - ent.length - 1 - rise;
    // A bay turned too far edge-on to hold an arch's head, reveal and capitals keeps its opening as a plain dark slot.
    if (half < FINE_BAY) {
      if (wo >= 1.5 && zs >= 2 && Math.abs(d) < wo && zs < spring + rise) return M(DARK, 1, { lit: false });
      return Math.abs(o) < Math.max(1.5, half * 0.17) ? M(MARBLE, o < 0 ? 1 : 2) : M(MARBLE, 2);
    }
    const inArch = (dd: number) => (zs < spring ? Math.abs(d) < dd : ((zs - spring) / (rise * (dd / wo))) ** 2 + (d / dd) ** 2 < 1);
    if (zs >= 2 && Math.abs(d) < wo && inArch(wo)) {
      // The reveal on the opening's east side catches the sun.
      if (d > wo - Math.max(1.2, wo * 0.2)) return M(MARBLE, 2, { lit: false });
      if (zs < 3) return M(DARK, 0, { lit: false });
      return M(DARK, 1 + (1.8 * (zs - 2)) / Math.max(1, spring + rise - 2), { lit: false, dither: true, dx: Math.abs(d) });
    }
    if (zs >= spring && Math.abs(d) < wo + 1.6 && inArch(wo + 1.6)) return M(MARBLE, Math.abs(d) < 1.5 && zs > spring + rise - 1 ? 0 : 1);
    const cw = Math.max(1.5, half * 0.17);
    if (Math.abs(o) < cw + 1.2 && zs >= spring - 2 && zs <= spring) {
      if (order === 1 && Math.abs(o) > cw) return M(MARBLE, 4);
      if (order === 2) return M(MARBLE, (zs + Math.abs(o)) % 2 ? 0 : 2);
      return M(MARBLE, 0);
    }
    if (Math.abs(o) < cw + 1 && zs <= 2) return M(MARBLE, 1);
    if (Math.abs(o) < cw) return M(MARBLE, o < -cw / 3 ? 0 : o > cw / 3 ? 2 : 1);
    return M(MARBLE, 2);
  };

  /**
   * The attic: a solid band with pilasters, small windows and gold-rimmed roundels in turn. Its bands follow the
   * wall round, but the windows and roundels stand upright (`lift`: rows from the pixel's ground to its bay's), so
   * they stay round however the wall turns.
   */
  const attic = (zs: number, Hs: number, d: number, o: number, half: number, q: number, lift: number): Mat => {
    const t = Hs - 1 - zs;
    if (t === 0) return M(MARBLE, 0);
    if (t === 1) return M(MARBLE, 1);
    if (t === 2) return M(MARBLE, 3);
    const cw = Math.max(1.5, half * 0.14);
    if (Math.abs(o) < cw) return M(MARBLE, o < 0 ? 1 : 2);
    const mid = Math.round((Hs - 3) / 2), dz = zs - mid + lift;
    // Small windows, each with a lit sill, and blue roundels ringed in gold, in turn.
    if (half < FINE_BAY) return M(MARBLE, zs < 1 ? 3 : 2);
    if (q % 2 === 0 && !st.mini && Math.abs(d) < 2.5 && Math.abs(dz) < 3) return dz === -2 ? M(MARBLE, 0) : M(DARK, dz > 1 ? 3 : 1, { lit: false });
    if (q % 2 === 1) {
      const sr = Math.max(2, Math.min(4, Math.round(Hs * 0.2))), inside = (dd: number, z: number) => dd * dd + z * z < sr * sr + sr;
      if (inside(d, dz)) {
        const lit = d < 0 && dz > 0, rim = !(inside(d - 1, dz) && inside(d + 1, dz) && inside(d, dz - 1) && inside(d, dz + 1));
        if (rim) return M(GOLD, lit ? 1 : 3);
        return d === 0 && dz === 0 ? M(GOLD, 1) : M(BLUE, lit ? 2 : 3);
      }
    }
    return M(MARBLE, zs < 1 ? 3 : 2);
  };

  /** The main gate: a tall arch through the front bay, torchlight inside, bronze doors folded back. `d`: columns from the axis. */
  const mainGate = (z: number, d: number, half: number): Mat | null => {
    const wo = half * 0.82, spring = st.storeys[0] + st.storeys[1] * 0.35, rise = wo * 0.9;
    const inside = (w: number) => Math.abs(d) < w && (z < spring || ((z - spring) / (rise * (w / wo))) ** 2 + (d / w) ** 2 < 1);
    if (z >= 1 && inside(wo)) {
      if (Math.abs(d) > wo - 1.6) return M(BRONZE, d < 0 ? 1 : 2, { lit: false });
      return M(GOLD, 1.6 + (z / (spring + rise)) * 2.6, { lit: false, dither: true, dx: Math.abs(d) });
    }
    if (inside(wo + 1.8)) return M(MARBLE, Math.abs(d) < 1.5 && z > spring ? 0 : 1);
    return null;
  };

  /** The outer wall's face, bottom up. */
  const facade = (z: number, top: number, th: number, x: number, gy: number): Mat => {
    const n = ringBays(R3, st.bay), b = mark(x, th, R3, n), pier = mark(x, th, R3, n, 0.5);
    if (st.mainGate && Math.abs(Math.cos(th)) * R3 < st.bay * 0.75 && Math.sin(th) > 0) {
      const m = mainGate(z, x + 0.5 - AX, b.half);
      if (m) return m;
    }
    let base = 0;
    for (let j = 0; j < st.storeys.length; j++) {
      const hs = st.storeys[j], atticFrom = top - Math.max(12, Math.round(hs * 0.7));
      if (base + hs > atticFrom) break;
      if (z < base + hs) return arcade(z - base, hs, b.d, pier.d, b.half, b.span, Math.min(j, 2));
      base += hs;
    }
    return attic(z - base, top - base, b.d, pier.d, b.half, b.q, b.y - gy);
  };

  /** A square-wave fret along a face, `rows` high, mirror symmetric about the axis. */
  const fret = (rz: number, dx: number) => {
    // Runs of odd length on an odd-width canvas and even on an even one, so the axis falls mid-run.
    const run = Number.isInteger(AX) ? 2 : 3, period = 2 * (run + 1), px = mod(dx + (run + 1) / 2, period);
    // Up at 0, along the top for `run`, down at run + 1, along the bottom back round.
    return px === 0 || px === run + 1 || (rz === 1 && px > 0 && px <= run) || (rz === 4 && px > run + 1);
  };

  /** The podium's face: a plinth, panels between pilasters with a blue fret over them, a cornice. */
  const podiumFace = (z: number, th: number, x: number): Mat => {
    const t = hp - 1 - z, dx = x + 0.5 - AX;
    if (g.gate && Math.abs(dx) < g.gate * P) {
      // The north gate: a dark arch barred by a portcullis, framed in voussoirs.
      const w = (g.gate - 0.2) * P, spring = hp * 0.45, rise = hp * 0.42;
      const inside = (ww: number) => Math.abs(dx) < ww && (z < spring || ((z - spring) / (rise * (ww / w))) ** 2 + (dx / ww) ** 2 < 1);
      // The portcullis over it is painted apart (`gateBar`), so it can rise.
      if (inside(w)) return M(DARK, 1.5 + z / hp, { lit: false, dither: true, dx: Math.abs(dx) });
      if (inside(w + 3)) return M(MARBLE, Math.abs(dx) < 1.5 && z > spring + rise ? 0 : voussoir(z, dx, spring, 15) ? 2 : 1);
    }
    if (t === 0) return M(MARBLE, 0);
    if (t === 1) return M(MARBLE, 1);
    if (t === 2) return M(MARBLE, 3);
    if (z === 0) return M(MARBLE, 4);
    if (z <= 2) return M(MARBLE, z === 2 ? 2 : 3);
    const f0 = hp - 9;
    if (z >= f0 && z <= f0 + 5) {
      const rz = z - f0;
      if (rz === 0 || rz === 5) return M(MARBLE, 3);
      return fret(rz, dx) ? M(BLUE, 2) : M(MARBLE, 1);
    }
    const o = mark(x, th, R0, ringBays(R0, 1.9), 0.5).d;
    if (Math.abs(o) < 2.5) return M(MARBLE, o < -1.5 ? 0 : o > 1.5 ? 3 : 1);
    const top = f0 - 2, bot = 3, rim = Math.abs(o) < 3.5;
    if (z > top) return M(MARBLE, 2);
    if (z === top || (rim && o < 0)) return M(MARBLE, 3);
    if (z === bot || (rim && o > 0)) return M(MARBLE, 1);
    return M(MARBLE, 2);
  };

  /** Whether a podium face pixel (`z` up, `dx` columns from the axis) is in the north gate's opening. */
  const gateOpening = (z: number, dx: number) => {
    if (!g.gate) return false;
    const w = (g.gate - 0.2) * P, spring = hp * 0.45, rise = hp * 0.42;
    return Math.abs(dx) < w && (z < spring || ((z - spring) / rise) ** 2 + (dx / w) ** 2 < 1);
  };
  /** The portcullis barring the gate: bronze bars and rails, lit on their west, or clear between them. */
  const gateBar = (z: number, dx: number): Mat | null => {
    const bar = mod(Math.round(dx), 5), rail = z % 6;
    if (bar === 0 || rail === 4) return M(BRONZE, 3, { lit: false });
    if (bar === 1) return M(BRONZE, 2, { lit: false });
    return null;
  };

  /** The gallery's inner face: an arcade under a dentilled cornice, statues' niches dark between the piers. */
  const galleryFace = (z: number, Hs: number, th: number, x: number): Mat => {
    if (z < 2) return M(MARBLE, z === 0 ? 3 : 2);
    const n = ringBays(R2, st.galleryBay), b = mark(x, th, R2, n), pier = mark(x, th, R2, n, 0.5);
    return arcade(z - 2, Hs - 2, b.d, pier.d, b.half, b.span, 1);
  };

  /** The loge's front: a red drape in folds under a gold rail, a laurel at its middle. */
  const boxFace = (z: number, Hs: number, x: number): Mat => {
    const t = Hs - 1 - z;
    if (t === 0) return M(GOLD, 1);
    if (t === 1) return M(GOLD, 2);
    if (t === 2) return M(GOLD, 4);
    const d = x + 0.5 - AX, ad = Math.abs(d), mid = Math.round(Hs * 0.45);
    // A wreath: a ring of gold leaves, lit along its top and shaded inside, open at the bottom.
    const wx = d + (WREATH.w - 1) / 2, wy = mid + (WREATH.h - 1) / 2 - z;
    const outer = (a: number, b: number) => inEllipse(WREATH.outer, WREATH.w, WREATH.h, a, b);
    const inner = (a: number, b: number) => inEllipse(WREATH.inner, WREATH.w - 4, WREATH.h - 4, a - 2, b - 2);
    if (outer(wx, wy) && !inner(wx, wy) && !(wy >= WREATH.h - 2 && ad < 1.5)) {
      if (inner(wx, wy - 1) || inner(wx, wy + 1) || inner(wx - 1, wy) || inner(wx + 1, wy)) return M(GOLD, wy < WREATH.h / 2 ? 3 : 4, { lit: false });
      return M(GOLD, wy < WREATH.h / 2 - 1 ? 1 : 2, { lit: false });
    }
    if (z <= 1) return M(GOLD, Math.round(ad) % 4 === 0 ? 2 : 4, { lit: false });
    // Folds a crest on the axis, 7 columns apart.
    return M(TERRA, 2 - Math.round(Math.cos((ad / 7) * Math.PI * 2) * 0.9), { lit: false });
  };

  const riser = (z: number, base: number, Hs: number, th: number, s: number, t: number, x: number): Mat => {
    const zl = z - base;
    if (st.mini) return M(MARBLE, zl === Hs - 1 ? 4 : zl === 0 ? 3 : 2);
    if (zl >= Hs - 1) return M(MARBLE, 4);
    if (zl === 0) return M(MARBLE, 4);
    const n = seats(t);
    if (onStroke(mark(x, th, s, n, t % 2 ? 0.5 : 0).d)) return M(MARBLE, 4);
    // Each seat's riser in two blocks, their joint offset from the tier below's.
    if (zl > 1 && onStroke(mark(x, th, s, n, t % 2 ? 0 : 0.5).d)) return M(MARBLE, 4);
    return M(MARBLE, 3);
  };
  /** Seats round tier t: a multiple of 4, so the joints mirror. */
  const seats = (t: number) => ringCount((2 * Math.PI * (R1 + (t + 0.5) * tierDepth)) / 1.6);

  const tread = (p: Pt, t: number, i: number, x: number, gy: number): Mat => {
    const s0 = R1 + t * tierDepth, s1 = s0 + tierDepth;
    if (aisle[i]) {
      const f = (p.s - s0) / tierDepth, d = arcD(p, f < 0.5 ? s0 : s0 + tierDepth / 2);
      return M(MARBLE, d >= 0 && d < 1 ? 1 : 2);
    }
    const ax = Math.abs(x + 0.5 - AX) / P;
    if (g.passage && ax < g.passage + 0.3 && p.v > 0) return M(MARBLE, ax < g.passage + 0.08 ? 3 : 0);
    if (st.mini) {
      const c = crowd(x, gy);
      if (c >= 0) return { ramp: MARBLE, idx: 0, color: c, lit: true };
    }
    const front = arcD(p, s0), back = -arcD(p, s1);
    if (front >= 0 && front < 1) return M(MARBLE, 0);
    if (back > 0 && back <= 1) return M(MARBLE, 3);
    const step = (2 * Math.PI) / seats(t), ph = t % 2 ? 0.5 : 0, a = (Math.round(p.th / step - ph) + ph) * step;
    if (onStroke(rayD(p, a))) return M(MARBLE, 3);
    return M(MARBLE, 1, { fill: true });
  };

  const plaza = (x: number, gy: number, p: Pt): Mat => {
    if (st.mini) { const d = arcD(p, R3); return M(MARBLE, d >= 0 && d < 1 ? 3 : 1); }
    const outer = -arcD(p, R4), inner = arcD(p, R3);
    if (outer > 0 && outer <= 2) return M(MARBLE, 0);
    if (inner >= 0 && inner < 1) return M(MARBLE, 4);
    // Paving in columns a slab wide, one centred on the axis, rows staggered by half a slab in every other column.
    const L = Math.round(0.8 * P), rows = Math.round(0.8 * P * k), dx = x + 0.5 - AX;
    const col = Math.round(dx / L), y = gy + (col & 1) * (rows >> 1);
    if (mod(dx + L / 2, L) < 1 || mod(y, rows) === 0) return M(MARBLE, 4);
    return M(MARBLE, hash(Math.abs(col), Math.floor(y / rows), g.seed + 9) > 0.6 ? 2 : 1);
  };

  const passage = (x: number, gy: number): Mat => {
    const w = g.passage! * P, d = x + 0.5 - AX, ad = Math.abs(d);
    if (w - ad < 1) return M(MARBLE, 3);
    // Lanes a slab wide either side of a joint down the axis, their rows staggered; some of the middle lanes'
    // slabs worn a step paler, where the fighters walk.
    const L = Math.round(w / 1.5), lane = Math.floor(ad / L), rows = Math.round(0.9 * P), y = gy + lane * Math.round(rows * 0.37);
    if (mod(ad, L) < 1 || mod(y, rows) === 0) return M(MARBLE, 3);
    return M(MARBLE, lane === 0 && hash(d < 0 ? 0 : 1, Math.floor(y / rows), g.seed + 3) < 0.45 ? 0 : 1);
  };

  const cliff = (zc: number, x: number, depth: number): Mat => {
    if (zc < 4) return M(SOIL, zc < 1 ? 1 : 2 + (hash(x >> 1, zc >> 1, g.seed) > 0.7 ? 1 : 0));
    const slab = Math.floor((x + Math.floor(fbm(x * 0.05, 1, g.seed, 2) * 6)) / 7), joint = (zc + Math.floor(hash(slab, 5, g.seed) * 9)) % 10 === 0;
    let idx = 0.6 + (zc / depth) * 3.6 + (joint ? 1 : 0);
    if (zc >= depth - 2) idx = 5;
    return M(ROCK, idx, { lit: false, dither: true });
  };

  // ---------------------------------------------------------------- the floor, then its wear
  const floorMat: (Mat | undefined)[] = new Array(N);
  for (let j = 0; j < N; j++) {
    const i = own[j];
    if (i < 0 || !topPx[j] || (band[i] !== Band.Floor && band[i] !== Band.Passage)) continue;
    const x = j % W, gy = (i / W) | 0;
    floorMat[j] = band[i] === Band.Passage ? passage(x, gy) : st.mini ? floorMini(x, gy) : floorRoom(x, gy);
  }
  if (!flat) wear(floorMat);

  /**
   * Wear on the floor. On the building's small floor, dust gathers in patches a step darker: noise cut into
   * clusters, never specks. Across the room's, hairline cracks run
   * across the floor as artists draw them: a pale line where the broken edge catches the light, its shadow a step
   * darker along the side away from the sun, in the ramp of the slab it crosses. They pass under the inlay's lines
   * and joints rather than recolour them, which would break each line into odd single pixels.
   */
  function wear(mats: (Mat | undefined)[]) {
    if (st.mini) {
      const patch = new Int32Array(N).fill(-1);
      for (let j = 0; j < N; j++) {
        if (!mats[j]?.fill) continue;
        const x = j % W, gy = (own[j] / W) | 0, u = (x + 0.5 - AX) / P, v = (gy + 0.5 - AY) / (P * k);
        patch[j] = fbm(u * 1.5 + 3, v * 1.5, g.seed + 31, 2) > 0.6 ? 1 : 0;
      }
      despeckle(patch, W, H, MIN_PATCH);
      for (let j = 0; j < N; j++) if (patch[j] === 1) mats[j]!.idx += 1;
      return;
    }

    const rand = rng(g.seed + 51), crackAt = new Uint8Array(N), shadowAt = new Int8Array(N);
    const pixel = (u: number, v: number) => [Math.floor(AX + u * P), Math.floor(AY + v * P * k)];
    /** A line of pixels from a to b, one per column or row: Bresenham's. */
    const line = (a: number[], b: number[]) => {
      let [x0, y0] = a;
      const [x1, y1] = b, dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      // The shadow side: below a crack running across, west of one running up.
      const off = dx >= -dy ? W : -1;
      let err = dx + dy;
      for (;;) {
        const j = y0 * W + x0;
        if (x0 >= 0 && y0 >= 0 && x0 < W && y0 < H && mats[j]?.fill && band[own[j]] === Band.Floor) { crackAt[j] = 1; shadowAt[j] = off === W ? 1 : -1; }
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    };
    const walk = (u: number, v: number, dir: number, steps: number, branch: boolean) => {
      let at = pixel(u, v);
      for (let n = 0; n < steps; n++) {
        dir += (rand() - 0.5) * 0.6;
        u += Math.cos(dir) * CRACK_STEP; v += Math.sin(dir) * CRACK_STEP;
        const s = Math.hypot(u, v);
        if (s > R - 0.6 || s < ZONE.guil) return;
        const next = pixel(u, v);
        line(at, next);
        at = next;
        if (branch && n > 1 && rand() < 0.18) walk(u, v, dir + (rand() < 0.5 ? 0.7 : -0.7), 2 + Math.floor(rand() * 3), false);
      }
    };
    for (let c = 0; c < CRACKS; c++) {
      const th = rand() * 2 * Math.PI, s = ZONE.rings + 0.2 + rand() * (R - 0.8 - ZONE.rings - 0.2);
      walk(s * Math.cos(th), s * Math.sin(th), rand() * 2 * Math.PI, 4 + Math.floor(rand() * 6), true);
    }
    for (let j = 0; j < N; j++) {
      if (!crackAt[j]) continue;
      const sh = j + (shadowAt[j] === 1 ? W : -1);
      if (sh >= 0 && sh < N && !crackAt[sh] && mats[sh]?.fill && band[own[sh]] === Band.Floor) mats[sh]!.idx = Math.min(mats[sh]!.ramp.length - 1, mats[sh]!.idx + 1);
    }
    for (let j = 0; j < N; j++) if (crackAt[j]) mats[j]!.idx = Math.max(0, mats[j]!.idx - 1);
  }

  // ---------------------------------------------------------------- shading
  const base = new ImageData(W, H), front = new ImageData(W, H), shadowImg = new ImageData(W, H), night = new ImageData(W, H), lit = new ImageData(W, H);
  const gateBars = g.gate ? new ImageData(W, H) : null, gateMask = g.gate ? new ImageData(W, H) : null;
  const gateBox = { x0: W, y0: H, x1: -1, y1: -1 };
  const put = (img: ImageData, j: number, c: number, a = 255) => {
    img.data[j * 4] = (c >> 16) & 255; img.data[j * 4 + 1] = (c >> 8) & 255; img.data[j * 4 + 2] = c & 255; img.data[j * 4 + 3] = a;
  };
  const colorOf = (m: Mat, x: number, y: number) => {
    if (m.color !== undefined) return m.color;
    const n = m.ramp.length - 1, v = m.dither ? m.idx + bayer(m.dx !== undefined ? Math.round(m.dx) : x, y) - 0.5 : m.idx;
    return m.ramp[Math.max(0, Math.min(n, Math.round(v)))];
  };

  for (let j = 0; j < N; j++) {
    const i = own[j];
    if (i < 0) continue;
    const x = j % W, sy = (j / W) | 0, gy = (i / W) | 0, b = band[i], s = S[i], th = T[i];
    // The plan's tops are painted on the west half and mirrored; their light and shadow are not.
    const p = pt(mx.fold(x) + 0.5 - AX, gy + 0.5 - AY, i);
    const h = hmap[i], z = gy - sy;
    let m: Mat;
    if (!st.mini && b !== Band.Yard) {
      const ground = b === Band.Floor || b === Band.Passage, grey = ground ? Math.round(NIGHT_FLOOR * 255) : 255;
      put(night, j, grey * 0x010101);
      put(lit, j, ((ground ? FIRE_TAKEN.ground : topPx[j] ? FIRE_TAKEN.top : FIRE_TAKEN.face) << 16) | (Math.max(0, Math.min(255, z)) << 8));
    }
    if (topPx[j]) {
      if (b === Band.Yard) {
        const sh = shadowed(x + 0.5, gy + 0.5, 0, undefined, GROUND_SHADOW), ao = arcD(p, R3) < 2.5;
        if (sh || ao) put(shadowImg, j, 0x0a0d10, sh ? GROUND_SHADOW.alpha : GROUND_SHADOW.contact);
        continue;
      }
      switch (b) {
        case Band.Floor: case Band.Passage: m = floorMat[j]!; break;
        case Band.Podium: { const d = arcD(p, R0); m = M(MARBLE, d >= 0 && d < 1 ? 0 : 1); break; }
        case Band.Tier: m = tread(p, tierOf[i], i, x, gy); break;
        case Band.Gallery: { const o = -arcD(p, R3), n = arcD(p, R2); m = M(MARBLE, (o > 0 && o <= 1) || (n >= 0 && n < 1) ? 0 : 1); break; }
        case Band.Plaza: m = plaza(x, gy, p); break;
        case Band.Box: {
          const d = arcD(p, R1), ax = Math.abs(x + 0.5 - AX) / P;
          m = d >= 0 && d < 2 ? M(GOLD, 1) : ax < g.box! - 0.6 ? M(TERRA, ax > g.box! - 0.75 ? 1 : 2) : M(MARBLE, 1);
          break;
        }
        default: m = M(MARBLE, 1);
      }
      if (m.lit !== false) m = { ...m, idx: m.idx + shade(0, 0, 1, shadowed(x + 0.5, gy + 0.5, h)) };
    } else {
      // A face: inward on the far half, outward on the near one.
      const out = Math.sin(th) > 0 || z < 0;
      let a = th, n = 0;
      if (z >= 0) {
        if (out && (b === Band.Gallery || b === Band.Plaza)) a = facet(x, th, R3, n = ringBays(R3, st.bay), 0.5);
        else if (b === Band.Podium) a = facet(x, th, R0, n = ringBays(R0, 1.9), 0.5);
        // The small building's risers draw no joints to carry a tone change.
        else if (b === Band.Tier && !st.mini) a = facet(x, th, s, n = seats(tierOf[i]), tierOf[i] % 2 ? 0.5 : 0);
        else if (b === Band.Gallery) a = facet(x, th, R2, n = ringBays(R2, st.galleryBay), 0.5);
      }
      const nx = (out ? 1 : -1) * Math.cos(a), ny = (out ? 1 : -1) * Math.sin(a);
      if (z < 0) m = cliff(-z, x, cliffDepth[x]);
      else if (out && (b === Band.Gallery || b === Band.Plaza)) m = facade(z, h, th, x, gy);
      else if (b === Band.Podium) m = podiumFace(z, th, x);
      else if (b === Band.Box) m = boxFace(z - hp, h - hp, x);
      else if (b === Band.Tier) {
        const t = tierOf[i], lo = aisle[i] && (s - R1) / tierDepth - t >= 0.5 ? h - Math.round((g.tierH * P) / 2) : t === 0 ? hp : r.tierTop(t - 1);
        m = riser(z, lo, h - lo, th, s, t, x);
      } else if (b === Band.Gallery) {
        const lo = r.tierTop(nTiers - 1);
        m = galleryFace(z - lo, h - lo, th, x);
      } else m = M(MARBLE, 2);
      if (m.lit !== false) {
        // The loge's front is near flat: one tone, not a shade step down its middle.
        const [fx, fy] = b === Band.Box ? [0, 1] : [nx, ny], lam = fx * LIGHT[0] + fy * LIGHT[1];
        m.idx += shade(fx, fy, 0, lam > 0 && shadowed(x + 0.5, gy + 1, z, n ? { b, th, span: (2 * Math.PI) / n } : undefined));
      }
    }
    if (b !== Band.Floor && m.ramp === MARBLE) m = { ...m, ramp: STONE };
    const c = colorOf(m, x, sy);
    put(base, j, c);
    if (gateBars && gateMask && b === Band.Podium && !topPx[j] && z >= 0 && gateOpening(z, x + 0.5 - AX)) {
      put(gateMask, j, 0xffffff);
      const bar = gateBar(z, x + 0.5 - AX);
      if (bar) put(gateBars, j, colorOf(bar, x, sy));
      gateBox.x0 = Math.min(gateBox.x0, x); gateBox.x1 = Math.max(gateBox.x1, x);
      gateBox.y0 = Math.min(gateBox.y0, sy); gateBox.y1 = Math.max(gateBox.y1, sy);
    }
    if (!st.mini && b !== Band.Floor && p.v > 0) put(front, j, c);
  }

  // ---------------------------------------------------------------- the bridge over the passage
  const bridge = new ImageData(W, H);
  if (g.passage) {
    const w = g.passage * P, spring = Math.round(1.3 * P), rise = w * 0.8;
    const archTop = (d: number) => spring + rise * Math.sqrt(Math.max(0, 1 - (d / w) ** 2));
    const done = new Uint8Array(N);
    for (let x = 0; x < W; x++) {
      const d = x + 0.5 - AX;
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
          if (top) { const o = -arcD(pt(d, gy + 0.5 - AY), R3); m = M(MARBLE, o > 0 && o <= 1 ? 0 : 1); }
          else if (z < lo + 3) m = M(MARBLE, Math.abs(d) < 1.5 ? 0 : voussoir(z, d, spring, 18) ? 1 : 2);
          else m = facade(z, h, th, x, gy);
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
  /** The gate's layers cropped to its opening. */
  const crop = (img: ImageData) => {
    const c = document.createElement('canvas');
    c.width = gateBox.x1 - gateBox.x0 + 1; c.height = gateBox.y1 - gateBox.y0 + 1;
    c.getContext('2d')!.putImageData(img, -gateBox.x0, -gateBox.y0);
    return c;
  };
  const gate = gateBars && gateMask && gateBox.x1 >= 0 ? { bars: crop(gateBars), mask: crop(gateMask), x0: gateBox.x0, y0: gateBox.y0 } : null;
  return { base: canvas(base), front: canvas(front), shadow: canvas(shadowImg), bridge: canvas(bridge), night: canvas(night), lit, gate };
}
