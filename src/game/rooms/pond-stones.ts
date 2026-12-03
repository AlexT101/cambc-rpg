import { despeckle } from '../pixelart';
import { mixColor, rng, valueNoise } from '../noise';

/**
 * The koi pond's stones (`pond-art.ts` lays them into its water and banks), on the ground's grid: big stones at the
 * shore with smaller ones tucked against them, lone ones and flat ones half in the water, a few showing just above
 * it further out, a few lying on the floor seen through the water, and small ones and pebbles scattered on the
 * ground back from the shore.
 *
 * Each stone is a little height field in one of four ramps (granite, slate, sandstone, mudstone): a big one a top
 * plane cut by a ring of sloping facets, so it has a chunky, irregular silhouette and flat faces rather than an
 * egg's smooth shading; a small one a dome and a flat one a slab, over outlines wandered by a few slow waves. It is
 * seen as the islands are, from the south, a pixel up the screen for each pixel of height, painted north to south so
 * the nearer rows cover the ones behind, its south rim filled in down to its foot. Each face takes a tone of its
 * stone's ramp by the islands' sun (west, south and above) and the north and east edges are outlined (a pebble's
 * shaded), so stones touching read as several.
 *
 * Above the water a stone is dry, a step darker for a band just over the waterline, and some wear moss on their
 * tops. Below it, a stone is the water's colour mixed in by how deep it lies, in fewer and closer tones, its far
 * edge shaded; the water laps pale round a stone where it breaks the surface and is shaded north-east of it. Stones on
 * land are decals, kept small (pebbles, small stones, flat ones) so the player doesn't seem to walk through them,
 * cast a short shadow north-east and sometimes bear a fleck of lichen.
 */

/** Stone ramps, lit to dark, a sixth step for a wet face in shade: warm granite, cool slate, ochre sandstone, dark mudstone. */
const RAMPS = [
  [0xc9baa0, 0xa6977b, 0x837560, 0x635747, 0x453b30, 0x2e2720],
  [0xaeada3, 0x8b8a83, 0x6b6b67, 0x4f4f4d, 0x363638, 0x242427],
  [0xcfa775, 0xab8554, 0x86663f, 0x634a2e, 0x45321f, 0x2e2015],
  [0x8f8474, 0x6f665b, 0x534c45, 0x3c3732, 0x292522, 0x1b1816],
];
/** How often each ramp is drawn. */
const RAMP_ODDS = [0.4, 0.25, 0.2, 0.15];
/** Moss, lit to dark. */
const MOSS = [0x8c9442, 0x6c7834, 0x505c27, 0x38431c];
/** Lichen's flecks: pale and rust. */
const LICHEN = [0xbdb57e, 0xb37f45];
/** The water's own blue-green, over a stone under it. */
const DEEP_TINT = 0x2c5a52;
/** The water lapping pale where a stone breaks it. */
const LAP = 0x5d8a7c;
/** The islands' ground shadows: their colour and alpha (as `GROUND_SHADOW`'s). */
export const SHADE = 0x0a0d10;
const SHADE_ALPHA = 65;
/** Set on an outline's label while painting, so despeckling knows it from a face of the same colour. */
const OUTLINE = 1 << 24;

export type Kind = 'boulder' | 'flat' | 'pebble';

export interface Stone {
  /** Its middle (ground art pixels from the footprint's corner) and its size. */
  x: number; y: number; r: number; reach: number;
  /** Its height above its foot at a point (pixels from its middle), negative outside it. */
  h: (dx: number, dy: number) => number;
  /** How far its foot lies below the level it stands in (the water's surface, or the ground). */
  sink: number;
  /** Its top's height. */
  top: number;
  ramp: number; moss: boolean; lichen: boolean; land: boolean;
}

