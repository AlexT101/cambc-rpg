import { Container, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { hash, mixColor, valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import type { Entity, Point } from '../world';
import { BRONZE, DARK, GOLD, MARBLE, TERRA } from './amphitheatre';
import { AMBER, arc, GREEN, IRON } from './apparatus';
import type { ViewRect } from './index';
import { castShadow } from './mementos';
import { placeX } from './props';

/**
 * The brain in a vat, in the heartland's open north-east meadow north of the causeway: a silver machine brain, a
 * gear turning on its side, bobbing in a tall glass vat of glowing aqua liquid, wired down into a riveted steel base
 * with a control panel (two knobs, four lamps and a screen tracing its waves), under a dome of the same glass with a
 * spark gap on top that now and then runs an arc up its horns and throws sparks. Cables from the base snake off over
 * the ground and go under into holes in the soil. Read with E (`brainvat-plaque.ts`).
 *
 * Seen nearly front on, as the characters are, at their 40 art pixels a tile: each round part a front face between
 * two shallow ellipses (`TILT` of its radius deep), lit from the west and above as the islands' sun lights things,
 * shaded in pairs of columns round its curve, outlined darker on its shadowed side.
 */

/** The vat's liquid, darkest first: a light aqua, lit from the lamp in its floor. */
export const AQUA = [0x1d6488, 0x2786ad, 0x38a6ca, 0x52c1de, 0x7bd7ee, 0xafebf8, 0xe4fbff];
/** The brain's steel, palest first. */
export const SILVER = [0xffffff, 0xdde3ea, 0xbac3ce, 0x939eac, 0x6e7787, 0x4c5363, 0x31353f];

/** Depth of a round part's ellipses, as a share of its radius: a view nearly front on, a little from above. */
const TILT = 0.26;
/** Width of the art, its axis between columns 31 and 32, and the row of height 0 on that axis's far side. */
const W = 64, CX = 32, Y0 = 128;
/** The parts, bottom up: radius and the heights they span (art pixels). */
const FOOT = { r: 30, z0: 0, z1: 4 }, BASE = { r: 28, z0: 4, z1: 30 }, COLLAR = { r: 25, z0: 30, z1: 35 };
const GLASS = { r: 23, z0: 35, z1: 85, dome: 18 };
/** The art's height: down to the foot's front edge. */
const H = Math.ceil(Y0 + TILT * FOOT.r) + 1;
/** The brain: its size, top-left column, its top's height at rest, and how far it bobs down. */
const BW = 34, BH = 25, BX = CX - BW / 2, BRAIN_TOP = 82, BOB = 3;

/** Where a round part's front face is at a column: the row offset of its curve from the axis's far side. */
const bow = (r: number, dx: number) => TILT * Math.sqrt(Math.max(0, r * r - dx * dx));
const step = (ramp: number[], i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(i)))];

/** Sun: toward it is west, south and up, as on the islands; the steps a face loses from full sun to none. */
const LIGHT = [-1, 0.8, 1].map(v => v / Math.hypot(1, 0.8, 1));
const AMBIENT = 0.2, TOP_LIGHT = AMBIENT + (1 - AMBIENT) * LIGHT[2], SHADE_SPAN = 3.8;
/** Steps a round face loses at a column: its facing taken in pairs of columns, so it steps in twos. */
function roundShade(x: number, r: number) {
  const x0 = Math.floor(CX - r), px = (Math.floor((x - x0) / 2) * 2 + 1 + x0 - CX) / r, nx = Math.max(-1, Math.min(1, px));
  const lam = Math.max(0, nx * LIGHT[0] + Math.sqrt(1 - nx * nx) * LIGHT[1]);
  return { s: Math.round((1 - (AMBIENT + (1 - AMBIENT) * lam) / TOP_LIGHT) * SHADE_SPAN), nx };
}

/** A line of pixels one per step along its longer axis, corners cut: no doubles. */
function trace(pts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], m = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
    for (let s = 0; s <= m; s++) {
      const p: [number, number] = [Math.round(ax + ((bx - ax) * s) / m), Math.round(ay + ((by - ay) * s) / m)];
      const q = out[out.length - 1];
      if (!q || q[0] !== p[0] || q[1] !== p[1]) out.push(p);
    }
  }
  for (let i = 1; i + 1 < out.length; i++) {
    const a = out[i - 1], b = out[i + 1];
    if (Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1) { out.splice(i, 1); i--; }
  }
  return out;
}

/** A cubic Bézier's points. */
function cubic(p0: number[], p1: number[], p2: number[], p3: number[], n = 64): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, a = (1 - t) ** 3, b = 3 * t * (1 - t) ** 2, c = 3 * t * t * (1 - t), d = t ** 3;
    return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]] as [number, number];
  });
}

/** A Catmull-Rom spline through points, sampled `n` to a span. */
function spline(pts: number[][], n = 24): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1] as [number, number]);
  return out;
}

// ---------------------------------------------------------------- the vat

/** Sockets in the vat's floor the brain's wires run down into: across from the axis, and how far in front of it. */
const FLOOR_SOCKETS: [number, number][] = [[-12, 3], [-5, 9], [5, 9], [12, 3], [0, -8]];
/** The floor's row for a point on it (`d` in front of the axis). */
const floorRow = (_dx: number, d: number) => Math.round(Y0 - GLASS.z0 + TILT * d);
/** The bubbler in the floor, east and to the back. */
const BUBBLER = { dx: 9, d: -6 };
/** The ground cables' sockets round the base's foot band, across from the axis. */
const PLUGS = [-25, -19, -10, 10, 19, 25];
const PLUG_Z = 6;

export interface VatArt {
  /** The vat, its foot's front edge on the bottom row, its axis between columns `CX - 1` and `CX`. */
  body: Raster;
  /** The front of the glass: its highlights, over the brain and bubbles. */
  front: Raster;
  /** The panel's screen and lamps; the spark gap's horns, row by row from their foot (west column, row). */
  screen: { x: number; y: number; w: number; h: number };
  lamps: { x: number; y: number; ramp: number[] }[];
  horns: [number, number][];
  /** The plugs' cables where they reach the ground (column, row), and their colours. */
  plugs: { x: number; y: number; colour: number[] }[];
  /** The glass inside: for each column, the top and bottom rows the liquid fills (top -1 outside it). */
  inside: { top: number; bottom: number }[];
  /** The air caught under the dome's top. */
  pocket: { x: number; y: number };
}

