import { Assets, Rectangle, Texture } from 'pixi.js';
import { ATLAS_DATA_URL, sheetUrl } from '../visualiser';

interface Row { count: number; width: number; height: number; anchorX: number; anchorY: number }
interface Descriptor { width: number; height: number; rows: Row[] }
type Cell = [row: number, column: number];
interface SpriteDef { atlas: string; rows: Cell[][] }

export interface AtlasData {
  descriptors: Record<string, Descriptor>;
  sprites: Record<string, Record<string, SpriteDef>>;
  palette: Record<string, number | boolean>;
  constants: Record<string, number>;
}

/** A sprite frame with its anchor (the feet, for characters) in source pixels. */
export interface Frame { texture: Texture; width: number; height: number; anchorX: number; anchorY: number }

export class Atlases {
  private frames = new Map<string, Frame>();
  private constructor(readonly data: AtlasData, private images: Record<string, Texture>) {}

  static async load(): Promise<Atlases> {
    const data: AtlasData = await (await fetch(ATLAS_DATA_URL)).json();
    const names = Object.keys(data.descriptors);
    const textures = await Promise.all(names.map(n => Assets.load<Texture>(sheetUrl(n))));
    const images: Record<string, Texture> = {};
    names.forEach((n, i) => {
      textures[i].source.scaleMode = 'nearest';
      images[n] = textures[i];
    });
    return new Atlases(data, images);
  }

  /** Atlases pack rows top to bottom and frames left to right with no gaps. */
  frame(atlas: string, row: number, column: number): Frame {
    const key = `${atlas}:${row}:${column}`;
    let f = this.frames.get(key);
    if (f) return f;
    const d = this.data.descriptors[atlas];
    let y = 0;
    for (let r = 0; r < row; r++) y += d.rows[r].height;
    const r = d.rows[row];
    const texture = new Texture({
      source: this.images[atlas].source,
      frame: new Rectangle(column * r.width, y, r.width, r.height),
    });
    f = { texture, width: r.width, height: r.height, anchorX: r.anchorX, anchorY: r.anchorY };
    this.frames.set(key, f);
    return f;
  }

  /** A named sprite from the visualiser's sprite map: `animation` picks the row list, `index` the frame. */
  sprite(group: string, name: string, animation = 0, index = 0): Frame {
    const def = this.data.sprites[group]?.[name];
    if (!def) throw new Error(`unknown sprite ${group}/${name}`);
    const [row, column] = def.rows[animation][index];
    return this.frame(def.atlas, row, column);
  }

  /** All frames of one animation row. */
  animation(group: string, name: string, animation = 0): Frame[] {
    const def = this.data.sprites[group][name];
    return def.rows[animation].map(([r, c]) => this.frame(def.atlas, r, c));
  }

  shrubs(): Frame[] {
    return this.data.descriptors.shrubs.rows.map((_, i) => this.frame('shrubs', i, 0));
  }
}
