import { bayer } from '../fx/pixel';
import { fbm, hash, valueNoise } from '../noise';
import { despeckle, Raster } from '../pixelart';
import { GROUND_SHADOW } from './amphitheatre';
import { WOOD } from './chamber';
import { flameFrames } from './props';

/**
 * The fight pit's art, painted on its own grid as the other rooms are (`P` art pixels a tile): a cellar under the
 * mesa's ruined hall, its floor dug out into a sunken pit behind battered stone walls, a walkway round its rim, shallow
 * tiers for the crowd stepping up from the walkway on three sides against a bricked-up back wall, and the way down from
 * the hatch at the near wall's west end. Laid out as a heightfield and drawn as the coliseum is (`amphitheatre.ts`):
 * column by column from the front, a height of z drawn z higher on screen, so a raised surface shows its top and, where
 * it falls away to the south, a face. The side stands are cut away toward the near side, their section showing, so
 * nothing stands between the near rail and the pit. Everything is mid-toned: the room is dark, and the light map
 * (`night.ts`) takes the light down to the lamps'.
 */

export const P = 25, W = 32, H = 28, AW = W * P, AH = H * P;

/**
 * The staged set on the pit's floor, in room tiles: the extract's window, 16 by 12. Its y is off the tile grid (on a
 * whole art pixel), placed for the dirt round it to look even in the view's slant: a little more above than below.
 */
export const STAGE = { x: 8, y: 9.72, w: 16, h: 12 };
/** The pit's floor on the plan, art pixels (on the floor, plan and screen agree). */
export const PIT = { x0: 188, x1: 612, y0: 230, y1: 575 };
/**
 * Heights and depths on the plan, art pixels: the walkway's height over the pit's floor; the pit wall's batter (its
 * run as it rises: wider down the sides, where only the batter shows the drop); the walkway's depth round the rim; each tier's rise and tread, and the nosing its riser leans over.
 * The tiers rise a quarter of their tread, shallower than the coliseum's.
 */
export const DROP = 25, BATTER = 10, BATTER_X = 18, RIM = 45, RISE = 5, TREAD = 20, NOSING = 2;
/** Tiers round the sides (the back wall leaves room for three behind the north rim). */
const TIER_COUNT = 5;
/** Plan rows: the back wall's foot; where the side stands are cut off toward the near side; the near wall's top and depth. */
const BACK = 115, CUT = 480, NEAR = 650, NEAR_DEPTH = 12;
/** The room's outer walls, west and east, and the near wall's gap for the stair down to the door (screen columns). */
const SIDE = { x0: 25, x1: 775 }, GAP = { x0: 75, x1: 150 };
/**
 * Arrows cut into the near walk, art pixels: each one's tail and the row its shaft runs along, from the stair's head
 * east to the bookie, down the middle of a course of slabs, one to a slab, clear of its joints and the lamps' poles.
 * `ARROW_HEAD` is the rows each arm of its head spans.
 */
const ETCHED: [number, number][] = [128, 228, 328, 428, 528, 628].map((x, n) => [x, 612 + [0, -1, 0, 1, 0, -1][n]]), ARROW_HEAD = 5;
/** The column the rim's fence posts are counted from, every two tiles. */
const POST0 = 179;
/** Screen rows: the north rim's edge over the pit (the fence's foot), and the near rim's (the rail's); the near wall's top. */
export const FENCE_FOOT = PIT.y0 - BATTER - DROP, RAIL_FOOT = PIT.y1 + BATTER - DROP, NEAR_TOP = NEAR - DROP;

// Ramps, dark to light. Mid-toned under the dark (see above).
export const BRICK = [0x2c1b19, 0x3d2521, 0x51302a, 0x663c33, 0x7b4a3e, 0x905a4b, 0xa46c5b];
const MORTAR = [0x231d1d, 0x302827, 0x3e3533];
export const CONCRETE = [0x24242a, 0x303037, 0x3c3c43, 0x4a4a51, 0x58585f, 0x68676d, 0x79787d, 0x8b8a8e];
/** The pit's walls: rough fieldstone, browner than the concrete poured round it. */
const STONE = [0x1f1c1d, 0x2b2627, 0x383132, 0x463d3c, 0x554a47, 0x665852, 0x78695f, 0x8b7b6e];
const SAND = [0x2f261d, 0x3f3327, 0x504132, 0x62503e, 0x75604b, 0x887159, 0x9b8368];
const STAIN = [0x2e1d1a, 0x3b231f, 0x482b25];
const WATER = [0x10161d, 0x172029, 0x1f2c37, 0x2c3e4c, 0x4a6273, 0x7e9aa9];
const RUST = [0x3a2119, 0x55301f, 0x734327, 0x8f5730];
export const IRON = [0x131418, 0x1d1f24, 0x292c33, 0x373b44, 0x4b505b, 0x666c79, 0x8a909c];
/** Chalk marks scratched on the walls. */
const CHALK = [0xb9b5aa, 0xd8d4c8];

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---------------------------------------------------------------- the heightfield

/** What a plan pixel is. */
export const Band = { Void: 0, Floor: 1, Wall: 2, Walk: 3, Tier: 4, Back: 5, Near: 6 } as const;

export interface Layout {
  /** Plan rows (the plan runs past the screen's foot, under the near wall). */
  PH: number;
  /** Per plan pixel: its band, its tier (-1 off the tiers), its height (-1 for nothing), its depth into its tread. */
  band: Uint8Array;
  tier: Int8Array;
  h: Int16Array;
  tread: Uint8Array;
  /** Per screen pixel: the plan pixel it shows (-1 for none), and whether it is that pixel's top or its face below. */
  own: Int32Array;
  top: Uint8Array;
}

let laid: Layout | null = null;

/**
 * The room's heightfield and what of it each screen pixel shows. Rings round the pit are square (the plan's distance
 * from the pit is the larger of its distances across and along), so the stands meet at the corners on a mitre as
 * built stands do.
 */
export function layout(): Layout {
  if (laid) return laid;
  const PH = NEAR + NEAR_DEPTH, N = AW * PH;
  const band = new Uint8Array(N), tier = new Int8Array(N).fill(-1), h = new Int16Array(N).fill(-1), tread = new Uint8Array(N);
  for (let y = 0; y < PH; y++) for (let x = SIDE.x0; x < SIDE.x1; x++) {
    const i = y * AW + x, cx = x + 0.5, cy = y + 0.5;
    // Past the pit's sides and ends; past the batter's top.
    const dx = Math.max(PIT.x0 - cx, cx - PIT.x1), dy = Math.max(PIT.y0 - cy, cy - PIT.y1), e = Math.max(dx - BATTER_X, dy - BATTER);
    let b: number, z: number;
    if (y < BACK) { b = Band.Back; z = 400; }
    else if (y >= NEAR) { b = Band.Near; z = DROP; }
    else if (dx < 0 && dy < 0) { b = Band.Floor; z = 0; }
    // Battered: leaning back as it rises, so the faces across and along the pit both show.
    else if (e < 0) { b = Band.Wall; z = Math.round(DROP * Math.min(1, Math.max(dx / BATTER_X, dy / BATTER))); }
    // South of the cut, only the walkway: the side stands are cut away there.
    else if (e < RIM || y >= CUT) { b = Band.Walk; z = DROP; }
    else {
      const u = e - RIM, t = Math.min(TIER_COUNT - 1, Math.floor(u / TREAD)), f = u - t * TREAD;
      b = Band.Tier; tier[i] = t; tread[i] = Math.min(255, Math.floor(f));
      // The riser leans over its nosing, so it shows a sliver even across the pit's sides.
      z = DROP + RISE * t + Math.round(RISE * Math.min(1, f / NOSING));
    }
    band[i] = b; h[i] = z;
  }
  const own = new Int32Array(AW * AH).fill(-1), top = new Uint8Array(AW * AH);
  for (let x = 0; x < AW; x++) for (let gy = PH - 1; gy >= 0; gy--) {
    const i = gy * AW + x, z = h[i];
    if (z < 0) continue;
    for (let sy = Math.max(0, gy - z); sy <= Math.min(AH - 1, gy); sy++) {
      const j = sy * AW + x;
      if (own[j] >= 0) continue;
      own[j] = i;
      top[j] = sy === gy - z ? 1 : 0;
    }
  }
  return (laid = { PH, band, tier, h, tread, own, top });
}

