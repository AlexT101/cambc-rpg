import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import type { FxFrame, FxHost, FxModule, Point } from './index';
import { glowTexture, PX, snap, stepped } from './pixel';

/** Light per source: its colour, the pool's radii in tiles, its strength and how it pulses. */
const SOURCES: Record<string, { color: number; rx: number; ry: number; alpha: number; pulse: number }> = {
  // The altar's crystal is blue-violet.
  altar: { color: 0x8f86ff, rx: 2.2, ry: 1.3, alpha: 0.36, pulse: 1.6 },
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
  const pools = host.units().filter(u => SOURCES[u.name]).map((u, i) => {
    const src = SOURCES[u.name];
    const s = new Sprite(tex(src.rx, src.ry));
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.tint = src.color;
    s.blendMode = 'add';
    // On the ground under the sprite's middle, where its light falls.
    s.position.set(snap(u.x), snap(u.y - B * 0.15));
    layer.addChild(s);
    return { s, src, phase: i * 1.7 };
  });
  const flashes: { s: Sprite; age: number }[] = [];

  return {
    impact(tiles: Point[]) {
      if (!tiles.length) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const t of tiles) { x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.y); x1 = Math.max(x1, t.x); y1 = Math.max(y1, t.y); }
      const s = new Sprite(tex((x1 - x0) / 2 + 1.6, (y1 - y0) / 2 + 1.1));
      s.anchor.set(0.5);
      s.scale.set(PX);
      s.tint = 0xff7ad9;
      s.blendMode = 'add';
      s.position.set(snap(((x0 + x1) / 2 + 0.5) * B), snap(((y0 + y1) / 2 + 0.55) * B));
      layer.addChild(s);
      flashes.push({ s, age: 0 });
    },
    update(f: FxFrame) {
      for (const p of pools) {
        // Breathes slowly; the altar's pulse follows its float.
        const k = 0.85 + 0.15 * Math.cos(f.time * p.src.pulse + p.phase);
        p.s.alpha = p.src.alpha * stepped(k, 6);
      }
      for (let i = flashes.length - 1; i >= 0; i--) {
        const fl = flashes[i];
        fl.age += f.dt;
        fl.s.alpha = 0.55 * stepped(1 - fl.age / 0.5, 4);
        if (fl.age >= 0.5) { fl.s.destroy(); flashes.splice(i, 1); }
      }
    },
  };
}
