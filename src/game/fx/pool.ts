import { Sprite, type BLEND_MODES, type Container, type Texture } from 'pixi.js';

/**
 * Sprites for short-lived particles (motes, smoke, bits of leaf and rock), reused rather than made for each and
 * destroyed when it is spent: that was garbage every few frames, and an add and a remove in the layer's draw order.
 * A spent sprite stays in its layer at alpha 0 (hiding by `visible` would rebuild the draw order), and `take` hands
 * it back as a new one would be, so nothing carries over from its last use. Its blend is the pool's, set once, as
 * changing one rebuilds the draw order too; and the caller keeps a pool's textures on one source, as a sprite given
 * another source's rebuilds it as well. A `detach` pool instead takes a spent sprite out of its layer and puts it
 * back at the end, as a new child goes, for a layer whose order matters (the depth-sorted sprites).
 *
 * Alpha-0 sprites still go through the batch, so `tick` trims the spares: each second, half of those that went
 * unused all that second go.
 */
export class SpritePool {
  private free: Sprite[] = [];
  /** The fewest spares since the last trim. */
  private low = 0;
  private clock = 0;

  constructor(private readonly layer: Container, private readonly blend?: BLEND_MODES, private readonly detach = false) {}

  /** A sprite in the layer showing `texture`, as `new Sprite(texture)` with the pool's blend would be. */
  take(texture: Texture): Sprite {
    const s = this.free.pop();
    if (this.free.length < this.low) this.low = this.free.length;
    if (!s) {
      const n = new Sprite(texture);
      if (this.blend) n.blendMode = this.blend;
      this.layer.addChild(n);
      return n;
    }
    s.texture = texture;
    s.anchor.set(0);
    s.scale.set(1);
    s.rotation = 0;
    s.position.set(0);
    s.zIndex = 0;
    s.tint = 0xffffff;
    s.alpha = 1;
    if (this.detach) this.layer.addChild(s);
    return s;
  }

  /** Hands back a spent sprite. */
  give(s: Sprite) {
    if (this.detach) s.removeFromParent();
    else s.alpha = 0;
    this.free.push(s);
  }

  /** Once a frame: trims the spares. */
  tick(dt: number) {
    this.clock += dt;
    if (this.clock < 1) return;
    this.clock = 0;
    for (let n = this.low >> 1; n > 0; n--) this.free.pop()!.destroy();
    this.low = this.free.length;
  }
}

/** Removes `a[i]`, putting the last in its place: for a list walked from its end, whose order nothing reads. */
export function cut<T>(a: T[], i: number) {
  const last = a.pop()!;
  if (i < a.length) a[i] = last;
}