/** Ramps by index, for painting by steps and outlining after. */
const RAMPS = [IRON, BRONZE, AQUA, GOLD, DARK, GREEN, MARBLE, TERRA];
const R = { Iron: 0, Bronze: 1, Aqua: 2, Gold: 3, Dark: 4, Green: 5, Marble: 6, Terra: 7 } as const;

/** Paints the vat. `flat` leaves out what is placed off its axis by hand (the knobs' pointers), to check its symmetry. */
export function paintVat(flat = false): VatArt {
  const ramp = new Int8Array(W * H).fill(-1), stp = new Int8Array(W * H), part = new Int8Array(W * H).fill(-1);
  const set = (x: number, y: number, rp: number, s: number, p = -1) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    ramp[i] = rp; stp[i] = Math.max(0, Math.min(RAMPS[rp].length - 1, Math.round(s))); if (p >= 0) part[i] = p;
  };
  const get = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : ramp[y * W + x]);

  /**
   * A round part: its face from z0 to z1 by `face(x, z, shade, nx)` (a ramp and step, or null to leave it), and its
   * top by `top(x, y, dx, inner)` if it shows.
   */
  const cylinder = (c: { r: number; z0: number; z1: number }, p: number, face: (x: number, z: number, s: number, nx: number) => [number, number] | null,
    top?: (x: number, y: number) => [number, number] | null) => {
    for (let x = 0; x < W; x++) {
      const dx = x + 0.5 - CX;
      if (Math.abs(dx) >= c.r) continue;
      const b = bow(c.r, dx), { s, nx } = roundShade(x, c.r);
      if (top) for (let y = Math.ceil(Y0 - c.z1 - b - 0.5); y < Y0 - c.z1 + b - 0.5; y++) { const t = top(x, y); if (t) set(x, y, t[0], t[1], p); }
      for (let y = Math.round(Y0 - c.z1 + b); y < Math.round(Y0 - c.z0 + b); y++) {
        const f = face(x, Y0 + b - y - 0.5, s, nx);
        if (f) set(x, y, f[0], f[1], p);
      }
    }
  };

  // ------------------------------------------------ foot, base, collar
  cylinder(FOOT, 0, (x, z, s, nx) => {
    // Bolts round its face, every few columns, lit on their tops.
    const bolt = Math.abs(nx) < 0.9 && ((x - CX + 400) % 7 === 3);
    return [R.Iron, (z > 3 ? 2 : 4) + Math.min(2, s) + (bolt && z > 1 && z < 3 ? -2 : 0)];
  }, () => [R.Iron, 2]);
  cylinder(BASE, 1, (x, z, s, nx) => {
    const k = Math.floor(z);
    let t = 2 + s;
    // A lip round its top, lit; a darker band round its foot with the sockets in it.
    if (k >= BASE.z1 - 2) t = k === BASE.z1 - 1 ? 1 + Math.min(1, s) : 3 + s;
    else if (k < BASE.z0 + 4) t = 3 + s;
    // Seams between its plates, a groove lit on its west lip.
    const col = x - CX;
    for (const sx of [-20, 19]) if (col === sx && k >= BASE.z0 + 4 && k < BASE.z1 - 2) t = 5;
    for (const sx of [-21, 18]) if (col === sx && k >= BASE.z0 + 4 && k < BASE.z1 - 2) t = Math.max(0, 1 + s - 1);
    // Rivets along the lip and the band.
    if (Math.abs(nx) < 0.92 && (col + 400) % 6 === 2 && (k === BASE.z1 - 3 || k === BASE.z0 + 2)) t = Math.max(0, s);
    if (Math.abs(nx) < 0.92 && (col + 400) % 6 === 2 && (k === BASE.z1 - 4 || k === BASE.z0 + 1)) t = 5;
    return [R.Iron, t];
  }, () => [R.Iron, 1]);
  cylinder(COLLAR, 2, (x, z, s, nx) => {
    const k = Math.floor(z) - COLLAR.z0;
    const bolt = Math.abs(nx) < 0.9 && ((x - CX + 400) % 8 === 4) && k === 2;
    return [R.Bronze, bolt ? 0 : [3, 2, 2, 1, 1][k] + Math.min(2, s)];
  }, () => [R.Bronze, 1]);

  // ------------------------------------------------ the glass, the liquid filling it to the dome's top
  const inside: { top: number; bottom: number }[] = Array.from({ length: W }, () => ({ top: -1, bottom: -1 }));
  for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - CX;
    if (Math.abs(dx) >= GLASS.r) continue;
    const u = dx / GLASS.r, b = bow(GLASS.r, dx), dome = GLASS.dome * Math.sqrt(1 - u * u);
    const y0 = Math.round(Y0 - GLASS.z1 - dome), y1 = Math.round(Y0 - GLASS.z0 + b);
    inside[x] = { top: y0, bottom: y1 - 1 };
    const { nx } = roundShade(x, GLASS.r);
    for (let y = y0; y < y1; y++) {
      const z = Y0 + b - y - 0.5;
      let v: number;
      if (y < Y0 - GLASS.z1 + b) {
        // The dome: a ball's facing, lit from the west and above.
        const w = Math.min(1, Math.max(0, (Y0 - GLASS.z1 - y - 0.5) / GLASS.dome)), n = Math.sqrt(Math.max(0, 1 - nx * nx - w * w));
        v = 2.3 + 2.4 * (-0.55 * nx + 0.55 * w + 0.45 * n) - (Math.abs(nx) > 0.85 ? 1 : 0);
      } else {
        // The column: west lit, east dark, its edges darker where the glass is seen obliquely; glowing low down.
        v = 3.1 - 1.3 * nx - (Math.abs(nx) > 0.84 ? 1.2 : 0) + Math.max(0, 1 - (z - GLASS.z0) / 16) * 0.9;
      }
      set(x, y, R.Aqua, v, 3);
    }
    // The floor seen through the liquid: its far edge and the floor itself a step darker than the liquid in front.
    const far = Math.round(Y0 - GLASS.z0 - b);
    for (let y = far; y < y1; y++) { const i = y * W + x; if (ramp[i] === R.Aqua) stp[i] = Math.max(0, stp[i] - (y === far ? 2 : 1)); }
  }
  // The lamp in the floor, and the sockets round it.
  const lampRow = floorRow(0, 0);
  for (let x = CX - 4; x < CX + 4; x++) for (let y = lampRow - 1; y <= lampRow + 1; y++) {
    const dx = x + 0.5 - CX, dy = (y - lampRow) / 1.2;
    if (dx * dx / 16 + dy * dy < 1) set(x, y, R.Aqua, Math.abs(dx) < 2 && y === lampRow ? 6 : 5);
  }
  for (const [dx, d] of [...FLOOR_SOCKETS, [BUBBLER.dx, BUBBLER.d]]) {
    const x = CX + dx, y = floorRow(dx, d);
    set(x - 1, y, R.Aqua, 1); set(x, y, R.Aqua, 0);
  }
  // The glass's outline: lit on its west and over its top, dark down its east.
  const isGlass = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && part[y * W + x] === 3;
  const glassEdge: [number, number, number][] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!isGlass(x, y)) continue;
    const out = (dx: number, dy: number) => get(x + dx, y + dy) < 0;
    if (out(-1, 0) || (out(0, -1) && x < CX)) glassEdge.push([x, y, 5]);
    else if (out(1, 0) || out(0, -1)) glassEdge.push([x, y, 1]);
  }
  for (const [x, y, s] of glassEdge) set(x, y, R.Aqua, s);
  // Air caught under the top of the dome, where the bubbles gather.
  const pocket = { x: CX, y: Math.round(Y0 - GLASS.z1 - GLASS.dome) + 1 };
  for (let x = CX - 3; x < CX + 3; x++) set(x, pocket.y, R.Aqua, 6);
  for (let x = CX - 2; x < CX + 2; x++) set(x, pocket.y + 1, R.Aqua, 5);

  // ------------------------------------------------ the panel on the base's front
  const PW = 30, PH = 18, px0 = CX - PW / 2, py0 = Math.round(Y0 - 27 + bow(BASE.r, 0));
  const face = (px: number, row: number, rp: number, s: number) => set(px0 + px, py0 + row, rp, s, 4);
  for (let row = 0; row < PH; row++) for (let px = 0; px < PW; px++) {
    const edge = px === 0 || px === PW - 1 || row === 0 || row === PH - 1;
    face(px, row, R.Iron, edge ? (px === 0 || row === 0 ? 0 : 5) : 3);
  }
  // Its shadow on the base, east and under.
  for (let row = 1; row <= PH; row++) { const i = (py0 + row) * W + px0 + PW; if (ramp[i] === R.Iron) stp[i] = Math.min(7, stp[i] + 2); }
  for (let px = 1; px <= PW; px++) { const i = (py0 + PH) * W + px0 + px; if (ramp[i] === R.Iron) stp[i] = Math.min(7, stp[i] + 2); }
  for (const [px, row] of [[2, 2], [PW - 3, 2], [2, PH - 3], [PW - 3, PH - 3]]) face(px, row, R.Iron, 0);
  // The screen: a bezel round a dark green glass, ruled faintly.
  const scr = { x0: 8, x1: PW - 8, r0: 2, r1: 11 };
  for (let row = scr.r0; row < scr.r1; row++) for (let px = scr.x0; px < scr.x1; px++) {
    const bezel = px === scr.x0 || px === scr.x1 - 1 || row === scr.r0 || row === scr.r1 - 1;
    if (bezel) face(px, row, row === scr.r1 - 1 || px === scr.x1 - 1 ? R.Iron : R.Dark, row === scr.r1 - 1 || px === scr.x1 - 1 ? 1 : 2);
    else face(px, row, R.Green, (px - scr.x0) % 3 === 2 && (row - scr.r0) % 2 === 1 ? 1 : 0);
  }
  // Two knobs either side, brass rims round steel caps, a scale of ticks over each.
  const knob = (k0: number, pointer: [number, number]) => {
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
      const d = Math.hypot(i - 2, j - 2);
      if (d > 2.5) continue;
      face(k0 + i, 3 + j, d > 1.5 ? R.Gold : R.Iron, d > 1.5 ? (i + j < 4 ? 1 : 3) : i + j < 4 ? 0 : 1);
    }
    if (!flat) face(k0 + pointer[0], 3 + pointer[1], R.Dark, 3);
    for (const i of [0, 2, 4]) face(k0 + i, 1, R.Iron, 5);
  };
  knob(1, [1, 1]);
  knob(PW - 6, [3, 2]);
  const lampAt = [5, 10, PW - 12, PW - 7];
  const lamps = lampAt.map((px, k) => {
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) face(px + i, 12 + j, R.Dark, i === 0 && j === 0 ? 0 : 2);
    return { x: px0 + px, y: py0 + 12, ramp: [GREEN, AMBER, AMBER, TERRA][k] };
  });
  for (let px = 10; px < PW - 10; px++) for (const row of [15, 16]) face(px, row, R.Gold, row === 15 ? 2 : 3);

  // ------------------------------------------------ sockets round the foot band, the plugs in them
  const plugColours = [[0x4c4a5c, 0x26242f], [TERRA[1], TERRA[3]], [GOLD[1], GOLD[3]], [IRON[0], IRON[3]], [0x6f9fd8, 0x3d5f99], [0x4c4a5c, 0x26242f]];
  const plugs = PLUGS.map((dx, k) => {
    const x = CX + dx, y = Math.round(Y0 - PLUG_Z + bow(BASE.r, dx + 0.5)), ground = Math.round(Y0 + bow(FOOT.r, dx + 0.5)) - 1;
    for (const [ox, oy, s] of [[0, -1, 1], [-1, 0, 1], [1, 0, 3], [0, 1, 3]] as const) set(x + ox, y + oy, R.Gold, s);
    return { x, y, ground, colour: plugColours[k] };
  });

  // ------------------------------------------------ the spark gap on the dome
  const apex = pocket.y - 2;
  const both = (x: number, y: number, rp: number, s: number, s2 = s) => { set(x, y, rp, s); set(2 * CX - 1 - x, y, rp, s2); };
  for (let x = CX - 4; x < CX; x++) { both(x, apex, R.Gold, 3); both(x, apex - 1, R.Gold, x === CX - 4 ? 2 : 1, 3); }
  for (let x = CX - 3; x < CX; x++) both(x, apex - 2, R.Gold, x === CX - 3 ? 2 : 0, 2);
  for (const [row, half] of [[3, 3], [4, 2], [5, 3], [6, 2]] as const) for (let x = CX - half; x < CX; x++)
    both(x, apex - row, R.Marble, half === 3 ? (x === CX - half ? 2 : 0) : 3, half === 3 ? (x === CX - half ? 4 : 2) : 5);
  for (const row of [7, 8]) for (let x = CX - 2; x < CX; x++) both(x, apex - row, R.Gold, row === 8 ? 1 : 2, 3);
  const HORN = 14, horns: [number, number][] = [];
  for (let k = 0; k < HORN; k++) {
    const x = CX - 2 - Math.round((k * 5) / (HORN - 1)), y = apex - 9 - k;
    set(x, y, R.Gold, 1); set(2 * CX - 1 - x, y, R.Gold, 3);
    horns.push([x, y]);
  }

  // ------------------------------------------------ the outline: a step darker where it stands against the world, on its shadowed side
  const out = new Int8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (ramp[i] < 0 || part[i] === 3) continue;
    if (get(x + 1, y) < 0 || get(x, y + 1) < 0) out[i] = 2;
    else if (get(x - 1, y) < 0 && part[i] >= 0 && part[i] <= 2) out[i] = -1;
  }
  const body = new Raster(W, H);
  for (let i = 0; i < W * H; i++) if (ramp[i] >= 0) body.set(i % W, (i / W) | 0, step(RAMPS[ramp[i]], stp[i] + out[i]));
  // The cables from the plugs, down over the foot to the ground.
  for (const p of plugs) for (let y = p.y; y <= p.ground; y++) { body.set(p.x, y, p.colour[0]); if (y > p.y) body.set(p.x + 1, y, p.colour[1]); }

  // ------------------------------------------------ the front of the glass
  const front = new Raster(W, H);
  const streak = (x: number, y0: number, y1: number, c: number) => { for (let y = y0; y <= y1; y++) if (isGlass(x, y)) front.set(x, y, c); };
  const colTop = (dx: number) => inside[CX + dx].top, colBottom = (dx: number) => inside[CX + dx].bottom;
  streak(CX - 17, colTop(-17) + 8, colTop(-17) + 34, AQUA[5]); streak(CX - 17, colTop(-17) + 38, colBottom(-17) - 10, AQUA[5]);
  streak(CX - 16, colTop(-16) + 6, colTop(-16) + 36, AQUA[6]); streak(CX - 16, colTop(-16) + 39, colBottom(-16) - 8, AQUA[6]);
  streak(CX - 12, colTop(-12) + 22, colBottom(-12) - 14, AQUA[5]);
  streak(CX + 16, colTop(16) + 16, colTop(16) + 32, AQUA[5]);
  // The dome's gleam toward its upper west.
  for (let x = CX - 16; x < CX - 6; x++) {
    const u = (x + 0.5 - CX) / GLASS.r, y = Math.round(Y0 - GLASS.z1 - GLASS.dome * Math.sqrt(1 - u * u)) + 3;
    front.set(x, y, x > CX - 14 && x < CX - 8 ? 0xffffff : AQUA[6]);
  }
  return {
    body, front, inside, pocket,
    screen: { x: px0 + scr.x0 + 1, y: py0 + scr.r0 + 1, w: scr.x1 - scr.x0 - 2, h: scr.r1 - scr.r0 - 2 },
    lamps, horns, plugs: plugs.map(p => ({ x: p.x, y: p.ground, colour: p.colour })),
  };
}

