/**
 * The camps and the altar as the map table shows them, drawn for each cell size the table uses (5 to 10 art pixels
 * a map tile) rather than shrunk from the visualiser's sprites, which at that size blur into lattices and blots. Each
 * keeps its sprite's palette and the shape that tells it apart at a glance: gem crystals standing up out of rock,
 * gold nuggets heaped low, the monolith a dark slab with its pink rune, the golem a broad stone body with a fiery
 * core, the wolf low and long, the elk tall with its purple antlers, the altar a stone post under a violet light.
 * Lit from the west, each is closed by a one-pixel dark outline so it stands on the ground.
 */

/** A small sprite: colours a pixel (-1 clear), its anchor at the middle of its foot. */
export interface Icon { w: number; h: number; px: Int32Array; ax: number; ay: number }

/** Colours from the visualiser's sprites (camp palettes), lightest first. */
const GEM = [0xffffff, 0xfc86ff, 0xc063c3, 0x9d4b9f];
const GOLD = [0xffffff, 0xffb700, 0xce7313, 0x9f5b14];
const ROCK = [0x9496a2, 0x59596e, 0x342d40];
const SLAB = [0x636565, 0x4b4c4c, 0x2e2c2e, 0x151415];
const STONE = [0xced1c1, 0x888c78, 0x585651, 0x453c3c];
const FIRE = [0xffb700, 0xce7313];
const FUR = [0x687183, 0x3f4552, 0x25262c];
const HIDE = [0xb6d0b8, 0x6b8778, 0x323e3c, 0x1b1e1e];
const ANTLER = [0x741e46, 0x68089a];
const POST = [0x9da6aa, 0x6e7279, 0x424247, 0x151616];
const VIOLET = [0xf4ecff, 0xcdb6ff, 0x9b7fe0];
const OUTLINE = 0x120f16;

class Grid {
  readonly px: Int32Array;
  constructor(readonly w: number, readonly h: number) { this.px = new Int32Array(w * h).fill(-1); }
  set(x: number, y: number, c: number) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c; }
  get(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x] : -1; }
  rect(x0: number, y0: number, w: number, h: number, c: number) { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.set(x, y, c); }
}

/**
 * A shape drawn inside an `iw` by `ih` box, then set one pixel in from a box with room for the outline round it.
 * The outline is drawn on every side but the top's open pixels where they'd only thicken a tip.
 */
function outlined(iw: number, ih: number, draw: (g: Grid) => void): Icon {
  const inner = new Grid(iw, ih);
  draw(inner);
  const g = new Grid(iw + 2, ih + 2);
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) { const c = inner.get(x, y); if (c >= 0) g.set(x + 1, y + 1, c); }
  const solid = (x: number, y: number) => g.get(x, y) >= 0 && g.get(x, y) !== OUTLINE;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (solid(x, y)) continue;
    if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) g.set(x, y, OUTLINE);
  }
  return { w: g.w, h: g.h, px: g.px, ax: Math.floor(g.w / 2), ay: g.h - 1 };
}

/** A crystal `w` wide (1 to 3) from row `top` to `bottom` at column `x0`: a pointed tip, the west face lit. */
function crystal(g: Grid, x0: number, w: number, top: number, bottom: number, shine: boolean) {
  for (let y = top; y <= bottom; y++) for (let i = 0; i < w; i++) {
    // The tip: one pixel (the west one when even) on the top row.
    if (y === top && w > 1 && i !== Math.floor((w - 1) / 2)) continue;
    g.set(x0 + i, y, i === 0 && w > 1 ? GEM[1] : i === w - 1 && w > 2 ? GEM[3] : GEM[2]);
  }
  if (shine && bottom - top >= 3) g.set(x0, top + 1, GEM[0]);
}

/** Rubble a crystal or nugget grows from: the bottom rows, lit on top. */
function rubble(g: Grid, rows: number) {
  const { w, h } = g;
  for (let x = 0; x < w; x++) g.set(x, h - 1, ROCK[2]);
  if (rows > 1) for (let x = 1; x < w - 1; x++) g.set(x, h - 2, ROCK[1]);
}

/**
 * Clusters come in four variants, picked per tile, so a field of them reads as crystals and nuggets grown where they
 * are rather than a lattice: the tall crystal or the big nugget to one side or the other, standing higher or lower.
 */
