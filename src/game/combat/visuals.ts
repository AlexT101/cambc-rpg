import type { Graphics } from 'pixi.js';
import { PX } from '../fx/pixel';
import { ellipseRows, inEllipse } from '../pixelart';

/** A channel ring's size: art pixels across and down. */
export interface RingSize { w: number; h: number }
/** The ring at a body's feet; its thickness at every size. */
export const RING_SIZE: RingSize = { w: 32, h: 14 };
const THICK = 2;

/** Each size's pixels from its middle, in rows, each with its turn round from the top (plus 2, kept positive). */
const rings = new Map<string, { i: number; j: number; turn: number }[]>();
function ringOf({ w, h }: RingSize) {
  const key = `${w}x${h}`;
  let ring = rings.get(key);
  if (ring) return ring;
  const outer = ellipseRows(w, h), inner = ellipseRows(w - 2 * THICK, h - 2 * THICK);
  ring = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (!inEllipse(outer, w, h, i, j) || inEllipse(inner, w - 2 * THICK, h - 2 * THICK, i - THICK, j - THICK)) continue;
    const cx = i + 0.5 - w / 2, cy = j + 0.5 - h / 2;
    ring.push({ i: i - w / 2, j: j - h / 2, turn: Math.atan2(cx, -cy * (w / h)) / (2 * Math.PI) + 2 });
  }
  rings.set(key, ring);
  return ring;
}

/** The ring's pixels from its middle, lit and dim at `progress`, lit from `from` turns round from the top (0.5: the front). */
export function channelPixels(progress: number, from = 0, size = RING_SIZE) {
  const lit: [number, number][] = [], dim: [number, number][] = [];
  for (const { i, j, turn } of ringOf(size)) ((turn - from) % 1 <= progress ? lit : dim).push([i, j]);
  return { lit, dim, w: size.w, h: size.h };
}

/** How many of the ring's pixels `progress` lights from `from`: the ring only changes when this does. */
export function channelLit(progress: number, from = 0, size = RING_SIZE) {
  let n = 0;
  for (const { turn } of ringOf(size)) if ((turn - from) % 1 <= progress) n++;
  return n;
}

/** What each ring Graphics was last drawn with. */
const drawn = new WeakMap<Graphics, string>();

/**
 * A channel's clock at a body's feet (x, y in world pixels), ours after the visualiser's channel clocks: a flat ring
 * of art pixels, lit clockwise from the top as `progress` runs from 0 to 1, the rest dim. The ring is one ellipse
 * less a smaller one, so it is as thick all the way round, with no gaps. Sorted by `z` (its feet's, unless given):
 * setting a zIndex only to set another moves it among its siblings twice, rebuilding their draw order each frame.
 */
export function channelRing(g: Graphics, x: number, y: number, progress: number, color: number, size = RING_SIZE, from = 0, z = y) {
  g.zIndex = z;
  const ox = Math.round(x / PX) * PX, oy = Math.round(y / PX) * PX, key = `${ox},${oy},${color},${size.w}x${size.h},${from},${channelLit(progress, from, size)}`;
  if (drawn.get(g) === key) return;
  drawn.set(g, key);
  g.clear();
  const { lit, dim } = channelPixels(progress, from, size);
  // Dark under every pixel and a pixel below the lit ones, so a white clock reads on pale marble or snow.
  for (const [i, j] of [...dim, ...lit]) g.rect(ox + i * PX, oy + j * PX, PX, PX);
  for (const [i, j] of lit) g.rect(ox + i * PX, oy + (j + 1) * PX, PX, PX);
  g.fill({ color: 0x14110c, alpha: 0.45 });
  for (const [i, j] of lit) g.rect(ox + i * PX, oy + j * PX, PX, PX);
  g.fill({ color, alpha: 1 });
}