/** Whether a screen tile is the walkway's top all over (its middle 15 by 15 pixels). */
export function walkway(tx: number, ty: number): boolean {
  const L = layout();
  for (let y = ty * P + 5; y < ty * P + 20; y += 7) for (let x = tx * P + 5; x < tx * P + 20; x += 7) {
    const i = L.own[y * AW + x];
    if (i < 0 || L.band[i] !== Band.Walk || !L.top[y * AW + x]) return false;
  }
  return true;
}

/** Where the crowd sits, screen art pixels (a foot's middle and its row): along each tread, a gap now and then. */
export function seats(rand: () => number): { x: number; foot: number }[] {
  const L = layout(), out: { x: number; foot: number }[] = [];
  const on = (x: number, y: number, t: number) => { const i = y * AW + x; return L.band[i] === Band.Tier && L.tier[i] === t; };
  const sit = (x: number, y: number) => out.push({ x, foot: y - L.h[y * AW + x] });
  // The north stand: just behind each nosing, facing the pit.
  for (let t = 0; t < 3; t++) {
    const y = PIT.y0 - BATTER - RIM - t * TREAD - NOSING - 2;
    for (let x = 40 + t * 6; x < AW - 40; x += 15 + rand() * 6) {
      const ix = Math.round(x);
      if (on(ix, y, t) && on(ix - 5, y, t) && on(ix + 5, y, t) && rand() > 0.16) sit(ix, y);
    }
  }
  // The side stands: down each tread's middle, a little looser.
  for (let t = 0; t < TIER_COUNT; t++) for (const x of [PIT.x0 - BATTER_X - RIM - t * TREAD - TREAD / 2, PIT.x1 + BATTER_X + RIM + t * TREAD + TREAD / 2]) {
    for (let y = BACK + 30 + t * 5; y < CUT - 6; y += 20 + rand() * 12) {
      const iy = Math.round(y), ix = Math.round(x + (rand() - 0.5) * 4);
      if (on(ix, iy, t) && on(ix, iy - 4, t) && rand() > 0.4) sit(ix, iy);
    }
  }
  return out;
}

export interface PitArt {
  /** The room as the floor and walls are painted, under everything that stands. */
  base: HTMLCanvasElement;
  /** The light map's ambient share: grey, opaque everywhere, darker up the back wall into the ceiling's dark. */
  ambient: HTMLCanvasElement;
  /** What faces where, for baking the lamps' light: 0 a top, 1 a face, 2 a face high up the back wall. */
  facing: Uint8Array;
  /** Things standing up that sort with the bodies: the fences and the near barrier, each with the row it stands on. */
  uprights: { raster: Raster; x: number; y: number; foot: number }[];
}

/** Surfaces, for what the light does with them. */
const FACE = 1, HIGH = 2;

