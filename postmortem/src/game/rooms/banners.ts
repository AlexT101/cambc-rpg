import { Raster } from '../pixelart';
import { lionMask } from '../hall/lion';
import { TEAMS, type Charge, type FinalsTeam } from '../hall/teams';
import { BLUE, BRONZE, DARK, GOLD, TERRA } from './amphitheatre';

/**
 * The hall's banners, one per finals team, painted in code at the room's 25 art pixels a tile. Each is a field in a
 * colour and a metal, parted by a division picked from its name, under a charge from the champion it drafted most
 * (`hall/teams.ts`), in the site's ramps. The higher its placing, the larger and richer it is: plain cloth on an
 * iron rod at the bottom of the bracket, then a border, a pointed foot, gilt finials and a fringe, and the top three
 * trimmed in their medal's metal, ours in gold. Over them all, the competition's standard: its lion (`hall/lion.ts`).
 */

/** Heraldry's tinctures, as ramps lightest first. */
const VERT = [0xa9cf8f, 0x78a964, 0x52834a, 0x385f37, 0x244026, 0x152817];
const PURPURE = [0xd2b0dc, 0xa883bd, 0x7f5c98, 0x5c4073, 0x3e2b50, 0x271b33];
const SABLE = [0x6b6577, 0x4f4a5c, 0x3d3949, 0x2c2937, 0x201e29, 0x16151d];
const ARGENT = [0xf4f1ea, 0xe6e1d8, 0xd7d1c6, 0xc6bfb3, 0xa49d92, 0x7d776f];
export const SILVER = [0xf6f6f8, 0xd9dce2, 0xb4b9c3, 0x8c929e, 0x646a76, 0x434852];
/** The gem's pinks, lightest first: the visualiser's gem crystal. */
const GEM = [0xffd8ff, 0xfc86ff, 0xc063c3, 0x9d4b9f, 0x6e3373, 0x4a2152];
const COLOURS = [BLUE, TERRA, VERT, PURPURE, SABLE];
/** The standard's crimson, deeper than the teams' terracotta, and its lion's gold, a step paler than a team's. */
const GULES = [0xd86a6c, 0xb23e46, 0x8c2733, 0x681b27, 0x46121c, 0x2b0b12];
const OR = [...GOLD];
const METALS = [GOLD, ARGENT];
/** Where a tincture's flat cloth sits on its ramp: colours mid-ramp, metals nearer their light end. */
const BASE = new Map<number[], number>([[BLUE, 2], [TERRA, 2], [VERT, 2], [PURPURE, 2], [SABLE, 2], [GOLD, 2], [ARGENT, 1], [GEM, 1], [GULES, 2], [OR, 0]]);

const DIVISIONS = ['plain', 'per pale', 'per fess', 'per bend', 'per chevron', 'quarterly', 'a pale', 'a fess', 'a chief', 'paly', 'barry', 'chequy', 'per saltire'] as const;
type Division = (typeof DIVISIONS)[number];

export interface Arms { division: Division; field: number[]; metal: number[]; charge: Charge; chargeTincture: number[] }

/** FNV-1a: a name's own number. */
function nameHash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}

/**
 * Every team's arms, best placing first. Ours: azure, a gem in its own pinks. The rest take a division, a colour and
 * a metal from their name's hash, stepped on to the next free choice until no two share a division and colour, and
 * no two with the same charge share a division, so each reads apart from the others.
 */
export const ARMS: Map<FinalsTeam, Arms> = (() => {
  const out = new Map<FinalsTeam, Arms>(), taken = new Set<string>();
  for (const t of TEAMS) {
    if (t.us) { out.set(t, { division: 'plain', field: BLUE, metal: GOLD, charge: t.charge, chargeTincture: GEM }); continue; }
    const n = DIVISIONS.length * COLOURS.length;
    let k = nameHash(t.name) % n;
    const free = (k: number) => { const d = k % DIVISIONS.length, c = Math.floor(k / DIVISIONS.length); return !taken.has(`${d},${c}`) && !taken.has(`${t.charge},${d}`) && !(d === 0 && c === 0); };
    while (!free(k)) k = (k + 1) % n;
    const d = k % DIVISIONS.length, c = Math.floor(k / DIVISIONS.length);
    taken.add(`${d},${c}`); taken.add(`${t.charge},${d}`);
    const metal = METALS[(nameHash(t.name) >>> 16) % 2], division = DIVISIONS[d];
    // A charge in the metal the field lacks: gold on a plain colour, argent over gold, gold over argent.
    const chargeTincture = division === 'plain' ? GOLD : metal === GOLD ? ARGENT : GOLD;
    out.set(t, { division, field: COLOURS[c], metal, charge: t.charge, chargeTincture });
  }
  return out;
})();

