import { B } from '../foliage';
import type { FxFrame, FxHost, FxModule, FxUnit } from './index';

/** Creatures that turn their heads; their sprites face east unflipped. Not Tavi, whose sprite includes her cart. */
const WATCHERS = new Set(['wolf', 'elk', 'golem-sprite']);
const NOTICE = 4 * B;
const HOP_S = 0.2;
const SPX = B / 40;

interface Watcher { u: FxUnit; facing: number; hop: number; next: number }

/**
 * Creatures that notice the champion: within a few tiles they turn to face it, with a small hop as they turn;
 * left alone, they look about now and then.
 */
export function idle(host: FxHost): FxModule {
  const list: Watcher[] = host.units().filter(u => WATCHERS.has(u.name)).map(u => ({ u, facing: Math.sign(u.body.scale.x) || 1, hop: -1, next: 2 + Math.random() * 6 }));

  const turn = (w: Watcher, facing: number) => {
    if (facing === w.facing) return;
    w.facing = facing;
    w.hop = 0;
  };

  return {
    update(f: FxFrame) {
      const p = f.player;
      for (const w of list) {
        const { u } = w;
        const d = Math.hypot(p.x - u.x, p.y - u.y);
        if (d < NOTICE && Math.abs(p.x - u.x) > B * 0.3) turn(w, Math.sign(p.x - u.x));
        else if (d >= NOTICE) {
          w.next -= f.dt;
          if (w.next <= 0) { w.next = 4 + Math.random() * 8; turn(w, -w.facing); }
        }
        let lift = 0;
        if (w.hop >= 0) {
          w.hop += f.dt;
          // Turns at the top of the hop, two sprite pixels up.
          if (w.hop >= HOP_S) w.hop = -1;
          else lift = Math.sin((w.hop / HOP_S) * Math.PI) * 2 * SPX;
        }
        const half = w.hop >= 0 && w.hop < HOP_S / 2;
        const sx = Math.abs(u.body.scale.x);
        u.body.scale.x = (half ? -w.facing : w.facing) * sx;
        u.body.position.y = u.y - lift;
      }
    },
  };
}