// ---------------------------------------------------------------- the brain

/**
 * A machine in the shape of a brain, all steel, seen from its west side: the brain's outline (its lobes, the temporal
 * one under a fissure, the cerebellum behind as a ribbed housing) machined into panels with clean seams and rivets, a
 * gear turning in a well in its crown, on a connector block its wires leave from. Lit from above and the west, and
 * from below by the vat's lamp, in aqua. Returns its pixels, its ports, and the nodes on its seams that light as it
 * thinks.
 */
export function brainArt(): { r: Raster; ports: [number, number][]; nodes: [number, number][] } {
  // One smooth shell, rounder above than below; the temporal lobe under it and the cerebellum behind, each a part of its own.
  const lobes = [
    { x: 16.8, y: 11.4, rx: 15.8, top: 11, bottom: 6.2, z: 1, id: 0 },
    { x: 14.2, y: 15.8, rx: 9.4, top: 4.6, bottom: 4.4, z: 1.1, id: 1 },
    { x: 26.6, y: 18.4, rx: 5.6, top: 3.8, bottom: 3.6, z: 0.9, id: 2 },
  ];
  const height = (x: number, y: number) => {
    let h = -1, id = -1;
    for (const l of lobes) {
      const ry = y < l.y ? l.top : l.bottom, u = (x - l.x) / l.rx, v = (y - l.y) / ry, d = u * u + v * v;
      if (d >= 1) continue;
      const hh = Math.sqrt(1 - d) * 8 * l.z;
      if (hh > h) { h = hh; id = l.id; }
    }
    return { h, id };
  };
  const owner = new Int32Array(BW * BH).fill(-1), steps = new Int32Array(BW * BH).fill(-1);
  const L = [-0.45, -0.75, 0.55], ll = Math.hypot(...L), l1 = L.map(v => v / ll);
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
    const { h, id } = height(x + 0.5, y + 0.5);
    if (h < 0) continue;
    const e = 0.5, hx = height(x + 0.5 + e, y + 0.5).h, hy = height(x + 0.5, y + 0.5 + e).h;
    const nx = -(Math.max(0, hx) - h) / e, ny = -(Math.max(0, hy) - h) / e, nl = Math.hypot(nx, ny, 1.3);
    const lit = (nx * l1[0] + ny * l1[1] + 1.3 * l1[2]) / nl;
    owner[y * BW + x] = id;
    steps[y * BW + x] = lit > 0.86 ? 1 : lit > 0.5 ? 2 : 3;
  }
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < BW && y < BH && owner[y * BW + x] >= 0;
  const outline = (x: number, y: number) => !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
  const seam = new Uint8Array(BW * BH);
  // The fissure over the temporal lobe and the cerebellum's rim: where one part gives way to another below it.
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
    const o = owner[y * BW + x];
    if (o < 0 || outline(x, y)) continue;
    if (inside(x, y + 1) && owner[(y + 1) * BW + x] > o) seam[y * BW + x] = 1;
    if (inside(x - 1, y) && o === 2 && owner[y * BW + x - 1] !== 2) seam[y * BW + x] = 1;
  }
  // Two panel lines down the cerebrum from its crown to the fissure, so it reads as plates bolted together.
  for (const pts of [[[10, 1], [9, 6], [10, 12]], [[19, 1], [18, 7], [17, 12]]] as number[][][])
    for (const [x, y] of trace(spline(pts, 12))) if (inside(x, y) && !outline(x, y) && owner[y * BW + x] === 0) seam[y * BW + x] = 1;
  const r = new Raster(BW, BH);
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
    const i = y * BW + x;
    if (owner[i] < 0) continue;
    let s = steps[i];
    if (seam[i]) s = 5;
    // A panel's edge over a seam catches the light, its edge west of one too; under one it's in shade.
    else if (y > 0 && seam[i - BW]) s = Math.max(0, s - 1);
    else if (x + 1 < BW && seam[i + 1]) s = Math.max(0, s - 1);
    else if (y + 1 < BH && seam[i + BW]) s = Math.min(5, s + 1);
    // The cerebellum's housing: ribbed, a slat every other row.
    if (owner[i] === 2 && !seam[i]) s = (y % 2 ? 2 : 4) + (x > 28 ? 1 : 0);
    // Outlined dark against the liquid; the lamp's aqua along its underside, inside the outline.
    if (outline(x, y)) { r.set(x, y, SILVER[6]); continue; }
    if (!inside(x, y + 2)) { r.set(x, y, AQUA[4]); continue; }
    if (!inside(x + 2, y)) s = Math.max(s, 4);
    r.set(x, y, SILVER[Math.max(0, Math.min(6, s))]);
  }
  // Rivets along the panels' edges: a lit head over a dark foot.
  for (const [x, y] of [[5, 11], [14, 9], [26, 8]] as const)
    if (inside(x, y + 1) && !seam[y * BW + x] && !seam[(y + 1) * BW + x]) { r.set(x, y, SILVER[0]); r.set(x, y + 1, SILVER[5]); }
  // The gleam along its crown's west shoulder, two pixels in from its outline.
  for (let x = 3; x < 9; x++) for (let y = 0; y < BH; y++) {
    if (!inside(x, y)) continue;
    const g = y + 2;
    if (inside(x, g) && !seam[g * BW + x] && !seam[g * BW + x + 1]) r.set(x, g, SILVER[0]);
    break;
  }
  // The block under it the wires leave from: steel, lit along its top and west.
  for (let y = 19; y < BH; y++) for (let x = 19; x < 25; x++) {
    if (y < 21 && inside(x, y)) continue;
    r.set(x, y, y === BH - 1 ? SILVER[5] : x === 19 ? SILVER[2] : x === 24 ? SILVER[5] : (y % 2 ? SILVER[3] : SILVER[4]));
  }
  const nodes: [number, number][] = [];
  for (const [tx, ty] of [[9, 6], [18, 3], [17, 10], [25, 9], [10, 13], [20, 13]] as const) {
    let best: [number, number] | null = null, bd = Infinity;
    for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) if (seam[y * BW + x]) { const d = Math.hypot(x - tx, y - ty); if (d < bd) { bd = d; best = [x, y]; } }
    if (best && bd < 3) nodes.push(best);
  }
  const ports: [number, number][] = [[9, 20], [20, BH - 1], [23, BH - 1], [30, 21], [21, BH - 1]];
  return { r, ports, nodes };
}