/** How rich a banner is, by its placing. */
export interface Trim {
  /** The cloth's size, art pixels; even (hung between two pixels) but for ours, which hangs on the hall's axis. */
  w: number; h: number;
  /** Its foot: cut straight, a swallowtail, or a point. */
  foot: 'straight' | 'swallowtail' | 'point';
  /** A border in its metal, pixels wide (0 for none). */
  border: number;
  /** Fringe along its foot, rows long (0 for none), and its metal; tassels at its foot's corners. */
  fringe: number; trim: number[] | null; tassels: boolean;
  /** The rod's metal, and whether it ends in a finial. */
  rod: number[]; finial: boolean;
}

/**
 * Down the side walls, a banner's height (with its fringe) is what the bays allow: the next one north on its wall
 * stands four tiles behind it, and its plinth must clear this one's top. Width costs nothing there, so the side
 * banners are broad, nearly square as a banner of arms is. Ours and 2nd's hang flat on the north wall either side of
 * the competition's standard, the same size, told apart by their metals; 3rd's heads the side walls.
 */
export function trimFor(t: FinalsTeam): Trim {
  const p = t.place[0];
  if (t.us) return { w: 50, h: 84, foot: 'straight', border: 2, fringe: 5, trim: GOLD, tassels: true, rod: GOLD, finial: true };
  if (p === 2) return { w: 50, h: 84, foot: 'straight', border: 2, fringe: 5, trim: SILVER, tassels: true, rod: SILVER, finial: true };
  if (p === 3) return { w: 48, h: 76, foot: 'straight', border: 2, fringe: 5, trim: BRONZE, tassels: true, rod: BRONZE, finial: true };
  if (p === 4) return { w: 46, h: 68, foot: 'point', border: 2, fringe: 4, trim: GOLD, tassels: false, rod: GOLD, finial: true };
  if (p <= 6) return { w: 44, h: 62, foot: 'point', border: 2, fringe: 0, trim: null, tassels: false, rod: SABLE, finial: true };
  if (p <= 8) return { w: 42, h: 58, foot: 'point', border: 2, fringe: 0, trim: null, tassels: false, rod: SABLE, finial: false };
  if (p <= 12) return { w: 40, h: 56, foot: 'swallowtail', border: 1, fringe: 0, trim: null, tassels: false, rod: SABLE, finial: false };
  return { w: 38, h: 54, foot: 'swallowtail', border: 0, fringe: 0, trim: null, tassels: false, rod: SABLE, finial: false };
}

/** Rows above the cloth: the loops it hangs by, round the rod (drawn apart, under them). */
export const LOOPS = 3;
/** The cloth's row the rod's middle runs along, behind its loops. */
export const ROD_ROW = 1;

/**
 * A team's banner's cloth: its loops, the field with its division, border and charge, its foot and any fringe and
 * tassels, folds lit from the west. Its form is symmetric (mirrored about its middle) but for the divisions and
 * charges that have a handedness; light is laid on after.
 */
export function bannerCloth(t: FinalsTeam): Raster {
  const arms = ARMS.get(t)!, trim = trimFor(t);
  // The charge: square, the field's width less a margin, of the cloth's parity so it centres; high in the field.
  return cloth(arms, trim, (fw, fh, fy0, depth) => {
    const s = Math.max(7, fw - 2 * Math.max(2, Math.round(fw * 0.18))), cs = s - ((s - trim.w) % 2 === 0 ? 0 : 1);
    return { w: cs, h: cs, m: chargeMask(arms.charge, cs), x0: (trim.w - cs) / 2, y0: fy0 + Math.max(2, Math.round((Math.min(fh, depth + fh) - cs) * 0.36)), outlined: true };
  });
}

