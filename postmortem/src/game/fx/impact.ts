import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import type { FxFrame, FxHost, FxModule, Point } from './index';
import { pixelTexture, PX, setPixel, snap, stepped } from './pixel';

/** The shockwave's radius each frame, as a fraction of the struck area's half-width plus a tile. */
const RING_STEPS = [0.45, 0.7, 0.88, 1.0, 1.08, 1.13];
const RING_MS = 50;

/** An ellipse's outline one art pixel thick, as pixel art draws one: the outer pixels of a filled ellipse. */
function ring(r: number, color: number): Texture {
  const rx = r, ry = Math.max(2, Math.round(r * 0.55)), w = rx * 2 + 1, h = ry * 2 + 1;
  const inside = (x: number, y: number) => ((x - rx) / (rx + 0.5)) ** 2 + ((y - ry) / (ry + 0.5)) ** 2 <= 1;
  return pixelTexture(w, h, img => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      if (inside(x, y) && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1))) setPixel(img, x, y, color);
  });
}

/**
 * Weight to a barrage's landing: a shockwave ring stepping outward from each struck tile, scorched specks left on
 * the ground that fade over a few seconds, and a two-pixel kick of the camera.
 */
export function impact(host: FxHost): FxModule {
  const rings = new Map<number, Texture>();
  const ringOf = (r: number) => {
    let t = rings.get(r);
    if (!t) rings.set(r, (t = ring(r, 0xffb3ea)));
    return t;
  };
  const scorches = new Container();
  const over = new Container();
  host.layers.ground.addChild(scorches);
  host.layers.over.addChild(over);
  const waves: { s: Sprite; age: number; radius: number }[] = [];
  const marks: { g: Graphics; age: number }[] = [];
  let shake = 0;

  return {
    impact(tiles: Point[]) {
      const seen = tiles.filter(t => host.visible(t.x, t.y));
      if (!seen.length) return;
      // One ring round the whole strike.
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const t of seen) { x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.y); x1 = Math.max(x1, t.x); y1 = Math.max(y1, t.y); }
      const s = new Sprite(Texture.EMPTY);
      s.anchor.set(0.5);
      s.scale.set(PX);
      s.blendMode = 'add';
      s.position.set(snap(((x0 + x1) / 2 + 0.5) * B), snap(((y0 + y1) / 2 + 0.55) * B));
      over.addChild(s);
      waves.push({ s, age: 0, radius: (((Math.max(x1 - x0, y1 - y0) + 1) / 2 + 1) * B) / PX });
      for (const t of seen) {
        const cx = (t.x + 0.5) * B, cy = (t.y + 0.55) * B;
        // A scatter of dark specks, the crystals' burn on the ground.
        const g = new Graphics();
        for (let i = 0; i < 9; i++) {
          const a = Math.random() * Math.PI * 2, r = Math.random() * B * 0.38;
          g.rect(snap(cx + Math.cos(a) * r), snap(cy + Math.sin(a) * r * 0.6), PX * (1 + +(Math.random() < 0.3)), PX).fill({ color: i % 3 ? 0x1a1020 : 0x5a2a55 });
        }
        scorches.addChild(g);
        marks.push({ g, age: 0 });
      }
      shake = 0.16;
    },
    update(f: FxFrame) {
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i];
        w.age += f.dt;
        const k = Math.floor((w.age * 1000) / RING_MS);
        w.s.visible = k >= 0;
        if (k >= RING_STEPS.length) { w.s.destroy(); waves.splice(i, 1); continue; }
        if (k >= 0) { w.s.texture = ringOf(Math.round(w.radius * RING_STEPS[k])); w.s.alpha = 0.8 * stepped(1 - k / RING_STEPS.length, 3); }
      }
      for (let i = marks.length - 1; i >= 0; i--) {
        const m = marks[i];
        m.age += f.dt;
        m.g.alpha = 0.7 * stepped(1 - Math.max(0, m.age - 2.5) / 2, 4);
        if (m.age > 4.5) { m.g.destroy(); marks.splice(i, 1); }
      }
      // Two art pixels, alternating each frame, dying away.
      if (shake > 0) {
        shake -= f.dt;
        const a = shake > 0 ? PX * (shake > 0.08 ? 2 : 1) : 0;
        host.shake.x = Math.round(f.time * 60) % 2 ? a : -a;
        host.shake.y = Math.round(f.time * 60) % 2 ? -a / 2 : a / 2;
      }
    },
  };
}