export function paintPit(): PitArt {
  const L = layout();
  const c = document.createElement('canvas');
  c.width = AW; c.height = AH;
  const g = c.getContext('2d')!, img = g.createImageData(AW, AH), d = img.data;
  const facing = new Uint8Array(AW * AH);
  const set = (x: number, y: number, col: number) => {
    if (x < 0 || y < 0 || x >= AW || y >= AH) return;
    const j = (y * AW + x) * 4;
    d[j] = (col >> 16) & 255; d[j + 1] = (col >> 8) & 255; d[j + 2] = col & 255; d[j + 3] = 255;
  };
  const get = (x: number, y: number) => { const j = (y * AW + x) * 4; return (d[j] << 16) | (d[j + 1] << 8) | d[j + 2]; };
  /** A ramp's step, from a 0..1 tone, dithered across a seam only where `dither`. */
  const pick = (ramp: number[], v: number, x: number, y: number, dither = 0.5) =>
    ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(v * ramp.length + (bayer(x, y) - 0.5) * dither)))];
  const stage = { x0: Math.round(STAGE.x * P), y0: Math.round(STAGE.y * P), x1: Math.round((STAGE.x + STAGE.w) * P), y1: Math.round((STAGE.y + STAGE.h) * P) };   // STAGE.y is off the grid
  const inStage = (x: number, y: number) => x >= stage.x0 && x < stage.x1 && y >= stage.y0 && y < stage.y1;
  /** The band a screen pixel shows, and whether it shows its top. */
  const bandAt = (x: number, y: number) => { const i = L.own[y * AW + x]; return i < 0 ? Band.Void : L.band[i]; };
  const flatAt = (x: number, y: number, b: number) => bandAt(x, y) === b && L.top[y * AW + x] === 1;

  // ------------------------------------------------ what is where
  for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
    const j = y * AW + x;
    // The room's side walls: rough masonry tops, dark.
    if (x < SIDE.x0 || x >= SIDE.x1) {
      const edge = x === SIDE.x0 - 1 || x === SIDE.x1;
      set(x, y, edge ? CONCRETE[0] : pick(CONCRETE, 0.08 + fbm(x / 7, y / 7, 11, 3) * 0.3, x, y));
      continue;
    }
    // The stair down to the door, through the near wall's gap: steps down to the south, each deeper and darker.
    if (y >= NEAR_TOP && x >= GAP.x0 && x < GAP.x1) {
      const s = Math.floor((y - NEAR_TOP) / 8), r = (y - NEAR_TOP) % 8, n = fbm(x / 5, y / 5, 31, 2), t = 0.55 - s * 0.06 + n * 0.15;
      set(x, y, x === GAP.x0 || x === GAP.x1 - 1 ? CONCRETE[0] : r === 0 ? CONCRETE[Math.max(1, 6 - s)] : r < 5 ? pick(CONCRETE, t, x, y) : pick(CONCRETE, t - 0.25, x, y));
      continue;
    }
    const i = L.own[j];
    // Past the near wall, nothing the light reaches.
    if (i < 0) { set(x, y, 0x0b0b0e); continue; }
    const px = i % AW, py = (i / AW) | 0, top = L.top[j] === 1, b = L.band[i];
    if (b === Band.Back) {
      facing[j] = y < 40 ? HIGH : FACE;
      set(x, y, brick(x, y));
    } else if (b === Band.Floor) {
      // The pit's floor; inside the frame, the dark the set stands over.
      if (inStage(x, y)) set(x, y, 0.5 + 0.5 * fbm(x / 30, y / 30, 51, 2) > 0.62 ? 0x0e0e12 : 0x0b0b0e);
      else set(x, y, sand(x, y));
    } else if (b === Band.Wall) {
      facing[j] = FACE;
      set(x, y, wall(x, y, px, py));
    } else if (b === Band.Walk) {
      if (!top) { facing[j] = FACE; set(x, y, riser(x, y, 0)); }
      else set(x, y, walk(px, py, x, y));
    } else if (b === Band.Tier) {
      const t = L.tier[i], f = L.tread[i];
      if (!top || f < NOSING) {
        facing[j] = FACE;
        // Where the stands are cut off, their section: the rubble fill behind the risers, a step darker.
        set(x, y, py === CUT - 1 && !top ? section(x, y, L.top[j - AW] === 1) : riser(x, y, t));
      } else set(x, y, treadAt(px, py, t, f, x, y));
    } else if (b === Band.Near) {
      // The near wall, cut low: its coping, then its dark section down to the void.
      if (top) set(x, y, py === NEAR ? CONCRETE[6] : py === NEAR + NEAR_DEPTH - 1 ? CONCRETE[0] : pick(CONCRETE, 0.3 + fbm(x / 6, y / 4, 41, 3) * 0.3, x, y));
      else { facing[j] = FACE; set(x, y, pick(CONCRETE, 0.05 + 0.1 * fbm(x / 6, y / 5, 43, 2), x, y)); }
    }
  }

  // ------------------------------------------------ the frame round the set
  // A hard iron border: a lit top edge, a dark outer line, rivets every tile.
  for (let k = 0; k < 4; k++) {
    const x0 = stage.x0 - 1 - k, x1 = stage.x1 + k, y0 = stage.y0 - 1 - k, y1 = stage.y1 + k;
    const tone = k === 3 ? IRON[0] : k === 2 ? IRON[3] : k === 1 ? IRON[4] : IRON[2];
    for (let x = x0; x <= x1; x++) { set(x, y0, k === 1 ? IRON[5] : tone); set(x, y1, k === 3 ? IRON[0] : IRON[k === 1 ? 3 : 2]); }
    for (let y = y0; y <= y1; y++) { set(x0, y, tone); set(x1, y, k === 1 ? IRON[3] : tone); }
  }
  for (let t = 0; t <= STAGE.w; t++) for (const y of [stage.y0 - 3, stage.y1 + 2]) set(stage.x0 + t * P - (t === STAGE.w ? 1 : 0), y, IRON[6]);
  for (let t = 0; t <= STAGE.h; t++) for (const x of [stage.x0 - 3, stage.x1 + 2]) set(x, stage.y0 + t * P - (t === STAGE.h ? 1 : 0), IRON[6]);

  // ------------------------------------------------ puddles
  // Flat dark water in the floor's low spots, a lit rim along their far edge; only on the pit's floor and the walkway.
  const puddle = (cx: number, cy: number, rx: number, ry: number, seed: number) => {
    const b = bandAt(cx, cy);
    for (let y = cy - ry - 2; y <= cy + ry + 2; y++) for (let x = cx - rx - 3; x <= cx + rx + 3; x++) {
      const w = (x: number, y: number) => Math.hypot((x - cx) / rx, (y - cy) / ry) + (valueNoise(x / 4, y / 4, seed) - 0.5) * 0.5 < 1;
      if (!w(x, y) || inStage(x, y) || !flatAt(x, y, b)) continue;
      const far = !w(x, y - 1), near = !w(x, y + 1);
      set(x, y, far ? WATER[5] : near ? WATER[1] : (x + y * 3) % 17 === 0 ? WATER[4] : WATER[2 + (hash(x >> 2, y, seed) < 0.3 ? 1 : 0)]);
    }
  };
  puddle(60, 520, 14, 5, 3); puddle(720, 590, 11, 4, 5); puddle(250, 590, 16, 5, 7); puddle(568, 591, 10, 4, 9);
  puddle(194, 536, 7, 3, 11); puddle(606, 240, 6, 2, 13); puddle(440, 168, 9, 3, 15);

  // ------------------------------------------------ stains, grime and marks
  // Old blood and oil dried into the sand round the set, darker where the fighting has been.
  for (let y = PIT.y0; y < PIT.y1; y++) for (let x = PIT.x0; x < PIT.x1; x++) {
    if (x >= stage.x0 - 4 && x < stage.x1 + 4 && y >= stage.y0 - 4 && y < stage.y1 + 4) continue;
    if (!flatAt(x, y, Band.Floor)) continue;
    const s = fbm(x / 9, y / 7, 61, 3);
    if (s > 0.66) set(x, y, STAIN[s > 0.72 ? 0 : 1]);
  }
  // Chalk tallies scratched on the pit's north wall and the back wall: bouts counted by the crowd, fives struck through.
  const tally = (x0: number, y0: number, n: number, tall: number, col: number) => {
    for (let k = 0; k < n; k++) {
      const group = Math.floor(k / 5), m = k % 5, x = x0 + group * 9 + m * 2;
      if (m < 4) for (let y = 0; y < tall; y++) set(x, y0 + y, col);
      else for (let s = 0; s < 8; s++) set(x0 + group * 9 - 1 + s, y0 + tall - 1 - Math.round((s * (tall - 1)) / 7), col);
    }
  };
  tally(196, 206, 13, 6, CHALK[0]); tally(470, 205, 8, 7, CHALK[0]); tally(318, 209, 4, 5, CHALK[0]);
  tally(52, 36, 17, 8, BRICK[6]); tally(706, 44, 9, 8, BRICK[6]);
  // Scratches: an X, an arrow at the pit, a crown, scored into the brick; a chalk arrow on the walkway.
  const line = (x0: number, y0: number, x1: number, y1: number, col: number) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let s = 0; s <= n; s++) set(Math.round(x0 + ((x1 - x0) * s) / n), Math.round(y0 + ((y1 - y0) * s) / n), col);
  };
  line(250, 38, 258, 46, BRICK[6]); line(258, 38, 250, 46, BRICK[6]);
  line(530, 50, 548, 50, BRICK[6]); line(548, 50, 543, 45, BRICK[6]); line(548, 50, 543, 55, BRICK[6]);
  line(120, 50, 120, 44, BRICK[6]); line(120, 44, 124, 48, BRICK[6]); line(124, 48, 128, 43, BRICK[6]); line(128, 43, 132, 48, BRICK[6]);
  line(132, 48, 136, 44, BRICK[6]); line(136, 44, 136, 50, BRICK[6]); line(120, 50, 136, 50, BRICK[6]);
  line(652, 300, 664, 300, CHALK[0]); line(652, 300, 656, 296, CHALK[0]); line(652, 300, 656, 304, CHALK[0]);

  // Arrows cut into the near walk's paving, from the stair's head east toward the bookie: grooves two pixels wide, two
  // steps under the stone, their north edge (the side wall facing the lamps and the eye) a lit lip. Worn: the lip and
  // the groove's depth rubbed away in patches, a tail scuffed short, an arm a pixel short, a shaft that jogs a row
  // where it was cut unevenly.
  {
    const at = (x: number, y: number) => CONCRETE.indexOf(get(x, y));
    ETCHED.forEach(([x0, y0], n) => {
      const h = (k: number) => hash(n, k, 221);
      const len = 18 + Math.floor(h(1) * 3), jog = h(2) < 0.5 ? (h(3) < 0.5 ? -1 : 1) : 0;
      const cut = arrowGroove(len, ARROW_HEAD, ARROW_HEAD - (h(4) < 0.4 ? 1 : 0), jog, 5 + Math.floor(h(5) * 4))
        .filter(([x]) => x >= Math.floor(h(6) * 2.6))
        .map(([x, y]) => [x0 + x, y0 + y]);
      if (!cut.every(([x, y]) => flatAt(x, y, Band.Walk) && flatAt(x, y - 1, Band.Walk))) return;
      // Its tones from the paving it is cut in, so it keeps one depth all along rather than dithering with the stone:
      // the groove two steps under the stone's darker tone (one where worn), the lip two over its paler one, catching the light.
      let sum = 0, count = 0;
      for (let y = y0 - ARROW_HEAD - 3; y <= y0 + ARROW_HEAD + 2; y++) for (let x = x0 - 2; x <= x0 + len + 2; x++) {
        const k = at(x, y);
        if (k >= 2) { sum += k; count++; }
      }
      const mean = sum / Math.max(1, count), groove = new Set(cut.map(([x, y]) => y * AW + x));
      const deep = Math.max(0, Math.floor(mean + 0.2) - 2), lip = Math.min(CONCRETE.length - 1, Math.ceil(mean) + 2);
      for (const [x, y] of cut) set(x, y, CONCRETE[deep + (valueNoise(x / 3, y / 2, 227 + n) > 0.74 ? 1 : 0)]);
      for (const [x, y] of cut) {
        if (groove.has((y - 1) * AW + x) || valueNoise(x / 3, n * 5.3, 223) > 0.7) continue;
        set(x, y - 1, CONCRETE[lip]);
      }
    });
  }

  // ------------------------------------------------ the pipe along the back wall
  // A run of iron pipe on brackets, rusting, with a drop pipe at its east end that has wept down the wall.
  const onBack = (x: number, y: number) => bandAt(x, y) === Band.Back;
  for (let x = SIDE.x0; x < SIDE.x1; x++) {
    for (let r = 0; r < 4; r++) set(x, 16 + r, [IRON[5], IRON[4], IRON[2], IRON[1]][r]);
    if (x % 60 === 30) for (let r = -1; r < 6; r++) set(x, 16 + r, r < 0 || r > 3 ? IRON[1] : IRON[3]);
    if (hash(x >> 3, 0, 71) < 0.3) set(x, 18, RUST[2]);
  }
  for (let y = 20; onBack(558, y); y++) for (let r = 0; r < 3; r++) set(558 + r, y, [IRON[4], IRON[3], IRON[1]][r]);
  for (let y = 20; y < 80; y++) for (let x = 552; x < 568; x++) {
    if ((x >= 558 && x < 561) || !onBack(x, y)) continue;
    const k = Math.abs(x - 559.5) / 8 + (y - 20) / 160 + (valueNoise(x / 2, y / 9, 73) - 0.5) * 0.5;
    if (k < 0.45) set(x, y, darker(get(x, y)));
  }
  // Damp: dark tongues down the back wall, thickest under the pipe's joints.
  for (let x = SIDE.x0; x < SIDE.x1; x++) {
    const reach = 20 + Math.max(0, valueNoise(x / 11, 0, 75) - 0.45) * 160;
    for (let y = 21; y < reach && onBack(x, y); y++) if (valueNoise(x / 3, y / 14, 77) > 0.45) set(x, y, darker(get(x, y)));
  }

  // Specks of noise merged into what surrounds them (twice, as a merged speck can strand its neighbour); the marks
  // made on purpose (rivets, chalk, the water's glints) kept.
  {
    const labels = new Int32Array(AW * AH), keep = new Set([IRON[6], CHALK[0], CHALK[1], WATER[4], WATER[5], BRICK[6]]);
    for (let i = 0; i < AW * AH; i++) labels[i] = (d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2];
    despeckle(labels, AW, AH, 2, c => keep.has(c));
    despeckle(labels, AW, AH, 2, c => keep.has(c));
    for (let i = 0; i < AW * AH; i++) set(i % AW, (i / AW) | 0, labels[i]);
  }
  g.putImageData(img, 0, 0);

  // ------------------------------------------------ the light's ambient share
  const a = document.createElement('canvas');
  a.width = AW; a.height = AH;
  const ag = a.getContext('2d')!, amb = ag.createImageData(AW, AH);
  for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
    const j = (y * AW + x) * 4, b = bandAt(x, y);
    // Up the back wall the dark closes in, in dithered steps, to nothing at the ceiling; the near wall's section and
    // the dark past it get little.
    let s = b === Band.Back ? 0.25 + 0.75 * smooth(y / 75) : (b === Band.Near && !L.top[y * AW + x]) || b === Band.Void ? 0.3 : 1;
    if (x >= SIDE.x0 && x < SIDE.x1 && y >= NEAR_TOP && x >= GAP.x0 && x < GAP.x1) s = 1;
    if (inStage(x, y)) s = 0.5;
    s = Math.floor(s * 6 + bayer(x, y) - 0.5) / 6;
    amb.data[j] = amb.data[j + 1] = amb.data[j + 2] = Math.round(255 * Math.max(0, s));
    amb.data[j + 3] = 255;
  }
  ag.putImageData(amb, 0, 0);

  return { base: c, ambient: a, facing, uprights: fences() };

  // ------------------------------------------------ materials

  function brick(x: number, y: number): number {
    // Courses 6 rows (5 of brick, 1 of mortar), bricks 12 long, every other course offset by half.
    const course = Math.floor(y / 6), r = y % 6, bx = (x + (course % 2) * 6) % 12, id = Math.floor((x + (course % 2) * 6) / 12);
    // Three bricked-up arches, their infill in a darker brick laid in narrower courses, a ring of headers round them.
    for (const ax of [215, 400, 585]) {
      const dx = x + 0.5 - ax, half = 34, spring = 44, ry = 26;
      const inside = Math.abs(dx) < half && (y >= spring || Math.hypot(dx / half, (y - spring) / ry) < 1);
      const ring = Math.abs(dx) < half + 4 && (y >= spring ? Math.abs(dx) >= half : Math.hypot(dx / (half + 4), (y - spring) / (ry + 4)) < 1) && !inside;
      if (ring && y >= 14) {
        const seg = y >= spring ? Math.floor(y / 4) : Math.floor(Math.atan2(y - spring, dx) * 9);
        return (y >= spring ? y % 4 === 3 : seg % 2 === 0 && Math.abs(Math.atan2(y - spring, dx) * 9 - seg) < 0.2) ? MORTAR[1] : BRICK[4 + (seg & 1)];
      }
      if (inside) {
        const c2 = Math.floor(y / 4), r2 = y % 4, b2 = (x + (c2 % 2) * 4) % 8;
        if (r2 === 3 || b2 === 0) return MORTAR[0];
        return BRICK[1 + (hash(Math.floor((x + (c2 % 2) * 4) / 8), c2, 83) < 0.4 ? 1 : 0)];
      }
    }
    if (r === 5 || bx === 0) return MORTAR[hash(id, course, 85) < 0.3 ? 2 : 1];
    // Each brick its own tone; its top row lit, its bottom row shaded; some spalled away to the mortar behind.
    const tone = 2 + Math.floor(hash(id, course, 87) * 3);
    if (hash(id, course, 89) < 0.05 && r > 0 && r < 4 && bx > 2 && bx < 10) return MORTAR[0];
    return BRICK[r === 0 ? tone + 1 : r === 4 ? tone - 1 : tone];
  }

  /**
   * The pit's wall: fieldstone laid rough, each stone its own tone, lit along its top and shaded under; brighter up
   * toward the rim where the spots reach it over the lip, darker and damp at its foot. Stones on screen (the nearest of
   * jittered points, squashed into courses), so they keep their shape on the leaning faces either side.
   */
  function wall(x: number, y: number, px: number, py: number): number {
    const stone = (x: number, y: number) => {
      let best = 1e9, next = 1e9, id = 0;
      const gx = Math.floor(x / 11), gy = Math.floor(y / 6);
      for (let j = gy - 1; j <= gy + 1; j++) for (let k = gx - 1; k <= gx + 1; k++) {
        const sx = (k + 0.2 + hash(k, j, 201) * 0.6) * 11, sy = (j + 0.25 + hash(k, j, 203) * 0.5) * 6;
        const dd = Math.hypot(x - sx, (y - sy) * 1.7);
        if (dd < best) { next = best; best = dd; id = k * 7919 + j; } else if (dd < next) next = dd;
      }
      return { id, joint: next - best < 1.3 };
    };
    const s = stone(x + 0.5, y + 0.5);
    if (s.joint) return STONE[0];
    // How far up the wall: 1 at the rim, 0 at the floor.
    const up = (L.h[py * AW + px] ?? 0) / DROP;
    const lit = stone(x + 0.5, y - 0.5).id !== s.id, under = stone(x + 0.5, y + 1.5).id !== s.id;
    let v = 2 + Math.floor(hash(s.id, 0, 205) * 3) + (up > 0.75 ? 1 : 0) - (up < 0.2 ? 1 : 0) + (lit ? 1 : 0) - (under ? 1 : 0);
    // A drain grate at the foot of the north wall, west of the middle.
    if (x >= 280 && x < 296 && y >= 219 && y < 227) return y === 219 || x === 280 || x === 295 ? IRON[3] : x % 3 === 0 ? IRON[2] : 0x08080a;
    // Rust weeping from the fence posts on the rim.
    if (py < PIT.y0 && (x - POST0) % 50 < 2 && valueNoise(x, y / 6, 95) > 0.4) return RUST[1 + ((x - POST0) % 50 === 1 ? 1 : 0)];
    if (up < 0.35 && valueNoise(x / 5, y / 3, 207) > 0.55) v -= 1;
    return STONE[Math.max(1, Math.min(STONE.length - 1, v))];
  }

  /** A riser's face, or the walkway's where it drops: blocks in courses of 3 rows, their joints offset course to course. */
  function riser(x: number, y: number, t: number): number {
    const course = Math.floor(y / 3), bx = (x + course * 11) % 22, n = fbm(x / 6, y / 4, 21 + t, 3);
    let col = pick(CONCRETE, 0.16 + n * 0.22, x, y);
    if (bx === 0) col = CONCRETE[0];
    return col;
  }

  /** The stands' section where they are cut off: its cut edge lit under each tread, then rubble fill, darker. */
  function section(x: number, y: number, arris: boolean): number {
    if (arris) return CONCRETE[5];
    const n = valueNoise(x / 3, y / 2, 211), m = hash(x >> 2, y >> 1, 213);
    return n > 0.62 ? CONCRETE[1] : CONCRETE[m < 0.5 ? 2 : 3];
  }

  /** A tier's tread: worn slabs, a joint every seat's width, its lip lit, the riser behind shading its back. */
  function treadAt(px: number, py: number, t: number, f: number, x: number, y: number): number {
    // Across the north stand the joints run north to south; down the sides, east to west.
    const north = PIT.y0 - py > Math.max(PIT.x0 - px, px - PIT.x1);
    const along = north ? px : py, joint = (along + t * 9) % 25 === 0;
    const n = fbm(px / 6, py / 4, 21 + t, 3);
    if (f === NOSING) return valueNoise(along / 9, t * 7.3, 301 + t) > 0.74 ? CONCRETE[2] : CONCRETE[6];
    if (joint) return CONCRETE[1];
    // Under the riser behind: its shadow.
    const back = f >= TREAD - 3 && t < TIER_COUNT - 1;
    return pick(CONCRETE, 0.35 + n * 0.35 - t * 0.03 - (back ? 0.14 : 0), x, y);
  }

  /** The walkway: its coping round the pit's rim, then slabs. */
  function walk(px: number, py: number, x: number, y: number): number {
    const cx = px + 0.5, cy = py + 0.5, d = Math.max(Math.max(PIT.x0 - cx, cx - PIT.x1) - BATTER_X, Math.max(PIT.y0 - cy, cy - PIT.y1) - BATTER);
    // The coping: a kerb of dressed stone along the lip, lit on its edge, a dark joint behind it.
    if (d < 5) return d < 1 ? CONCRETE[7] : d < 2 ? CONCRETE[5] : d < 4 ? pick(CONCRETE, 0.5 + fbm(x / 5, y / 3, 141, 2) * 0.2, x, y) : CONCRETE[1];
    return slab(px, py);
  }

  function sand(x: number, y: number): number {
    // Packed dirt, raked by feet: noise in two scales, and grit.
    const n = fbm(x / 10, y / 7, 101, 3), m = valueNoise(x / 2.5, y / 2, 103);
    let v = 0.25 + n * 0.45 + (m - 0.5) * 0.18;
    // Darker against the walls, where the light never reaches and the damp gathers.
    v -= Math.max(0, 1 - (y - PIT.y0) / 12) * 0.3 + Math.max(0, 1 - Math.min(x - PIT.x0, PIT.x1 - 1 - x) / 10) * 0.25;
    if (hash(x, y, 105) < 0.012) return SAND[5];
    return pick(SAND, v, x, y, 0.8);
  }

  function slab(x: number, y: number): number {
    // Slabs two tiles by one, laid in courses offset by a tile; each a slightly different pour, its joints filled with
    // grime in places and worn away in others, cracked here and there.
    const sy = Math.floor(y / P), ox = x + (sy % 2) * P, sx = Math.floor(ox / (2 * P)), lx = ox % (2 * P), ly = y % P;
    if ((lx === 0 || ly === 0) && valueNoise(x / 6, y / 6, 123) > 0.3) return CONCRETE[ly === 0 && lx !== 0 ? 1 : 2];
    const pour = hash(sx, sy, 111), n = fbm(x / 7, y / 6, 113, 3);
    let v = 0.3 + pour * 0.15 + n * 0.3;
    // A crack: a line wandering across the slab, where its hash says.
    if (hash(sx, sy, 115) < 0.14) {
      // Across the slab's short way, wandering, from one edge to the other.
      const at = 12 + Math.round((hash(sx, sy, 117) - 0.5) * 20) + Math.round((valueNoise(ly / 4, sy * 7 + sx, 119) - 0.5) * 8);
      if (lx === at && ly > 0) return CONCRETE[0];
    }
    // Grime: the walkway's middle trodden darker.
    v -= 0.12 * smooth(valueNoise(x / 20, y / 20, 121));
    return pick(CONCRETE, v, x, y, 0.6);
  }
}