/** What the pond's painter knows, for the stones: its grid and plan, and the parts painted so far. */
export interface StoneGround {
  GW: number; GH: number; G: number; seed: number;
  /** In the water's plan (the surface and the north bank's face). */
  F: (x: number, y: number) => boolean;
  /** The water's surface shows here, and its distance from the shore. */
  surface: Uint8Array; wd: Float32Array;
  /** The pond's water tiles, a byte a tile. */
  water: Uint8Array; tw: number;
  /** Each pixel's colour so far (-1 clear), and where it is shaded (the shader's flag). */
  colourAt: (i: number) => number;
  setColour: (i: number, c: number) => void;
  shadow: Uint8Array; mirror: Uint8Array;
  /** The water's ramp, so a shaded pixel steps two along it. */
  WATER: number[];
}

/**
 * A stone's shape, stretched along `rot` by `sx`: a big stone a top plane cut by a ring of facets; a small one a
 * dome and a flat one a slab, each over an outline wandered by a few slow waves, as too few pixels to hold facets.
 */
function shape(rand: () => number, kind: Kind, r: number) {
  const rot = rand() * Math.PI, sx = kind === 'flat' ? 1.05 + rand() * 0.3 : 1 + rand() * 0.35;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const top = kind === 'flat' ? 0.9 + rand() * 0.8 : kind === 'pebble' ? 0.8 + r * 0.4 : r * (0.45 + rand() * 0.3);
  const local = (dx: number, dy: number) => [(dx * cr + dy * sr) / sx, -dx * sr + dy * cr];
  if (kind === 'boulder' && r >= 3.2) {
    const n = 5 + Math.floor(rand() * 3), facets: [number, number, number, number][] = [];
    for (let k = 0; k < n; k++) {
      const a = ((k + (rand() - 0.5) * 0.7) / n) * Math.PI * 2;
      facets.push([Math.cos(a), Math.sin(a), r * (0.72 + rand() * 0.38), 1.3 + rand() * 1.4]);
    }
    const h = (dx: number, dy: number) => {
      const [u, v] = local(dx, dy);
      let z = Math.min(top, (r * 1.06 - Math.hypot(u, v)) * 1.4);
      for (const [fx, fy, d, s] of facets) z = Math.min(z, s * (d - (u * fx + v * fy)));
      return z;
    };
    return { h, top, reach: r * sx + 1 };
  }
  const p2 = rand() * 6.3, p3 = rand() * 6.3, a2 = 0.06 + rand() * 0.1, a3 = 0.04 + rand() * 0.07;
  const h = (dx: number, dy: number) => {
    const [u, v] = local(dx, dy), t = Math.atan2(v, u), R = r * (1 + a2 * Math.cos(2 * t + p2) + a3 * Math.cos(3 * t + p3)), q = Math.hypot(u, v) / R;
    // A slab's top is flat to near its edge; a dome's rounds over.
    if (kind === 'flat') return Math.min(top, (1 - q) * r * 1.6);
    return q >= 1 ? (1 - q) * r : top * Math.sqrt(1 - q * q);
  };
  return { h, top, reach: r * sx * 1.25 + 1 };
}

/** The islands' sun, for a stone's faces: from the west, the south and above. */
const LIGHT = (() => { const v = [-0.62, 0.5, 1], n = Math.hypot(...v); return v.map(c => c / n); })();
/** A face's tone from the light on it: 0 a highlight on slopes facing the sun, 1 tops, 2 the sides facing it, 3 and 4 away. */
const toneOf = (lam: number) => (lam > 0.86 ? 0 : lam > 0.66 ? 1 : lam > 0.36 ? 2 : lam > 0 ? 3 : 4);

/** Where a stone is drawn: each pixel's stone, tone (0 lit to 4), height above the level and how flat its face is. */
interface Plot { id: Int32Array; tone: Int8Array; elev: Float32Array; up: Float32Array; face: Uint8Array }

