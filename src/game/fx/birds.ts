import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import type { FxFrame, FxHost, FxModule } from './index';
import { pixelTexture, PX, setPixel, snap } from './pixel';
import { packTextures } from '../sheet';

/** A gull's shadow in three wingbeats, seen from above and heading down the page: wings swept, level, down. */
const FRAMES = [
  ['..x.....x..', '..xx...xx..', '...xxxxx...', '....xxx....', '.....x.....'],
  ['...........', 'xxx.....xxx', '.xxxxxxxxx.', '....xxx....', '.....x.....'],
  ['...........', '...........', '.xxxxxxxxx.', 'xx..xxx..xx', '.....x.....'],
];

interface Bird { s: Sprite; dx: number; dy: number; phase: number }

/**
 * Now and then a small flock passes high overhead: only its shadows show, sliding over the land (and lost over
 * the void, where there is nothing to fall on) with their wings beating.
 */
export function birds(host: FxHost): FxModule {
  const layer = new Container();
  const mask = new Graphics(host.coast);
  host.layers.ground.addChild(mask, layer);
  layer.mask = mask;
  // Pixi tessellates the coast's 8,662 rects and packs them into a buffer the first time it draws them: here, as the
  // effects load, rather than on the first flock's frame, 6 s in (where the ground group's build took 48 ms at 4x
  // throttle). Nothing marks it used until a flock has flown, nor while the islands aren't shown, so Pixi's GC would
  // drop it after a minute and the next flock build it again: the coast's context is kept out of the GC's reach, as it
  // lives as long as the islands do (the clouds' stencil on WebGL1 draws it too).
  host.coast.autoGarbageCollect = false;
  const contexts = host.app.renderer.graphicsContext;
  if (!contexts.updateGpuContext(host.coast).isBatchable) contexts.getContextRenderData(host.coast);
  // Drawn only while a flock flies: an empty masked layer still pushes and pops its coast stencil every frame.
  // Toggled at a flock's start and end, which rebuilds only the small ground group.
  layer.renderable = false;
  // On one sheet, so a wingbeat never rebuilds the layer's draw order.
  const frames: Texture[] = packTextures(FRAMES.map(rows => pixelTexture(11, 5, img => rows.forEach((r, y) => [...r].forEach((c, x) => c === 'x' && setPixel(img, x, y, 0x000000))))));
  let flock: { birds: Bird[]; x: number; y: number; vx: number; vy: number; age: number } | null = null;
  let wait = 6;

  return {
    update(f: FxFrame) {
      if (!flock) {
        wait -= f.dt;
        if (wait > 0) return;
        wait = 16 + Math.random() * 14;
        // Enters from the west or east edge of the view, heading across it on a slight diagonal.
        const v = f.view, dir = Math.random() < 0.5 ? 1 : -1;
        const speed = B * (3.2 + Math.random());
        const y = v.y0 + (0.2 + Math.random() * 0.6) * (v.y1 - v.y0);
        const n = 2 + Math.floor(Math.random() * 4);
        const list: Bird[] = [];
        for (let i = 0; i < n; i++) {
          const s = new Sprite(frames[0]);
          s.anchor.set(0.5);
          s.alpha = 0.26;
          layer.addChild(s);
          // A loose V behind the leader.
          const rank = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
          list.push({ s, dx: -dir * rank * B * 0.9 + (Math.random() - 0.5) * B * 0.3, dy: side * rank * B * 0.55, phase: Math.random() * 3 });
        }
        layer.renderable = true;
        flock = { birds: list, x: dir > 0 ? v.x0 - B * 2 : v.x1 + B * 2, y, vx: dir * speed, vy: (Math.random() - 0.5) * speed * 0.4, age: 0 };
      }
      const fl = flock;
      fl.age += f.dt;
      fl.x += fl.vx * f.dt;
      fl.y += fl.vy * f.dt;
      for (const b of fl.birds) {
        // Flaps in bursts, then glides level.
        const beat = (fl.age * 9 + b.phase) % 12;
        b.s.texture = frames[beat < 6 ? Math.floor(beat) % 3 : 1];
        b.s.scale.set(PX * 1.5);
        // Quarter turns keep the art on its grid: the drawing heads south, the flock east or west.
        b.s.rotation = fl.vx > 0 ? -Math.PI / 2 : Math.PI / 2;
        b.s.position.set(snap(fl.x + b.dx), snap(fl.y + b.dy + Math.sin(fl.age * 1.3 + b.phase) * B * 0.12));
      }
      if (fl.age > 14) { for (const b of fl.birds) b.s.destroy(); flock = null; layer.renderable = false; }
    },
  };
}