/**
 * An arrow pointing east as a groove two pixels wide, symmetric about the edge between rows -1 and 0, its tail at x 0:
 * a shaft on those two rows (its first `jogAt` pixels a row off by `jog`, where the cut wandered) running to the tip at
 * `len`, and a head whose arms run back `up` and `down` rows at 45 degrees, two pixels to a row.
 */
export function arrowGroove(len: number, up: number, down: number, jog = 0, jogAt = 0): [number, number][] {
  const out: [number, number][] = [];
  for (let x = 0; x <= len; x++) for (const y of [-1, 0]) out.push([x, x < jogAt ? y + jog : y]);
  for (let a = 1; a <= up; a++) out.push([len - a - 1, -1 - a], [len - a, -1 - a]);
  for (let a = 1; a <= down; a++) out.push([len - a - 1, a], [len - a, a]);
  return out;
}

/** A clean arrow as `paintPit` cuts it before wear, for the art audit: its groove `CONCRETE[1]`, its lit lip `CONCRETE[5]`. */
export function etchedArrow(len = 19): Raster {
  const r = new Raster(len + 1, 2 * ARROW_HEAD + 4), cut = arrowGroove(len, ARROW_HEAD, ARROW_HEAD), dy = ARROW_HEAD + 2;
  const inCut = new Set(cut.map(([x, y]) => `${x},${y}`));
  for (const [x, y] of cut) {
    r.set(x, y + dy, CONCRETE[1]);
    if (!inCut.has(`${x},${y - 1}`)) r.set(x, y - 1 + dy, CONCRETE[5]);
  }
  return r;
}

