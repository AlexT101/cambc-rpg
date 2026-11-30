import type { Atlases, Frame } from '../atlas';
import { hash, mixColor, valueNoise } from '../noise';
import { despeckle } from '../pixelart';
import type { Theme } from '../themes';
import { icon } from './icons';
import { CAMP_TYPES, spawnTeam, T, type TableMap } from './map';

/**
 * The map as a miniature on the table: the visualiser's look at `c` art pixels a map tile, on the room's art grid.
 * Ground in the map's theme, walls raised as grey stone blocks with their south face showing, holes as pits into the
 * void with their far lip lit, bushes as tufts of blades in the theme's tint, the spawns as flagstones ringed in
 * each team's colour, and camps and altars as the visualiser's own sprites recut at the table's scale.
 * Lit as the islands are: from the west, the south and above.
 */

/** The visualiser's team colours: ours (team A on the table) blue, theirs red. */
export const TEAM = [0x3388ff, 0xe8534f];
/** The visualiser's stone walls: top, its lit lip and joints, face, face shade. */
export const WALL = { top: 0x6c6c68, lip: 0xa79fb1, face: 0x55545a, shade: 0x3c3b43, joint: 0x8f8999 };
/** The void under a hole, and the cliff of its far side: soil, then rock. */
export const PIT = { void: 0x0d0e12, soil: 0x8a6544, rock: 0x5a5363, deep: 0x2a2731 };
/** Spawn flagstones. */
export const FLAG = { stone: 0x7a7b80, light: 0x9fa7b2, dark: 0x4a4b52 };

const CAMP_SPRITES = ['wolf', 'elk', 'gem-cluster', 'gold-cluster', 'monolith', 'golem-sprite'];

export interface Mini {
  canvas: HTMLCanvasElement;
  /** Rows above map row H - 1's top: what stands above the map's north edge (walls' tops, sprites). */
  top: number;
  cell: number;
}

/** A sprite recut at `scale`: colours by index into its own palette, -1 clear; its anchor (feet). */
interface Cut { w: number; h: number; px: Int32Array; ax: number; ay: number }

export class MiniPainter {
  private cuts = new Map<string, Cut>();
  constructor(private atlases: Atlases) {}