/** The competition's standard, over the podium in the niche: gules, the Cambridge Battlecode lion in pale gold. */
export const STANDARD: Trim = { w: 77, h: 90, foot: 'straight', border: 3, fringe: 6, trim: GOLD, tassels: true, rod: GOLD, finial: true };
/** The lion's width on it, art pixels: as wide as keeps its gaps and features whole. */
const LION_W = 67;

/**
 * The standard's cloth: a plain field with a gilt border and fringe, the lion across its middle in one tone, flat as
 * the logo is, without a charge's outline (its gaps are a pixel or two, which an outline would close) and unbroken by
 * the folds, so its shape reads whole.
 */
export function standardCloth(): Raster {
  return cloth({ division: 'plain', field: GULES, metal: GOLD, chargeTincture: OR }, STANDARD, (_, fh, fy0) => {
    const lion = lionMask(LION_W);
    return { ...lion, x0: Math.round((STANDARD.w - lion.w) / 2), y0: fy0 + Math.round((fh - lion.h) / 2), outlined: false, flat: true };
  });
}

/**
 * A mark on a cloth: its mask (`chargeMask`'s values) at (x0, y0); whether its edge is drawn dark; whether it is flat,
 * one tone across the folds, as appliqué is.
 */
interface Mark { w: number; h: number; m: Uint8Array; x0: number; y0: number; outlined: boolean; flat?: boolean }

