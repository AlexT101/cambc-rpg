import { ART_RES, type LandMask } from './landmask';
import { Tile, type World } from './world';

export interface BakedGround {
  canvas: HTMLCanvasElement;
  /** Texture pixels per tile; the image spans the world's full tile grid. */
  texelsPerTile: number;
}

/** The coast's outermost pixel, darkened. */
const RIM = 0.62;

/** Bump when the bake or the coastline cut changes, so stale pre-baked images are ignored. */
const BAKE_VERSION = 2;

/** A key for the ground image: the island, the palette and the resolution (FNV-1a). */
export function groundKey(world: World, palette: Record<string, number | boolean>, resolution: number): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => { h ^= v & 255; h = Math.imul(h, 0x01000193); };
  for (const c of `${BAKE_VERSION}|${resolution}|${world.width}x${world.height}|${JSON.stringify(palette)}`) mix(c.charCodeAt(0));
  for (let i = 0; i < world.tiles.length; i++) mix(world.tiles[i]);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The ground pre-baked by `npm run bake` (public/baked/ground-KEY.webp), if there is one. */
export async function loadBakedGround(world: World, key: string): Promise<BakedGround | null> {
  const response = await fetch(`/baked/ground-${key}.webp`);
  if (!response.ok || !response.headers.get('content-type')?.includes('image')) return null;
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  return { canvas, texelsPerTile: bitmap.width / world.width };
}

/**
 * Paints the ground with the official visualiser's own baker (public/vendor/ground.worker.js): noise-painted
 * grass, flowers and dirt paths worn along the free space between walls.
 */
export async function bakeGround(world: World, land: LandMask, palette: Record<string, number | boolean>, resolution = 100): Promise<BakedGround> {
  // The baker wants two tiles of padding around the board, origin at the padded corner's tile edge.
  const pad = 2;
  const tilesX = world.width + 2 * pad, tilesY = world.height + 2 * pad;
  const kind = new Uint8Array(tilesX * tilesY);
  const cells = new Uint8Array(tilesX * tilesY);
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    const t = world.at(x, y);
    const i = (y + pad) * tilesX + (x + pad);
    // Paint a tile's width past the coast too: the smoothed outline bulges into it in places.
    if (t === Tile.Void && land.sample(x + 0.5, y + 0.5) < 0.2) continue;
    kind[i] = t === Tile.Wall ? 1 : t === Tile.Bush ? 2 : 0;
    cells[i] = 1;
  }
  const terrain = { originX: -0.5 - pad, originY: -0.5 - pad, tilesX, tilesY, kind, cells };

  const worker = new Worker('/vendor/ground.worker.js');
  const result = await new Promise<{ pixels: { width: number; height: number; data: Uint8Array }; texelsPerTile: number }>((resolve, reject) => {
    worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data));
    worker.onerror = e => reject(new Error(e.message));
    worker.postMessage({ id: 1, terrain, palette, resolution });
  });
  worker.terminate();

  const { width, height, data } = result.pixels;
  const tpt = result.texelsPerTile;
  // Cut the island out along the coastline on the art-pixel grid, darkening the outermost pixel where the coast
  // faces north, east or west; south-facing coast runs on into the cliff's grass lip.
  const R = ART_RES, AW = world.width * R, AH = world.height * R;
  const art = land.raster(world.width, world.height);
  const solid = (ax: number, ay: number) => ax >= 0 && ay >= 0 && ax < AW && ay < AH && art[ay * AW + ax] === 1;
  for (let py = 0; py < height; py++) {
    const ay = Math.floor(((py + 0.5) / tpt) * R);
    for (let px = 0; px < width; px++) {
      const ax = Math.floor(((px + 0.5) / tpt) * R);
      const i = (py * width + px) * 4;
      if (!solid(ax, ay)) { data[i + 3] = 0; continue; }
      if (!solid(ax - 1, ay) || !solid(ax + 1, ay) || !solid(ax, ay - 1)) {
        data[i] *= RIM; data[i + 1] *= RIM; data[i + 2] *= RIM * 1.08;
      }
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const image = new ImageData(new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength), width, height);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return { canvas, texelsPerTile: tpt };
}
