import type { Sprite } from 'pixi.js';
import type { Frame } from '../atlas';
import { B } from '../foliage';
import { mixColor } from '../noise';
import type { FxFrame, FxHost, FxModule, MoveKind, Point } from './index';
import { snap, stepped } from './pixel';
import { cut, SpritePool } from './pool';

interface Puff { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; grow: number; base: number }

/**
 * Dust kicked up by a dash: a ring of the visualiser's smoke puffs (from its gem-dump spell) where it sets off and
 * lands, tinted to the ground's dusty dirt. None in bushes.
 */
export function dust(host: FxHost): FxModule {
  const { world, atlases } = host;
  const smoke: Frame[] = [0, 1, 2, 3].map(r => atlases.sprite('effects', 'smoke', r));
  const layer = host.layers.sorted;
  const puffs: Puff[] = [];
  // Out of the sorted layer while spent, as there its place among the sprites matters.
  const pool = new SpritePool(layer, undefined, true);

  const tint = (x: number, y: number) => {
    const p = world.islandAt(x / B, y / B).theme.palette;
    // The smoke sprite is mid-grey, so a tint near the dirt itself would vanish into it.
    return mixColor(p.dirtDusty, 0xf4eedc, 0.62);
  };

  const puff = (x: number, y: number, vx: number, vy: number, size: number) => {
    const f = smoke[Math.min(3, Math.floor(Math.random() * 2) + (size > 0.5 ? 1 : 0))];
    const s = pool.take(f.texture);
    s.anchor.set(0.5, 0.8);
    s.tint = tint(x, y);
    const base = (B / 40) * size;
    s.scale.set(base);
    // Just behind feet on the same row.
    s.zIndex = y - 1;
    puffs.push({ s, x, y, vx, vy, age: 0, life: 0.38 + Math.random() * 0.2, grow: 0.5 + Math.random() * 0.4, base });
  };

  const inBush = (p: Point) => world.isBush(Math.floor(p.x / B), Math.floor(p.y / B - 0.22));

  const burst = (at: Point, n: number, speed: number, size: number) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      puff(at.x + Math.cos(a) * B * 0.15, at.y + Math.sin(a) * B * 0.06, Math.cos(a) * B * speed, Math.sin(a) * B * speed * 0.4 - B * 0.15, size * (0.8 + Math.random() * 0.4));
    }
  };

  return {
    move(from: Point, _to: Point, kind: MoveKind) {
      if (kind === 'dash' && !inBush(from)) burst(from, 6, 1.1, 0.55);
    },
    land(at: Point, kind: MoveKind) {
      if (kind === 'dash' && !inBush(at)) burst(at, 7, 1.3, 0.6);
    },
    update(f: FxFrame) {
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += f.dt;
        const n = p.age / p.life;
        p.x += p.vx * f.dt;
        p.y += p.vy * f.dt;
        p.vx *= Math.exp(-f.dt * 6);
        p.vy *= Math.exp(-f.dt * 6);
        p.s.position.set(snap(p.x), snap(p.y));
        p.s.scale.set(p.base * (1 + p.grow * n));
        p.s.alpha = 0.9 * stepped(1 - n, 3);
        if (n >= 1) { pool.give(p.s); cut(puffs, i); }
      }
      pool.tick(f.dt);
    },
  };
}