/** Paints a cloth, its mark placed for the field's width and height, top row and foot's depth. */
function cloth(arms: Omit<Arms, 'charge'>, trim: Trim, place: (fw: number, fh: number, fy0: number, depth: number) => Mark): Raster {
  const { w, h } = trim;
  const fringe = trim.fringe, tassel = trim.tassels ? 5 : 0;
  const R = new Raster(w, LOOPS + h + Math.max(fringe, tassel));
  const c = w / 2, top = LOOPS, foot = top + h - 1;
  /** The foot's cut: whether a column's pixel at row y (from the top of the cloth) is cloth. */
  const depth = Math.round(w * 0.45);
  const inCloth = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return false;
    const o = Math.abs(x + 0.5 - c);
    if (trim.foot === 'point') return y < h - depth || o < ((h - y) / depth) * c;
    if (trim.foot === 'swallowtail') return y < h - depth || o > ((y - (h - depth) + 1) / depth) * c * 0.8;
    return true;
  };
  const edge = (x: number, y: number) => inCloth(x, y) && !(inCloth(x - 1, y) && inCloth(x + 1, y) && inCloth(x, y - 1) && inCloth(x, y + 1));
  /** Pixels in from the cloth's edge, up to the border's width (folded, so the border mirrors). */
  const inset = (x: number, y: number) => {
    for (let d = 0; d < trim.border; d++) {
      let near = false;
      for (let dy = -d; dy <= d && !near; dy++) for (let dx = -d; dx <= d; dx++) if (!inCloth(x + dx, y + dy)) { near = true; break; }
      if (near) return d;
    }
    return trim.border;
  };
  // The field inside the border, where the division and charge go.
  const fx0 = trim.border, fx1 = w - trim.border, fy0 = trim.border + (trim.border ? 1 : 0), fy1 = h - (trim.foot === 'straight' ? trim.border : depth);
  const fw = fx1 - fx0, fh = Math.max(4, fy1 - fy0), fc = (fx0 + fx1) / 2;
  const metalAt = (x: number, y: number): boolean => {
    const u = x + 0.5 - fc, v = y + 0.5 - fy0, mid = fh / 2;
    switch (arms.division) {
      case 'plain': return false;
      case 'per pale': return u > 0;
      case 'per fess': return v > mid;
      case 'per bend': return u / fw > (v - mid) / fh;
      case 'per chevron': return v - fh * 0.62 > -Math.abs(u) * 0.9;
      case 'quarterly': return (u > 0) !== (v > mid);
      case 'a pale': return Math.abs(u) < fw / 6;
      case 'a fess': return Math.abs(v - mid) < fh / 7;
      case 'a chief': return v < fh * 0.26;
      case 'paly': return Math.floor((x - fx0) / Math.max(2, Math.round(fw / 6))) % 2 === 1;
      case 'barry': return Math.floor((y - fy0) / Math.max(3, Math.round(fh / 7))) % 2 === 1;
      case 'chequy': { const s = Math.max(3, Math.round(fw / 4)); return (Math.floor((x - fx0) / s) + Math.floor((y - fy0) / s)) % 2 === 1; }
      case 'per saltire': return Math.abs(u) / fw > Math.abs(v - mid) / fh;
    }
  };
  const mark = place(fw, fh, fy0, depth);
  const markAt = (x: number, y: number) => mark.m[(y - mark.y0) * mark.w + (x - mark.x0)] ?? 0;
  const inMark = (x: number, y: number) => x >= mark.x0 && x < mark.x0 + mark.w && y >= mark.y0 && y < mark.y0 + mark.h && markAt(x, y) > 0;
  /** Folds: a few broad, soft ones across the cloth, a ramp step lit or shaded, the west edge lit, the east shaded. */
  const fold = (x: number) => {
    if (x === 0) return -1;
    if (x === w - 1) return 1;
    const period = Math.max(8, Math.round(w / 3)), f = Math.cos(((x + 0.5) / period) * 2 * Math.PI + 0.6);
    return f > 0.55 ? -1 : f < -0.6 ? 1 : 0;
  };
  const tone = (ramp: number[], x: number, extra = 0) => ramp[Math.max(0, Math.min(ramp.length - 1, BASE.get(ramp)! + fold(x) + extra))];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!inCloth(x, y)) continue;
    const yy = top + y;
    if (edge(x, y)) { R.set(x, yy, tone(trim.border ? arms.metal : arms.field, x, 2)); continue; }
    if (y === 0) { R.set(x, yy, tone(trim.border ? arms.metal : arms.field, x, 1)); continue; }
    if (inset(x, y) < trim.border) { R.set(x, yy, tone(arms.metal, x, inset(x, y) === trim.border - 1 && trim.border > 1 ? 1 : 0)); continue; }
    if (inMark(x, y)) {
      const m = markAt(x, y), outline = mark.outlined && (!inMark(x - 1, y) || !inMark(x + 1, y) || !inMark(x, y - 1) || !inMark(x, y + 1));
      const ramp = arms.chargeTincture;
      R.set(x, yy, outline ? ramp[ramp.length - 1] : m === 2 ? ramp[Math.min(ramp.length - 1, BASE.get(ramp)! + 2)] : m === 3 ? ramp[0] : mark.flat ? ramp[BASE.get(ramp)!] : tone(ramp, x));
      continue;
    }
    R.set(x, yy, tone(metalAt(x, y) ? arms.metal : arms.field, x));
  }
  // The loops it hangs by: tabs of the hem passing in front of the rod, an odd number so one is central, each of
  // the cloth's parity in width (two pixels, three on an odd cloth) so they mirror; placed on the west half.
  const tabs = Math.max(3, Math.floor(w / 6) | 1), tw = 2 + (w % 2), hem = trim.border ? arms.metal : arms.field;
  for (let k = 0; k <= (tabs - 1) / 2; k++) {
    const x = Math.round(1 + (k * (w - tw - 2)) / (tabs - 1));
    for (let y = 0; y < LOOPS; y++) for (let dx = 0; dx < tw; dx++) for (const xx of [x + dx, w - 1 - x - dx])
      R.set(xx, y, tone(hem, xx, y === 0 ? 0 : 1));
  }
  // Fringe: strands a pixel wide down from the foot's cut, every column, long and short in turn from the edges in
  // (so they mirror), lit on the west.
  if (fringe && trim.trim) {
    for (let x = 0; x < w; x++) {
      let low = h - 1;
      while (low > 0 && !inCloth(x, low)) low--;
      const odd = Math.min(x, w - 1 - x) % 2, len = fringe - odd;
      for (let y = 0; y < len; y++) R.set(x, top + low + 1 + y, trim.trim[y === 0 ? 3 : x < w / 2 ? (odd ? 2 : 1) : (odd ? 3 : 2)]);
    }
  }
  // Tassels at the foot's corners: a knot over a flared skirt of strands.
  if (tassel && trim.trim) for (const x0 of [0, w - 3]) {
    const t = trim.trim;
    for (let y = 0; y < tassel; y++) for (let x = 0; x < 3; x++) {
      if (y === 0 && x !== 1) continue;
      R.set(x0 + x, foot + 1 + y + (fringe ? fringe - 2 : 0), y === 0 ? t[1] : y === tassel - 1 ? t[3] : x === 0 ? t[1] : x === 1 ? t[2] : t[3]);
    }
  }
  return R;
}