  /**
   * A frame recut at `scale` (each pixel the area-weighted mean of what it covers, solid where at least half is),
   * snapped to the frame's own colours so it keeps the visualiser's palette; its silhouette's edge takes the darkest
   * colour under it, as the sprite's outline does; specks folded into their neighbours.
   */
  private cut(name: string, scale: number): Cut {
    const key = `${name}:${scale}`;
    const known = this.cuts.get(key);
    if (known) return known;
    const frame: Frame = this.atlases.sprite('characters', name, 0);
    const src = frame.texture.source.resource as CanvasImageSource, f = frame.texture.frame;
    const cv = document.createElement('canvas');
    cv.width = f.width; cv.height = f.height;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, f.x, f.y, f.width, f.height, 0, 0, f.width, f.height);
    const d = ctx.getImageData(0, 0, f.width, f.height).data;
    // The frame's palette: its distinct opaque colours.
    const palette: number[] = [], index = new Map<number, number>();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      if (!index.has(c)) { index.set(c, palette.length); palette.push(c); }
    }
    const lum = (c: number) => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11;
    const w = Math.max(1, Math.round(f.width * scale)), h = Math.max(1, Math.round(f.height * scale)), sx = f.width / w, sy = f.height / h;
    const idx = new Int32Array(w * h).fill(-1), darkest = new Int32Array(w * h).fill(-1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let cover = 0, area = 0, r = 0, g = 0, b = 0, dark = -1;
      for (let v = Math.floor(y * sy); v < Math.ceil((y + 1) * sy); v++) for (let u = Math.floor(x * sx); u < Math.ceil((x + 1) * sx); u++) {
        const a = (Math.min(u + 1, (x + 1) * sx) - Math.max(u, x * sx)) * (Math.min(v + 1, (y + 1) * sy) - Math.max(v, y * sy));
        if (a <= 0) continue;
        const i = (v * f.width + u) * 4, al = d[i + 3] / 255;
        area += a; cover += a * al;
        r += a * al * d[i]; g += a * al * d[i + 1]; b += a * al * d[i + 2];
        if (al > 0.5) { const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; if (dark < 0 || lum(c) < lum(palette[dark])) dark = index.get(c)!; }
      }
      if (cover / area < 0.5) continue;
      r /= cover; g /= cover; b /= cover;
      let best = 0, far = Infinity;
      palette.forEach((c, k) => {
        const e = (((c >> 16) & 255) - r) ** 2 * 0.3 + (((c >> 8) & 255) - g) ** 2 * 0.59 + ((c & 255) - b) ** 2 * 0.11;
        if (e < far) { far = e; best = k; }
      });
      idx[y * w + x] = best;
      darkest[y * w + x] = dark;
    }
    const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && idx[y * w + x] >= 0;
    // Below about a dozen pixels across, an outline would be most of the sprite: it keeps its colours instead.
    if (w >= 12 && h >= 12)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
        if (solid(x, y) && !(solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1)) && darkest[y * w + x] >= 0) idx[y * w + x] = darkest[y * w + x];
    if (w * h > 16) despeckle(idx, w, h, 2);
    const px = new Int32Array(w * h).fill(-1);
    for (let i = 0; i < w * h; i++) if (idx[i] >= 0) px[i] = palette[idx[i]];
    const out = { w, h, px, ax: Math.round(frame.anchorX * scale), ay: Math.round(frame.anchorY * scale) };
    this.cuts.set(key, out);
    return out;
  }

  /** The sprite a camp or the altar wears on the table, at `c` art pixels a tile (the visualiser's 40 a tile, recut). */
  sprite(kind: string, c: number): Cut {
    // Clusters and the altar read small on the visualiser's grid: the table gives them a little more.
    const k = kind === 'gem-cluster' || kind === 'gold-cluster' ? 1.15 : kind === 'altar' ? 1.1 : 1;
    return this.cut(kind, (c / 40) * k);
  }

  paint(m: TableMap, theme: Theme, c: number): Mini {
    const { width: W, height: H } = m, wallH = Math.max(2, Math.round(c * 0.45));
    // Headroom for what rises above the north row: walls' tops, tall sprites.
    const top = Math.ceil(c * 1.6), cw = W * c, ch = H * c + top;
    const px = new Int32Array(cw * ch).fill(-1);
    const set = (x: number, y: number, col: number) => { if (x >= 0 && y >= 0 && x < cw && y < ch) px[y * cw + x] = col; };
    const get = (x: number, y: number) => (x >= 0 && y >= 0 && x < cw && y < ch ? px[y * cw + x] : -1);
    const tile = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : m.tiles[y * W + x]);
    /** Screen rows: game row y's top. */
    const rowTop = (y: number) => top + (H - 1 - y) * c;
    const p = theme.palette;

    // The ground: grass in soft patches of its highlight and shade, a little dirt, cut by noise at a map tile's
    // scale and despeckled, so it reads as the islands' meadow at a distance.
    const labels = new Int32Array(cw * H * c);
    for (let y = 0; y < H * c; y++) for (let x = 0; x < cw; x++) {
      const n = valueNoise(x / (c * 1.7), y / (c * 1.7), 311) * 0.65 + valueNoise(x / (c * 0.6), y / (c * 0.6), 312) * 0.35;
      const dirt = valueNoise(x / (c * 3.1), y / (c * 3.1), 313);
      labels[y * cw + x] = dirt > 0.78 ? 3 : n > 0.66 ? 1 : n < 0.3 ? 2 : 0;
    }
    despeckle(labels, cw, H * c, 4);
    const ground = [p.grass, p.highlight, p.shade, p.dirt];
    for (let y = 0; y < H * c; y++) for (let x = 0; x < cw; x++) px[(y + top) * cw + x] = ground[labels[y * cw + x]];

    // Spawns: flagstones, a stone a tile, lit along their north-west edges.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (spawnTeam(m, x, y) < 0) continue;
      const x0 = x * c, y0 = rowTop(y);
      for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) {
        const edge = i === c - 1 || j === c - 1;
        set(x0 + i, y0 + j, edge ? FLAG.dark : i === 0 || j === 0 ? FLAG.light : FLAG.stone);
      }
    }

    // Holes: the void, and under each one's north edge the cliff of its far side catching the light: soil, then rock.
    // None along the map's north edge, where there's no ground beyond for a cliff to fall from.
    const lip = Math.max(1, Math.round(c * 0.3));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (tile(x, y) !== T.hole) continue;
      const x0 = x * c, y0 = rowTop(y), far = y + 1 < H && tile(x, y + 1) !== T.hole;
      for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) {
        let col = PIT.void;
        if (far && j < lip) col = j === 0 ? PIT.soil : PIT.rock;
        else if (far && j < lip + 1) col = PIT.deep;
        set(x0 + i, y0 + j, col);
      }
    }

    // Walls cast a short shadow on the ground east of them, away from the light.
    const shade = Math.max(1, Math.round(c * 0.3));
    for (let y = 0; y < H; y++) for (let x = 0; x < W - 1; x++) {
      const k = tile(x + 1, y);
      if (tile(x, y) !== T.wall || k === T.wall || k === T.hole) continue;
      const x0 = (x + 1) * c, y0 = rowTop(y);
      for (let j = 0; j < c; j++) for (let i = 0; i < shade; i++) set(x0 + i, y0 + j, mixColor(get(x0 + i, y0 + j), 0x101018, 0.35));
    }

    // What stands up, row by row from the north so nearer things cover farther ones.
    const blit = (cut: Cut, fx: number, fy: number) => {
      for (let j = 0; j < cut.h; j++) for (let i = 0; i < cut.w; i++) {
        const col = cut.px[j * cut.w + i];
        if (col >= 0) set(fx - cut.ax + i, fy - cut.ay + j, col);
      }
    };
    const [bushLo, bushHi] = [theme.bushTintMin, theme.bushTintMax];
    for (let y = H - 1; y >= 0; y--) {
      for (let x = 0; x < W; x++) {
        const k = tile(x, y), x0 = x * c, y0 = rowTop(y);
        if (k === T.wall) {
          const up = tile(x, y + 1) === T.wall, down = tile(x, y - 1) === T.wall, west = tile(x - 1, y) === T.wall;
          // The top, raised; lit along its open north and west edges; its south face below it where open.
          for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) {
            const lit = (j === 0 && !up) || (i === 0 && !west);
            set(x0 + i, y0 - wallH + j, lit ? WALL.lip : WALL.top);
          }
          if (!down) for (let j = 0; j < wallH; j++) for (let i = 0; i < c; i++) {
            const course = j > 0 && j % 3 === 0;
            set(x0 + i, y0 + c - wallH + j, j === wallH - 1 ? WALL.shade : course ? WALL.joint : WALL.face);
          }
          continue;
        }
        if (k === T.bush) {
          // A clump: the root colour low, blades in the tint rising past the tile's top, lit on the west.
          for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) set(x0 + i, y0 + j, mixColor(theme.bushBase, bushLo, 0.35 + 0.15 * (j / c)));
          const blades = Math.max(2, Math.floor(c / 2));
          for (let b = 0; b < blades; b++) {
            const bx = x0 + Math.floor(((b + 0.5) * c) / blades), tall = Math.round(c * (0.75 + 0.45 * hash(x * 7 + b, y, 91)));
            const col = mixColor(bushLo, bushHi, b / Math.max(1, blades - 1) < 0.5 ? 0.75 : 0.35);
            for (let j = 0; j < tall; j++) set(bx, y0 + c - 1 - j, j === tall - 1 ? bushHi : col);
          }
          continue;
        }
        // Camps and altars as icons drawn for the cell size, their outlined foot on the tile's bottom row.
        if (k === T.altar) blit(icon('altar', c), x0 + Math.floor(c / 2), y0 + c - 1);
        const camp = m.camps[y * W + x];
        if (camp >= 0) blit(icon(CAMP_TYPES[camp], c, Math.floor(hash(x, y, 17) * 4)), x0 + Math.floor(c / 2), y0 + c - 1);
      }
    }

    // The spawns ringed in their team's colour, a pixel inside their edge.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const team = spawnTeam(m, x, y);
      if (team < 0) continue;
      const x0 = x * c, y0 = rowTop(y), same = (dx: number, dy: number) => spawnTeam(m, x + dx, y + dy) === team;
      for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) {
        const ring = (i === 0 && !same(-1, 0)) || (i === c - 1 && !same(1, 0)) || (j === 0 && !same(0, 1)) || (j === c - 1 && !same(0, -1));
        if (ring) set(x0 + i, y0 + j, TEAM[team]);
        else if ((i === 1 && !same(-1, 0)) || (j === 1 && !same(0, 1))) set(x0 + i, y0 + j, mixColor(get(x0 + i, y0 + j), TEAM[team], 0.45));
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const img = new ImageData(cw, ch);
    for (let i = 0; i < cw * ch; i++) {
      const col = px[i];
      if (col < 0) continue;
      img.data[i * 4] = (col >> 16) & 255; img.data[i * 4 + 1] = (col >> 8) & 255; img.data[i * 4 + 2] = col & 255; img.data[i * 4 + 3] = 255;
    }
    canvas.getContext('2d')!.putImageData(img, 0, 0);
    return { canvas, top, cell: c };
  }
}

/** The camp sprites' names by CAMP_TYPES index, for the table's tokens. */
export const campSprite = (type: (typeof CAMP_TYPES)[number]) => CAMP_SPRITES[CAMP_TYPES.indexOf(type)];
