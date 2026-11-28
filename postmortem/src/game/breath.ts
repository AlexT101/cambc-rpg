import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { Frame } from './atlas';

/** Sprites that don't breathe: crystals, stone and the altar, which floats instead. */
const STILL = new Set(['altar', 'gem-cluster', 'gold-cluster', 'monolith', 'wards', 'heart-of-ruin-sprite']);

const opaqueTops = new WeakMap<object, Uint8ClampedArray>();

/** The first row of the frame with an opaque pixel. */
function contentTop(frame: Frame): number {
  const source = frame.texture.source;
  let pixels = opaqueTops.get(source);
  if (!pixels) {
    const c = document.createElement('canvas');
    c.width = source.width;
    c.height = source.height;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(source.resource as CanvasImageSource, 0, 0);
    pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    opaqueTops.set(source, pixels);
  }
  const f = frame.texture.frame;
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < f.width; x++) if (pixels[((f.y + y) * source.width + f.x + x) * 4 + 3]) return y;
  return 0;
}

/** Breath over one cycle, 0 to 1: a quick inhale, a short hold, a slow exhale and a pause. */
function breathCurve(p: number): number {
  const ease = (t: number) => t * t * (3 - 2 * t);
  return p < 0.3 ? ease(p / 0.3) : p < 0.42 ? 1 : p < 0.9 ? 1 - ease((p - 0.42) / 0.48) : 0;
}

/**
 * A character sprite cut into bands above the waist. Breathing lifts each band by whole sprite pixels, more the
 * higher it is, and stretches the row at each cut into the gap: a stretch that keeps the pixel art on its grid,
 * where scaling the sprite would resample every row.
 */
export class Body extends Container {
  /** Bands from the waist up, each with the row it starts on and its filler for the gap below it. */
  private bands: { sprite: Sprite; fill: Sprite; top: number; bottom: number }[] = [];
  private anchorY: number;
  /** Sprite pixels the top band rises at full breath. */
  readonly amplitude: number;
  private lift = 0;

  constructor(name: string, frame: Frame) {
    super();
    const { texture, anchorX, anchorY, height } = frame;
    this.anchorY = anchorY;
    const top = contentTop(frame);
    const tall = anchorY - top;
    if (STILL.has(name) || tall < 12) {
      const s = new Sprite(texture);
      s.position.set(-anchorX, -anchorY);
      this.addChild(s);
      this.amplitude = 0;
      return;
    }
    // About a pixel of rise per 25 of height; the cut sits just below the middle of what's drawn, the waist on a
    // champion and the belly on a beast.
    this.amplitude = clampInt(Math.round(tall / 25), 1, 3);
    const waist = Math.round(top + tall * 0.55);
    const f = texture.frame, sub = (y: number, h: number) => new Texture({ source: texture.source, frame: new Rectangle(f.x, f.y + y, f.width, h) });
    const legs = new Sprite(sub(waist, height - waist));
    legs.position.set(-anchorX, waist - anchorY);
    this.addChild(legs);
    let bottom = waist;
    for (let i = 1; i <= this.amplitude; i++) {
      const start = i === this.amplitude ? 0 : Math.round(waist - (waist - top) * (i / this.amplitude));
      const fill = new Sprite(sub(bottom, 1));
      fill.position.x = -anchorX;
      fill.visible = false;
      const sprite = new Sprite(sub(start, bottom - start));
      sprite.position.set(-anchorX, start - anchorY);
      this.addChild(fill, sprite);
      this.bands.push({ sprite, fill, top: start, bottom });
      bottom = start;
    }
  }

  /** Sets the breath from the cycle's phase (0 to 1); returns the lift as a fraction of the amplitude. */
  breathe(phase: number): number {
    if (!this.bands.length) return 0;
    const lift = Math.round(this.amplitude * breathCurve(phase - Math.floor(phase)));
    if (lift !== this.lift) {
      this.lift = lift;
      let below = 0;
      this.bands.forEach((b, i) => {
        const up = Math.round((lift * (i + 1)) / this.amplitude);
        b.sprite.position.y = b.top - this.anchorY - up;
        b.fill.position.y = b.bottom - this.anchorY - up;
        b.fill.height = up - below;
        b.fill.visible = up > below;
        below = up;
      });
    }
    return lift / this.amplitude;
  }
}

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
