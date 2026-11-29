import { Container, Sprite, Texture } from 'pixi.js';
import type { Atlases } from './atlas';
import { hash, mixColor, rng } from './noise';
import { Tile, type Island, type World } from './world';

/** World pixels per tile; characters are drawn at 40 source pixels per tile, as in the visualiser. */
export const B = 50;
const CHAR_SCALE = B / 40;

interface Blade {
  sprite: Sprite;
  x: number;
  y: number;
  baseScaleX: number;
  amplitude: number;
  speed: number;
  timeOffset: number;
  /** 0..1, eased toward 1 while the player stands close. */
  push: number;
  pushDir: number;
  inBush: boolean;
}

/**
 * Pre-tinted blade textures. The visualiser tints each white blade and fades it toward the bush's base colour
 * near the root: weight = (1 - height)^curve.
 */
function bakeBlades(image: HTMLImageElement | ImageBitmap, atlases: Atlases, tints: number[], fade: number, curve: number): Texture[][] {
  const frames = atlases.shrubs();
  const src = document.createElement('canvas');
  src.width = image.width;
  src.height = image.height;
  const sctx = src.getContext('2d')!;
  sctx.drawImage(image, 0, 0);
  let top = 0;
  return frames.map(f => {
    const pixels = sctx.getImageData(0, top, f.width, f.height);
    top += f.height;
    return tints.map(tint => {
      const out = new ImageData(f.width, f.height);
      for (let y = 0; y < f.height; y++) {
        const h = 1 - (y + 0.5) / f.height;
        const weight = Math.pow(1 - h, curve);
        for (let x = 0; x < f.width; x++) {
          const i = (y * f.width + x) * 4;
          const a = pixels.data[i + 3];
          if (!a) continue;
          for (const [k, s] of [[0, 16], [1, 8], [2, 0]] as const) {
            const tinted = (pixels.data[i + k] * ((tint >> s) & 255)) / 255;
            out.data[i + k] = tinted + (((fade >> s) & 255) - tinted) * weight;
          }
          out.data[i + 3] = a;
        }
      }
      const c = document.createElement('canvas');
      c.width = f.width;
      c.height = f.height;
      c.getContext('2d')!.putImageData(out, 0, 0);
      const t = Texture.from(c);
      t.source.scaleMode = 'nearest';
      return t;
    });
  });
}

export class Foliage {
  readonly blades: Blade[] = [];

  constructor(world: World, atlases: Atlases, shrubImage: HTMLImageElement | ImageBitmap, layer: Container, seed = 3) {
    for (const island of world.islands) this.plant(world, island, atlases, shrubImage, layer, seed);
  }

