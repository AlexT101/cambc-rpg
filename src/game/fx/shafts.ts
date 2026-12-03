import { TilingSprite } from 'pixi.js';
import { clipToLand, LandSheet, landSheets } from '../landsheet';
import { rng } from '../noise';
import type { FxFrame, FxHost, FxModule } from './index';
import { bayer, pixelTexture, PX, snap } from './pixel';

/** The pattern's width in art pixels; it repeats every T across and 2T down. Five beams share it. */
const T = 176;
const ALPHA = 0.075;
/** The share of the beams' light that shows over the void, where the black makes them stand out. */
const OVER_VOID = 0.2;

/**
 * Sunbeams slanting down from the north-west, as the scene is lit: a few shafts of their own widths, two flat
 * levels of light with a dithered edge, drifting slowly across the islands and, much fainter, the void.
 */
export function shafts(host: FxHost): FxModule {
  const rand = rng(77);
  const profile = new Float32Array(T);
  for (let i = 0; i < 5; i++) {
    const c = rand() * T, w = 4 + rand() * 16, k = rand() < 0.4 ? 2 : 1;
    for (let x = 0; x < T; x++) {
      const d = Math.min(Math.abs(x - c), T - Math.abs(x - c)) / (w / 2);
      if (d < 1) profile[x] = Math.max(profile[x], k * (d < 0.6 ? 1 : (1 - d) / 0.4));
    }
  }
  // Each row shifts one pixel every two rows: about 63 degrees off level, steep like late-morning light.
  const texture = pixelTexture(T, 2 * T, img => {
    for (let y = 0; y < 2 * T; y++) for (let x = 0; x < T; x++) {
      const v = profile[(((x - (y >> 1)) % T) + T) % T];
      const level = Math.floor(v + bayer(x, y) * 0.999);
      if (level <= 0) continue;
      const i = (y * T + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = level >= 2 ? 255 : 140;
    }
  });
  texture.source.addressMode = 'repeat';
  const sheet = (alpha: number) => {
    const s = new TilingSprite({ texture, width: 1, height: 1 });
    s.tileScale.set(PX);
    s.tint = 0xfff0c2;
    s.blendMode = 'add';
    s.alpha = alpha;
    return s;
  };
  let beams: TilingSprite[];
  if (landSheets(texture, host.app.renderer)) {
    // One additive sheet drawing what the two below draw, in one pass: their alphas as Pixi packs them, into a byte.
    const one = sheet(1), byte = (a: number) => ((a * 255) | 0) / 255;
    host.layers.over.addChild(new LandSheet(one, host.landTexture, { land: byte(ALPHA * (1 - OVER_VOID)), all: byte(ALPHA * OVER_VOID) }));
    beams = [one];
  } else {
    // Two additive copies whose alphas sum to ALPHA over land: one cut to the land (here under a stencil of the
    // coast, as on WebGL1 with a texture whose sides aren't powers of two), one everywhere.
    const land = sheet(ALPHA * (1 - OVER_VOID)), all = sheet(ALPHA * OVER_VOID);
    host.layers.over.addChild(...clipToLand(land, host.landTexture, host.coast, host.app.renderer), all);
    beams = [land, all];
  }

  return {
    update(f: FxFrame) {
      const v = f.view;
      const x0 = snap(v.x0), y0 = snap(v.y0);
      for (const b of beams) {
        b.position.set(x0, y0);
        b.width = v.x1 - x0;
        b.height = v.y1 - y0;
        // World-fixed, drifting east a pixel at a time.
        b.tilePosition.set(snap(f.time * 3) - x0, -y0);
      }
    },
  };
}