/**
 * A brass gear of `teeth` teeth, `d` across, turned `turn` of a tooth: four holes through its web, a lit hub on its
 * axle, its teeth outlined dark and lit on their west and top. Brass, so it stands off the steel it turns on.
 */
function gear(d: number, teeth: number, turn: number): Raster {
  const r = new Raster(d, d), c = (d - 1) / 2, outer = d / 2 - 0.2, root = outer - 1.7;
  const angle = (x: number, y: number) => Math.atan2(y - c, x - c);
  const at = (x: number, y: number) => {
    const rr = Math.hypot(x - c, y - c);
    if (rr > outer) return false;
    if (rr <= root) return true;
    return Math.cos(angle(x, y) * teeth - turn * 2 * Math.PI) > 0.05;
  };
  for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
    if (!at(x, y)) continue;
    const rr = Math.hypot(x - c, y - c), edge = !at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1);
    const west = (c - x) + (c - y) > 0;
    // The holes turn with the teeth: a tooth's turn is a teeth-th of the wheel's.
    const hole = rr > 2.3 && rr < root - 0.9 && Math.cos(angle(x, y) * 4 - (turn * 2 * Math.PI * 4) / teeth) > 0.55;
    const s = edge ? (west ? 1 : 5) : rr < 1 ? 3 : rr < 2.3 ? 0 : hole ? 5 : rr > root - 0.7 ? (west ? 1 : 3) : 2;
    r.set(x, y, GOLD[s]);
  }
  return r;
}
// Eight teeth and four holes: its frames turn it two teeth, a quarter turn, after which it looks as it began.
const GEAR = { d: 15, teeth: 8, frames: 8, x: 22.5, y: 3.5 };
/** The gear's frames, a quarter turn. */
export const gearFrames = () => Array.from({ length: GEAR.frames }, (_, k) => gear(GEAR.d, GEAR.teeth, (2 * k) / GEAR.frames));