/** A colour a step darker: two thirds of each channel. */
function darker(c: number): number {
  return (Math.round(((c >> 16) & 255) * 0.68) << 16) | (Math.round(((c >> 8) & 255) * 0.68) << 8) | Math.round((c & 255) * 0.7);
}

// ---------------------------------------------------------------- fences

/** The chain-link fence round the pit's rim on three sides and the rail along its near side, each a piece that sorts on its own foot. */
function fences(): PitArt['uprights'] {
  const out: PitArt['uprights'] = [];
  const TALL = 26, GAPS = 50, x0 = PIT.x0 - BATTER_X - 1, x1 = PIT.x1 + BATTER_X;
  // The north fence on the rim's lip: posts every two tiles, a top rail, chain link between in a diamond mesh, torn in places.
  {
    const w = x1 - x0 + 1, r = new Raster(w, TALL + 1);
    for (let y = 0; y <= TALL; y++) for (let x = 0; x < w; x++) {
      const wx = x + x0, post = (wx - POST0) % GAPS;
      if (post < 2 || x < 2 || x >= w - 2) { r.set(x, y, post === 0 || x === 0 || x === w - 2 ? IRON[4] : IRON[2]); continue; }
      if (y === 0) { r.set(x, y, IRON[5]); continue; }
      if (y === 1) { r.set(x, y, IRON[2]); continue; }
      if (y === TALL) continue;
      // The mesh: wires on both diagonals four pixels apart, torn open here and there low down.
      const torn = valueNoise(wx / 7, y / 5, 131) > 0.7 && y > 8;
      if (torn) continue;
      if ((wx + y) % 4 === 0 || (wx - y + 400) % 4 === 0) r.set(x, y, IRON[3], 210);
    }
    out.push({ raster: r, x: x0, y: FENCE_FOOT - TALL, foot: FENCE_FOOT });
  }
  // The side fences on the rim's lip, seen end on: a post and its rail at each post, a piece each so it sorts with what passes it.
  for (const x of [x0, x1 - 1]) {
    for (let py = PIT.y0 + GAPS; py <= PIT.y1; py += GAPS) {
      const r = new Raster(2, GAPS + TALL), foot = py - DROP;
      for (let y = 0; y < r.h; y++) {
        const atPost = y >= GAPS - 1;
        r.set(0, y, atPost ? IRON[4] : IRON[3]);
        r.set(1, y, atPost ? IRON[2] : IRON[1], atPost ? 255 : 200);
      }
      out.push({ raster: r, x, y: foot - GAPS - TALL + 1, foot });
    }
  }
  // The near side: a low concrete barrier, a pipe rail on posts over it, so the crowd here sees over it into the pit.
  {
    const w = x1 - x0 + 1, low = 8, rail = 16, r = new Raster(w, rail + 1);
    for (let x = 0; x < w; x++) {
      const wx = x + x0, n = valueNoise(wx / 5, 0, 141), at = (wx - POST0) % GAPS;
      for (let y = rail - low; y <= rail; y++) {
        const k = y - (rail - low);
        r.set(x, y, k === 0 ? CONCRETE[7] : k === 1 ? CONCRETE[6] : k === low ? CONCRETE[0] : CONCRETE[Math.round(3 + n * 2) - (k > 5 ? 1 : 0)]);
      }
      // Broken out of its top here and there.
      if (n > 0.8) { r.set(x, rail - low, CONCRETE[3]); r.set(x, rail - low + 1, CONCRETE[2]); }
      r.set(x, 0, IRON[5]); r.set(x, 1, IRON[2]);
      if (at < 2 || x < 2 || x >= w - 2) for (let y = 2; y < rail - low; y++) r.set(x, y, at === 0 || x === 0 || x === w - 2 ? IRON[4] : IRON[2]);
    }
    out.push({ raster: r, x: x0, y: RAIL_FOOT - rail, foot: RAIL_FOOT });
  }
  return out;
}

