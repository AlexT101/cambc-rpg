import { CanvasSource, Rectangle, Texture } from 'pixi.js';

/**
 * Small canvases packed into one texture, so sprites drawn from them batch together and swapping one for another
 * (an animation's frames) leaves the batch as it is rather than rebuilding the draw order. Each is copied as drawn,
 * premultiplied pixels and all, inside a border repeating its edge texels: a sample at its very edge, which a texture
 * of its own clamps to that edge, reads the same texel, so it draws exactly as it did alone.
 */
export class Sheet {
  private items: { src: HTMLCanvasElement; x: number; y: number }[] = [];

  /** Adds a canvas; its texture comes from `build`, at the same index. */
  add(src: HTMLCanvasElement): number {
    this.items.push({ src, x: 0, y: 0 });
    return this.items.length - 1;
  }

  /**
   * Packs on shelves into a power-of-two canvas (so a texel's edge falls exactly on a texture coordinate) and
   * returns the textures, nearest sampled.
   */
  build(): Texture[] {
    const items = this.items;
    if (!items.length) return [];
    const area = items.reduce((a, it) => a + (it.src.width + 2) * (it.src.height + 2), 0);
    const widest = Math.max(...items.map(it => it.src.width + 2));
    let W = pow2(Math.max(widest, Math.sqrt(area)));
    // Tallest first, so a shelf wastes little.
    const order = items.map((_, i) => i).sort((a, b) => items[b].src.height - items[a].src.height || a - b);
    let H = 0;
    for (;;) {
      let x = 0, y = 0, shelf = 0;
      for (const i of order) {
        const w = items[i].src.width + 2, h = items[i].src.height + 2;
        if (x + w > W) { y += shelf; x = 0; shelf = 0; }
        items[i].x = x + 1;
        items[i].y = y + 1;
        x += w;
        shelf = Math.max(shelf, h);
      }
      H = y + shelf;
      if (H <= W * 2) break;
      W *= 2;
    }
    const c = document.createElement('canvas');
    c.width = W;
    c.height = pow2(H);
    const ctx = c.getContext('2d')!;
    for (const { src, x, y } of items) {
      const w = src.width, h = src.height;
      ctx.drawImage(src, x, y);
      // The border: edges, then corners.
      ctx.drawImage(src, 0, 0, w, 1, x, y - 1, w, 1);
      ctx.drawImage(src, 0, h - 1, w, 1, x, y + h, w, 1);
      ctx.drawImage(src, 0, 0, 1, h, x - 1, y, 1, h);
      ctx.drawImage(src, w - 1, 0, 1, h, x + w, y, 1, h);
      ctx.drawImage(src, 0, 0, 1, 1, x - 1, y - 1, 1, 1);
      ctx.drawImage(src, w - 1, 0, 1, 1, x + w, y - 1, 1, 1);
      ctx.drawImage(src, 0, h - 1, 1, 1, x - 1, y + h, 1, 1);
      ctx.drawImage(src, w - 1, h - 1, 1, 1, x + w, y + h, 1, 1);
    }
    const source = new CanvasSource({ resource: c, scaleMode: 'nearest' });
    return items.map(({ src, x, y }) => new Texture({ source, frame: new Rectangle(x, y, src.width, src.height) }));
  }
}

function pow2(n: number) { return 2 ** Math.ceil(Math.log2(Math.max(1, n))); }

/** Textures, or arrays of them nested to any depth. */
type Deep = Texture | readonly Deep[];

/**
 * Textures each drawn from a canvas of its own (nested in arrays as deep as need be), as one sheet: the same frames
 * in the same arrays, sharing one source. Any not from a whole canvas of its own is returned as it was.
 */
export function packTextures<T extends Deep>(textures: T): T {
  const sheet = new Sheet(), at = new Map<Texture, number>();
  const add = (t: Deep) => {
    if (!(t instanceof Texture)) { t.forEach(add); return; }
    const r = t.source.resource;
    if (at.has(t) || !(r instanceof HTMLCanvasElement) || t.frame.x || t.frame.y || t.frame.width !== r.width || t.frame.height !== r.height) return;
    at.set(t, sheet.add(r));
  };
  add(textures);
  const packed = sheet.build();
  const map = (t: Deep): Deep => t instanceof Texture ? (at.has(t) ? packed[at.get(t)!] : t) : t.map(map);
  return map(textures) as T;
}
