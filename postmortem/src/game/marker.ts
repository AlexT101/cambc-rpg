import { Sprite, type Texture } from 'pixi.js';
import { B } from './foliage';
import { edgeOf, Raster } from './pixelart';
import { middle, placeX } from './rooms/props';
import type { Point } from './world';

/**
 * A downward arrow bobbing over something worth pressing E on, until the player first does. At the characters' 40
 * art pixels a tile, so its pixels match the sprites it hangs over.
 */
const P = 40, K = B / P;
/** A plain triangle, its sides one pixel a row: odd-wide, so its tip is one pixel under its middle. */
const W = 17, H = (W + 1) / 2;
const OUTLINE = 0x5e2c0a, FILL = 0xf5a524, LIGHT = 0xffd75e;
/** Art pixels between the arrow's tip and the top of what it marks, and that it rides up at the top of a bob. */
const GAP = 3, BOB = 3;
/** Seconds a bob takes, and the arrow takes to fade once used. */
const PERIOD = 1.1, FADE = 0.3;

export function markerArt(): Raster {
  const r = new Raster(W, H), c = middle(W);
  const inside = (x: number, y: number) => y >= 0 && y < H && Math.abs(x - c) <= c - y;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inside(x, y)) continue;
    // Lit from above: the fill's top row a step paler.
    r.set(x, y, edgeOf(inside, x, y) ? OUTLINE : y === 1 ? LIGHT : FILL);
  }
  return r;
}

let art: Texture | undefined;

export class Marker {
  readonly view: Sprite;
  private x: number;
  private y: number;
  private goneAt = -1;

  /** `top`: the top middle of what it marks, in world pixels. `phase` staggers neighbours' bobs. */
  constructor(top: Point, private phase = 0) {
    art ??= markerArt().texture();
    this.view = new Sprite(art);
    this.view.anchor.set(middle(W) / W, 1);
    this.view.scale.set(K);
    // Above everything it might stand behind or beside, but under the fog.
    this.view.zIndex = 1e9;
    this.x = placeX(top.x / K, W) * K;
    this.y = Math.round(top.y / K - GAP) * K;
    this.update(0);
  }

  /** Starts it fading. */
  dismiss(time: number) { if (this.goneAt < 0) this.goneAt = time; }

  /** False once it has faded away. Its shape stays on the art grid; only its motion is smooth. */
  update(time: number): boolean {
    const bob = 0.5 - 0.5 * Math.cos(((time + this.phase) / PERIOD) * 2 * Math.PI);
    const fade = this.goneAt < 0 ? 0 : Math.min((time - this.goneAt) / FADE, 1);
    this.view.position.set(this.x, this.y - (bob * BOB + fade * fade * 3) * K);
    this.view.alpha = 1 - fade * fade * (3 - 2 * fade);
    return fade < 1;
  }
}