function plot(st: Stone, id: number, W: number, H: number, out: Plot) {
  const R = Math.ceil(st.reach) + 1;
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    const h = st.h(x, y);
    if (h <= 0) continue;
    const e = h - st.sink;
    const gx = st.h(x + 0.5, y) - st.h(x - 0.5, y), gy = st.h(x, y + 0.5) - st.h(x, y - 0.5);
    // The light on its face: tops and gentle slopes lit, the south and west sides less, the east and north dark.
    const nl = Math.hypot(gx, gy, 1), tone = toneOf((LIGHT[0] * -gx + LIGHT[1] * -gy + LIGHT[2]) / nl);
    // Below a slope too steep to show, the slope's own tone carries on down; under its south rim, down to its foot,
    // an upright face, lit as a wall turned the way it falls. Under the water only its first pixels show.
    const below = st.h(x, y + 1), rim = below <= 0;
    const g = Math.hypot(gx, gy) || 1, side = rim ? Math.max(tone, toneOf((LIGHT[0] * -gx + LIGHT[1] * -gy) / g)) : tone;
    const top = Math.round(y - e), foot = y - Math.round(rim ? Math.max(-st.sink, Math.min(e, -1.5)) : below - st.sink);
    for (let r = top; r <= Math.max(top, foot); r++) {
      const X = st.x + x, Y = st.y + r;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const i = Y * W + X;
      out.id[i] = id; out.tone[i] = r === top ? tone : side; out.elev[i] = e - (r - top);
      out.up[i] = r === top ? 1 / nl : 0; out.face[i] = r === top ? 0 : 1;
    }
  }
}

/**
 * The stones, painted into the ground's grid: the water's own pixels where a stone lies under it or the water laps
 * and shades round one (through `setColour`), and returned, the stones' pixels above the water and on land, and
 * the shadows they cast on the ground (alpha; 0 none).
 */
export function paintStones(g: StoneGround): { colour: Int32Array; cast: Uint8Array } {
  return renderStones(g, placeStones(g));
}

/** A stone at (x, y) of a kind and size, made from `rand`'s draws: its top `rise` above the water (or on land, sunk a little). */
export function makeStone(rand: () => number, x: number, y: number, kind: Kind, r: number, o: { rise?: number; land?: boolean; ramp: number; moss?: boolean; lichen?: boolean }): Stone {
  const s = shape(rand, kind, r), land = !!o.land;
  // On land, sunk so none stands more than a pixel or so proud of the ground: a stone to step over, not round.
  const sink = land ? Math.max(0.3 + rand() * 0.4, s.top - 1.4) : s.top - (o.rise ?? 1);
  return { x, y, r, h: s.h, reach: s.reach, sink, top: s.top, ramp: o.ramp, moss: !!o.moss, lichen: !!o.lichen, land };
}