// ---------------------------------------------------------------- props

/** A wooden crate `w` wide, its top `d` deep and front `h` tall: planks, a lit top edge, a dark outline, a stencil cross. */
export function crate(w: number, d: number, h: number, seed: number): Raster {
  const r = new Raster(w, d + h);
  for (let y = 0; y < d + h; y++) for (let x = 0; x < w; x++) {
    const top = y < d, edge = x === 0 || x === w - 1 || y === 0 || y === d + h - 1;
    let c: number;
    if (edge) c = WOOD[6];
    else if (top) c = (y - 1) % 4 === 3 ? WOOD[4] : WOOD[hash(Math.floor((y - 1) / 4), seed, 151) < 0.5 ? 1 : 2];
    else if (y === d) c = WOOD[1];
    else {
      const k = y - d;
      // The front: an outer frame, planks inside, and a brace corner to corner.
      const frame = x <= 2 || x >= w - 3 || k <= 2 || k >= h - 3;
      const brace = Math.abs(((x - 2) / (w - 5)) * (h - 5) - (k - 2)) < 0.8;
      c = frame ? WOOD[3] : brace ? WOOD[3] : WOOD[(x - 3) % 5 === 4 ? 5 : 4];
    }
    r.set(x, y, c);
  }
  return r;
}

/** A barrel `w` wide: staves lit on the west, iron hoops, its lid an ellipse. */
export function barrel(w: number, h: number): Raster {
  const r = new Raster(w, h), lid = Math.max(3, Math.round(w / 3)) | 1, mid = (w - 1) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x - mid) / (w / 2);
    if (y < lid) {
      const v = (y - (lid - 1) / 2) / (lid / 2);
      if (u * u + v * v > 1.05) continue;
      r.set(x, y, u * u + v * v > 0.55 ? WOOD[5] : WOOD[2]);
      continue;
    }
    // Bulging a pixel at the middle.
    const bulge = Math.round(Math.sin((Math.PI * (y - lid)) / (h - lid)));
    if (Math.abs(x - mid) > w / 2 - 1 + bulge - 1 + 0.5) continue;
    const hoop = y === lid + 2 || y === h - 3;
    const lit = u < -0.4 ? 1 : u < 0.2 ? 2 : u < 0.6 ? 3 : 4;
    r.set(x, y, hoop ? IRON[lit < 3 ? 4 : 2] : y === h - 1 ? WOOD[6] : WOOD[lit + ((x + 1) % 3 === 0 ? 1 : 0)]);
  }
  return r;
}

