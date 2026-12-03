import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { valueNoise } from '../noise';
import { Raster, SUN, sunShadows, type SunRay } from '../pixelart';
import type { Entity } from '../world';
import { DARK, GOLD, GROUND_SHADOW, SLATE } from './amphitheatre';

/**
 * The Core, alone on the glacier's east lobe: an easter egg, the other Battlecode's base (after references/core.png). A white
 * hexagonal hull, its corners and the band under its rim in navy, an orange rim round a white dome; a navy rib over
 * the dome from front to back and a ring round it, clamped in gold, a copper hatch on its crown round a teal lens, and
 * teal glass in a band low on its front and a port either side. Two wings run out from its back corners, each with a
 * stack and two antennas on it, a teal bulb on the short one. Rust-red struts brace the hull and the wings, a dark
 * doorway opens in the front over a step, and snow lies in drifts on the wings' tops. The lens and the glass breathe
 * teal; the bulbs blink in turn.
 *
 * At the characters' 40 art pixels a tile, painted as solids in the islands' projection and lit by their sun (west,
 * south, above) with cast shadows, as the lab's and the garage's houses are. Symmetric in form about the doorway;
 * only the light isn't.
 */
export const CORE = { P: 40, w: 136, d: 120, ox: 8, oy: 36, shadowW: 230, shadowOy: 120 };

/** The axis (between columns 67 and 68). */
const CX = 68;
/**
 * The plan is laid out in a frame `SQ` as deep as it is wide on the ground, so the hull, the dome and the wings'
 * spread read wider than deep, as the eye expects of them seen from this low; the stacks and struts stay round.
 */
const SQ = 0.8;
/** The hull: its middle row, its apothem (flat front, in the plan's frame), its walls' height, and its rim's top. */
const HULL = { y: 80, a: 32, h: 20, rim: 25 };
/** The hull's front face's row on the ground. */
const FRONT = Math.floor(HULL.y + SQ * HULL.a);
/** The dome over the rim: its radius (in the plan's frame) and rise. */
const DOME = { r: 28, rise: 22 };
/** The hatch on the crown: how far forward of the dome's middle, its octagon's radius, its lens's, its rise. */
const HATCH = { dy: 5, r: 10, lens: 6.5, rise: 2 };
/** The wings: how far out along a back corner's facing they run, their half-width, and their walls' height. */
const WING = { u0: 24, u1: 52, half: 13, h: 22 };
/** A wing's stack: how far out along the wing, its radius, its top; the antennas' heights over it. */
const STACK = { u: 41, r: 5.5, h: 38, tall: 38, short: 22, bulb: 16 };
/** The doorway in the front: its half-width, sill and head, and how deep it's cut. */
const DOOR = { half: 11, sill: 3, head: 15, deep: 3 };
/** The step before it: its half-width, depth and height. */
const STEP = { half: 14, d: 6, h: 2 };

/** Palest first. White plate, the orange of the rim and the wings' edges, the navy trim, the struts' rust-red. */
const PLATE = [0xf2f3ef, 0xdfe2e0, 0xc8cdcf, 0xadb4ba, 0x9299a3, 0x777f8b, 0x5d6572, 0x454c58];
const ORANGE = [0xf2a45a, 0xdd8841, 0xc26f31, 0xa15827, 0x7d4320, 0x5a3019];
const NAVY = [0x7a88a3, 0x606e8b, 0x4b5773, 0x3a445d, 0x2b3347, 0x1e2433];
const RUST = [0xb0714f, 0x925a40, 0x764533, 0x5b3528, 0x42271f, 0x2c1b16];
/** The antennas' brass. */
const TAN = [0xe4c690, 0xc1a06a, 0x957a4c, 0x6b5636];
/** Teal glass lit from inside, palest first; and the lens's blue ring. */
const GLASS = [0xe6fff6, 0xa9f3db, 0x6fdcbf, 0x48bba2, 0x31917f, 0x22685d];
const RING = [0x8fc6dc, 0x5fa3c0, 0x417f9e, 0x2f5e78];
/** Snow, as the glacier's ground: white to its blue shade. */
const SNOWY = [0xffffff, 0xe6edf3, 0xcdd9e4, 0xb4c6d6];