/**
 * The brain's frames: down `k` pixels of its bob in each, its wires hanging from its ports to the sockets in the vat's
 * floor, slacker as it sinks. Body-sized, so they sit where the body does.
 */
export function brainFrames(): { frames: Raster[]; nodes: [number, number][] } {
  const b = brainArt();
  const WIRES = [
    { port: 0, socket: 0, colour: DARK[0], side: -2 },
    { port: 1, socket: 1, colour: TERRA[1], side: -1 },
    { port: 2, socket: 2, colour: GOLD[1], side: 1 },
    { port: 3, socket: 3, colour: 0x3d5f99, side: 2 },
    { port: 4, socket: 4, colour: IRON[1], side: 0.5 },
  ];
  const frames = Array.from({ length: BOB + 1 }, (_, k) => {
    const r = new Raster(W, H), top = Math.round(Y0 - BRAIN_TOP) + k;
    for (const w of WIRES) {
      const [px, py] = b.ports[w.port], [dx, d] = FLOOR_SOCKETS[w.socket];
      const p0 = [BX + px + 0.5, top + py + 0.5], p3 = [CX + dx + 0.5, floorRow(dx, d) + 0.5];
      const drop = p3[1] - p0[1], slack = w.side * (1 + k * 0.5);
      for (const [x, y] of trace(cubic(p0, [p0[0] + slack, p0[1] + drop * 0.45], [p3[0] + slack * 0.7, p3[1] - drop * 0.45], p3))) r.set(x, y, w.colour);
    }
    for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) { const c = b.r.get(x, y); if (c >= 0) r.set(BX + x, top + y, c); }
    return r;
  });
  return { frames, nodes: b.nodes };
}

