import { Container, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import { fbm, mixColor, rng } from '../noise';
import type { Theme } from '../themes';
import type { FxFrame, FxHost, FxModule } from './index';
import { bayer, pixelTexture, PX, setPixel } from './pixel';

const VOID = 0x0d0e12;
/** Cliff stone, darkest to lightest, as the islands' cliffs (no near-white). */
const ROCK = [0x17151d, 0x292530, 0x3b3541, 0x504851, 0x695e60];

/** Soil under the turf, dark to light. */
const SOIL = [0x1c1416, 0x382527, 0x543830];

/**
 * A far islet in the islands' own three-quarter view, one texel per art pixel: an oval of turf lit from the
 * north-west, a band of soil, then rock slabs of their own lengths ending in points, deepest under the middle;
 * all faded toward the void by `haze`.
 */
function islet(seed: number, w: number, theme: Theme, haze: number): Texture {
  const rand = rng(seed);
  const rx = w / 2, ry = Math.max(2, Math.round(w * 0.2)), hang = Math.round(w * (0.5 + rand() * 0.45));
  const h = ry * 2 + 3 + hang;
  const pal = theme.palette;
  const fog = (c: number) => mixColor(c, VOID, haze);
  const turf = [fog(pal.shade), fog(pal.grass), fog(pal.highlight), fog(theme.bushBase)];
  const rock = ROCK.map(fog), soil = SOIL.map(fog);
  // Slabs: runs of 2 to 4 columns, each its own length.
  const slab = new Float32Array(w), slabId = new Int32Array(w);
  for (let x = 0, id = 0; x < w; id++) {
    const n = 2 + Math.floor(rand() * 3), len = 0.55 + rand() * 0.45;
    for (let i = 0; i < n && x < w; i++, x++) { slab[x] = len; slabId[x] = id; }
  }
  return pixelTexture(w, h, img => {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5 - rx) / rx;
      if (Math.abs(u) >= 1) continue;
      const half = Math.sqrt(1 - u * u) * ry;
      const top = Math.round(ry - half), rim = Math.round(ry + half);
      for (let y = top; y < rim; y++) {
        const v = (y + 0.5 - ry) / ry;
        // Lit toward the north-west rim, shaded toward the south-east; a few dark clumps of scrub.
        let k = 1;
        if (y === top || u - v < -1.1) k = 2;
        else if (u + v > 1.05) k = 0;
        if (fbm(x * 0.5, y * 0.7, seed + 3, 2) > 0.68) k = 3;
        setPixel(img, x, y, turf[k]);
      }
      const band = 1 + Math.round(fbm(x * 0.4, 1, seed + 5, 1) * 1.5);
      for (let i = 0; i < band; i++) setPixel(img, x, rim + i, soil[i === 0 ? 2 : 1]);
      const length = Math.round(Math.pow(1 - Math.abs(u), 0.9) * hang * slab[x]);
      const first = slabId[x] !== slabId[x - 1], last = slabId[x] !== slabId[x + 1];
      for (let d = 0; d < length; d++) {
        // The slab narrows to a point: its edge columns end early.
        if ((first || last) && d > length - 3 && length > 3) break;
        const y = rim + band + d;
        let tone = Math.round(3.4 - (d / Math.max(hang, 1)) * 2.6 + (slabId[x] % 2 ? -0.4 : 0.2) + (bayer(x, y) - 0.5) * 0.7);
        if (u < -0.35) tone++;
        if (d === length - 1) tone = 0;
        else if (first) tone--;
        setPixel(img, x, y, rock[Math.max(0, Math.min(4, tone))]);
      }
    }
  });
}

interface Islet { s: Sprite; x: number; y: number; depth: number; size: number; phase: number }

/**
 * Far islets drifting in the void below and around the islands, in the islands' own themes, smaller, fainter and
 * slower the farther they are, each bobbing on its own slow swell.
 */
export function deep(host: FxHost): FxModule {
  const layer = new Container();
  host.layers.back.addChild(layer);
  const { world } = host;
  const rand = rng(9001);
  const list: Islet[] = [];
  const W = world.width * B, H = world.height * B;
  for (let i = 0; i < 26; i++) {
    const depth = 0.22 + rand() * 0.38;
    const theme = world.islands[Math.floor(rand() * world.islands.length)].theme;
    // Nearer ones hold more of their colour.
    const haze = 0.86 - (depth - 0.22) * 0.9;
    const w = 10 + Math.floor(rand() * 26);
    const s = new Sprite(islet(i * 77 + 5, w, theme, haze));
    s.anchor.set(0.5, 0);
    list.push({ s, x: -0.2 * W + rand() * 1.4 * W, y: -0.25 * H + rand() * 1.5 * H, depth, size: 0.35 + depth * 1.1, phase: rand() * 7 });
  }
  // Far ones first.
  list.sort((a, b) => a.depth - b.depth);
  for (const it of list) layer.addChild(it.s);

  return {
    update(f: FxFrame) {
      const { width, height } = host.app.screen;
      // The camera's centre in world pixels.
      const cx = (width / 2 - host.camera.position.x) / f.scale, cy = (height / 2 - host.camera.position.y) / f.scale;
      for (const it of list) {
        const texel = PX * f.scale * it.size;
        const bob = Math.sin(f.time * 0.25 + it.phase) * 3;
        const x = width / 2 + (it.x - cx) * f.scale * it.depth;
        const y = height / 2 + (it.y - cy) * f.scale * it.depth + bob * texel;
        it.s.visible = x > -300 && x < width + 300 && y > -300 && y < height + 300;
        it.s.position.set(Math.round(x / texel) * texel, Math.round(y / texel) * texel);
        it.s.scale.set(texel);
      }
    },
  };
}