/** Sun: toward it is west, south and up, as on the islands; the steps a face loses from full sun to none. */
const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
const AMBIENT = 0.2, TOP_LIGHT = AMBIENT + (1 - AMBIENT) * LIGHT[2], SHADE_SPAN = 3.8;

const Part = { None: 0, Base: 1, Hull: 2, Rim: 3, Dome: 4, Hatch: 5, Lens: 6, Wing: 7, Stack: 8, Rod: 9, Strut: 10, Step: 11, Glass: 12 } as const;

/** A wing's frame, for the wing on side `s` (-1 west, 1 east): its facing out from the hull's back corner, and across. */
const wingFrame = (s: number) => ({ n: [s * Math.sqrt(3) / 2, -0.5], t: [0.5, s * Math.sqrt(3) / 2] });
/** A point along a wing (`u` out, `v` across), in ground pixels. */
const onWing = (s: number, u: number, v: number) => {
  const { n, t } = wingFrame(s);
  return { x: CX + n[0] * u + t[0] * v, y: HULL.y + SQ * (n[1] * u + t[1] * v) };
};

/** The struts: each a beam from a point on the hull or a wing (high) down and out to the ground (low), for both sides. */
function struts(): { a: number[]; b: number[] }[] {
  const out: { a: number[]; b: number[] }[] = [];
  for (const s of [-1, 1]) {
    // From the hull's front corner faces, out along their facing.
    const m = [s * Math.sqrt(3) / 2, 0.5];
    out.push({ a: [CX + m[0] * (HULL.a - 1), HULL.y + SQ * m[1] * (HULL.a - 1), 14], b: [CX + m[0] * (HULL.a + 12), HULL.y + SQ * m[1] * (HULL.a + 12), 0] });
    // From each wing's south face, out across it.
    const { t } = wingFrame(s), sv = t[1] > 0 ? 1 : -1, base = onWing(s, 44, sv * (WING.half - 1));
    out.push({ a: [base.x, base.y, 16], b: [base.x + sv * t[0] * 12, base.y + SQ * sv * t[1] * 12, 0] });
  }
  return out;
}

interface CoreArt {
  body: Raster; shadow: Raster;
  /** The lens's middle, the glass band's middle, the bulbs and the doorway's foot, in the body's pixels. */
  lens: { x: number; y: number }; band: { x: number; y: number }; bulbs: { x: number; y: number }[]; door: { x: number; y: number };
}

