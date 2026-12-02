/**
 * The official visualiser's art and ground baker, copied out of the local cambc install by `npm run extract`.
 * Imported rather than served from public/, so the build gives each file a hashed name and the site can let
 * browsers cache them for good (vercel.json).
 */
import atlasData from './atlas.json?url';
import groundWorker from './ground.worker.js?url';

const sheets = import.meta.glob<string>('./*.png', { query: '?url', import: 'default', eager: true });

/** atlas.json: the atlases' descriptors, the sprite map, the ground palette and the bush constants. */
export const ATLAS_DATA_URL = atlasData;
/** The visualiser's ground baker, a classic worker script. */
export const GROUND_WORKER_URL = groundWorker;

/** The URL of a sheet by its name in atlas.json (`characters-atlas`, `shrubs`, `ability-atlas`, ...). */
export function sheetUrl(name: string): string {
  const url = sheets[`./${name}.png`];
  if (!url) throw new Error(`no visualiser sheet ${name}.png`);
  return url;
}
