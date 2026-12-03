import { ART_RES, CLIFF_ROWS, type LandMask } from './landmask';
import { hash, rng } from './noise';
import { Tile, type Island, type World } from './world';
import { GROUND_WORKER_URL } from '../visualiser';

export interface BakedGround {
  /** A pre-baked image is uploaded as decoded, with no copy through a 2D canvas. */
  image: HTMLCanvasElement | ImageBitmap;
  /** Texture pixels per tile; the image spans its island's tile rectangle. */
  texelsPerTile: number;
}

/** The coast's outermost pixel, darkened: less where it faces east, where the baker lights the grass brightest. */
const RIM = 0.62;
const RIM_EAST = 0.74;

/**
 * Bump when anything but the key's own inputs changes a bake's pixels (the coastline cut, the worker, the colour
 * snapping), then rebake and delete the old images: the live site caches /baked/ for a year by name (vercel.json),
 * so a changed image under an unchanged key would stay stale for returning visitors.
 */
const BAKE_VERSION = 8;

/** A key for an island's ground image: its place, tiles and palette, and the resolution (FNV-1a). */
export function groundKey(world: World, island: Island, resolution: number): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => { h ^= v & 255; h = Math.imul(h, 0x01000193); };
  const { x0, y0, width, height, theme } = island;
  for (const c of `${BAKE_VERSION}|${resolution}|${width}x${height}@${x0},${y0}|${JSON.stringify(theme.palette)}|${JSON.stringify(world.seams)}|${world.origin.x},${world.origin.y}`) mix(c.charCodeAt(0));
  for (let y = y0; y < y0 + height; y++) for (let x = x0; x < x0 + width; x++) mix(world.at(x, y));
  return (h >>> 0).toString(16).padStart(8, '0');
}

const warnedMissing = new Set<string>();

/**
 * The ground pre-baked by `npm run bake` (public/baked/ground-KEY.webp), if there is one and it loads; else null, to bake
 * live. A download or decode that fails is tried once more, past the browser's cache: a live bake is slow, and needs
 * WebGL2 in a worker, which not every browser has.
 */