export function paintCore(flat = false): CoreArt {
  const { w: FW, d: FD, oy: OY } = CORE;
  /** A ground pixel in the plan's frame, from the hull's middle. */
  const rel = (x: number, gy: number) => [x + 0.5 - CX, (gy + 0.5 - HULL.y) / SQ];
  /** A facing in the plan's frame, as it faces on the ground. */
  const facing = (n: number[]) => { const m = [n[0], n[1] / SQ, n[2]], l = Math.hypot(...m) || 1; return m.map(v => v / l); };
  /** Inside a flat-fronted hexagon of apothem `a` round the hull's middle. */
  const hex = (dx: number, dy: number, a: number) => Math.abs(dy) <= a && Math.abs(dx) * (Math.sqrt(3) / 2) + Math.abs(dy) / 2 <= a;
  /** The dome's height over a ground pixel, or -1 off it. */
  const dome = (dx: number, dy: number) => {
    const k = 1 - (dx * dx + dy * dy) / (DOME.r * DOME.r);
    return k < 0 ? -1 : HULL.rim + DOME.rise * Math.sqrt(k);
  };
  const domeZ = (x: number, gy: number) => dome(x + 0.5 - CX, (gy + 0.5 - HULL.y) / SQ);
  /** Octagon distance round the hatch's middle. */
  const octagon = (dx: number, dy0: number) => {
    const ax = Math.abs(dx), ay = Math.abs(dy0 - HATCH.dy);
    return Math.max(ax, ay, (ax + ay) / Math.SQRT2);
  };
  const oct = (x: number, gy: number) => octagon(x + 0.5 - CX, (gy + 0.5 - HULL.y) / SQ);
  /** Where a ground pixel is along a wing: out, across; or null off both. */
  const frames = [-1, 1].map(s => ({ s, ...wingFrame(s) }));
  const onWings = (dx: number, dy: number) => {
    for (const { s, n, t } of frames) {
      const u = dx * n[0] + dy * n[1], v = dx * t[0] + dy * t[1];
      if (u >= WING.u0 && u <= WING.u1 && Math.abs(v) <= WING.half) return { s, u, v };
    }
    return null;
  };
  const wing = (x: number, gy: number) => onWings(x + 0.5 - CX, (gy + 0.5 - HULL.y) / SQ);
  const stacks = [-1, 1].map(s => ({ ...onWing(s, STACK.u, 0), s }));
  /**
   * The antennas on a stack, each 2 pixels square: the tall one on its outer side, the short one on its inner. Laid
   * on the west stack and mirrored to the east's (column x mirrors to 2 CX - 1 - x).
   */
  const west = stacks[0], westRods = [
    { x: Math.floor(west.x) - 2, y: Math.floor(west.y), top: STACK.h + STACK.tall, tall: true },
    { x: Math.floor(west.x) + 2, y: Math.floor(west.y) + 1, top: STACK.h + STACK.short, tall: false },
  ];
  const rods = [...westRods, ...westRods.map(r => ({ ...r, x: 2 * CX - 2 - r.x }))];
  const beams = struts();
  /** Distance from a point to a beam's axis, and how far along it. */
  const beamAt = (p: number[], b: { a: number[]; b: number[] }) => {
    const d = b.b.map((v, i) => v - b.a[i]), l2 = d.reduce((s, v) => s + v * v, 0);
    const t = Math.max(0, Math.min(1, d.reduce((s, v, i) => s + v * (p[i] - b.a[i]), 0) / l2));
    const q = b.a.map((v, i) => v + d[i] * t);
    return { dist: Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), off: p.map((v, i) => v - q[i]) };
  };

  /** What stands at a voxel, struts aside (they're laid over after). */
  const shape = (x: number, gy: number, z: number, dx: number, dy: number): number => {
    for (const r of rods) if ((x === r.x || x === r.x + 1) && (gy === r.y || gy === r.y + 1) && z >= STACK.h && z < r.top) return Part.Rod;
    for (const c of stacks) if ((x + 0.5 - c.x) ** 2 + (gy + 0.5 - c.y) ** 2 < STACK.r ** 2 && z < STACK.h) return Part.Stack;
    if (z >= HULL.rim) {
      const top = dome(dx, dy);
      if (top < 0) return Part.None;
      // The hatch stands on the dome, its lens sunk a pixel into it.
      const o = octagon(dx, dy);
      if (o <= HATCH.lens) return z < top + HATCH.rise - 1 ? Part.Lens : Part.None;
      if (o <= HATCH.r) return z < top + HATCH.rise ? Part.Hatch : Part.None;
      return z < top ? Part.Dome : Part.None;
    }
    if (z >= HULL.h && hex(dx, dy, HULL.a + 1)) return Part.Rim;
    if (z < HULL.h && hex(dx, dy, HULL.a)) {
      // The doorway, cut into the front face.
      if (dy > HULL.a - DOOR.deep / SQ && Math.abs(dx) <= DOOR.half && z >= DOOR.sill && z < DOOR.head) return Part.None;
      return Part.Hull;
    }
    if (z < WING.h && onWings(dx, dy)) return Part.Wing;
    if (z < STEP.h && Math.abs(dx) <= STEP.half && dy > HULL.a && dy <= HULL.a + STEP.d / SQ) return Part.Step;
    if (z < 2 && hex(dx, dy, HULL.a + 2)) return Part.Base;
    return Part.None;
  };
  // The solids baked once into a grid of voxels, which every pass after reads: a column at a time up to the highest
  // anything in it could reach, then the struts over them (under the stacks and rods).
  const ZH = STACK.h + STACK.tall + 2, grid = new Uint8Array(FW * FD * ZH);
  for (let gy = 0; gy < FD; gy++) for (let x = 0; x < FW; x++) {
    const dx = x + 0.5 - CX, dy = (gy + 0.5 - HULL.y) / SQ, d = dome(dx, dy);
    const reach = Math.max(rods.some(r => (x === r.x || x === r.x + 1) && (gy === r.y || gy === r.y + 1)) ? ZH : 0, STACK.h, d < 0 ? HULL.rim : Math.ceil(d) + HATCH.rise + 1);
    for (let z = 0; z < Math.min(reach, ZH); z++) grid[(z * FD + gy) * FW + x] = shape(x, gy, z, dx, dy);
  }
  for (const b of beams) {
    const lo = [0, 1, 2].map(i => Math.max(0, Math.floor(Math.min(b.a[i], b.b[i]) - 3))), hi = [0, 1, 2].map(i => Math.ceil(Math.max(b.a[i], b.b[i]) + 3));
    for (let z = lo[2]; z <= Math.min(hi[2], ZH - 1); z++) for (let gy = lo[1]; gy <= Math.min(hi[1], FD - 1); gy++) for (let x = lo[0]; x <= Math.min(hi[0], FW - 1); x++) {
      const i = (z * FD + gy) * FW + x;
      if (grid[i] !== Part.Rod && grid[i] !== Part.Stack && beamAt([x + 0.5, gy + 0.5, z + 0.5], b).dist < 2.3) grid[i] = Part.Strut;
    }
  }
  const solid = (x: number, gy: number, z: number): number =>
    x < 0 || x >= FW || gy < 0 || gy >= FD || z < 0 || z >= ZH ? Part.None : grid[(z * FD + gy) * FW + x];
  const shadows = sunShadows(solid, STACK.h + STACK.tall + 2, { w: FW, d: FD, x1: CORE.shadowW, y0: -CORE.shadowOy });
  const shadowed = (x: number, gy: number, z: number, ray: SunRay = SUN) => !flat && shadows(x, gy, z, ray);
  const shade = (n: number[], dark: boolean) => {
    if (flat) return 0;
    const lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return Math.round((1 - (AMBIENT + (1 - AMBIENT) * (dark ? 0 : lam)) / TOP_LIGHT) * SHADE_SPAN);
  };
  const step = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))];
  /** The hull face a wall pixel is on: the flat side its point is nearest, as a facing. */
  const hullFacing = (dx: number, dy: number) => {
    let best = [0, 1, 0], far = -Infinity;
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 2 + (k * Math.PI) / 3, n = [Math.cos(a), Math.sin(a)], d = dx * n[0] + dy * n[1];
      if (d > far) { far = d; best = [n[0], n[1], 0]; }
    }
    return best;
  };
  /** Distance round the hull's walls from a corner, for the corner posts: the nearest corner's, in pixels across. */
  const fromCorner = (dx: number, dy: number) => {
    let near = Infinity;
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3, r = HULL.a / (Math.sqrt(3) / 2);
      near = Math.min(near, Math.hypot(dx - r * Math.cos(a), dy - r * Math.sin(a)));
    }
    return near;
  };
  /** Snow on a flat top: drifts where the noise is high, thinning away from the edges it banks against. */
  const snow = (x: number, gy: number, seed: number) => !flat && valueNoise(x / 6, gy / 5, seed) + 0.25 * valueNoise(x / 2, gy / 2, seed + 1) > 0.78;

  const colour = (part: number, x: number, gy: number, z: number, top: boolean): number => {
    const [dx, dy] = rel(x, gy);
    switch (part) {
      case Part.Base: return step(SLATE, top ? 1 + shade([0, 0, 1], shadowed(x, gy, z + 1)) : 3 + shade([0, 1, 0], shadowed(x, gy, z)));
      case Part.Step: return step(RUST, top ? 1 + shade([0, 0, 1], shadowed(x, gy, z + 1)) : 3 + shade([0, 1, 0], shadowed(x, gy, z)));
      case Part.Hull: {
        if (top) return step(PLATE, 2);
        const n = facing(hullFacing(dx, dy)), s = shade(n, shadowed(x, gy, z));
        // Navy posts up the corners and a navy band under the rim; a seam round the walls; grime up from the foot.
        if (fromCorner(dx, dy) < 2.6) return step(NAVY, 1 + s);
        if (z >= HULL.h - 3) return step(NAVY, (z === HULL.h - 1 ? 2 : 1) + s);
        // The doorway's frame: white, a navy edge round it.
        const fx = Math.abs(dx) - DOOR.half;
        if (dy > HULL.a - 1 / SQ && fx <= 3 && z >= DOOR.sill - 2 && z < DOOR.head + 2) {
          const edge = fx > 2 || z === DOOR.sill - 2 || z === DOOR.head + 1;
          return edge ? step(NAVY, 2 + s) : step(PLATE, s);
        }
        const grime = !flat && z < 2 + valueNoise(dx / 5, dy / 5, 61) * 4 ? 1 : 0;
        return step(PLATE, 1 + s + (z === 9 ? 1 : 0) + grime);
      }
      case Part.Rim: {
        if (top) return step(ORANGE, 1 + shade([0, 0, 1], shadowed(x, gy, z + 1)));
        const s = shade(facing(hullFacing(dx, dy)), shadowed(x, gy, z));
        return step(ORANGE, (z === HULL.h ? 2 : 1) + s);
      }
      case Part.Dome: {
        const h = z + 0.5 - HULL.rim, n = facing([dx / DOME.r ** 2, dy / DOME.r ** 2, h / DOME.rise ** 2]);
        const s = shade(n, shadowed(x, gy, z + 1)), e = h / DOME.rise, phi = Math.atan2(dx, dy);
        // The rib, front to back; the ring round it, clamped in gold every sixteenth of the way round.
        if (Math.abs(dx) < 1.5) return step(NAVY, 1 + s);
        if (e >= 0.5 && e < 0.6) {
          const clamp = Math.abs(((phi / (Math.PI / 8)) % 1 + 1.5) % 1 - 0.5) * (Math.PI / 8) * DOME.r * Math.sqrt(1 - e * e) < 1.2;
          return clamp ? step(GOLD, 2 + s) : step(NAVY, 1 + s);
        }
        // Glass in a band low on the front, and a port either side of it.
        if ((e >= 0.12 && e < 0.32 && Math.abs(phi) < 0.95) || (e >= 0.14 && e < 0.36 && Math.abs(Math.abs(phi) - 1.33) < 0.13)) return -2;
        return step(PLATE, 1 + s);
      }
      case Part.Hatch: {
        const o = oct(x, gy), s = shade([0, 0, 1], shadowed(x, gy, z + 1));
        if (!top) return step(RUST, 3 + Math.round(s / 2) + (dx > 0 ? 1 : 0));
        return o > HATCH.r - 1.2 ? step(RUST, 2 + s) : o < HATCH.lens + 1.2 ? step(RING, 1 + (dx > 0 ? 1 : 0)) : step(RUST, 1 + s);
      }
      case Part.Lens: {
        // A bead of glass: lit from inside, a highlight high on its west.
        const ox = dx / HATCH.lens, oy = (dy - HATCH.dy) / HATCH.lens;
        if (Math.hypot(ox + 0.35, oy + 0.35) < 0.3) return GLASS[0];
        return step(GLASS, 1 + Math.round(Math.hypot(ox - 0.1, oy - 0.1) * 2.4));
      }
      case Part.Wing: {
        const wg = wing(x, gy)!, { n, t } = wingFrame(wg.s), out = WING.u1 - wg.u, across = WING.half - Math.abs(wg.v);
        if (top) {
          const lit = shade([0, 0, 1], shadowed(x, gy, z + 1));
          if (out < 3 || across < 3) return step(ORANGE, 1 + lit + (out < 1 || across < 1 ? 1 : 0));
          return snow(x, gy, 63) ? step(SNOWY, lit) : step(PLATE, 1 + lit);
        }
        const sv = Math.sign(wg.v) || 1, face = facing(out < across ? [n[0], n[1], 0] : [t[0] * sv, t[1] * sv, 0]);
        const s = shade(face, shadowed(x, gy, z));
        // An orange band at the top of the walls; a cyan lamp on each south face, by the hull.
        if (z >= WING.h - 3) return step(ORANGE, 2 + s);
        if (out >= across && wg.u > 27 && wg.u < 31 && z >= 9 && z < 13) return z === 12 ? GLASS[1] : GLASS[2];
        const grime = !flat && z < 2 + valueNoise(x / 5, gy / 5, 64) * 4 ? 1 : 0;
        return step(PLATE, 1 + s + (z === 8 ? 1 : 0) + grime);
      }
      case Part.Stack: {
        const c = stacks.find(k => (x + 0.5 - k.x) ** 2 + (gy + 0.5 - k.y) ** 2 < STACK.r ** 2)!;
        if (top) {
          const inner = (x + 0.5 - c.x) ** 2 + (gy + 0.5 - c.y) ** 2 < (STACK.r - 1.6) ** 2;
          return inner ? DARK[1] : step(PLATE, shade([0, 0, 1], shadowed(x, gy, z + 1)));
        }
        // Round: its facing in pairs of columns, so its sides step in twos.
        const x0 = Math.floor(c.x - STACK.r), px = (Math.floor((x - x0) / 2) * 2 + 1 + x0 - c.x) / STACK.r, nx = Math.max(-1, Math.min(1, px));
        const s = shade([nx, Math.sqrt(1 - nx * nx), 0], shadowed(x, gy, z));
        return step(PLATE, s + (z === STACK.h - 2 ? 1 : 0) + (z < WING.h + 2 ? 1 : 0));
      }
      case Part.Rod: {
        const r = rods.find(k => (x === k.x || x === k.x + 1) && (gy === k.y || gy === k.y + 1))!, east = x === r.x + 1;
        // The tall one rust-red low, brass above; the short one brass, its bulb teal.
        if (!r.tall && z >= STACK.h + STACK.bulb && z < STACK.h + STACK.bulb + 3) return GLASS[east ? 3 : 1];
        if (r.tall && z < STACK.h + 14) return step(RUST, 1 + (east ? 2 : 0));
        return step(TAN, east ? 2 : 0);
      }
      case Part.Strut: {
        const b = beams.find(k => beamAt([x + 0.5, gy + 0.5, z + 0.5], k).dist < 2.3)!, off = beamAt([x + 0.5, gy + 0.5, z + 0.5], b).off;
        const l = Math.hypot(...off) || 1, s = shade(top ? [0, 0, 1] : off.map(v => v / l), shadowed(x, gy, z + (top ? 1 : 0)));
        return step(RUST, 1 + s);
      }
    }
    return -1;
  };

  const body = new Raster(FW, OY + FD), parts = new Uint8Array(FW * (OY + FD));
  for (let sy = 0; sy < OY + FD; sy++) for (let x = 0; x < FW; x++) {
    const y = sy - OY;
    for (let gy = FD - 1; gy >= 0; gy--) {
      const z = gy - y;
      if (z < 0) break;
      const part = solid(x, gy, z);
      if (!part) continue;
      let c = colour(part, x, gy, z, !solid(x, gy, z + 1)), p: number = part;
      if (c === -2) {
        // The dome's glass: lit from inside, palest at its top edge, its foot in the dome's shade.
        const e = (z + 0.5 - HULL.rim) / DOME.rise;
        c = step(GLASS, flat ? 2 : e > 0.27 ? 1 : e < 0.17 ? 3 : 2);
        p = Part.Glass;
      }
      if (c >= 0) { body.set(x, sy, c); parts[sy * FW + x] = p; }
      break;
    }
  }
  // The glass's frames: the dome's pixels beside it a navy edge.
  const frame: number[] = [];
  for (let sy = 0; sy < body.h; sy++) for (let x = 0; x < FW; x++) {
    if (parts[sy * FW + x] !== Part.Dome) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ax, ay]) => parts[(sy + ay) * FW + x + ax] === Part.Glass && x + ax >= 0 && x + ax < FW)) frame.push(sy * FW + x);
  }
  for (const i of frame) body.rgb[i] = NAVY[3];
  // The back of the doorway: dark, the Core's teal light low in it, a rivet at each of the frame's corners.
  const face = (x: number, z: number, c: number) => body.set(x, OY + FRONT - z, c);
  for (let z = DOOR.sill; z < DOOR.head; z++) for (let x = Math.ceil(CX - DOOR.half - 0.5); x < CX + DOOR.half; x++) {
    const sy = OY + FRONT - DOOR.deep - z;
    // Only where the opening shows its back, not its jambs or head.
    if (solid(x, FRONT - 1, z + DOOR.deep) || sy < 0) continue;
    body.set(x, sy, z < DOOR.sill + 2 ? GLASS[4] : z < DOOR.sill + 4 ? GLASS[5] : DARK[z > DOOR.head - 3 ? 3 : 2]);
  }
  for (const x of [CX - DOOR.half - 2, CX + DOOR.half + 1]) for (const z of [DOOR.sill - 1, DOOR.head]) face(x, z, GLASS[2]);

  const shadow = new Raster(CORE.shadowW, CORE.shadowOy + FD + 2);
  for (let sy = 0; sy < shadow.h; sy++) for (let x = 0; x < shadow.w; x++) {
    const gy = sy - CORE.shadowOy;
    if (solid(x, gy, 0)) continue;
    if (shadowed(x, gy, 0, GROUND_SHADOW)) { shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.alpha); continue; }
    if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([ax, ay]) => solid(x + ax, gy + ay, 0))) shadow.set(x, sy, 0x0a0d10, GROUND_SHADOW.contact);
  }
  const lensTop = domeZ(CX, Math.floor(HULL.y + SQ * HATCH.dy));
  return {
    body, shadow,
    lens: { x: CX, y: OY + Math.floor(HULL.y + SQ * HATCH.dy) - lensTop },
    band: { x: CX, y: OY + HULL.y + Math.round(SQ * DOME.r * 0.97) - (HULL.rim + DOME.rise * 0.22) },
    bulbs: rods.filter(r => !r.tall).map(r => ({ x: r.x + 1, y: OY + r.y - (STACK.h + STACK.bulb + 1) })),
    door: { x: CX, y: OY + FRONT + 4 },
  };
}

