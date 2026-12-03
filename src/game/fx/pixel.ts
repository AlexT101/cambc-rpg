import { Sprite, Texture, type Renderer } from 'pixi.js';
import { B } from '../foliage';
import { ART_RES } from '../landmask';
import type { SpritePool } from './pool';

/** World pixels per art pixel: the ground's and the cliffs' grid. */
export const PX = B / ART_RES;

/** Snaps a world coordinate to the art-pixel grid. */
export const snap = (v: number) => Math.round(v / PX) * PX;

/** 4x4 ordered-dither thresholds in (0, 1). */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

/** A nearest-sampled texture from a canvas painted by `paint`. */
export function pixelTexture(w: number, h: number, paint: (img: ImageData) => void): Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  paint(img);
  ctx.putImageData(img, 0, 0);
  const t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  return t;
}

/**
 * Sends a texture to the GPU now (its texImage2D), as the first draw that shows it would, so that draw finds it there.
 * A lost context drops it, and the next draw sends it again, as Pixi always does.
 */
export const upload = (renderer: Renderer, t: Texture) => renderer.texture.initSource(t.source);

export function setPixel(img: ImageData, x: number, y: number, rgb: number, a = 255) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data[i] = (rgb >> 16) & 255;
  img.data[i + 1] = (rgb >> 8) & 255;
  img.data[i + 2] = rgb & 255;
  img.data[i + 3] = a;
}

/**
 * A light pool in white, one texel per art pixel: an ellipse `rx` by `ry` art pixels whose falloff is cut into
 * `bands` flat steps, dithered for a texel or two at each step's edge so the steps read as pixel art.
 */
export function glowTexture(rx: number, ry: number, bands = 4, power = 1.6, colors?: ImageData): Texture {
  const w = rx * 2 + 1, h = ry * 2 + 1;
  return pixelTexture(w, h, img => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.hypot((x - rx) / rx, (y - ry) / ry);
      if (d >= 1) continue;
      const v = Math.pow(1 - d, power) * bands;
      const step = Math.floor(v + bayer(x, y) - 0.5);
      if (step <= 0) continue;
      const i = (y * w + x) * 4, rgb = colors ? (colors.data[i] << 16) | (colors.data[i + 1] << 8) | colors.data[i + 2] : 0xffffff;
      setPixel(img, x, y, rgb, Math.round((Math.min(step, bands) / bands) * 255));
    }
  });
}

/**
 * The shadow under a body's feet, one texel per art pixel, white for tinting: an ellipse `rx` by `ry` texels at
 * `alpha`, its outer ring half as dark, the ring's edge dithered.
 */
const feet = new Map<string, Texture>();
export function footTexture(rx: number, ry: number, alpha: number): Texture {
  const key = `${rx},${ry},${alpha}`;
  let t = feet.get(key);
  if (!t) feet.set(key, (t = pixelTexture(2 * rx + 1, 2 * ry + 1, img => {
    for (let y = 0; y <= 2 * ry; y++) for (let x = 0; x <= 2 * rx; x++) {
      const d = Math.hypot((x - rx) / (rx + 0.5), (y - ry) / (ry + 0.5));
      if (d >= 1) continue;
      setPixel(img, x, y, 0xffffff, Math.round(255 * alpha * (d + bayer(x, y) * 0.3 - 0.15 < 0.68 ? 1 : 0.5)));
    }
  })));
  return t;
}
/** A body's foot shadow's radii in art pixels, from its frame's width in character pixels. */
export const footSize = (frameWidth: number) =>
  ({ rx: Math.max(3, Math.round(Math.min(frameWidth * (B / 40) * 0.42, B * 0.55) / PX)), ry: Math.max(2, Math.round((B * 0.16) / PX)) });
/** Where a foot shadow sits from the feet, world pixels: a touch east and south, away from the sun. */
export const FOOT_OFFSET = { x: 0.06, y: 0.02 };

/** A sprite of one art pixel's size per texel, anchored at its centre. */
export function artSprite(texture: Texture, texelsPerArtPixel = 1): Sprite {
  const s = new Sprite(texture);
  s.anchor.set(0.5);
  s.scale.set(PX / texelsPerArtPixel);
  return s;
}

/** A solid square of `n` art pixels; from `pool`, already in its layer, if given. */
export function dot(color: number, n = 1, pool?: SpritePool): Sprite {
  const s = pool ? pool.take(Texture.WHITE) : new Sprite(Texture.WHITE);
  s.tint = color;
  s.setSize(PX * n, PX * n);
  return s;
}

/** Alpha in `steps` flat levels. */
export const stepped = (a: number, steps = 3) => Math.ceil(Math.max(0, Math.min(1, a)) * steps) / steps;