/** Where the stones lie round the pond, from its seed. */
function placeStones(g: StoneGround): Stone[] {
  const { GW: W, GH: H, surface, wd, seed } = g, N = W * H;
  // How far each pixel of the ground lies from the water's plan (the footprint's edge no nearer for it).
  const landD = new Float32Array(N), R2 = Math.SQRT2;
  for (let i = 0; i < N; i++) landD[i] = g.F(i % W, (i / W) | 0) ? 0 : 1e9;
  for (let pass = 0; pass < 2; pass++) for (let n = 0; n < N; n++) {
    const i = pass ? N - 1 - n : n, x = i % W, s = pass ? -1 : 1;
    const nb = (dx: number, dy: number, d: number) => {
      const X = x + dx * s, Y = ((i / W) | 0) + dy * s;
      if (X >= 0 && Y >= 0 && X < W && Y < H) landD[i] = Math.min(landD[i], landD[Y * W + X] + d);
    };
    nb(-1, 0, 1); nb(0, -1, 1); nb(-1, -1, R2); nb(1, -1, R2);
  }
  const rand = rng(seed * 7 + 3);
  const stones: Stone[] = [];
  const ramp = (like?: number) => {
    if (like !== undefined && rand() < 0.7) return like;
    let t = rand();
    for (let k = 0; k < RAMP_ODDS.length; k++) { t -= RAMP_ODDS[k]; if (t < 0) return k; }
    return 0;
  };
  /** Pixels with the water's depth (or for land, the distance from it) in [lo, hi), every other one. */
  const band = (land: boolean, lo: number, hi: number) => {
    const out: [number, number][] = [];
    for (let Y = 12; Y < H - 12; Y += 2) for (let X = 12; X < W - 12; X += 2) {
      const i = Y * W + X, d = land ? (g.F(X, Y) ? -1 : landD[i]) : surface[i] ? wd[i] : -1;
      if (d >= lo && d < hi) out.push([X, Y]);
    }
    return out;
  };
  const shore = band(false, 1, 4.5), shallows = band(false, 5, 13), floor = band(false, 7, 24), ground = band(true, 4, 16);
  /** Clear of every stone so far by `gap` beyond both their sizes. */
  const apart = (x: number, y: number, r: number, gap: number) => stones.every(s => Math.hypot(s.x - x, s.y - y) > s.r + r + gap);
  /** A tile the player walks on: not one of the water's. */
  const walked = (X: number, Y: number) => g.water[Math.floor(Y / g.G) * g.tw + Math.floor(X / g.G)] !== 1;

  const add = (x: number, y: number, kind: Kind, r: number, o: { rise?: number; land?: boolean; ramp: number; moss?: boolean; lichen?: boolean }) => {
    // In the water, its top stands `rise` above the surface (below it if negative); on land it is sunk a little.
    const st = makeStone(rand, x, y, kind, r, o), { land, sink } = st;
    // Nothing standing out where the player walks, but low and flat: no walking through a stone.
    const R = Math.ceil(st.reach) + 1;
    let block = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= W || Y >= H) return false;
      const e = st.h(dx, dy) - sink;
      if (e > 1.6 && walked(X, Y)) block++;
      // A stone on land keeps off the water and its rim.
      if (land && st.h(dx, dy) > 0 && (g.F(X, Y) || landD[Y * W + X] < 3)) return false;
    }
    if (!land && block > 3) return false;
    stones.push(st);
    return true;
  };
  const pick = (list: [number, number][], ok: (x: number, y: number) => boolean) => {
    for (let t = 0; t < 200 && list.length; t++) {
      const [x, y] = list[Math.floor(rand() * list.length)];
      if (ok(x, y)) return [x, y] as const;
    }
    return null;
  };
  /** Smaller stones tucked against a big one, round it at random. */
  const tuck = (x: number, y: number, R: number, n: number, rp: number, o: { rise: number; land?: boolean; moss?: boolean }) => {
    const big = stones.length - 1;
    for (let k = 0, tries = 0; k < n && tries < 30; tries++) {
      const a = rand() * Math.PI * 2, r = o.land ? 2.4 + rand() * 0.8 : 2.2 + rand() * 2;
      const d = R * 0.82 + r * 0.55, cx = Math.round(x + Math.cos(a) * d), cy = Math.round(y + Math.sin(a) * d * 0.8);
      // Against the big one, overlapping its foot a little, but not the others.
      if (!stones.every((s, j) => j === big || Math.hypot(s.x - cx, s.y - cy) > s.r + r * 0.8)) continue;
      const kind: Kind = r < 2.6 ? 'pebble' : rand() < 0.3 ? 'flat' : 'boulder';
      const inWater = !o.land && surface[cy * W + cx];
      if (add(cx, cy, kind, r, { ...o, rise: inWater ? o.rise * 0.6 : 1.2, ramp: ramp(rp), moss: o.moss && rand() < 0.5 })) k++;
    }
  };

  // Big stones at the shore, each with a few smaller ones against it, unevenly apart.
  for (let n = 0, tries = 0; n < 4 && tries < 40; tries++) {
    const gap = 22 + rand() * 26, R = 5.5 + rand() * 2.8;
    const at = pick(shore, (x, y) => apart(x, y, R, gap));
    if (!at) break;
    const rp = ramp(), moss = rand() < 0.5, rise = 2 + rand() * 2;
    if (!add(at[0], at[1], 'boulder', R, { rise, ramp: rp, moss })) continue;
    tuck(at[0], at[1], R, 1 + Math.floor(rand() * 3), rp, { rise, moss });
    n++;
  }
  // Lone stones and flat ones half in the water.
  for (let n = 0, tries = 0; n < 5 && tries < 40; tries++) {
    const kind: Kind = rand() < 0.4 ? 'flat' : 'boulder', r = kind === 'flat' ? 3 + rand() * 2.2 : 2.4 + rand() * 2.2;
    const at = pick(shore, (x, y) => apart(x, y, r, 8 + rand() * 20));
    if (at && add(at[0], at[1], kind, r, { rise: kind === 'flat' ? 0.6 + rand() * 0.6 : 1 + rand() * 1.5, ramp: ramp(), moss: rand() < 0.3 })) n++;
  }
  // A few further out, just breaking the surface.
  for (let n = 0, tries = 0; n < 2 && tries < 30; tries++) {
    const kind: Kind = rand() < 0.5 ? 'flat' : 'boulder', r = 2.4 + rand() * 1.6;
    const at = pick(shallows, (x, y) => apart(x, y, r, 14));
    if (at && add(at[0], at[1], kind, r, { rise: 0.6 + rand() * 1, ramp: ramp(), moss: rand() < 0.5 })) n++;
  }
  // On the floor, under the water: some on the shelf, a bigger one or two deeper, a pair here and there.
  for (let n = 0, tries = 0; n < 6 && tries < 60; tries++) {
    const r = n < 2 ? 4.5 + rand() * 3 : 2.4 + rand() * 2.2;
    const at = pick(floor, (x, y) => apart(x, y, r, 10 + rand() * 12));
    if (!at) continue;
    const rp = ramp(), rise = -(1.2 + wd[at[1] * W + at[0]] * 0.12);
    // Worn round down there: the big ones slabs, the rest domes.
    if (!add(at[0], at[1], r >= 4 || rand() < 0.3 ? 'flat' : 'boulder', Math.min(r, n < 2 ? r : 3.9), { rise, ramp: rp })) continue;
    if (rand() < 0.35) {
      const a = rand() * Math.PI * 2, r2 = 1.6 + rand() * 1.4, d = r + r2 + 1;
      const x2 = Math.round(at[0] + Math.cos(a) * d), y2 = Math.round(at[1] + Math.sin(a) * d * 0.8);
      if (surface[y2 * W + x2] && wd[y2 * W + x2] > 4) add(x2, y2, 'boulder', r2, { rise: rise + 0.5, ramp: ramp(rp) });
    }
    n++;
  }
  // On the ground back from the shore: pebbles, small stones and flat ones, some in twos and threes.
  for (let n = 0, tries = 0; n < 11 && tries < 80; tries++) {
    const roll = rand(), kind: Kind = roll < 0.35 ? 'pebble' : roll < 0.65 ? 'flat' : 'boulder';
    const r = kind === 'pebble' ? 2.4 + rand() * 0.6 : kind === 'flat' ? 3.4 + rand() * 1.6 : 3 + rand() * 1;
    const at = pick(ground, (x, y) => apart(x, y, r, 6 + rand() * 30));
    if (!at) continue;
    const rp = ramp();
    if (!add(at[0], at[1], kind, r, { land: true, ramp: rp, lichen: kind !== 'pebble' && rand() < 0.5, moss: rand() < 0.15 })) continue;
    if (kind !== 'pebble' && rand() < 0.45) tuck(at[0], at[1], r, 1 + Math.floor(rand() * 2), rp, { rise: 0, land: true });
    n++;
  }

  return stones;
}