export async function loadBakedGround(island: Island, key: string): Promise<BakedGround | null> {
  for (let tries = 1; ; tries++) {
    try {
      const response = await fetch(`/baked/ground-${key}.webp`, tries > 1 ? { cache: 'reload' } : {});
      // The dev server answers a missing file with the page itself.
      if (response.status === 404 || (response.ok && !response.headers.get('content-type')?.includes('image'))) {
        // A key no bake matches: its terrain changed since `npm run bake`, so it is painted live on every load.
        // Once per key, however many games a page starts.
        if (!warnedMissing.has(key)) {
          warnedMissing.add(key);
          console.warn(`no baked ground for island ${island.name} (ground-${key}.webp), baking live: rerun npm run bake and delete the stale image`);
        }
        return null;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // The image's own values, as the sprites' are uploaded: Chrome writes the bakes with an sRGB profile, which a
      // colour-managed browser would otherwise convert (on a wide-gamut display, shifting the greens off the sprites').
      // Every pixel is opaque or transparent black, so premultiplying changes none.
      const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
      return { image: bitmap, texelsPerTile: bitmap.width / island.width };
    } catch (e) {
      if (tries < 2) continue;
      console.warn('baked ground failed to load, baking live', e);
      return null;
    }
  }
}

export function toCanvas(image: HTMLCanvasElement | ImageBitmap): HTMLCanvasElement {
  if (image instanceof HTMLCanvasElement) return image;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')!.drawImage(image, 0, 0);
  return canvas;
}

/**
 * Paints an island's ground with the official visualiser's own baker (src/visualiser/ground.worker.js):
 * noise-painted grass, flowers and dirt paths worn along the free space between walls, in the island's theme. Where
 * the baker can't run (it needs WebGL2 on a worker's OffscreenCanvas, and a context that isn't lost while it reads the
 * image back), the island is plain grass instead, cut to the same coast: flat, but the game plays. `npm run bake`
 * fails on the warning rather than save it.
 */
export async function bakeGround(world: World, land: LandMask, island: Island, resolution = 100): Promise<BakedGround> {
  try {
    return await paintGround(world, land, island, resolution);
  } catch (e) {
    // scripts/bake/bake.mjs refuses to save a bake on the words "plain ground", and checks they are still here.
    console.warn(`painting the ground of island ${island.name} failed, so it is plain ground`, e);
    const { grass } = island.theme.palette, cut = groundCut(world, land, island);
    const flat = new Float32Array(cut.AW * cut.AH * 3);
    for (let i = 0; i < cut.AW * cut.AH; i++) { flat[i * 3] = (grass >> 16) & 255; flat[i * 3 + 1] = (grass >> 8) & 255; flat[i * 3 + 2] = grass & 255; }
    return groundImage(flat, cut);
  }
}

/**
 * The board the visualiser's baker paints. The baker wants two tiles of padding around the board, origin at the padded
 * corner's tile edge. Its noise is in world coordinates (from `World.origin`), so islands baked apart don't repeat
 * each other. Exported, with `groundCut`, for scripts/bake/bakecheck.mjs: both read land the key doesn't hash.
 */
export function bakerTerrain(world: World, land: LandMask, island: Island) {
  const pad = 2, { x0, y0 } = island;
  const tilesX = island.width + 2 * pad, tilesY = island.height + 2 * pad;
  const kind = new Uint8Array(tilesX * tilesY);
  const cells = new Uint8Array(tilesX * tilesY);
  for (let y = 0; y < island.height; y++) for (let x = 0; x < island.width; x++) {
    const t = world.at(x0 + x, y0 + y);
    const i = (y + pad) * tilesX + (x + pad);
    // Paint a tile's width past the coast too: the smoothed outline bulges into it in places.
    if (t === Tile.Void && land.sample(x0 + x + 0.5, y0 + y + 0.5) < 0.2) continue;
    kind[i] = t === Tile.Wall ? 1 : t === Tile.Bush ? 2 : 0;
    cells[i] = 1;
  }
  return { originX: x0 - world.origin.x - 0.5 - pad, originY: y0 - world.origin.y - 0.5 - pad, tilesX, tilesY, kind, cells };
}

/**
 * How long the ground worker may take to answer before it is stopped and the island drawn as plain ground. Without a
 * limit, a worker that never answers (a hung driver, a script that loaded but never replies) would leave the load on
 * "Painting island…" for good. It is generous: a live bake happens only when an island's bake is missing or fails to
 * load (in dev, also every island under ?rebake, as `npm run bake -- --force` paints them), and for the Combat Arena's
 * sets, which are small; the worker sends no progress to tell slow from stuck, and a slow device legitimately takes
 * many seconds over a big island; plain ground after a long wait beats no game. Counted only while the page is shown,
 * from when it is last shown: a browser may freeze a hidden page's worker, and its overdue timer would fire on return.
 */
const GROUND_WORKER_TIMEOUT = 30_000;
/** A worker timed out: the rest of the page's paints go straight to plain ground rather than wait it out again each. */
let workerHung = false;

async function paintGround(world: World, land: LandMask, island: Island, resolution: number): Promise<BakedGround> {
  if (workerHung) throw new Error('ground worker: an earlier one never answered');
  const { x0, y0 } = island, terrain = bakerTerrain(world, land, island);
  const palette = island.theme.palette;

  const worker = new Worker(GROUND_WORKER_URL);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let arm = () => {};
  let result: { pixels: { width: number; height: number; data: Uint8Array }; texelsPerTile: number };
  try {
    result = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data));
      // An error event carries no message when the script itself didn't load.
      worker.onerror = e => reject(new Error(`ground worker: ${e.message || `${GROUND_WORKER_URL} failed to load`}`));
      worker.onmessageerror = () => reject(new Error('ground worker: its result could not be read'));
      arm = () => {
        clearTimeout(timer);
        timer = document.hidden ? undefined : setTimeout(() => {
          workerHung = true;
          reject(new Error(`ground worker: no answer in ${GROUND_WORKER_TIMEOUT / 1000} s`));
        }, GROUND_WORKER_TIMEOUT);
      };
      document.addEventListener('visibilitychange', arm);
      arm();
      worker.postMessage({ id: 1, terrain, palette, resolution });
    });
  } finally {
    document.removeEventListener('visibilitychange', arm);
    clearTimeout(timer);
    // Also stops a worker that timed out, so a late answer never arrives.
    worker.terminate();
  }

  const { width, height, data } = result.pixels;
  // A WebGL context lost before the read back reads nothing, leaving the image all zeros, and no error.
  if (!data.some(v => v)) throw new Error('ground worker: the image came back blank (its WebGL context lost?)');
  const tpt = result.texelsPerTile;
  const R = ART_RES, AW = island.width * R, AH = island.height * R;
  // The worker paints at up to twice the art grid. Each art pixel keeps the one of its texels that stands out most
  // from the texels round it, so the grass's one-texel strokes survive as one-pixel strokes rather than averaging
  // away; the result is then snapped to a small palette fitted to the image, so it steps in flat colours.
  const lum = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) lum[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
  const rgb = new Float32Array(AW * AH * 3);
  const span = (a: number, size: number) => {
    const lo = Math.min(size - 1, Math.floor((a * tpt) / R));
    return [lo, Math.max(lo + 1, Math.min(size, Math.floor(((a + 1) * tpt) / R)))];
  };
  for (let ay = 0; ay < AH; ay++) {
    const [ty0, ty1] = span(ay, height), [my0] = span(ay - 1, height), [, my2] = span(ay + 1, height);
    for (let ax = 0; ax < AW; ax++) {
      const [tx0, tx1] = span(ax, width), [mx0] = span(ax - 1, width), [, mx2] = span(ax + 1, width);
      let around = 0, n = 0;
      for (let ty = Math.max(0, my0); ty < my2; ty++) for (let tx = Math.max(0, mx0); tx < mx2; tx++) { around += lum[ty * width + tx]; n++; }
      around /= n;
      let best = ty0 * width + tx0, far = -1;
      for (let ty = ty0; ty < ty1; ty++) for (let tx = tx0; tx < tx1; tx++) {
        const d = Math.abs(lum[ty * width + tx] - around);
        if (d > far) { far = d; best = ty * width + tx; }
      }
      const o = (ay * AW + ax) * 3;
      rgb[o] = data[best * 4]; rgb[o + 1] = data[best * 4 + 1]; rgb[o + 2] = data[best * 4 + 2];
    }
  }

  const cut = groundCut(world, land, island);
  const flowers = palette.flowers ? [palette.flowerA, palette.flowerB] : [];
  const { out: flat, assign } = quantize(rgb, cut.owned, PALETTE_SIZE, flowers);
  shadeFlowers(flat, assign, AW, AH, PALETTE_SIZE, x0 * R, y0 * R);
  return groundImage(flat, cut);
}