function gemCluster(c: number, v: number): Icon {
  const iw = c - 2, ih = Math.round(c * 1.15) - 1;
  return outlined(iw, ih, g => {
    rubble(g, c >= 7 ? 2 : 1);
    const base = ih - (c >= 7 ? 2 : 1), mw = iw >= 6 ? 3 : 2, sw = iw >= 6 ? 2 : 1, flip = v & 1, drop = v >> 1;
    // Two short crystals either side (the taller one to the east, or the west when flipped), then the tall one in
    // front of them, a little off the middle toward the shorter.
    const lo = base - Math.round(ih * 0.4), hi = base - Math.round(ih * 0.62);
    crystal(g, 0, sw, flip ? hi : lo, base, false);
    crystal(g, iw - sw, sw, flip ? lo : hi, base, false);
    const mx = Math.floor((iw - mw) / 2) + (iw >= 6 ? (flip ? 1 : -1) * (v === 0 ? 0 : 1) : 0);
    crystal(g, Math.max(0, Math.min(iw - mw, mx)), mw, drop * Math.max(1, Math.round(c / 6)), base, c >= 7);
  });
}

function goldCluster(c: number, v: number): Icon {
  const iw = c - 2, ih = Math.max(3, Math.round(c * 0.7) - 1);
  return outlined(iw, ih, g => {
    rubble(g, 1);
    // Nuggets: round lumps, lit at their upper west, the big one heaped on the two small.
    const lump = (cx: number, cy: number, r: number) => {
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > r * r) continue;
        g.set(x, y, dx + dy < -r * 0.55 ? GOLD[1] : dx + dy > r * 0.5 ? GOLD[3] : GOLD[2]);
      }
    };
    const r = iw / 4.4, shift = (v & 1 ? 1 : -1) * (v >> 1 ? r * 0.5 : r * 0.2);
    lump(r + 0.2, ih - 1 - r, r * (v & 1 ? 0.85 : 1));
    lump(iw - r - 0.2, ih - 1 - r, r * (v & 1 ? 1 : 0.85));
    lump(iw / 2 + shift, ih - 1 - r * 1.7, r * 1.25);
    if (c >= 7) g.set(Math.floor(iw / 2 + shift - r * 0.6), Math.floor(ih - 1 - r * 2.4), GOLD[0]);
  });
}

function monolith(c: number): Icon {
  const sw = c >= 8 ? 4 : 3, iw = sw + 2, ih = Math.round(c * 1.45) - 1;
  return outlined(iw, ih, g => {
    // A slab on a plinth a pixel wider each side; its top cut to a point.
    g.rect(0, ih - 1, iw, 1, SLAB[2]);
    for (let y = 0; y < ih - 1; y++) for (let i = 0; i < sw; i++) {
      if (y === 0 && (i === 0 || i === sw - 1)) continue;
      g.set(1 + i, y, i === 0 ? SLAB[0] : i === sw - 1 ? SLAB[3] : SLAB[2]);
    }
    g.set(1, ih - 1, SLAB[1]);
    // The rune glowing down its face.
    const rx = 1 + Math.floor((sw - 1) / 2) + (sw === 4 ? 1 : 0), r0 = Math.round(ih * 0.25), r1 = Math.round(ih * 0.7);
    for (let y = r0; y <= r1; y++) g.set(rx, y, y === r0 ? GEM[1] : GEM[2]);
    if (c >= 8) { g.set(rx - 1, Math.round((r0 + r1) / 2), GEM[2]); }
  });
}

function golem(c: number): Icon {
  const iw = c - 1, ih = Math.round(c * 1.15) - 1;
  return outlined(iw, ih, g => {
    const head = Math.max(2, Math.round(iw * 0.35)), hx = Math.floor((iw - head) / 2), hh = Math.max(1, Math.round(ih * 0.2));
    const t0 = hh, t1 = ih - Math.max(1, Math.round(ih * 0.2));
    // A torso of boulders, broad at the shoulders, arms hanging to the ground either side; short legs.
    for (let y = t0; y < t1; y++) for (let x = 0; x < iw; x++) {
      const arm = x === 0 || x === iw - 1, shoulder = y === t0 && arm;
      if (shoulder) continue;
      g.set(x, y, x <= 1 && y < t1 - 1 ? STONE[1] : x >= iw - 2 ? STONE[3] : y === t0 ? STONE[1] : STONE[2]);
    }
    for (let y = t1; y < ih; y++) {
      g.set(0, y, STONE[2]); g.set(iw - 1, y, STONE[3]);
      const l = Math.floor(iw / 2) - 1;
      g.set(l, y, STONE[2]); g.set(iw - 1 - l, y, STONE[3]);
    }
    g.rect(hx, 0, head, hh, STONE[1]);
    g.set(hx + head - 1, 0, STONE[2]);
    // Its eyes and the fire at its core.
    if (hh >= 2 || head >= 3) g.set(hx + Math.floor(head / 2), hh - 1, FIRE[0]);
    const core = Math.floor(iw / 2);
    g.set(core, Math.floor((t0 + t1) / 2), FIRE[0]);
    if (c >= 8) g.set(core, Math.floor((t0 + t1) / 2) + 1, FIRE[1]);
    if (c >= 6) g.set(0, t0 + 1, STONE[0]);
  });
}