  /** One island's bushes and tufts, tinted by its theme as the visualiser's bush factory tints them. */
  private plant(world: World, island: Island, atlases: Atlases, shrubImage: HTMLImageElement | ImageBitmap, layer: Container, seed: number) {
    const C = atlases.data.constants;
    const { theme } = island, pal = theme.palette;
    const frames = atlases.shrubs();
    const steps = 8;
    const bushTints = Array.from({ length: steps }, (_, i) => mixColor(theme.bushTintMin, theme.bushTintMax, i / (steps - 1)));
    const bush = bakeBlades(shrubImage, atlases, bushTints, theme.bushBase, C.BUSH_FADE_CURVE);
    // Loose tufts on open grass, between the painted grass's shade and highlight.
    const tuftTints = Array.from({ length: 4 }, (_, i) => mixColor(pal.grass, pal.highlight, 0.35 + i * 0.2));
    const tufts = bakeBlades(shrubImage, atlases, tuftTints, pal.shade, 3);
    const X0 = island.x0, Y0 = island.y0, X1 = X0 + island.width, Y1 = Y0 + island.height;
    const mine = (tx: number, ty: number) => world.islandAt(tx + 0.5, ty + 0.5) === island;
    // Seeded per tile, so a tile's blades don't change when an island's rectangle grows.
    let rand = rng(seed);
    const reseed = (tx: number, ty: number, pass: number) => { rand = rng(hash(tx - world.origin.x, ty - world.origin.y, seed + pass) * 4294967296); };

    const add = (tex: Texture, frameIndex: number, x: number, y: number, inBush: boolean, scale: number) => {
      const f = frames[frameIndex];
      const s = new Sprite(tex);
      s.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
      const flip = rand() < 0.5 ? -1 : 1;
      s.scale.set(CHAR_SCALE * scale * flip, CHAR_SCALE * scale);
      s.position.set(x, y);
      s.zIndex = y;
      layer.addChild(s);
      this.blades.push({
        sprite: s, x, y, baseScaleX: s.scale.x,
        // The visualiser's ranges, in tile units at the blade tip, as an angle.
        amplitude: (0.025 + rand() * 0.025) * 1.6,
        speed: 0.3 + rand() * 0.4,
        timeOffset: rand() * 20,
        push: 0, pushDir: 0, inBush,
      });
    };

    // Bushes: blades round the tile's edge, as the visualiser's bush factory lays them out.
    const count = C.BUSH_SHRUB_COUNT, padding = C.BUSH_PADDING;
    for (let ty = Y0; ty < Y1; ty++) for (let tx = X0; tx < X1; tx++) {
      if (world.at(tx, ty) !== Tile.Bush || !mine(tx, ty)) continue;
      reseed(tx, ty, 1);
      const u = rand();
      // Fisher–Yates: a random comparator in sort() gives different orders from the same rand once V8 optimises it.
      const order = Array.from({ length: count }, (_, i) => i % frames.length);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      for (let i = 0; i < count + 2; i++) {
        const a = (u + (i + rand()) / (count + 2)) * Math.PI * 2;
        const cos = Math.cos(a), sin = Math.sin(a);
        const m = (0.8 + rand() * 0.2) / Math.max(Math.abs(cos), Math.abs(sin));
        const half = 0.5 - padding;
        const fi = order[i % order.length];
        add(bush[fi][Math.floor(rand() * steps)], fi, (tx + 0.5 + cos * m * half) * B, (ty + 0.62 + sin * m * half * 0.8) * B, true, 0.62);
      }
      // A few in the middle so a bush reads as a clump.
      for (let i = 0; i < 3; i++) {
        const fi = Math.floor(rand() * 3);
        add(bush[fi][Math.floor(rand() * steps)], fi, (tx + 0.25 + rand() * 0.5) * B, (ty + 0.3 + rand() * 0.5) * B, true, 0.62);
      }
    }
    // Sparse tufts on open grass, thinner near walls.
    for (let ty = Y0; ty < Y1; ty++) for (let tx = X0; tx < X1; tx++) {
      if (world.at(tx, ty) !== Tile.Ground || world.entityAt(tx, ty) >= 0 || !mine(tx, ty)) continue;
      reseed(tx, ty, 2);
      if (rand() > 0.22) continue;
      const n = 1 + Math.floor(rand() * 3);
      const cx = tx + 0.2 + rand() * 0.6, cy = ty + 0.25 + rand() * 0.6;
      for (let i = 0; i < n; i++) {
        const fi = rand() < 0.5 ? 1 : rand() < 0.5 ? 3 : 2;
        add(tufts[fi][Math.floor(rand() * 4)], fi, (cx + (rand() - 0.5) * 0.3) * B, (cy + (rand() - 0.5) * 0.2) * B, false, 0.45 + rand() * 0.15);
      }
    }
  }

  /** Sway, wind gusts rolling across the island, and blades parting round the player. */
  update(time: number, dt: number, player: { x: number; y: number }, view: { x0: number; y0: number; x1: number; y1: number }) {
    const k = 1 - Math.exp(-dt * 10);
    for (const b of this.blades) {
      if (b.x < view.x0 || b.x > view.x1 || b.y < view.y0 || b.y > view.y1) {
        b.sprite.visible = false;
        continue;
      }
      b.sprite.visible = true;
      const wave = Math.sin(time * 0.55 - (b.x + b.y * 0.6) / (B * 9));
      const gust = 1 + 2.2 * Math.pow(Math.max(0, wave), 4);
      const phase = (time + b.timeOffset) * b.speed * Math.PI * 2;
      let skew = b.amplitude * gust * Math.sin(phase) + 0.03 * (gust - 1);

      const dx = b.x - player.x, dy = b.y - player.y;
      const near = Math.max(0, 1 - Math.hypot(dx, dy * 1.4) / (B * 0.95));
      b.push += (near - b.push) * k;
      if (near > 0) b.pushDir = dx >= 0 ? 1 : -1;
      skew += b.push * 0.55 * b.pushDir;
      // Positive skew.x moves the tip right (anchor at the root).
      b.sprite.skew.x = skew;
      // Bushes thin out round a champion inside them, like the visualiser's bush windows.
      b.sprite.alpha = b.inBush ? 1 - 0.6 * b.push : 1;
    }
  }
}