/** An island's art pixels on land (`solid`, in the island's art pixels, any of the world's), and those it owns. */
export interface GroundCut { AW: number; AH: number; solid: (ax: number, ay: number) => boolean; owned: Uint8Array }

export function groundCut(world: World, land: LandMask, island: Island): GroundCut {
  const R = ART_RES, { x0, y0 } = island, AW = island.width * R, AH = island.height * R;
  const WW = world.width * R, art = land.raster(0, 0, world.width, world.height + CLIFF_ROWS);
  const solid = (ax: number, ay: number) => {
    const wx = ax + x0 * R, wy = ay + y0 * R;
    return wx >= 0 && wy >= 0 && wx < WW && art[wy * WW + wx] === 1;
  };
  // The texture is cut to the art-pixel coastline, and to the pixels this island owns across a land bridge.
  const owned = new Uint8Array(AW * AH);
  for (let ay = 0; ay < AH; ay++) for (let ax = 0; ax < AW; ax++)
    owned[ay * AW + ax] = +(solid(ax, ay) && world.islandAt(x0 + (ax + 0.5) / R, y0 + (ay + 0.5) / R) === island);
  return { AW, AH, solid, owned };
}

/** The ground's image: `flat` (RGB, an art pixel each) on the pixels the island owns, its coast's rim darkened. */
function groundImage(flat: Float32Array, { AW, AH, solid, owned }: GroundCut): BakedGround {
  // Darken the coast's outermost pixel where it faces north, east or west; south-facing coast runs on into the
  // cliff's grass lip.
  const pixels = new Uint8ClampedArray(AW * AH * 4);
  for (let ay = 0; ay < AH; ay++) for (let ax = 0; ax < AW; ax++) {
    const i = ay * AW + ax;
    if (!owned[i]) continue;
    const rim = !solid(ax - 1, ay) || !solid(ax, ay - 1) ? RIM : !solid(ax + 1, ay) ? RIM_EAST : 1;
    pixels[i * 4] = flat[i * 3] * rim; pixels[i * 4 + 1] = flat[i * 3 + 1] * rim; pixels[i * 4 + 2] = flat[i * 3 + 2] * Math.min(1, rim * 1.08);
    pixels[i * 4 + 3] = 255;
  }
  const canvas = document.createElement('canvas');
  canvas.width = AW;
  canvas.height = AH;
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, AW, AH), 0, 0);
  return { image: canvas, texelsPerTile: ART_RES };
}

/** A flower's light: its exposed top and right edges brighten, bottom and left darken, and each pixel varies a little. */
const FLOWER_LIGHT = 0.15;
const FLOWER_JITTER = 0.06;

/**
 * Shades the flowers, which quantize to one flat colour each, so every 2x2 or 3x3 flower doesn't read as a block.
 * Flower pixels are those in the clusters from `first` on; (ox, oy) puts the jitter in world art pixels.
 */
