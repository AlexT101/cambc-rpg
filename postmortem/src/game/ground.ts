import { ART_RES, CLIFF_ROWS, type LandMask } from './landmask';
import { Tile, type Island, type World } from './world';

export interface BakedGround {
  /** A pre-baked image is uploaded as decoded, with no copy through a 2D canvas. */
  image: HTMLCanvasElement | ImageBitmap;
  /** Texture pixels per tile; the image spans its island's tile rectangle. */
  texelsPerTile: number;
}

/** The coast's outermost pixel, darkened: less where it faces east, where the baker lights the grass brightest. */
const RIM = 0.62;
const RIM_EAST = 0.74;

/** Bump when the bake or the coastline cut changes, so stale pre-baked images are ignored. */
const BAKE_VERSION = 3;

/** A key for an island's ground image: its place, tiles and palette, and the resolution (FNV-1a). */
export function groundKey(world: World, island: Island, resolution: number): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => { h ^= v & 255; h = Math.imul(h, 0x01000193); };
  const { x0, y0, width, height, theme } = island;
  for (const c of `${BAKE_VERSION}|${resolution}|${width}x${height}@${x0},${y0}|${JSON.stringify(theme.palette)}`) mix(c.charCodeAt(0));
  for (let y = y0; y < y0 + height; y++) for (let x = x0; x < x0 + width; x++) mix(world.at(x, y));
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The ground pre-baked by `npm run bake` (public/baked/ground-KEY.webp), if there is one. */
export async function loadBakedGround(island: Island, key: string): Promise<BakedGround | null> {
  const response = await fetch(`/baked/ground-${key}.webp`);
  if (!response.ok || !response.headers.get('content-type')?.includes('image')) return null;
  const bitmap = await createImageBitmap(await response.blob());
  return { image: bitmap, texelsPerTile: bitmap.width / island.width };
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
 * Paints an island's ground with the official visualiser's own baker (public/vendor/ground.worker.js):
 * noise-painted grass, flowers and dirt paths worn along the free space between walls, in the island's theme.
 */
export async function bakeGround(world: World, land: LandMask, island: Island, resolution = 100): Promise<BakedGround> {
  // The baker wants two tiles of padding around the board, origin at the padded corner's tile edge. Its noise
  // is in world coordinates, so islands baked apart don't repeat each other.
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
  const terrain = { originX: x0 - 0.5 - pad, originY: y0 - 0.5 - pad, tilesX, tilesY, kind, cells };
  const palette = island.theme.palette;

  const worker = new Worker('/vendor/ground.worker.js');
  const result = await new Promise<{ pixels: { width: number; height: number; data: Uint8Array }; texelsPerTile: number }>((resolve, reject) => {
    worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data));
    worker.onerror = e => reject(new Error(e.message));
    worker.postMessage({ id: 1, terrain, palette, resolution });
  });
  worker.terminate();

  const { width, height, data } = result.pixels;
  const tpt = result.texelsPerTile;
  // Darken the coast's outermost pixel on the art-pixel grid where it faces north, east or west; south-facing coast
  // runs on into the cliff's grass lip. The game cuts the coast with a stencil on the same grid, which stays crisp
  // at any zoom; here one art pixel past it is filled with its neighbour's colour, so filtering never reaches
  // transparent texels inside the cut.
  const R = ART_RES, AW = island.width * R, AH = island.height * R;
  const art = land.raster(x0, y0, island.width, island.height + CLIFF_ROWS);
  const solid = (ax: number, ay: number) => ax >= 0 && ay >= 0 && ax < AW && ay < AH && art[ay * AW + ax] === 1;
  const artX = (px: number) => Math.floor(((px + 0.5) / tpt) * R);
  for (let py = 0; py < height; py++) {
    const ay = artX(py);
    for (let px = 0; px < width; px++) {
      const ax = artX(px), i = (py * width + px) * 4;
      if (!solid(ax, ay)) continue;
      const rim = !solid(ax - 1, ay) || !solid(ax, ay - 1) ? RIM : !solid(ax + 1, ay) ? RIM_EAST : 1;
      data[i] *= rim; data[i + 1] *= rim; data[i + 2] *= Math.min(1, rim * 1.08);
    }
  }
  const step = Math.round(tpt / R);
  for (let py = 0; py < height; py++) {
    const ay = artX(py);
    for (let px = 0; px < width; px++) {
      const ax = artX(px), i = (py * width + px) * 4;
      if (solid(ax, ay)) continue;
      const [dx, dy] = solid(ax + 1, ay) ? [1, 0] : solid(ax - 1, ay) ? [-1, 0] : solid(ax, ay + 1) ? [0, 1] : solid(ax, ay - 1) ? [0, -1] : [0, 0];
      const sx = px + dx * step, sy = py + dy * step;
      if ((!dx && !dy) || sx < 0 || sy < 0 || sx >= width || sy >= height) { data[i + 3] = 0; continue; }
      const j = (sy * width + sx) * 4;
      data[i] = data[j]; data[i + 1] = data[j + 1]; data[i + 2] = data[j + 2]; data[i + 3] = 255;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const image = new ImageData(new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength), width, height);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return { image: canvas, texelsPerTile: tpt };
}