/** A lantern hung on a chain: an iron cage round a glass with its flame drawn in separately (`lanternFlames`). */
export function lantern(chain: number): Raster {
  const r = new Raster(7, chain + 11);
  for (let y = 0; y < chain; y++) r.set(3, y, y % 2 ? IRON[2] : IRON[4]);
  const top = chain;
  for (let x = 1; x < 6; x++) r.set(x, top, IRON[4]);
  for (let x = 0; x < 7; x++) r.set(x, top + 1, x === 0 ? IRON[5] : x === 6 ? IRON[2] : IRON[3]);
  for (let y = top + 2; y < top + 9; y++) { r.set(0, y, IRON[4]); r.set(6, y, IRON[2]); }
  for (let x = 0; x < 7; x++) r.set(x, top + 9, x === 0 ? IRON[4] : IRON[2]);
  for (let x = 1; x < 6; x++) r.set(x, top + 10, IRON[1]);
  return r;
}

/** A lantern's flame, 5 by 7, to sit in its cage. */
export const lanternFlames = (seed: number) => flameFrames(6, seed, 5, 7);

/**
 * A spotlight's housing, hung on a yoke from a chain, its drum turned down toward the pit: dark iron, a lit rim, and its
 * lens, a hot ellipse on its underside (`lens` the lens's pixels, to light over the dark). `toward` -1 or 1 tips it
 * west or east, 0 straight down.
 */
export function spotHousing(chain: number, toward: number): { raster: Raster; lens: Raster } {
  const w = 17, h = chain + 18, r = new Raster(w, h), lens = new Raster(w, h), mid = 8;
  for (let y = 0; y < chain; y++) r.set(mid, y, y % 2 ? IRON[2] : IRON[4]);
  // The yoke: a bar across and an arm down each side.
  const yk = chain;
  for (let x = 2; x < w - 2; x++) r.set(x, yk, x === 2 ? IRON[5] : IRON[3]);
  for (let y = yk; y < yk + 8; y++) { r.set(2, y, IRON[4]); r.set(w - 3, y, IRON[2]); }
  // The drum, a short cylinder seen from the side and below, tipped toward the pit.
  for (let y = yk + 2; y < yk + 14; y++) for (let x = 3; x < w - 3; x++) {
    const k = y - (yk + 2), tip = Math.round(toward * (k / 12) * 2);
    const xx = x - tip;
    if (xx < 4 || xx > w - 5) continue;
    const u = (xx - mid) / 4.5;
    r.set(x, y, k === 0 ? IRON[5] : u < -0.5 ? IRON[4] : u < 0.3 ? IRON[3] : IRON[1]);
  }
  // The lens on the underside: an ellipse, white-hot at its middle.
  const lx = mid + Math.round(toward * 2), ly = yk + 14;
  for (let y = -2; y <= 2; y++) for (let x = -5; x <= 5; x++) {
    const v = (x / 5.5) ** 2 + (y / 2.4) ** 2;
    if (v > 1) continue;
    const c = v < 0.35 ? 0xffffff : v < 0.7 ? 0xfff4d6 : 0xf2d9a0;
    r.set(lx + x, ly + y, c);
    lens.set(lx + x, ly + y, c);
  }
  for (let x = -5; x <= 5; x++) r.set(lx + x, ly - 3, IRON[1]);
  return { raster: r, lens };
}

/**
 * The bookie's slate on an easel: a dark board framed in wood, on two legs. The tally is chalked on it live.
 * Its chalk area starts at (3, 3), `w - 6` by `h - 6`.
 */
export function slateBoard(w: number, h: number, legs: number): Raster {
  const r = new Raster(w, h + legs);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const frame = x < 2 || x >= w - 2 || y < 2 || y >= h - 2;
    const n = valueNoise(x / 3, y / 3, 161);
    r.set(x, y, frame ? (y === 0 || x === 0 ? WOOD[2] : x === w - 1 || y === h - 1 ? WOOD[6] : WOOD[3]) : n > 0.62 ? 0x2d3431 : 0x242a28);
  }
  for (let y = h; y < h + legs; y++) {
    for (const x of [3, w - 5]) { r.set(x, y, WOOD[3]); r.set(x + 1, y, WOOD[5]); }
  }
  return r;
}

/** Chalk strokes for a board's tally: bets won as fives struck through, bets lost as crosses under them. */
export function chalkTally(won: number, lost: number, w: number): { x: number; y: number; c: number }[] {
  const out: { x: number; y: number; c: number }[] = [];
  const row = (n: number, y0: number, mark: (x: number, y: number) => void) => {
    let x = 0, y = y0;
    for (let k = 0; k < Math.min(n, 30); k++) {
      if (x + 8 > w) { x = 0; y += 8; }
      mark(x, y);
      x += k % 5 === 4 ? 4 : 2;
    }
    return y;
  };
  let k = 0;
  const end = row(won, 0, (x, y) => {
    if (k % 5 < 4) for (let j = 0; j < 5; j++) out.push({ x, y: y + j, c: CHALK[1] });
    else for (let s = 0; s < 8; s++) out.push({ x: x - 7 + s, y: y + 4 - Math.round((s * 4) / 7), c: CHALK[1] });
    k++;
  });
  row(lost, (won ? end + 8 : 0), (x, y) => {
    for (let s = 0; s < 3; s++) { out.push({ x: x + s, y: y + s, c: 0xc98b84 }); out.push({ x: x + 2 - s, y: y + s, c: 0xc98b84 }); }
  });
  return out;
}

// ---------------------------------------------------------------- the hatch outdoors

/** The hatch's grid: the characters' 40 art pixels a tile, so its pixels match the sprites beside it. */
export const HATCH = { P: 40, w: 80, h: 80 };

/**
 * The cellar's hatch in the ruined hall, 2 by 2 tiles: a low stone kerb round a stairwell going down to the north, its
 * steps dimming into the dark, a warm glow from the lamps far below, and the iron grate that covered it, the size of
 * the rebate round the opening, thrown back east on two hinges at the kerb's edge to lie flat on the ground. Lit by
 * the islands' sun (west, south, above), with the ground shadow kerb and grate cast. Low, so it reads as part of the
 * ruin: nothing stands up off the ground.
 */
