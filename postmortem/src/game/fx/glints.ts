import { Sprite, Texture } from 'pixi.js';
import type { Frame } from '../atlas';
import { B } from '../foliage';
import type { FxFrame, FxHost, FxModule, FxUnit } from './index';
import { pixelTexture, setPixel } from './pixel';
import { packTextures } from '../sheet';

/** World pixels per sprite pixel: characters are drawn at 40 to the tile. */
const SPX = B / 40;
const SHINY: Record<string, number> = { 'gem-cluster': 0xffc4f0, 'gold-cluster': 0xfff0b0, altar: 0xe8d4ff, monolith: 0xcfe0ff };

const glintSheets = new Map<number, Texture[]>();

/** A glint's frames, grown and shrunk: a point, a small cross, a long four-point star; made once a tint. */
export function glintFrames(tint: number): Texture[] {
  let frames = glintSheets.get(tint);
  if (!frames) glintSheets.set(tint, (frames = paintGlint(tint)));
  return frames;
}

function paintGlint(tint: number): Texture[] {
  const point = pixelTexture(7, 7, img => setPixel(img, 3, 3, 0xffffff));
  const small = pixelTexture(7, 7, img => {
    setPixel(img, 3, 3, 0xffffff);
    for (const [x, y] of [[2, 3], [4, 3], [3, 2], [3, 4]]) setPixel(img, x, y, tint);
  });
  const big = pixelTexture(7, 7, img => {
    setPixel(img, 3, 3, 0xffffff);
    for (const [x, y] of [[2, 3], [4, 3], [3, 2], [3, 4]]) setPixel(img, x, y, 0xffffff);
    for (const [x, y] of [[1, 3], [5, 3], [3, 1], [3, 5]]) setPixel(img, x, y, tint);
    for (const [x, y] of [[0, 3], [6, 3], [3, 0], [3, 6]]) setPixel(img, x, y, tint, 120);
  });
  // On one sheet, so stepping through them never rebuilds the draw order.
  return packTextures([point, small, big, big, small, point]);
}

/** Opaque pixels in the top two thirds of a frame, where light catches a crystal's facets. */
export function facets(frame: Frame): [number, number][] {
  const src = frame.texture.source, f = frame.texture.frame;
  const c = document.createElement('canvas');
  c.width = f.width;
  c.height = f.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src.resource as CanvasImageSource, f.x, f.y, f.width, f.height, 0, 0, f.width, f.height);
  const d = ctx.getImageData(0, 0, f.width, f.height).data, out: [number, number][] = [];
  let top = f.height;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (d[(y * f.width + x) * 4 + 3] > 200) top = Math.min(top, y);
  const cut = top + (frame.anchorY - top) * 0.66;
  for (let y = top; y < cut; y++) for (let x = 0; x < f.width; x++) {
    const i = (y * f.width + x) * 4;
    // Bright pixels only: the facets already lit.
    if (d[i + 3] > 200 && d[i] + d[i + 1] + d[i + 2] > 360) out.push([x - frame.anchorX, y - frame.anchorY]);
  }
  return out;
}

/** Star glints flashing on the facets of gem and gold clusters, the altar's crystal and the monolith. */
export function glints(host: FxHost): FxModule {
  const sources = host.units().filter(u => SHINY[u.name]).map(u => {
    const frame = host.atlases.sprite('characters', u.name, 0);
    return { u, points: facets(frame), frames: glintFrames(SHINY[u.name]), next: Math.random() * 2 };
  }).filter(s => s.points.length);
  const live: { s: Sprite; u: FxUnit; frames: Texture[]; age: number; dx: number; dy: number }[] = [];

  return {
    update(f: FxFrame) {
      const v = f.view;
      for (const src of sources) {
        const { u } = src;
        if (u.x < v.x0 || u.x > v.x1 || u.y < v.y0 || u.y > v.y1) continue;
        src.next -= f.dt;
        if (src.next > 0) continue;
        src.next = 1.4 + Math.random() * 3;
        if (!host.visible(Math.floor(u.x / B), Math.floor(u.y / B)) || u.body.alpha < 1 || !u.body.visible) continue;
        const [px, py] = src.points[Math.floor(Math.random() * src.points.length)];
        const s = new Sprite(src.frames[0]);
        s.anchor.set(0.5);
        s.scale.set(SPX);
        s.blendMode = 'add';
        host.layers.sorted.addChild(s);
        live.push({ s, u, frames: src.frames, age: 0, dx: px * SPX, dy: py * SPX });
      }
      for (let i = live.length - 1; i >= 0; i--) {
        const g = live[i];
        g.age += f.dt;
        const k = Math.floor(g.age / 0.07);
        if (k >= g.frames.length) { g.s.destroy(); live.splice(i, 1); continue; }
        g.s.texture = g.frames[k];
        // Rides the body, so the altar's glint floats with its crystal.
        const body = g.u.body;
        g.s.position.set(body.position.x + g.dx + SPX / 2, body.position.y + g.dy + SPX / 2);
        g.s.zIndex = g.u.y + 2;
      }
    },
  };
}