/**
 * The rod a side banner hangs from, run out from the wall: `reach` art pixels from the wall to the cloth's far edge,
 * then its finial, a ball or a spear point; 3 rows, lit along its top. `east`: on the east wall, it runs west.
 */
export function bannerRod(t: FinalsTeam, reach: number, east: boolean): Raster {
  const trim = trimFor(t), end = trim.finial ? 6 : 1, R = new Raster(reach + end, 5), m = trim.rod;
  for (let x = 0; x < reach + end; x++) {
    const xx = east ? reach + end - 1 - x : x;
    if (x < reach) { R.set(xx, 1, m[1]); R.set(xx, 2, m[2]); R.set(xx, 3, m[4]); continue; }
    // A plain rod ends in a cap a step darker; a finial is a neck, then a ball five pixels round, lit at its top.
    if (!trim.finial) { R.set(xx, 1, m[2]); R.set(xx, 2, m[3]); R.set(xx, 3, m[4]); continue; }
    if (x === reach) { R.set(xx, 2, m[3]); continue; }
    const o = x - (reach + 3), rows = Math.abs(o) === 2 ? [1, 3] : [0, 4];
    for (let y = rows[0]; y <= rows[1]; y++) R.set(xx, y, y === rows[0] ? m[0] : y === rows[1] ? m[4] : m[o < 0 === !east ? 1 : 2]);
  }
  // A bracket at the wall, a dark collar.
  for (let y = 0; y < 5; y++) R.set(east ? reach + end - 1 : 0, y, DARK[1]);
  return R;
}

/** A rod across a wall or niche: `w` wide, in `m` (gilt for ours), a ball finial at each end; 5 rows. */
export function crossRod(w: number, m = GOLD): Raster {
  const R = new Raster(w, 5);
  for (let x = 0; x < w; x++) {
    const o = Math.min(x, w - 1 - x);
    if (o >= 4) { R.set(x, 1, m[1]); R.set(x, 2, m[2]); R.set(x, 3, m[4]); continue; }
    const rows = o === 0 || o === 3 ? [1, 3] : [0, 4];
    for (let y = rows[0]; y <= rows[1]; y++) R.set(x, y, y === rows[0] ? m[0] : y === rows[1] ? m[4] : m[2]);
  }
  return R;
}

/**
 * A charge in an `s` by `s` box: 0 clear, 1 its tincture, 2 a line in it, 3 a highlight. Symmetric charges are
 * worked out on their west half and mirrored.
 */
export function chargeMask(charge: Charge, s: number): Uint8Array {
  const m = new Uint8Array(s * s), half = s / 2;
  /** Box coordinates, -1 to 1 across and down, sampled a quarter pixel in so edges don't end in nubs. */
  const uv = (x: number, y: number): [number, number] => [(x + 0.5 - half) / half, (y + 0.5 - half) / half];
  const px = 2 / s;
  const symmetric = charge !== 'vesper_vale' && charge !== 'ryth';
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    if (symmetric && x + 0.5 > half) continue;
    const [u, v] = uv(x, y);
    m[y * s + x] = paintCharge(charge, u, v, px);
  }
  if (symmetric) for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if (x + 0.5 > half) m[y * s + x] = m[y * s + (s - 1 - x)];
  // A crack down a heart of ruin, zigzagging a pixel either side of the middle: not mirrored.
  if (charge === 'heart_of_ruin' && s >= 11) {
    const c = Math.floor(s / 2) - (s % 2 ? 0 : 1);
    for (let y = Math.round(s * 0.22); y < Math.round(s * 0.72); y++) {
      const x = c + (Math.floor(y / 2) % 2 ? 1 : 0);
      if (m[y * s + x] === 1 && m[y * s + x - 1] && m[y * s + x + 1]) m[y * s + x] = 2;
    }
  }
  return m;
}