export function hatchArt(): { body: Raster; glow: Raster; shadow: Raster } {
  const { w, h } = HATCH, r = new Raster(w, h), glow = new Raster(w, h), shadow = new Raster(w, h);
  const KERB_RAMP = [0x4f4638, 0x655a49, 0x7b6f5a, 0x91846c, 0xa79a80];
  // The plan, art pixels on the ground (a height of z draws z higher): the opening in the kerb's top, the kerb (its
  // inner pixel a rebate the grate sat in) and its height; the grate, the rebate's size, east of the kerb.
  const HOLE = { x0: 6, x1: 39, y0: 12, y1: 66 }, KERB = { x0: 2, x1: 43, y0: 8, y1: 70 }, KZ = 2;
  const G = { x0: KERB.x1, x1: KERB.x1 + HOLE.x1 - HOLE.x0 + 2, y0: HOLE.y0 - 1, y1: HOLE.y1 + 1 };
  const gw = G.x1 - G.x0, gh = G.y1 - G.y0;
  // The grate's frame, its bars' gaps, and the rows its two crossbars start at: three equal panels.
  const FRAME = 2, GAP = 3, CROSS = [18, 36];
  const iron = (u: number, v: number) => {
    if (u < 0 || v < 0 || u >= gw || v >= gh) return false;
    if (u < FRAME || v < FRAME || u >= gw - FRAME || v >= gh - FRAME) return true;
    return (u - FRAME) % (GAP + 1) === GAP || CROSS.some(c => v === c || v === c + 1);
  };
  // Screen rows: the kerb's top, the opening's, and each hinge's first (centred on its crossbar).
  const top = KERB.y0 - KZ, hole = { ...HOLE, y0: HOLE.y0 - KZ, y1: HOLE.y1 - KZ };
  const HINGES = CROSS.map(c => G.y0 - 1 + c - 2);

  // The kerb's top: stones with joints, some a shade darker, a darker rebate round the opening, edges toward the sun
  // lit, the rest dark.
  for (let y = top; y < KERB.y1 - KZ; y++) for (let x = KERB.x0; x < KERB.x1; x++) {
    if (x >= hole.x0 && x < hole.x1 && y >= hole.y0 && y < hole.y1) continue;
    const rebate = x >= hole.x0 - 1 && x <= hole.x1 && y >= hole.y0 - 1 && y <= hole.y1;
    const ns = y < hole.y0 - 1 || y > hole.y1, joint = ns ? (x - KERB.x0) % 9 === 0 && x > KERB.x0 : (y - hole.y0) % 9 === 8;
    const stone = ns ? hash(Math.floor((x - KERB.x0) / 9), y < hole.y0 ? 0 : 1, 171) : hash(x < hole.x0 ? 2 : 3, Math.floor((y - hole.y0 + 1) / 9), 171);
    let c = rebate || joint ? 1 : stone < 0.35 ? 2 : 3;
    if (x === KERB.x0 || y === KERB.y1 - KZ - 1) c = 4;
    else if (y === top || x === KERB.x1 - 1) c = 1;
    r.set(x, y, KERB_RAMP[c]);
  }
  // Its south face, toward the sun but steeper than the top, darkening to the ground.
  for (let k = 0; k < KZ; k++) for (let x = KERB.x0; x < KERB.x1; x++) {
    const joint = (x - KERB.x0) % 9 === 0 && x > KERB.x0;
    r.set(x, KERB.y1 - KZ + k, KERB_RAMP[k === KZ - 1 || joint ? 0 : 2]);
  }
  // The stair: steps of six rows down to the north, each darker than the one in front, warm light rising from below.
  const STEP = [0x15110f, 0x221b17, 0x30261f, 0x41342a, 0x564636, 0x6c5a45];
  for (let y = hole.y0; y < hole.y1; y++) for (let x = hole.x0; x < hole.x1; x++) {
    const fromSouth = hole.y1 - 1 - y, s = Math.floor(fromSouth / 6), k = fromSouth % 6;
    const dim = Math.max(0, 1 - s / 8);
    let i = Math.max(0, Math.min(5, Math.round(dim * 5) - (k === 5 ? 0 : k < 2 ? 2 : 1)));
    if (k === 5 && dim > 0.3) i = Math.min(5, Math.round(dim * 5));
    // The kerb's shadow: the west side's down the well's west edge, the south side's over the top step.
    if (x < hole.x0 + 2 || fromSouth < 2) i = Math.max(0, i - 2);
    r.set(x, y, STEP[i]);
    // The glow from below on the deepest steps.
    if (s >= 5) {
      const v = Math.min(1, (s - 4) / 4) * (1 - Math.abs(x + 0.5 - (hole.x0 + hole.x1) / 2) / ((hole.x1 - hole.x0) / 2)) * 1.4;
      const q = Math.floor(v * 3 + bayer(x, y) - 0.5);
      if (q > 0) glow.set(x, y, [0, 0x5a3a1c, 0x8a5a26, 0xc8843a][Math.min(3, q)]);
    }
  }
  // The grate, its iron 1 high: the top drawn a row up, the frame's west and south edges lit, its north and east dark,
  // the crossbars' south edges lit, and a face under its south edge. Rust in patches on the frame.
  const frame = (u: number, v: number) => u < FRAME || v < FRAME || u >= gw - FRAME || v >= gh - FRAME;
  const rusty = (u: number, v: number) => iron(u, v) && frame(u, v) && valueNoise(u / 5, v / 5, 913) > 0.7;
  for (let v = 0; v < gh; v++) for (let u = 0; u < gw; u++) {
    if (!iron(u, v)) continue;
    let c = u === gw - 1 ? 3 : u === 0 || v === gh - 1 ? 5 : v === 0 ? 3 : 4;
    if (!frame(u, v) && CROSS.some(k => v === k + 1)) c = 5;
    const rust = rusty(u, v) && [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([du, dv]) => rusty(u + du, v + dv));
    r.set(G.x0 + u, G.y0 - 1 + v, rust ? RUST[2] : IRON[c]);
  }
  for (let u = 0; u < gw; u++) r.set(G.x0 + u, G.y1 - 1, IRON[3]);
  // The hinges, one on each crossbar: a leaf on the kerb, three knuckles round a pin across its edge (lit from the
  // west and above), the grate's the middle one, on a strap along the bar; a rivet catching the light on each leaf.
  for (const y0 of HINGES) {
    for (let y = y0; y < y0 + 6; y++) for (let x = KERB.x1 - 4; x < KERB.x1 - 1; x++) {
      r.set(x, y, IRON[y === y0 + 5 ? 3 : x === KERB.x1 - 4 ? 5 : 4]);
    }
    for (let y = y0 - 1; y < y0 + 7; y++) for (let x = KERB.x1 - 1; x < KERB.x1 + 2; x++) {
      r.set(x, y, IRON[y === y0 + 1 || y === y0 + 4 ? 2 : x === KERB.x1 - 1 ? 5 : x === KERB.x1 ? 6 : 3]);
    }
    for (let y = y0 + 1; y < y0 + 5; y++) {
      const end = KERB.x1 + (y === y0 + 1 || y === y0 + 4 ? 7 : 9);
      for (let x = KERB.x1 + 2; x < end; x++) r.set(x, y, IRON[y === y0 + 4 ? 3 : y === y0 + 1 ? 5 : 4]);
    }
    r.set(KERB.x1 - 3, y0 + 2, IRON[6]);
    r.set(KERB.x1 + 5, y0 + 2, IRON[6]);
  }
  // The ground shadow, traced toward the sun as the buildings' are (`GROUND_SHADOW`), and a contact shade round the
  // kerb's foot. Heights on the plan: the kerb, the hinges' knuckles on its edge, the grate's iron.
  const SUN = 1.05;
  const height = (x: number, y: number) => {
    if (x >= KERB.x0 && x < KERB.x1 && y >= KERB.y0 && y < KERB.y1) return KZ;
    if (x >= KERB.x1 - 1 && x < KERB.x1 + 2 && HINGES.some(y0 => y >= y0 + KZ && y < y0 + KZ + 8)) return KZ + 1;
    return iron(x - G.x0, y - G.y0) ? 1 : 0;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (height(x, y) > 0) continue;
    let px = x + 0.5, py = y + 0.5, z = 0, hit = false;
    while (z < KZ + 1 && !hit) {
      px -= GROUND_SHADOW.east / 4; py += 0.8 / 4; z += SUN / GROUND_SHADOW.length / 4;
      hit = height(Math.floor(px), Math.floor(py)) > z;
    }
    const foot = [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => height(x + dx, y + dy) >= KZ);
    if (hit || foot) shadow.set(x, y, 0x0a0d10, hit ? GROUND_SHADOW.alpha : GROUND_SHADOW.contact);
  }
  return { body: r, glow, shadow };
}
