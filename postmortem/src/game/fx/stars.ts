import { Container, Sprite, Texture } from 'pixi.js';
import { rng } from '../noise';
import type { FxFrame, FxHost, FxModule } from './index';
import { pixelTexture, PX, setPixel } from './pixel';

/** Screen art pixels per star, on average. */
const DENSITY = 1 / 900;

interface Star { s: Sprite; x: number; y: number; depth: number; twinkle: number; phase: number; big?: Texture; small: Texture }

/**
 * Faint stars in the void, one art pixel each (a few bright ones a plus that blinks down to a point), sliding
 * behind the islands at a tenth of the camera's speed or less.
 */
export function stars(host: FxHost): FxModule {
  const layer = new Container();
  host.layers.back.addChild(layer);
  const rand = rng(404);
  const dims = [0x23283a, 0x2c3245, 0x3a4258, 0x4a3f3f];
  const point = (c: number) => pixelTexture(1, 1, img => setPixel(img, 0, 0, c));
  const plus = (c: number, arm: number) => pixelTexture(3, 3, img => {
    setPixel(img, 1, 1, c);
    for (const [x, y] of [[0, 1], [2, 1], [1, 0], [1, 2]]) setPixel(img, x, y, arm);
  });
  const points = dims.map(point);
  const brights = [[0x8d97b8, 0x3d4560], [0xb5a98a, 0x4d4537], [0x9fb6c9, 0x384b5a]].map(([c, a]) => ({ big: plus(c, a), small: point(c) }));
  let list: Star[] = [];
  let unit = 0;

  const build = () => {
    for (const st of list) st.s.destroy();
    list = [];
    const { width, height } = host.app.screen;
    const n = Math.round(((width * height) / (PX * host.camera.scale.x) ** 2) * DENSITY) || 120;
    for (let i = 0; i < n; i++) {
      const bright = rand() < 0.07;
      const tex = bright ? brights[Math.floor(rand() * brights.length)] : null;
      const small = tex ? tex.small : points[Math.floor(rand() * points.length)];
      const s = new Sprite(tex ? tex.big : small);
      s.anchor.set(0.5);
      layer.addChild(s);
      list.push({ s, x: rand(), y: rand(), depth: 0.02 + rand() * 0.08, twinkle: bright ? 2 + rand() * 5 : 0, phase: rand() * 10, big: tex?.big, small });
    }
  };

  return {
    update(f: FxFrame) {
      const { width, height } = host.app.screen;
      const u = PX * f.scale;
      if (!list.length || Math.abs(u - unit) > 1e-6) { unit = u; build(); }
      const cx = -host.camera.position.x, cy = -host.camera.position.y;
      for (const st of list) {
        const x = (((st.x * width - cx * st.depth) % width) + width) % width;
        const y = (((st.y * height - cy * st.depth) % height) + height) % height;
        st.s.position.set(Math.round(x / u) * u, Math.round(y / u) * u);
        st.s.scale.set(u);
        // Bright stars shrink to a point for a moment every few seconds.
        if (st.big) st.s.texture = (f.time + st.phase) % st.twinkle < 0.35 ? st.small : st.big;
      }
    },
  };
}
