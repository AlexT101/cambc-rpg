import { Sprite, type Texture } from 'pixi.js';
import type { FxFrame, FxHost, FxModule } from './index';
import { bayer, pixelTexture, PX } from './pixel';

const VOID = [13, 14, 18];
const LEVELS = 4;

/**
 * The view's edges darkened toward the void in a few flat rings, dithered where they meet, one texel per art pixel
 * on screen: the CSS vignette's smooth gradient, redrawn as pixel art.
 */
export function vignette(host: FxHost): FxModule {
  const s = new Sprite();
  host.layers.screen.addChild(s);
  document.body.classList.add('fx-vignette');
  let key = '';
  let texture: Texture | null = null;

  const build = (unit: number) => {
    const { width, height } = host.app.screen;
    const w = Math.ceil(width / unit), h = Math.ceil(height / unit);
    texture?.destroy(true);
    s.texture = texture = pixelTexture(w, h, img => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = (x + 0.5) / w - 0.5, dy = (y + 0.5) / h - 0.5;
        const d = Math.hypot(dx / 0.5, dy / 0.5);
        const v = Math.max(0, Math.min(1, (d - 0.72) / 0.6)) ** 1.3 * LEVELS;
        const level = Math.min(LEVELS, Math.floor(v + bayer(x, y)));
        if (level <= 0) continue;
        const i = (y * w + x) * 4;
        [img.data[i], img.data[i + 1], img.data[i + 2]] = VOID;
        img.data[i + 3] = Math.round((level / LEVELS) * 0.62 * 255);
      }
    });
    s.scale.set(unit);
  };

  return {
    update(f: FxFrame) {
      const unit = PX * f.scale, k = `${host.app.screen.width}x${host.app.screen.height}@${unit.toFixed(3)}`;
      if (k !== key) { key = k; build(unit); }
    },
  };
}
