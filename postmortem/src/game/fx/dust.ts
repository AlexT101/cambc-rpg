import { Sprite } from 'pixi.js';
import type { Frame } from '../atlas';
import { B } from '../foliage';
import { mixColor } from '../noise';
import type { FxFrame, FxHost, FxModule, MoveKind, Point } from './index';
import { snap, stepped } from './pixel';

interface Puff { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; grow: number; base: number }

/**
 * Dust kicked up at the heels: a couple of the visualiser's smoke puffs (from its gem-dump spell) on each step,
 * tinted to the ground's dusty dirt; a ring of them where a dash sets off and lands. None in bushes.
 */
export function dust(host: FxHost): FxModule {
  const { world, atlases } = host;
  const smoke: Frame[] = [0, 1, 2, 3].map(r => atlases.sprite('effects', 'smoke', r));
  const layer = host.layers.sorted;
  const puffs: Puff[] = [];

  const tint = (x: number, y: number) => {
    const p = world.islandAt(x / B, y / B).theme.palette;
    // The smoke sprite is mid-grey, so a tint near the dirt itself would vanish into it.
    return mixColor(p.dirtDusty, 0xf4eedc, 0.62);
  };

  const puff = (x: number, y: number, vx: number, vy: number, size: number) => {
    const f = smoke[Math.min(3, Math.floor(Math.random() * 2) + (size > 0.5 ? 1 : 0))];
    const s = new Sprite(f.texture);
    s.anchor.set(0.5, 0.8);
    s.tint = tint(x, y);
    const base = (B / 40) * size;
    s.scale.set(base);
    // Just behind feet on the same row.
    s.zIndex = y - 1;
    layer.addChild(s);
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
    move(from: Point, to: Point, kind: MoveKind) {
      if (inBush(from)) return;
      if (kind === 'dash') return burst(from, 6, 1.1, 0.55);
      // Kicked back, away from the direction of travel.
      const dx = Math.sign(to.x - from.x), dy = Math.sign(to.y - from.y);
      for (let i = 0; i < 2; i++)
        puff(from.x - dx * B * 0.12 + (Math.random() - 0.5) * B * 0.2, from.y - dy * B * 0.05, -dx * B * (0.4 + Math.random() * 0.3), -B * 0.25 - dy * B * 0.2, 0.42 + Math.random() * 0.14);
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
        if (n >= 1) { p.s.destroy(); puffs.splice(i, 1); }
      }
    },
  };
}