// ---------------------------------------------------------------- on the island

/** The ground cables' courses (art pixels from the footprint's corner), from their plugs out over the meadow, by plug. */
const COURSES: number[][][] = [
  // West.
  [[-6, 82], [-28, 80], [-50, 88], [-72, 94]],
  [[-10, 74], [-34, 62], [-60, 56], [-88, 40]],
  // South.
  [[22, 96], [12, 112], [20, 126], [16, 140]],
  [[58, 98], [65, 112], [63, 127], [67, 142]],
  [[78, 92], [96, 104], [104, 122], [114, 138]],
  // East.
  [[92, 82], [114, 76], [134, 90], [150, 100], [168, 98]],
];
/** The footprint's row the vat's front edge stands on, and the cables' raster's corner west and north of the footprint. */
const STAND = 78, CABLES = { ox: 160, oy: 0, w: 360, h: 160 };
/** The meadow's soil where the cables go under: the hole's dark, the earth turned up round it, and that earth lit. */
const SOIL = [0x22220f, 0x58562c, 0x716c3e];
/** Pixels over which a cable sinks flush with the ground before it goes under. */
const SINK = 10;

/**
 * The cables over the ground: two pixels thick, lit on their upper side, a contact shade under them. Over their last
 * stretch each sinks flush with the ground, its shade going and the soil's dark coming up in it, and goes under into
 * a hole of its own, the earth turned up on the hole's far side and round it, the cable over its near rim.
 */
function paintCables(vat: VatArt): Raster {
  const r = new Raster(CABLES.w, CABLES.h);
  const lines = vat.plugs.map((p, k) => {
    const start = [40 + p.x - CX, STAND - (H - 1 - p.y)];
    const pts = [start, [start[0] + Math.sign(p.x - CX + 0.5) * 3, start[1] + 6], ...COURSES[k]];
    return trace(spline(pts).map(([x, y]) => [Math.round(x + CABLES.ox), Math.round(y + CABLES.oy)] as [number, number]));
  });
  // The holes first, so the cables lie over their near rims.
  lines.forEach(line => {
    const n = line.length, [ex, ey] = line[n - 1], [bx, by] = line[Math.max(0, n - 6)];
    const len = Math.hypot(ex - bx, ey - by) || 1, dx = (ex - bx) / len, dy = (ey - by) / len;
    // Centred a little past the end, on the cable's two columns or rows.
    const cx = ex + dx * 1.2 + 0.5, cy = ey + dy * 1.2 + 0.5;
    for (let y = Math.floor(cy - 4); y <= cy + 4; y++) for (let x = Math.floor(cx - 4); x <= cx + 4; x++) {
      const qx = x + 0.5 - cx, qy = y + 0.5 - cy, along = qx * dx + qy * dy, across = -qx * dy + qy * dx;
      // An oval long across the cable's way, the turned earth heaped on its far side.
      const d = Math.hypot(along / 1.6, across / 2.4);
      if (d <= 1) r.set(x, y, SOIL[0]);
      // Lit on its side toward the sun (west and above), the rest in the earth's own tone.
      else if (d <= 1.9 && along > -0.6) r.set(x, y, qx + qy < -0.5 ? SOIL[2] : SOIL[1]);
    }
  });
  lines.forEach((line, k) => {
    const [lit, dark] = vat.plugs[k].colour, n = line.length;
    line.forEach(([x, y], j) => {
      const prev = line[Math.max(0, j - 1)], next = line[Math.min(n - 1, j + 1)];
      const steep = Math.abs(next[1] - prev[1]) > Math.abs(next[0] - prev[0]), [ox, oy] = steep ? [1, 0] : [0, 1];
      // How far it has sunk: its shade goes, then the soil's dark comes up in it, in whole steps.
      const sunk = Math.max(0, (j - (n - SINK)) / SINK), tint = (c: number) => mixColor(c, SOIL[0], Math.round(sunk * 3) / 5);
      if (sunk < 0.5 && r.get(x + 2 * ox, y + 2 * oy) < 0) r.set(x + 2 * ox, y + 2 * oy, 0x0a0d10, 56);
      r.set(x + ox, y + oy, tint(dark));
      r.set(x, y, tint(lit));
    });
  });
  return r;
}

interface Art {
  vat: VatArt; body: Texture; front: Texture; shadow: Texture; shadowAx: number; shadowAy: number; cables: Texture; brains: Texture[]; nodes: [number, number][];
  gears: Texture[]; arcs: { t: Texture; x: number; y: number }[][]; glow: Texture; flash: Texture;
}
let art: Art | undefined;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * A trace on the panel's screen: the brain's waves, swept on by a bright head, older columns fading. `advance` steps
 * the trace every frame; `paint` draws it, only when it has moved since the last paint: the image is the trace's
 * alone, so painting it late (once the screen comes into view) draws what painting every step would have.
 */
