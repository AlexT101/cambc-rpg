import { Container, type Sprite } from 'pixi.js';
import { B, type Foliage } from '../foliage';
import { mixColor } from '../noise';
import type { FxFrame, FxHost, FxModule, MoveKind, Point } from './index';
import { dot, snap, stepped } from './pixel';
import { cut, SpritePool } from './pool';

type Blade = Foliage['blades'][number];

interface Shake { blade: Blade; age: number; phase: number; power: number }
interface Bit { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; floor: number }

/**
 * Bushes rustle as the champion pushes through: the blades round its path shiver and settle, and a few leaf bits
 * in the bush's own tints pop out and flutter down.
 */
export function rustle(host: FxHost): FxModule {
  const { world, foliage } = host;
  // Bush blades by tile.
  const byTile = new Map<number, Blade[]>();
  for (const b of foliage.blades) {
    if (!b.inBush) continue;
    const k = Math.floor(b.y / B - 0.12) * world.width + Math.floor(b.x / B);
    (byTile.get(k) ?? byTile.set(k, []).get(k)!).push(b);
  }
  const shakes = new Map<Blade, Shake>();
  const bits: Bit[] = [];
  const layer = new Container();
  host.layers.over.addChild(layer);
  const pool = new SpritePool(layer);

  const tileOf = (p: Point) => ({ x: Math.floor(p.x / B), y: Math.floor(p.y / B - 0.22) });

  const rustleAt = (p: Point, power: number) => {
    const t = tileOf(p);
    if (!world.isBush(t.x, t.y)) return;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const blade of byTile.get((t.y + dy) * world.width + t.x + dx) ?? []) {
        const d = Math.hypot(blade.x - p.x, (blade.y - p.y) * 1.3) / B;
        if (d > 1.3) continue;
        shakes.set(blade, { blade, age: 0, phase: Math.random() * 6, power: power * (1 - d / 1.4) });
      }
    }
    const theme = world.islandAt(t.x + 0.5, t.y + 0.5).theme;
    const n = 1 + Math.floor(Math.random() * 2.5 * power);
    for (let i = 0; i < n; i++) {
      const c = mixColor(theme.bushTintMin, theme.bushTintMax, Math.random()), s = dot(mixColor(c, theme.bushBase, 0.25), Math.random() < 0.3 ? 2 : 1, pool);
      const x = p.x + (Math.random() - 0.5) * B * 0.7, y = p.y - B * (0.2 + Math.random() * 0.4);
      bits.push({ s, x, y, vx: (Math.random() - 0.5) * B * 1.2, vy: -B * (1 + Math.random() * 1.2), age: 0, life: 0.7 + Math.random() * 0.5, floor: p.y + B * 0.1 });
    }
  };

  return {
    move(from: Point, to: Point, kind: MoveKind) {
      // Brushing out of one bush and into the next.
      rustleAt(from, kind === 'dash' ? 1.3 : 0.7);
      rustleAt(to, kind === 'dash' ? 1.3 : 1);
    },
    update(f: FxFrame) {
      // After Foliage.update has set this frame's sway, so this adds to it.
      for (const [blade, s] of shakes) {
        s.age += f.dt;
        const e = s.power * Math.exp(-s.age * 3.2);
        foliage.claim(blade);
        blade.sprite.skew.x += e * 0.32 * Math.sin(s.age * 24 + s.phase);
        if (e < 0.01) shakes.delete(blade);
      }
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.age += f.dt;
        // A leaf falls slowly once it tops out, swinging side to side.
        b.vy = Math.min(b.vy + B * 6 * f.dt, B * 0.7);
        b.x += (b.vx * Math.exp(-b.age * 3) + Math.sin(b.age * 9) * B * 0.3) * f.dt;
        b.y = Math.min(b.y + b.vy * f.dt, b.floor);
        b.s.position.set(snap(b.x), snap(b.y));
        b.s.alpha = stepped((b.life - b.age) / 0.3, 3);
        if (b.age >= b.life) { pool.give(b.s); cut(bits, i); }
      }
      pool.tick(f.dt);
    },
  };
}
