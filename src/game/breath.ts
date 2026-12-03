import { Container, Mesh, MeshGeometry, Sprite } from 'pixi.js';
import type { Frame } from './atlas';

/** Sprites that don't breathe: crystals, stone and the altar, which floats instead. */
const STILL = new Set(['altar', 'gem-cluster', 'gold-cluster', 'monolith', 'wards', 'heart-of-ruin-sprite']);

/** Where the torso runs, as fractions of the drawn height above the feet: the hips, and the shoulders (a beast's back). */
const HIP = 0.35, SHOULDER = 0.8;
/** Torso rows in the mesh; the legs and the head are one quad each. */
const TORSO_ROWS = 8;
/** Fraction of a cycle the shoulders trail the belly: the breath rises through the body as a wave. */
const LAG = 0.05;
/** How far each side of the chest swells, as a fraction of the shoulders' rise. */
const SWELL = 0.25;

const opaque = new WeakMap<object, Uint8ClampedArray>();

/** The frame's atlas pixels, read once per atlas. */
export function atlasPixels(frame: Frame) {
  const source = frame.texture.source;
  let pixels = opaque.get(source);
  if (!pixels) {
    const c = document.createElement('canvas');
    c.width = source.width;
    c.height = source.height;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(source.resource as CanvasImageSource, 0, 0);
    pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    opaque.set(source, pixels);
  }
  return pixels;
}

/** How far the drawn pixels reach from (cx, cy), in frame pixels: the farthest corner of any opaque pixel. */
export function contentReach(frame: Frame, cx: number, cy: number) {
  const pixels = atlasPixels(frame), w = frame.texture.source.width, f = frame.texture.frame;
  let reach = 0;
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < f.width; x++)
      if (pixels[((f.y + y) * w + f.x + x) * 4 + 3])
        reach = Math.max(reach, Math.hypot(Math.max(Math.abs(x - cx), Math.abs(x + 1 - cx)), Math.max(Math.abs(y - cy), Math.abs(y + 1 - cy))));
  return reach;
}

/** The frame's drawn bounds, in frame pixels: its first opaque row, its leftmost opaque column and its width. */
export function contentBounds(frame: Frame) {
  const source = frame.texture.source, pixels = atlasPixels(frame);
  const f = frame.texture.frame;
  let top = -1, left = f.width, right = 0;
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < f.width; x++)
      if (pixels[((f.y + y) * source.width + f.x + x) * 4 + 3]) {
        if (top < 0) top = y;
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
      }
  return { top: Math.max(top, 0), left: Math.min(left, right), width: Math.max(right - left, 0) };
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Breath over one cycle, 0 to 1: an inhale, a brief top, a longer exhale and a rest, about 2:3 in to out. */
function breathCurve(p: number): number {
  return p < 0.36 ? smooth(p / 0.36) : p < 0.42 ? 1 : p < 0.88 ? 1 - smooth((p - 0.42) / 0.46) : 0;
}

/**
 * A character sprite on a mesh that breathes: the legs stay planted, the torso stretches upward with an eased
 * weight from hips to shoulders, and the head rides on top. Vertices move by fractions of a sprite pixel, so the
 * rise is smooth on screen, where moving whole sprite pixels would jump half the body at once.
 */
export class Body extends Container {
  private geometry?: MeshGeometry;
  /** Mesh rows, top down: each one's rest y in frame pixels and its torso weight (0 at the hips, 1 at the shoulders). */
  private rows: { y: number; w: number }[] = [];
  /** Each row's breath as the mesh last drew it. */
  private drawn: number[] = [];
  private anchorX = 0;
  private width0 = 0;
  /** Sprite pixels the shoulders rise at full breath. */
  readonly amplitude: number;
  /** Chest swell at full breath, as a fraction of the frame's width about the anchor. */
  private swell = 0;

  constructor(name: string, frame: Frame) {
    super();
    const { texture, anchorX, anchorY, width, height } = frame;
    const content = contentBounds(frame);
    const tall = anchorY - content.top;
    if (STILL.has(name) || tall < 12) {
      const s = new Sprite(texture);
      s.position.set(-anchorX, -anchorY);
      this.addChild(s);
      this.amplitude = 0;
      return;
    }
    // About a pixel of rise on a 40-pixel body, as hand-drawn pixel-art idles do, in proportion to its height.
    this.amplitude = Math.max(0.6, Math.min(2, tall / 40));
    this.swell = (2 * SWELL * this.amplitude) / Math.max(content.width, 8);
    this.anchorX = anchorX;
    this.width0 = width;
    const hip = anchorY - HIP * tall, shoulder = anchorY - SHOULDER * tall;
    this.rows.push({ y: 0, w: 1 });
    for (let i = 0; i <= TORSO_ROWS; i++) this.rows.push({ y: shoulder + ((hip - shoulder) * i) / TORSO_ROWS, w: smooth(1 - i / TORSO_ROWS) });
    this.rows.push({ y: height, w: 0 });
    const n = this.rows.length, uvs = new Float32Array(n * 4), indices = new Uint32Array((n - 1) * 6);
    this.rows.forEach(({ y }, i) => uvs.set([0, y / height, 1, y / height], i * 4));
    for (let i = 0, a = 0; i < n - 1; i++, a += 2) indices.set([a, a + 1, a + 3, a, a + 3, a + 2], i * 6);
    this.geometry = new MeshGeometry({ positions: new Float32Array(n * 4), uvs, indices });
    const mesh = new Mesh({ geometry: this.geometry, texture });
    mesh.position.set(-anchorX, -anchorY);
    this.addChild(mesh);
    this.breathe(0);
  }

  /** Sets the breath from the cycle's phase (0 to 1); returns the lift as a fraction of the amplitude. */
  breathe(phase: number): number {
    const g = this.geometry;
    if (!g) return 0;
    const p = phase - Math.floor(phase), pos = g.positions, ax = this.anchorX, rows = this.rows;
    let changed = false;
    for (let i = 0; i < rows.length; i++) {
      const { y, w } = rows[i], q = p - LAG * w, b = breathCurve(q - Math.floor(q));
      // Resting between breaths, the mesh stays as it was.
      if (b === this.drawn[i]) continue;
      this.drawn[i] = b;
      changed = true;
      // The chest swells most at mid-torso and not at all at the hips, so the feet never slide.
      const k = 1 + this.swell * b * 4 * w * (1 - w);
      pos[i * 4] = ax - ax * k;
      pos[i * 4 + 2] = ax + (this.width0 - ax) * k;
      pos[i * 4 + 1] = pos[i * 4 + 3] = y - this.amplitude * w * b;
    }
    if (changed) g.getBuffer('aPosition').update();
    return breathCurve(p);
  }
}