function shadeFlowers(flat: Float32Array, assign: Int32Array, w: number, h: number, first: number, ox: number, oy: number) {
  const flower = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && assign[y * w + x] >= first;
  const shade = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!flower(x, y)) continue;
    const light = +!flower(x, y - 1) + +!flower(x + 1, y) * 0.5 - +!flower(x, y + 1) - +!flower(x - 1, y) * 0.5;
    shade[y * w + x] = 1 + light * FLOWER_LIGHT + (hash(ox + x, oy + y, 0xf10) - 0.5) * 2 * FLOWER_JITTER;
  }
  for (let i = 0; i < w * h; i++) if (shade[i]) for (let j = 0; j < 3; j++) flat[i * 3 + j] = Math.min(255, Math.round(flat[i * 3 + j] * shade[i]));
}

/** Colours in each island's ground palette. */
const PALETTE_SIZE = 20;

/** sRGB (0-255) to OKLab, where distances track perceived difference. */
function oklab(r: number, g: number, b: number, out: Float32Array, o: number) {
  const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const R = lin(r), G = lin(g), B = lin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  out[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

/**
 * Snaps every masked pixel to the nearest of `seeds` colours found by k-means in OKLab over a sample of them, plus one
 * started at each of `keep` (0xRRGGBB), whose clusters come last in `assign`. Each colour is the mean of the pixels
 * it took, so the palette is the image's own.
 */
function quantize(rgb: Float32Array, mask: Uint8Array, seeds: number, keep: number[]): { out: Float32Array; assign: Int32Array } {
  const n = mask.length, lab = new Float32Array(n * 3), out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) if (mask[i]) oklab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], lab, i * 3);
  const sample: number[] = [];
  for (let i = 0, step = Math.max(1, Math.floor(n / 80000)); i < n; i += step) if (mask[i]) sample.push(i);
  if (!sample.length) return { out, assign: new Int32Array(n).fill(-1) };
  const k = seeds + keep.length, cent = new Float32Array(k * 3);
  const d2 = (i: number, c: number) => {
    const a = lab[i * 3] - cent[c * 3], b = lab[i * 3 + 1] - cent[c * 3 + 1], d = lab[i * 3 + 2] - cent[c * 3 + 2];
    return a * a + b * b + d * d;
  };
  const nearest = (i: number) => {
    let best = 0, bd = Infinity;
    for (let c = 0; c < k; c++) { const d = d2(i, c); if (d < bd) { bd = d; best = c; } }
    return best;
  };
  // k-means++ seeding on a fixed sequence, so a rebake reproduces the image.
  const rand = rng(0x5eed);
  const far = new Float32Array(sample.length).fill(Infinity);
  for (let c = 0; c < seeds; c++) {
    let pick = sample[0];
    if (c) {
      let r = rand() * far.reduce((a, v) => a + v, 0);
      for (let j = 0; j < sample.length; j++) if ((r -= far[j]) <= 0) { pick = sample[j]; break; }
    }
    cent.set(lab.subarray(pick * 3, pick * 3 + 3), c * 3);
    for (let j = 0; j < sample.length; j++) far[j] = Math.min(far[j], d2(sample[j], c));
  }
  // Flowers are a few pixels in a thousand: k-means++ seeds one only by luck, and without it they turn grey.
  keep.forEach((c, i) => oklab((c >> 16) & 255, (c >> 8) & 255, c & 255, cent, (seeds + i) * 3));
  for (let iter = 0; iter < 12; iter++) {
    const sum = new Float64Array(k * 4);
    for (const i of sample) {
      const c = nearest(i);
      for (let j = 0; j < 3; j++) sum[c * 4 + j] += lab[i * 3 + j];
      sum[c * 4 + 3]++;
    }
    for (let c = 0; c < k; c++) if (sum[c * 4 + 3]) for (let j = 0; j < 3; j++) cent[c * 3 + j] = sum[c * 4 + j] / sum[c * 4 + 3];
  }
  const assign = new Int32Array(n).fill(-1), colour = new Float64Array(k * 4);
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const c = (assign[i] = nearest(i));
    for (let j = 0; j < 3; j++) colour[c * 4 + j] += rgb[i * 3 + j];
    colour[c * 4 + 3]++;
  }
  for (let i = 0; i < n; i++) {
    const c = assign[i];
    if (c >= 0) for (let j = 0; j < 3; j++) out[i * 3 + j] = Math.round(colour[c * 4 + j] / colour[c * 4 + 3]);
  }
  return { out, assign };
}
