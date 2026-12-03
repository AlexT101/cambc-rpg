import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import type { FxFrame, FxHost, FxModule, Point } from './index';
import { glowTexture, PX, snap, stepped, upload } from './pixel';
import { cut, SpritePool } from './pool';

/**
 * Light per source: its colour, the pool's radii in tiles, its strength and how it pulses. A `lighten` pool adds the
 * ground's own colours rather than one light's, brightening each in its hue, so dirt goes a lighter brown, not grey.
 */
const SOURCES: Record<string, { color: number; rx: number; ry: number; alpha: number; pulse: number; lighten?: boolean }> = {
  // The altar's crystal is blue-violet, which only tints its light.
  altar: { color: 0xf0ecff, rx: 2.2, ry: 1.3, alpha: 1, pulse: 1.6, lighten: true },
  'gem-cluster': { color: 0xff4fcf, rx: 1.3, ry: 0.8, alpha: 0.44, pulse: 2.3 },
  'gold-cluster': { color: 0xffb830, rx: 1.1, ry: 0.7, alpha: 0.34, pulse: 1.9 },
};

/**
 * Light pooling on the ground round whatever shines: the altar's violet, the gem clusters' pink and the gold's
 * yellow, cut into a few flat bands with a dithered seam between them; and a pink flash where a barrage lands.
 */
export function glow(host: FxHost): FxModule {
  const layer = new Container();
  host.layers.ground.addChild(layer);
  const textures = new Map<string, Texture>();
  const tex = (rx: number, ry: number) => {
    const key = `${rx},${ry}`;
    let t = textures.get(key);
    if (!t) textures.set(key, (t = glowTexture(Math.round((rx * B) / PX), Math.round((ry * B) / PX), 4)));
    return t;
  };
  /** The flash over a strike `dx` by `dy` tiles across, centre to centre. */
  const flashOf = (dx: number, dy: number) => tex(dx / 2 + 1.6, dy / 2 + 1.1);
  const pools = host.units().filter(u => SOURCES[u.name]).map((u, i) => {
    const src = SOURCES[u.name];
    // On the ground under the sprite's middle, where its light falls.
    const x = snap(u.x), y = snap(u.y - B * 0.15), rx = Math.round((src.rx * B) / PX), ry = Math.round((src.ry * B) / PX);
    const s = new Sprite(src.lighten ? glowTexture(rx, ry, 4, 1.6, host.ground(Math.round(x / PX) - rx, Math.round(y / PX) - ry, 2 * rx + 1, 2 * ry + 1)) : tex(src.rx, src.ry));
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.tint = src.color;
    s.blendMode = 'add';
    s.position.set(x, y);
    layer.addChild(s);
    return { s, src, u, phase: i * 1.7 };
  });
  const flashes: { s: Sprite; age: number }[] = [];
  // Each size of flash is a texture of its own, so a reused one rebuilds the layer as a new one did, but makes no garbage.
  const flashPool = new SpritePool(layer, 'add');
  // A barrage strikes the land tiles of a 3 by 3 square, so its flash spans 0-2 tiles each way: its nine sizes painted
  // and sent to the GPU here, as the effects load, rather than on the first barrage's frame, which painting and
  // uploading the flash slowed by about 4 ms at 4x throttle.
  for (let dy = 0; dy <= 2; dy++) for (let dx = 0; dx <= 2; dx++) upload(host.app.renderer, flashOf(dx, dy));

  return {
    impact(tiles: Point[]) {
      if (!tiles.length) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const t of tiles) { x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.y); x1 = Math.max(x1, t.x); y1 = Math.max(y1, t.y); }
      const s = flashPool.take(flashOf(x1 - x0, y1 - y0));
      s.anchor.set(0.5);
      s.scale.set(PX);
      s.tint = 0xff7ad9;
      s.position.set(snap(((x0 + x1) / 2 + 0.5) * B), snap(((y0 + y1) / 2 + 0.55) * B));
      flashes.push({ s, age: 0 });
    },
    update(f: FxFrame) {
      for (const p of pools) {
        // Breathes slowly; the altar's pulse follows its float.
        const k = 0.85 + 0.15 * Math.cos(f.time * p.src.pulse + p.phase);
        // Fading out with a cluster that's destroyed.
        p.s.alpha = p.src.alpha * stepped(k, 6) * (p.u.body.visible ? p.u.body.alpha : 0);
      }
      for (let i = flashes.length - 1; i >= 0; i--) {
        const fl = flashes[i];
        fl.age += f.dt;
        fl.s.alpha = 0.55 * stepped(1 - fl.age / 0.5, 4);
        if (fl.age >= 0.5) { flashPool.give(fl.s); cut(flashes, i); }
      }
      flashPool.tick(f.dt);
    },
  };
}