let coreArt: { body: Texture; shadow: Texture; glow: Texture; spill: Texture; bulb: Texture; art: CoreArt } | undefined;

/** A sprite of the art's pixels, its anchor at texel (ax, ay). */
function sprite(t: Texture, ax: number, ay: number): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / CORE.P);
  return s;
}

/** A glow added over the art, at a point in the body's pixels. */
function glow(t: Texture, p: { x: number; y: number }, tint: number, scale = 1): Sprite {
  const g = new Sprite(t);
  g.anchor.set(0.5);
  g.scale.set((B / CORE.P) * scale);
  g.tint = tint;
  g.blendMode = 'add';
  g.position.set((p.x - CORE.ox) * (B / CORE.P), (p.y - CORE.oy) * (B / CORE.P));
  return g;
}

/** The Core on its footprint, its cast shadow, and its motion: the lens and the glass breathing teal, the bulbs blinking in turn. */
export function coreBuilding(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!coreArt) {
    const art = paintCore();
    coreArt = { body: art.body.texture(), shadow: art.shadow.texture(), glow: glowTexture(14, 8, 3, 1.4), spill: glowTexture(22, 9, 3, 1.4), bulb: glowTexture(5, 5, 3, 1.6), art };
  }
  const a = coreArt, h = a.art, body = new Container(), shadow = new Container();
  body.addChild(sprite(a.body, CORE.ox, CORE.oy));
  shadow.addChild(sprite(a.shadow, CORE.ox, CORE.shadowOy));
  const spill = glow(a.spill, h.door, 0x6fe8c8, 0.9);
  shadow.addChild(spill);
  const lens = glow(a.glow, h.lens, 0x7af0d0, 0.7), band = glow(a.glow, h.band, 0x6fe0c0, 1.6);
  const bulbs = h.bulbs.map(p => glow(a.bulb, p, 0x8affe0));
  body.addChild(band, lens, ...bulbs);
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  return {
    body, shadow,
    update(time) {
      // A slow breath, eased, the glass a beat behind the lens.
      const breath = (k: number) => 0.5 - 0.5 * Math.cos(time * 0.9 - k);
      lens.alpha = 0.25 + 0.3 * breath(0);
      band.alpha = 0.12 + 0.16 * breath(0.8);
      spill.alpha = 0.18 + 0.1 * breath(0.8);
      // The bulbs: each lit for a moment in turn, easing on and off.
      bulbs.forEach((b, k) => {
        const t = (time * 0.4 + k * 0.5) % 1;
        b.alpha = t < 0.3 ? 0.8 * Math.sin((Math.PI * t) / 0.3) : 0;
      });
    },
  };
}
