import { Sprite, type Texture } from 'pixi.js';
import { B } from './foliage';
import { edgeOf, Raster } from './pixelart';
import { middle, placeX } from './rooms/props';
import type { Point } from './world';

/**
 * An arrow bobbing at something worth going to, until the player first does: downward over something to press E
 * on, upward under a way through. At the characters' 40 art pixels a tile, so its pixels match the sprites by it.
 */
const P = 40, K = B / P;
/** A plain triangle, its sides one pixel a row: odd-wide, so its tip is one pixel from its middle. */
const W = 17;
const OUTLINE = 0x5e2c0a, FILL = 0xf5a524, LIGHT = 0xffd75e;
/** Art pixels between the arrow's tip and what it marks, and that it rides away from it at the top of a bob. */
const GAP = 3, BOB = 3;
/** Seconds a bob takes, and the arrow takes to fade once used. */
const PERIOD = 1.1, FADE = 0.3;

export type MarkerDirection = 'down' | 'up';

/** The arrow's outline, fill and lit fill, for labels drawn to go with it. */
export const MARKER_COLOURS = { outline: OUTLINE, fill: FILL, light: LIGHT };

/**
 * The arrow pointing `dir`, `w` wide (odd). Lit from above either way: a fill pixel just under the outline is a step
 * paler.
 */
export function markerArt(dir: MarkerDirection = 'down', w = W): Raster {
  const h = (w + 1) / 2, r = new Raster(w, h), c = middle(w);
  const inside = (x: number, y: number) => {
    if (y < 0 || y >= h) return false;
    const row = dir === 'down' ? y : h - 1 - y;
    return Math.abs(x - c) <= c - row;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!inside(x, y)) continue;
    r.set(x, y, edgeOf(inside, x, y) ? OUTLINE : edgeOf(inside, x, y - 1) && !inside(x, y - 2) ? LIGHT : FILL);
  }
  return r;
}

const art: Partial<Record<MarkerDirection, Texture>> = {};

export class Marker {
  readonly view: Sprite;
  private x: number;
  private y: number;
  private goneAt = -1;
  /** 1 for a down arrow, which rides up away from what it marks; -1 for an up arrow, which rides down. */
  private away: number;

  /**
   * `at`: the top middle of what a down arrow marks, or the bottom middle of what an up arrow marks, in world
   * pixels. `phase` staggers neighbours' bobs. An up arrow sorts at `at`'s depth, so whoever stands in front of what
   * it marks draws over it; a down arrow hangs above everything.
   */
  constructor(at: Point, private phase = 0, dir: MarkerDirection = 'down') {
    art[dir] ??= markerArt(dir).texture();
    this.view = new Sprite(art[dir]);
    this.away = dir === 'down' ? 1 : -1;
    this.view.anchor.set(middle(W) / W, dir === 'down' ? 1 : 0);
    this.view.scale.set(K);
    // A down arrow over everything it might stand behind or beside, but under the fog.
    this.view.zIndex = dir === 'down' ? 1e9 : at.y;
    this.x = placeX(at.x / K, W) * K;
    this.y = Math.round(at.y / K - this.away * GAP) * K;
    this.update(0);
  }

  /** Starts it fading. */
  dismiss(time: number) { if (this.goneAt < 0) this.goneAt = time; }

  /** False once it has faded away. Its shape stays on the art grid; only its motion is smooth. */
  update(time: number): boolean {
    const bob = 0.5 - 0.5 * Math.cos(((time + this.phase) / PERIOD) * 2 * Math.PI);
    const fade = this.goneAt < 0 ? 0 : Math.min((time - this.goneAt) / FADE, 1);
    this.view.position.set(this.x, this.y - this.away * (bob * BOB + fade * fade * 3) * K);
    this.view.alpha = 1 - fade * fade * (3 - 2 * fade);
    return fade < 1;
  }
}