function paintCharge(charge: Charge, u: number, v: number, px: number): number {
  const au = Math.abs(u);
  switch (charge) {
    case 'heart_of_ruin': {
      // The heart curve, (x² + y² − 1)³ = x²y³, its lobes lit.
      const X = au * 1.22, Y = -v * 1.28 + 0.22, f = (X * X + Y * Y - 1) ** 3 - X * X * Y ** 3;
      if (f >= 0) return 0;
      return Math.hypot(au - 0.5, v + 0.38) < 0.17 && u < 0 ? 3 : 1;
    }
    case 'vesper_vale': {
      // A feather bendwise, its quill to the lower west: a vane either side of the shaft, the shaft drawn dark.
      const t = (u - v) / Math.SQRT2, n = (u + v) / Math.SQRT2;
      if (t < -1.25 || t > 1.22) return 0;
      const vane = t > -0.85 ? 0.34 * Math.sin((Math.PI * (t + 0.85)) / 2.07) ** 0.7 : 0;
      if (Math.abs(n) < px * 0.75 * Math.SQRT2 * 0.5 + 0.02) return t > -0.85 ? 2 : 1;
      if (Math.abs(n) < vane) return n < 0 && t > 0 ? 3 : 1;
      return 0;
    }
    case 'vendetta': {
      // A dagger, point down: blade, crossguard, grip, pommel; a fuller down the blade.
      if (v >= -0.28 && v < 0.96) { const hw = 0.2 * Math.min(1, (0.96 - v) / 0.45); if (au < hw) return au < px * 0.5 && v < 0.6 ? 2 : u < 0 ? 3 : 1; return 0; }
      if (v >= -0.44 && v < -0.28) return au < 0.62 ? 1 : 0;
      if (v >= -0.78 && v < -0.44) return au < 0.11 ? 1 : 0;
      return Math.hypot(u, v + 0.88) < 0.16 ? 1 : 0;
    }
    case 'varg': {
      // A round shield: rim, field, a boss lit at its upper west, four rivets.
      const r = Math.hypot(u, v);
      if (r >= 0.92) return 0;
      if (r >= 0.92 - px * 1.2) return 2;
      if (r < 0.26) return u < 0 && v < 0 ? 3 : 1;
      if (Math.abs(r - 0.6) < px * 0.6 && (Math.abs(au - Math.abs(v)) < px * 0.7)) return 2;
      return 1;
    }
    case 'ryth': {
      // A bolt of the sky beams: a zigzag from upper east to lower west.
      const pts = [[0.42, -1], [-0.36, 0.08], [0.06, 0.08], [-0.42, 1], [0.38, -0.16], [-0.02, -0.16]];
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside ? 1 : 0;
    }
    case 'willow': {
      // A willow leaf, point up, its midrib drawn, a short stalk.
      if (v > 0.82) return au < px * 0.5 && v < 1 ? 1 : 0;
      const k = (v + 1) / 1.82, hw = 0.42 * Math.sin(Math.PI * k) ** 0.75;
      if (au >= hw) return 0;
      return au < px * 0.5 && k > 0.12 && k < 0.92 ? 2 : u < 0 && k < 0.5 ? 3 : 1;
    }
    case 'prism': {
      // A cut gem: a table and crown over the girdle, the pavilion to its point, facets drawn.
      const girdle = -0.12;
      if (v < -0.62) return 0;
      if (v < girdle) {
        const hw = 0.62 + ((v + 0.62) / (girdle + 0.62)) * 0.34;
        if (au >= hw) return 0;
        if (Math.abs(v - girdle + px * 0.5) < px * 0.5) return 2;
        return au < 0.3 ? 3 : 1;
      }
      const hw = 0.96 * (1 - (v - girdle) / (0.96 - girdle));
      if (au >= hw) return 0;
      // Facet lines from the girdle's thirds down to the point.
      const f = 0.34 * (1 - (v - girdle) / (0.96 - girdle));
      return Math.abs(au - f) < px * 0.5 ? 2 : u < 0 ? 3 : 1;
    }
  }
}

