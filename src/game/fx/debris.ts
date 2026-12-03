import { Container, type Sprite } from 'pixi.js';
import { B } from '../foliage';
import { ART_RES, CLIFF_ROWS } from '../landmask';
import type { FxFrame, FxHost, FxModule } from './index';
import { dot, PX, snap, stepped } from './pixel';
import { cut, SpritePool } from './pool';

/** Rock tones for the falling bits: the cliffs' mid ramp, never near-white. */
const STONE = [0x504851, 0x695e60, 0x857870, 0x6e4d38];
const GRAVITY = 6 * B;

interface Bit { s: Sprite; big: boolean; x: number; y: number; vx: number; vy: number; spin: number; age: number; life: number; floor: number }

/**
 * Pebbles and grit crumbling off the coast's lip now and then, tumbling down the cliff face and fading into the
 * void below; the bigger ones are the visualiser's rubble sprites, the grit single art pixels.
 */
export function debris(host: FxHost): FxModule {
  const { world, land, atlases } = host;
  const layer = new Container();
  host.layers.over.addChild(layer);
  // The south lip of every art column: where land gives way to the cliff below it.
  const R = ART_RES, W = world.width * R, H = (world.height + CLIFF_ROWS) * R;
  const solid = land.raster(0, 0, world.width, world.height + CLIFF_ROWS);
  const lips: { x: number; y: number }[] = [];
  for (let x = 0; x < W; x += 2) for (let y = 1; y < H; y++)
    if (solid[(y - 1) * W + x] && !solid[y * W + x]) lips.push({ x: x * PX, y: y * PX });
  const rubble = [0, 1, 2, 3].map(r => atlases.sprite('effects', 'rubble', r));
  const bits: Bit[] = [];
  // The rubble from the effects' sheet, the grit plain white.
  const rocks = new SpritePool(layer), grit = new SpritePool(layer);
  let timer = 0;

  const spawn = (x: number, y: number, big: boolean) => {
    let s: Sprite;
    if (big) {
      const f = rubble[Math.floor(Math.random() * rubble.length)];
      s = rocks.take(f.texture);
      s.anchor.set(0.5);
      s.scale.set((B / 40) * (0.45 + Math.random() * 0.25));
      s.tint = 0xb0a39a;
    } else {
      s = dot(STONE[Math.floor(Math.random() * STONE.length)], Math.random() < 0.3 ? 2 : 1, grit);
    }
    // Fades only once well below the lip, past the cliff's foot and into the void.
    bits.push({ s, big, x, y, vx: (Math.random() - 0.5) * B * 0.5, vy: -Math.random() * B * 0.8, spin: 0, age: 0, life: 2.2 + Math.random() * 1, floor: y + B * (3.5 + Math.random() * 2.5) });
  };

  return {
    update(f: FxFrame) {
      timer -= f.dt;
      if (timer <= 0) {
        timer = 0.75 + Math.random() * 2;
        // A lip on screen, in sight.
        const v = f.view;
        const near = lips.filter(l => l.x > v.x0 && l.x < v.x1 && l.y > v.y0 && l.y < v.y1 && host.visible(Math.floor(l.x / B), Math.floor(l.y / B - 0.5)));
        if (near.length) {
          const l = near[Math.floor(Math.random() * near.length)];
          const n = 1 + Math.floor(Math.random() * 4);
          // From just under the lip, so nothing seems to sit on the grass.
          for (let i = 0; i < n; i++) spawn(l.x + (Math.random() - 0.5) * B * 0.4, l.y + PX * 3, i === 0 && Math.random() < 0.4);
        }
      }
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.age += f.dt;
        b.vy += GRAVITY * f.dt;
        b.x += b.vx * f.dt;
        b.y += b.vy * f.dt;
        b.s.position.set(snap(b.x), snap(b.y));
        // Rubble turns in quarter turns, as pixel art does.
        b.spin += f.dt * 7;
        b.s.rotation = Math.floor(b.spin) * (Math.PI / 2);
        // Into the dark: fades in flat steps once past the cliff.
        b.s.alpha = stepped(1 - Math.max(0, (b.y - b.floor) / (B * 2.5)), 3);
        if (b.age > b.life + 2 || b.s.alpha <= 0) { (b.big ? rocks : grit).give(b.s); cut(bits, i); }
      }
      rocks.tick(f.dt);
      grit.tick(f.dt);
    },
  };
}