/** A beast in profile facing west: body, legs, a head at the front; the elk's taller, its antlers branching. */
function beast(c: number, elk: boolean): Icon {
  const iw = c - 1, ih = elk ? Math.round(c * 1.25) - 1 : Math.max(4, Math.round(c * 0.75) - 1);
  const ramp = elk ? HIDE.slice(1) : FUR;
  return outlined(iw, ih, g => {
    const leg = Math.max(1, Math.round(ih * (elk ? 0.25 : 0.3))), body = Math.max(2, Math.round(ih * (elk ? 0.28 : 0.4)));
    const b1 = ih - leg, b0 = b1 - body, hx = 0, bodyX0 = elk ? 2 : 1;
    // Body, lit along its back.
    for (let y = b0; y < b1; y++) for (let x = bodyX0; x < iw; x++) {
      if ((y === b0 || y === b1 - 1) && x === iw - 1 && body > 2) continue;
      g.set(x, y, y === b0 ? ramp[0] : y === b1 - 1 ? ramp[2] : ramp[1]);
    }
    // Legs: a front and a hind pair, dark.
    for (let y = b1; y < ih; y++) for (const x of [bodyX0, bodyX0 + 1, iw - 2, iw - 1].filter((_, i) => i % 2 === 0 || c >= 9)) g.set(x, y, ramp[2]);
    if (elk) {
      // A neck rising to the head at the front, the antlers above it.
      const top = Math.round(ih * 0.32);
      for (let y = top; y < b0 + 1; y++) g.set(bodyX0, y, ramp[0]);
      g.set(hx, top, ramp[1]); g.set(hx + 1, top, ramp[0]);
      const ay = top - 1, spread = Math.max(1, Math.round(c / 4));
      for (let k = 0; k <= ay; k++) {
        g.set(hx + 1 + Math.min(k, spread), ay - k, ANTLER[1]);
        g.set(Math.max(0, hx + 1 - Math.min(k, spread)), ay - k, ANTLER[0]);
      }
      if (c >= 8) g.set(hx + 1, ay - 1, ANTLER[1]);
    } else {
      // The head held low at the front, an ear up, the tail out behind.
      g.rect(hx, b0, 2, Math.min(2, body), ramp[0]);
      g.set(hx + 1, b0 - 1, ramp[1]);
      g.set(iw - 1, b0 - 1, ramp[1]);
      if (c >= 7) g.set(hx, b0, GEM[1]);
    }
  });
}

function altar(c: number): Icon {
  const iw = c >= 8 ? 4 : 3, ih = Math.round(c * 1.5) - 1;
  return outlined(iw, ih, g => {
    // A stone post on a broad foot, the violet light of the altar's gem on top.
    g.rect(0, ih - 1, iw, 1, POST[2]);
    for (let y = 2; y < ih - 1; y++) for (let x = iw === 4 ? 1 : 0; x < (iw === 4 ? 3 : 3); x++) g.set(x, y, x === (iw === 4 ? 1 : 0) ? POST[1] : y % 4 === 0 ? POST[3] : POST[2]);
    if (iw === 3) for (let y = 2; y < ih - 1; y++) { g.set(0, y, POST[0]); g.set(1, y, POST[1]); g.set(2, y, POST[2]); }
    const gx = Math.floor((iw - 1) / 2);
    g.set(gx, 0, VIOLET[1]); g.set(gx, 1, VIOLET[2]);
    if (iw === 4) { g.set(gx + 1, 0, VIOLET[2]); g.set(gx + 1, 1, VIOLET[2]); g.set(gx, 0, VIOLET[0]); }
  });
}

const cache = new Map<string, Icon>();

/** The icon for a camp type (cambc::camp_type order's names) or 'altar', at `c` art pixels a map tile; clusters in variant `v` (0 to 3). */
export function icon(kind: string, c: number, v = 0): Icon {
  const key = `${kind}:${c}:${v}`;
  let i = cache.get(key);
  if (!i) {
    i = kind === 'gem_cluster' ? gemCluster(c, v) : kind === 'gold_cluster' ? goldCluster(c, v) : kind === 'monolith' ? monolith(c)
      : kind === 'golem' ? golem(c) : kind === 'wolf' ? beast(c, false) : kind === 'elk' ? beast(c, true) : altar(c);
    cache.set(key, i);
  }
  return i;
}