/** The stones painted (see `paintStones`). */
export function renderStones(g: StoneGround, stones: Stone[]): { colour: Int32Array; cast: Uint8Array } {
  const { GW: W, GH: H, surface, wd, seed } = g, N = W * H;
  const rand = rng(seed * 7 + 5);
  // Drawn north to south, so the nearer cover the further.
  const order = stones.map((_, n) => n).sort((a, b) => stones[a].y - stones[b].y || stones[a].x - stones[b].x);
  const P: Plot = { id: new Int32Array(N).fill(-1), tone: new Int8Array(N), elev: new Float32Array(N), up: new Float32Array(N), face: new Uint8Array(N) };
  for (const n of order) plot(stones[n], n, W, H, P);

  // What shows: above the level (the water's surface, or the ground), or under the water's surface.
  const dry = new Uint8Array(N), under = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const id = P.id[i];
    if (id < 0) continue;
    // A stone on land shows whole, sunk only as far as its face below it; one in the water that reaches the shore
    // rests on it there.
    if (stones[id].land || P.elev[i] >= 0 || !surface[i]) dry[i] = 1;
    else under[i] = 1;
  }
  // Where a stone meets the water, its waterline runs smooth: a lone pixel above it or under it goes with those round it.
  for (let pass = 0; pass < 2; pass++) for (let Y = 1; Y < H - 1; Y++) for (let X = 1; X < W - 1; X++) {
    const i = Y * W + X, id = P.id[i];
    if (id < 0 || stones[id].land || !surface[i] || !(dry[i] || under[i])) continue;
    let n = 0, m = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dy * W + dx;
      if ((dx || dy) && P.id[j] === id) { if (dry[j]) n++; else if (under[j]) m++; }
    }
    if (dry[i] && n <= 2 && m >= 3) { dry[i] = 0; under[i] = 1; }
    else if (under[i] && n >= 5) { under[i] = 0; dry[i] = 1; }
  }
  const own = (x: number, y: number, id: number) => x >= 0 && y >= 0 && x < W && y < H && dry[y * W + x] === 1 && P.id[y * W + x] === id;
  const labels = new Int32Array(N).fill(-1), colours: number[] = [];
  const label = (c: number) => { let k = colours.indexOf(c); if (k < 0) { k = colours.length; colours.push(c); } return k; };
  const outlines = new Set<number>();
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const i = Y * W + X;
    if (!dry[i]) continue;
    const id = P.id[i], st = stones[id], rp = RAMPS[st.ramp];
    // Just over the waterline a stone is wet: a step darker.
    const wet = !st.land && P.elev[i] < 1.5 ? 1 : 0;
    let c: number;
    // Outlined on its far side, north and east; a pebble too small for one is shaded there instead.
    if ((!own(X, Y - 1, id) || !own(X + 1, Y, id)) && (st.r >= 2.6 || !own(X - 1, Y, id))) { c = rp[st.r >= 2.6 ? 4 : 3 + wet] + OUTLINE; outlines.add(label(c)); }
    else {
      const t = P.tone[i] + wet;
      c = rp[Math.min(5, t)];
      // Moss on the tops of a damp stone, in patches.
      if (st.moss && !P.face[i] && P.up[i] > 0.6 && !wet && valueNoise(X / 3.2, Y / 3.2, seed + id * 17) + Math.max(0, Math.min(1, (st.y - Y) / st.r)) * 0.45 > 0.78) c = MOSS[Math.min(3, P.tone[i])];
    }
    labels[i] = label(c);
  }
  // A tone's lone pixels on a stone go to what surrounds them; outlines stay as drawn.
  despeckle(labels, W, H, 3, l => outlines.has(l));
  // Lichen: a fleck or two of two pixels on a land stone's lit top.
  for (let n = 0; n < stones.length; n++) {
    const st = stones[n];
    if (!st.lichen) continue;
    const spots: number[] = [];
    for (let dy = -3; dy <= 1; dy++) for (let dx = -3; dx <= 2; dx++) {
      const i = (st.y + dy) * W + st.x + dx;
      if (dry[i] && dry[i + 1] && P.id[i] === n && P.id[i + 1] === n && !P.face[i] && !P.face[i + 1] && P.tone[i] <= 1 && P.tone[i + 1] <= 1
        && !outlines.has(labels[i]) && !outlines.has(labels[i + 1])) spots.push(i);
    }
    if (!spots.length) continue;
    const i = spots[Math.floor(rand() * spots.length)], c = label(LICHEN[rand() < 0.6 ? 0 : 1]);
    labels[i] = labels[i + 1] = c;
  }

  const colour = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (labels[i] >= 0) colour[i] = colours[labels[i]] & 0xffffff;

  // Under the water: the stone's tone in the water's colour (the step its middle lies in, so the water's dither
  // doesn't speckle it), more of it the deeper the stone lies, in three tones and four steps of depth.
  const veil = stones.map(st => {
    for (let r = 0; r < 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const c = g.colourAt((st.y + dy) * W + st.x + dx);
      if (g.WATER.includes(c)) return c;
    }
    return g.WATER[3];
  });
  const sunk = new Int32Array(N).fill(-1), tints: number[] = [], edges = new Set<number>();
  const tint = (c: number) => { let k = tints.indexOf(c); if (k < 0) { k = tints.length; tints.push(c); } return k; };
  for (let i = 0; i < N; i++) {
    if (!under[i]) continue;
    // How deep it lies: its top under the surface, or for one breaking it, its flank just under.
    const id = P.id[i], st = stones[id], rp = RAMPS[st.ramp], deep = Math.max(0, st.sink - st.top) + wd[i] * 0.05;
    const Y = (i / W) | 0, X = i - Y * W, mine = (x: number, y: number) => P.id[y * W + x] === id && (under[y * W + x] || dry[y * W + x]);
    // The sun reaches it through the water: its lit side lighter than the floor round it, its shade near the floor's;
    // its far edge, north and east, in shade, so it keeps its shape.
    const edge = !mine(X, Y - 1) || !mine(X + 1, Y), t = edge ? 4 : P.tone[i] <= 1 ? 0 : P.tone[i] === 2 ? 1 : 3;
    const mix = deep < 1 ? 0.5 : deep < 2.5 ? 0.64 : deep < 4 ? 0.74 : 0.84;
    sunk[i] = tint(mixColor(mixColor(rp[t], veil[id], mix), DEEP_TINT, 0.22));
    if (edge) edges.add(sunk[i]);
  }
  despeckle(sunk, W, H, 3, l => edges.has(l));
  for (let i = 0; i < N; i++) if (sunk[i] >= 0) { g.setColour(i, tints[sunk[i]]); g.mirror[i] = 0; }
  // The water at a stone that breaks it: pale where it laps the stone's sides and foot, shaded north-east of it.
  const above = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && dry[y * W + x] === 1 && !stones[P.id[y * W + x]].land;
  const waterline = (x: number, y: number) => above(x, y) && P.elev[y * W + x] < 1.2;
  const lap = new Uint8Array(N);
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const i = Y * W + X;
    if (dry[i] || !surface[i]) continue;
    const c = g.colourAt(i);
    if (waterline(X, Y - 1) || ((waterline(X - 1, Y) || waterline(X + 1, Y)) && !above(X, Y + 1))) lap[i] = 1;
    else if (above(X - 1, Y) || above(X - 1, Y + 1) || above(X - 2, Y + 1)) {
      const k = g.WATER.indexOf(c);
      // Two steps on from the water's step here (or the nearest step to a pebbled or tinted pixel's colour).
      let n = k;
      if (n < 0) {
        let far = Infinity;
        g.WATER.forEach((w, j) => { const d = Math.abs((w >> 16) - (c >> 16)) + Math.abs(((w >> 8) & 255) - ((c >> 8) & 255)) + Math.abs((w & 255) - (c & 255)); if (d < far) { far = d; n = j; } });
      }
      g.setColour(i, g.WATER[Math.min(g.WATER.length - 1, n + 2)]);
      g.shadow[i] = 1; g.mirror[i] = 0;
    }
  }
  // The lap a line, never a lone pixel.
  for (let Y = 1; Y < H - 1; Y++) for (let X = 1; X < W - 1; X++) {
    const i = Y * W + X;
    if (!lap[i]) continue;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && lap[i + dy * W + dx]) n++;
    if (n) { g.setColour(i, LAP); g.mirror[i] = 0; }
  }
  // Land stones' shadows on the ground, north-east of them.
  const cast = new Uint8Array(N);
  const landAt = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && dry[y * W + x] === 1 && stones[P.id[y * W + x]].land;
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const i = Y * W + X;
    if (dry[i] || g.F(X, Y) || g.colourAt(i) >= 0) continue;
    if (landAt(X - 1, Y + 1) || landAt(X - 1, Y) || (landAt(X - 2, Y + 1) && P.elev[(Y + 1) * W + X - 2] > 1.2)) cast[i] = SHADE_ALPHA;
  }
  return { colour, cast };
}