class Scope {
  readonly texture: Texture;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly img: ImageData;
  private readonly trace: number[];
  private head = -1;
  /** The head when last painted. */
  private painted = -1;
  constructor(readonly w: number, readonly h: number) {
    this.canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(w, h);
    this.texture = canvasTexture(this.canvas);
    this.trace = new Array(w).fill(Math.floor(h / 2));
  }
  /** Sweeps to column `t` (in columns since the start); `spike` jolts the wave. */
  advance(t: number, spike: number) {
    const col = Math.floor(t);
    if (col === this.head) return;
    for (let c = Math.max(this.head + 1, col - this.w); c <= col; c++) {
      const mid = (this.h - 1) / 2, wave = Math.sin(c * 0.9) * 1.1 + Math.sin(c * 0.37 + 1) * 0.8 + (valueNoise(c * 0.5, 1, 401) - 0.5) * 1.6;
      const beat = c % 13 === 0 ? -2.4 : c % 13 === 1 ? 2 : 0;
      this.trace[((c % this.w) + this.w) % this.w] = Math.max(0, Math.min(this.h - 1, Math.round(mid + wave + beat - spike * (c % 2 ? 2.5 : -2.5))));
    }
    this.head = col;
  }
  /** Draws the trace as it stands, if it has moved since last drawn. */
  paint() {
    const col = this.head;
    if (col === this.painted) return;
    this.painted = col;
    this.img.data.fill(0);
    const put = (x: number, y: number, c: number) => {
      const i = (y * this.w + x) * 4;
      this.img.data[i] = (c >> 16) & 255; this.img.data[i + 1] = (c >> 8) & 255; this.img.data[i + 2] = c & 255; this.img.data[i + 3] = 255;
    };
    for (let age = 0; age < this.w - 2; age++) {
      const c = (((col - age) % this.w) + this.w) % this.w, y = this.trace[c], prev = this.trace[(c - 1 + this.w) % this.w];
      const colour = age === 0 ? GREEN[5] : age < 4 ? GREEN[4] : age < 7 ? GREEN[3] : GREEN[2];
      for (let yy = Math.min(y, prev); yy <= Math.max(y, prev); yy++) if (age < this.w - 3 || yy === y) put(c, yy, colour);
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.texture.source.update();
  }
}

/**
 * The vat on its footprint, its shadow and cables, and its motion: the brain bobbing on its wires, its gear turning,
 * its nodes lighting in turn as it thinks; bubbles rising from the floor and off the brain, running up under the dome
 * into the air caught at its top; the scope sweeping its waves, the lamps blinking, the vat's light on the ground
 * breathing; and now and then an arc climbing the spark gap's horns to break in a spray of sparks (the brain's nodes
 * flaring with it), or a spit from a loose plug.
 */
export function brainVat(e: Entity): { body: Container; shadow: Container; box: ViewRect; update(time: number, player: Point, view: ViewRect): void } {
  if (!art) {
    const vat = paintVat(), brains = brainFrames(), cast = castShadow(vat.body, H - 1, { sun: 1.5, east: 0.85, north: 0.8, alpha: 62 });
    const arcs = vat.horns.slice(1).map(([wx, y]) => {
      const ex = 2 * CX - 1 - wx, w = ex - wx + 1;
      return [0, 1, 2].map(s => ({ t: arc(w, 7, 1, 3, w - 2, 3, 700 + y * 3 + s, 1.2).texture(), x: wx, y: y - 3 }));
    });
    art = {
      vat, body: vat.body.texture(), front: vat.front.texture(), shadow: cast.raster.texture(), shadowAx: CX, shadowAy: cast.oy,
      cables: paintCables(vat).texture(), brains: brains.frames.map(f => f.texture()), nodes: brains.nodes,
      gears: gearFrames().map(g => g.texture()), arcs,
      glow: glowTexture(34, 12, 4, 1.5), flash: glowTexture(10, 8, 3, 1.4),
    };
  }
  const a = art, v = a.vat, K = B / 40;
  // The art's bottom row on the footprint's `STAND` row, its axis on the footprint's middle.
  const ox = placeX(40, W) - CX, oy = STAND - (H - 1);
  /** A child at art pixel (x, y). */
  const at = (s: Sprite | Container, x: number, y: number) => { s.position.set(x * K, y * K); return s; };
  const pixel = (colour: number, n = 1) => { const s = new Sprite(Texture.WHITE); s.tint = colour; s.setSize(K * n, K * n); return s; };
  const art_ = (t: Texture) => { const s = new Sprite(t); s.scale.set(K); return s; };
  const body = new Container(), shadow = new Container(), vat = new Container();
  at(vat, ox, oy);
  body.addChild(vat);

  vat.addChild(art_(a.body));
  const back = new Container(), brain = art_(a.brains[0]), gearS = art_(a.gears[0]), nodes = new Container(), fore = new Container();
  vat.addChild(back, brain, gearS, nodes, fore, art_(a.front));
  const scope = new Scope(v.screen.w, v.screen.h);
  vat.addChild(at(art_(scope.texture), v.screen.x, v.screen.y));
  const lamps = v.lamps.map(l => {
    const s = new Container();
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) s.addChild(at(pixel(l.ramp[j === 0 && i === 0 ? 5 : j === 0 ? 4 : 3]), l.x + i, l.y + j));
    s.alpha = 0;
    vat.addChild(s);
    return { s, level: 0 };
  });
  const nodeS = a.nodes.map(([x, y]) => { const s = pixel(0xc8f6ff); nodes.addChild(s); return { s, x, y }; });
  const arcS = art_(Texture.EMPTY);
  arcS.visible = false;
  const flash = new Sprite(a.flash);
  flash.anchor.set(0.5);
  flash.scale.set(K);
  flash.tint = 0xbfe6ff;
  flash.blendMode = 'add';
  flash.alpha = 0;
  const sparkLayer = new Container();
  vat.addChild(arcS, flash, sparkLayer);

