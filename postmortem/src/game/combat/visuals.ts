import type { Graphics } from 'pixi.js';
import { PX } from '../fx/pixel';
import { ellipseRows, inEllipse } from '../pixelart';

/** Art pixels across and down a channel ring, and its thickness. */
const RW = 32, RH = 14, THICK = 2;
const OUTER = ellipseRows(RW, RH), INNER = ellipseRows(RW - 2 * THICK, RH - 2 * THICK);

/** The ring's pixels from its middle, lit and dim at `progress`, lit from `from` turns round from the top (0.5: the front). */
export function channelPixels(progress: number, from = 0) {
  const lit: [number, number][] = [], dim: [number, number][] = [];
  for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
    if (!inEllipse(OUTER, RW, RH, i, j) || inEllipse(INNER, RW - 2 * THICK, RH - 2 * THICK, i - THICK, j - THICK)) continue;
    const cx = i + 0.5 - RW / 2, cy = j + 0.5 - RH / 2;
    const a = (Math.atan2(cx, -cy * (RW / RH)) / (2 * Math.PI) + 2 - from) % 1;
    (a <= progress ? lit : dim).push([i - RW / 2, j - RH / 2]);
  }
  return { lit, dim, w: RW, h: RH };
}

/**
 * A channel's clock at a body's feet (x, y in world pixels), ours after the visualiser's channel clocks: a flat ring
 * of art pixels, lit clockwise from the top as `progress` runs from 0 to 1, the rest dim. The ring is one ellipse
 * less a smaller one, so it is as thick all the way round, with no gaps.
 */
export function channelRing(g: Graphics, x: number, y: number, progress: number, color: number) {
  g.clear();
  const ox = Math.round(x / PX) * PX, oy = Math.round(y / PX) * PX, { lit, dim } = channelPixels(progress);
  // Dark under every pixel and a pixel below the lit ones, so a white clock reads on pale marble or snow.
  for (const [i, j] of [...dim, ...lit]) g.rect(ox + i * PX, oy + j * PX, PX, PX);
  for (const [i, j] of lit) g.rect(ox + i * PX, oy + (j + 1) * PX, PX, PX);
  g.fill({ color: 0x14110c, alpha: 0.45 });
  for (const [i, j] of lit) g.rect(ox + i * PX, oy + j * PX, PX, PX);
  g.fill({ color, alpha: 1 });
  g.zIndex = y;
}
