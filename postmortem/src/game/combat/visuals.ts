import type { Graphics } from 'pixi.js';
import { PX } from '../fx/pixel';

/** Art pixels across a channel ring, and its thickness. */
const RX = 16, RY = 7, THICK = 2.2;

/**
 * A channel's clock at a body's feet (x, y in world pixels), ours after the visualiser's channel clocks: a flat ring
 * of art pixels, lit clockwise from the top as `progress` runs from 0 to 1, the rest dim.
 */
export function channelRing(g: Graphics, x: number, y: number, progress: number, color: number) {
  g.clear();
  const ox = Math.round(x / PX) * PX, oy = Math.round(y / PX) * PX;
  const lit: [number, number][] = [], dim: [number, number][] = [];
  for (let j = -RY - 1; j <= RY + 1; j++) for (let i = -RX - 1; i <= RX + 1; i++) {
    const cx = i + 0.5, cy = j + 0.5, d = Math.hypot(cx / RX, cy / RY);
    // Thickness measured in pixels along the ring's normal, roughly.
    if (d > 1 || d < 1 - THICK / Math.min(RX, RY) / (1 + Math.abs(cx) / RX)) continue;
    const a = (Math.atan2(cx, -cy * (RX / RY)) / (2 * Math.PI) + 1) % 1;
    (a <= progress ? lit : dim).push([i, j]);
  }
  // Dark under every pixel and a pixel below the lit ones, so a white clock reads on pale marble or snow.
  for (const [i, j] of [...dim, ...lit]) g.rect(ox + i * PX, oy + j * PX, PX, PX);
  for (const [i, j] of lit) g.rect(ox + i * PX, oy + (j + 1) * PX, PX, PX);
  g.fill({ color: 0x14110c, alpha: 0.45 });
  for (const [i, j] of lit) g.rect(ox + i * PX, oy + j * PX, PX, PX);
  g.fill({ color, alpha: 1 });
  g.zIndex = y;
}