  const shadowS = art_(a.shadow);
  shadowS.anchor.set(a.shadowAx / a.shadow.width, a.shadowAy / a.shadow.height);
  shadowS.position.set((ox + CX) * K, STAND * K);
  const cablesS = at(art_(a.cables), -CABLES.ox, -CABLES.oy);
  const pool = new Sprite(a.glow);
  pool.anchor.set(0.5);
  pool.scale.set(K);
  pool.tint = 0x6fe0ff;
  pool.blendMode = 'add';
  pool.position.set((ox + CX) * K, (STAND - 6) * K);
  shadow.addChild(shadowS, pool, cablesS);

  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 2)) * B - 1;
  // Where the vat draws, world pixels: its art and shadow, and two tiles round them for the sparks, which fly up to
  // about 38 art pixels (49 world pixels) from the horns.
  const box = (() => {
    const a = body.getLocalBounds(), s = shadow.getLocalBounds(), m = 2 * B;
    return { x0: e.x * B + Math.min(a.minX, s.minX) - m, y0: e.y * B + Math.min(a.minY, s.minY) - m, x1: e.x * B + Math.max(a.maxX, s.maxX) + m, y1: e.y * B + Math.max(a.maxY, s.maxY) + m };
  })();
  // The panel's screen, world pixels.
  const screen = { x0: e.x * B + (ox + v.screen.x) * K, y0: e.y * B + (oy + v.screen.y) * K, x1: e.x * B + (ox + v.screen.x + v.screen.w) * K, y1: e.y * B + (oy + v.screen.y + v.screen.h) * K };

  interface Bubble { s: Sprite; x: number; y: number; vy: number; phase: number; sliding: boolean }
  interface Spark { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number }
  const bubbles: Bubble[] = [], sparks: Spark[] = [];
  /** The highest row a bubble can reach in a column: under the dome's glass. */
  const ceiling = (x: number) => v.inside[Math.max(0, Math.min(W - 1, Math.round(x)))].top + 1;
  const bubble = (x: number, y: number, behind: boolean) => {
    const s = pixel(behind ? AQUA[5] : AQUA[6], Math.random() < 0.22 ? 2 : 1);
    (behind ? back : fore).addChild(s);
    bubbles.push({ s, x, y, vy: 9 + Math.random() * 6, phase: Math.random() * 6.3, sliding: false });
  };
  const spray = (x: number, y: number, n: number, speed: number) => {
    for (let k = 0; k < n; k++) {
      const s = pixel(k % 3 ? 0xfff1c4 : 0xffffff);
      sparkLayer.addChild(s);
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.8;
      sparks.push({ s, x, y, vx: Math.cos(ang) * speed * (0.4 + Math.random()), vy: Math.sin(ang) * speed * (0.5 + Math.random()), age: 0, life: 0.35 + Math.random() * 0.45 });
    }
  };
  let last = -1, nextBubble = 0, nextBrainBubble = 2, nextLadder = 3 + Math.random() * 4, ladderAt = -1, nextSpit = 9 + Math.random() * 8, surge = 0;
  const LADDER = 0.9, bubbler = { x: CX + BUBBLER.dx, y: floorRow(BUBBLER.dx, BUBBLER.d) - 1 };
  return {
    body, shadow, box,
    update(time, _player, view) {
      const dt = last < 0 ? 0 : Math.min(0.1, time - last);
      last = time;
      // The bob: eased, a pixel at a time; the gear turning with it.
      const k = Math.round(BOB * (0.5 - 0.5 * Math.cos((time * 2 * Math.PI) / 4.4)));
      brain.texture = a.brains[k];
      const top = Math.round(Y0 - BRAIN_TOP) + k;
      gearS.texture = a.gears[Math.floor(time * 3) % GEAR.frames];
      at(gearS, BX + GEAR.x - GEAR.d / 2, top + GEAR.y - GEAR.d / 2);
      surge = Math.max(0, surge - dt * 1.6);
      nodeS.forEach((n, i) => {
        const p = (((time * 0.7 - i * 0.19) % 1) + 1) % 1, pulse = Math.max(0, 1 - Math.abs(p - 0.5) * 6);
        n.s.alpha = Math.min(1, 0.12 + 0.88 * smooth(pulse) + surge);
        at(n.s, BX + n.x, top + n.y);
      });

      // Bubbles: a stream from the bubbler, now and then a few off the brain; under the dome they run up its curve
      // to the air at the top.
      nextBubble -= dt;
      if (nextBubble <= 0) { nextBubble = 0.3 + Math.random() * 0.35; bubble(bubbler.x + (Math.random() < 0.5 ? 0 : 1), bubbler.y, true); }
      nextBrainBubble -= dt;
      if (nextBrainBubble <= 0) {
        nextBrainBubble = 1.4 + Math.random() * 2.4;
        bubble(BX + 5 + Math.floor(Math.random() * (BW - 10)), top - 1, Math.random() < 0.3);
      }
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i];
        if (!b.sliding) {
          b.vy = Math.min(b.vy + dt * 6, 22);
          b.y -= b.vy * dt;
          if (b.y <= ceiling(b.x)) b.sliding = true;
        }
        if (b.sliding) {
          b.x += Math.sign(CX - 0.5 - b.x) * dt * 16;
          b.y = ceiling(b.x);
          if (Math.abs(b.x - (CX - 0.5)) < 1.5) { b.s.destroy(); bubbles.splice(i, 1); continue; }
        }
        at(b.s, Math.round(b.x + (b.sliding ? 0 : Math.sin(time * 3.1 + b.phase) * 0.7)), Math.round(b.y));
      }

      scope.advance(time * 11, surge);
      // Its image is only sent to the GPU while it can be seen.
      if (view.x1 > screen.x0 && view.x0 < screen.x1 && view.y1 > screen.y0 && view.y0 < screen.y1) scope.paint();
      const beat = Math.floor(time * 11) % 13 < 2;
      const want = [beat ? 1 : 0.15, Math.sin(time * 2.7) > 0.2 ? 1 : 0, hash(Math.floor(time * 2.3), 2, 431) > 0.45 ? 0.9 : 0, Math.min(1, surge * 2)];
      lamps.forEach((l, i) => { l.level += (want[i] - l.level) * Math.min(1, dt * 14); l.s.alpha = l.level; });
      pool.alpha = 0.2 + 0.05 * Math.sin(time * 1.3) + 0.03 * valueNoise(time * 2, 5, 433) + 0.25 * surge;

      // The spark gap: an arc climbs its horns and breaks at the top in sparks.
      if (ladderAt < 0 && time >= nextLadder) ladderAt = time;
      if (ladderAt >= 0) {
        const p = (time - ladderAt) / LADDER;
        if (p >= 1) {
          ladderAt = -1;
          nextLadder = time + 6 + Math.random() * 8;
          arcS.visible = false;
          const [hx, hy] = v.horns[v.horns.length - 1];
          spray(hx + 1, hy, 4, 34);
          spray(2 * CX - 2 - hx, hy, 4, 34);
          flash.alpha = 0.9;
          at(flash, CX, hy);
          surge = 1;
        } else {
          const rung = Math.min(a.arcs.length - 1, Math.floor(smooth(p) * a.arcs.length)), fl = a.arcs[rung][Math.floor(time * 24) % 3];
          arcS.visible = Math.sin(time * 61) > -0.6;
          arcS.texture = fl.t;
          at(arcS, fl.x, fl.y);
          flash.alpha = Math.max(flash.alpha, 0.35);
          at(flash, CX, fl.y + 3);
        }
      }
      flash.alpha = Math.max(0, flash.alpha - dt * 3);
      if (time >= nextSpit) {
        nextSpit = time + 10 + Math.random() * 12;
        const p = v.plugs[5];
        spray(p.x, p.y - 6, 5, 26);
        surge = Math.max(surge, 0.5);
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.age += dt;
        if (s.age >= s.life) { s.s.destroy(); sparks.splice(i, 1); continue; }
        s.vy += 120 * dt;
        s.x += s.vx * dt; s.y += s.vy * dt;
        s.s.alpha = s.age > s.life * 0.6 ? 0.5 : 1;
        at(s.s, Math.round(s.x), Math.round(s.y));
      }
    },
  };
}
