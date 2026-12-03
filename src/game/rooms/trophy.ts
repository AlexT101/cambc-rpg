import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { canvasTexture } from '../pixelart';
import type { Atlases, Frame } from '../atlas';
import { B } from '../foliage';
import { stepped } from '../fx/pixel';
import { BRONZE, GOLD, STONE } from './amphitheatre';
import { packTextures } from '../sheet';

/**
 * The trophy: Prism cast in gold on a stone plinth, dropped onto the middle of the floor once the bracket reset is
 * won. Its shadow gathers on the floor first, then it lands with a thud and a ring of dust, and a slow shine runs
 * over the gold now and then.
 */

/** The cast's ramp, lightest first: a warm gold whose shadows stay amber, never brown. */
const CAST = [0xfbeec0, 0xf1d68a, 0xe0b862, 0xcb9a45, 0xb07e34, 0x8c6128, 0x66451d];
/** Where the cast's flat gold sits on the ramp, and how many steps of it the sprite's own shading spans. */
const CAST_TONE = 2.4, DETAIL = 1.8;
/** Art pixels a tile: the plinth's, the room's; the cast's, the characters'. */
const P = 25, CP = 40;
/** The cast stands larger than life, on the room's art grid: one texel to an art pixel of the floor. */
const LIFE = CP / P;
/** Seconds: the shadow's lead, the fall, the shine's pass and the gap between passes. */
const LEAD = 0.7, FALL = 0.55, SHINE = 1.1, SHINE_EVERY = 6;
/** Seconds the camera holds on it after it lands. */
const SETTLE = 1.6;
/** Tiles the drop starts above its plinth's feet. */
const HEIGHT = 9;

/** A time not yet come: its drop, its landing. */
const NONE = -Infinity;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A character's frame recast in gold, its shading kept; `shine` lifts a diagonal band, at `band` along it. */
function castFrames(frame: Frame): Texture[] {
  const src = frame.texture.source.resource as CanvasImageSource, f = frame.texture.frame;
  const w = f.width, h = f.height;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, f.x, f.y, w, h, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const idx = new Int8Array(w * h).fill(-1);
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] >= 128;
  const lum = (i: number) => (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
  let lo = 1, hi = 0;
  for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] >= 128) { lo = Math.min(lo, lum(i)); hi = Math.max(hi, lum(i)); }
  const tone = (i: number) => (lum(i) - lo) / Math.max(1e-3, hi - lo);
  // One gold all over, shaded by its form: lit from the west and above, a bright rim on its sunward edges and a dark
  // one on the far side. The sprite's own shading carries through, and where it changes sharply (the lines between
  // hair and face, cloak and arm) the darker side is cut a step deeper, so the figure reads as sculpted.
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = (i / w) | 0;
    if (!solid(x, y)) continue;
    let k = CAST_TONE + (0.5 - tone(i)) * DETAIL + (x / w - 0.5) * 1.1 + (y / h - 0.5) * 0.6;
    if (!solid(x + 1, y) || !solid(x, y + 1)) k += 1.4;
    else if (!solid(x - 1, y) || !solid(x, y - 1)) k -= 1.2;
    else {
      let lighter = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) lighter = Math.max(lighter, tone((y + dy) * w + x + dx) - tone(i));
      if (lighter > 0.22) k += 1;
    }
    idx[i] = Math.max(0, Math.min(CAST.length - 1, Math.round(k)));
  }
  const paint = (band: number) => {
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const o = out.getContext('2d')!, im = o.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      if (idx[i] < 0) continue;
      const x = i % w, y = (i / w) | 0, along = x + y * 0.5, lift = Math.abs(along - band) < 1.5 ? 3 : Math.abs(along - band) < 3 ? 1 : 0;
      const col = CAST[Math.max(0, idx[i] - lift)];
      im.data[i * 4] = (col >> 16) & 255; im.data[i * 4 + 1] = (col >> 8) & 255; im.data[i * 4 + 2] = col & 255; im.data[i * 4 + 3] = 255;
    }
    o.putImageData(im, 0, 0);
    return canvasTexture(out);
  };
  const reach = Math.ceil(w + h * 0.5) + 8;
  // Frame 0 is the plain cast; then the band a pixel further along in each.
  return [paint(-99), ...Array.from({ length: reach }, (_, n) => paint(n - 4))];
}

/** A plinth, 35 by 25 art pixels (wide enough to cover the medallion's boss), anchored at its front foot's middle: base moulding, a die with a bronze plaque, a cornice, a top. */
function plinthTexture(): { texture: Texture; ax: number; ay: number; top: number } {
  const w = 35, h = 25, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(w, h);
  const set = (x: number, y: number, col: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    img.data[i] = (col >> 16) & 255; img.data[i + 1] = (col >> 8) & 255; img.data[i + 2] = col & 255; img.data[i + 3] = 255;
  };
  // Rows from the top: the top face (seen from above), the cornice, the die, the base.
  const topRows = 10, cornice = 3, die = 8, base = 4;
  for (let y = 0; y < topRows; y++) for (let x = 1; x < w - 1; x++) set(x, y, y === 0 ? STONE[2] : x === 1 ? STONE[1] : y === topRows - 1 ? STONE[0] : STONE[1]);
  let y0 = topRows;
  for (let y = 0; y < cornice; y++) for (let x = 0; x < w; x++) set(x, y0 + y, [STONE[1], STONE[3], STONE[5]][y]);
  y0 += cornice;
  for (let y = 0; y < die; y++) for (let x = 2; x < w - 2; x++) {
    // West-lit: the left edge catches the sun, the right falls off.
    set(x, y0 + y, x === 2 ? STONE[1] : x >= w - 4 ? STONE[4] : STONE[3]);
  }
  // The plaque: bronze, bevelled, two lines of gold lettering too small to read from the floor.
  const px0 = 11, px1 = w - 12, py0 = y0 + 1, py1 = y0 + die - 2;
  for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1; x++) {
    const edge = x === px0 || y === py0 ? BRONZE[1] : x === px1 || y === py1 ? BRONZE[4] : BRONZE[2];
    set(x, y, edge);
  }
  for (const ly of [py0 + 2, py0 + 4]) for (let x = px0 + 2; x <= px1 - 2; x++) if (((x * 7 + ly * 3) % 5) !== 0) set(x, ly, GOLD[2]);
  y0 += die;
  for (let y = 0; y < base; y++) for (let x = 0; x < w; x++) set(x, y0 + y, [STONE[0], STONE[2], STONE[4], STONE[6]][y]);
  ctx.putImageData(img, 0, 0);
  // The cast stands on the top face's middle: `top` is that row, from the texture's top.
  return { texture: canvasTexture(c), ax: w / 2, ay: h - 1, top: Math.floor(topRows / 2) };
}

export interface Trophy {
  /** The plinth's feet, in tiles: the tile it stands on. */
  tile: { x: number; y: number };
  /** Starts the drop; `landed` runs as it hits the floor. */
  drop(time: number, landed: () => void): void;
  update(time: number, dt: number): void;
  /** Where the camera should look while it falls and settles, or null. */
  framing(time: number): { x: number; y: number } | null;
  /** When the camera lets it go, once it has landed and settled; -1 until then. */
  settledAt(): number;
  /** Stands already landed and settled, no fall: a win kept from an earlier visit. */
  stand(time: number): void;
}

/** The trophy over a tile's middle; nothing shows until it drops. */
export function trophy(atlases: Atlases, sorted: Container, shadows: Container, tile: { x: number; y: number }, at: { x: number; y: number }): Trophy {
  const frames = packTextures(castFrames(atlases.sprite('characters', 'prism', 0)));
  const frame = atlases.sprite('characters', 'prism', 0);
  const plinth = plinthTexture();
  const body = new Container();
  const stone = new Sprite(plinth.texture);
  stone.anchor.set(plinth.ax / plinth.texture.width, plinth.ay / plinth.texture.height);
  stone.scale.set(B / P);
  const cast = new Sprite(frames[0]);
  cast.anchor.set(Math.round(frame.anchorX) / frame.width, Math.round(frame.anchorY) / frame.height);
  cast.scale.set((B / CP) * LIFE);
  // Its left edge on the floor's art grid, as the plinth's is.
  const left = at.x / (B / P) - Math.round(frame.anchorX);
  cast.position.set((Math.round(left) - left) * (B / P), -(plinth.ay - plinth.top) * (B / P));
  body.addChild(stone, cast);
  body.position.set(at.x, at.y);
  body.zIndex = at.y;
  body.visible = false;
  sorted.addChild(body);
  // Its shadow: the plinth's footprint, cast a little east and north, away from the sun.
  const shadow = new Graphics();
  const sw = (plinth.texture.width / 2) * (B / P);
  // Whole art pixels from its middle's edges, so it lands on the floor's grid.
  shadow.rect(-sw - 2, -B * 0.36, sw * 2 + 6, B * 0.36).fill({ color: 0x0a0b10, alpha: 0.3 });
  shadow.rect(-sw + 4, -B * 0.48, sw * 2, B * 0.12).fill({ color: 0x0a0b10, alpha: 0.18 });
  shadow.position.set(at.x, at.y);
  shadow.visible = false;
  shadows.addChild(shadow);

  const dust: { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; base: number }[] = [];
  const smoke = [0, 1, 2, 3].map(r => atlases.sprite('effects', 'smoke', r));
  const burst = () => {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3, f = smoke[Math.floor(Math.random() * 4)];
      const s = new Sprite(f.texture);
      s.anchor.set(0.5, 0.8);
      s.tint = 0xece6da;
      const base = (B / 40) * (0.6 + Math.random() * 0.35);
      s.scale.set(base);
      const x = at.x + Math.cos(a) * sw * 1.1, y = at.y - B * 0.18 + Math.sin(a) * B * 0.32;
      // Behind the plinth on its far side, in front on its near one.
      s.zIndex = Math.sin(a) > 0 ? at.y + 1 : at.y - 1;
      sorted.addChild(s);
      dust.push({ s, x, y, vx: Math.cos(a) * B * 1.6, vy: Math.sin(a) * B * 0.6 - B * 0.12, age: 0, life: 0.55 + Math.random() * 0.25, base });
    }
  };

  // Unset times are NONE, not -1: one stood from the start dates its drop before the clock's 0.
  let dropAt = NONE, landedAt = NONE, onLand: (() => void) | null = null, nextShine = 0;
  return {
    tile,
    framing(time) {
      // From the shadow's first sign until it has settled a moment: the cast's middle, so the fall is in view.
      if (dropAt === NONE || (landedAt !== NONE && time > landedAt + SETTLE)) return null;
      return { x: at.x, y: at.y - B * 1.2 };
    },
    settledAt: () => (landedAt === NONE ? -1 : landedAt + SETTLE),
    stand(time) {
      if (dropAt !== NONE) return;
      // Settled a second ago, so the camera never looks at it.
      landedAt = time - SETTLE - 1;
      dropAt = landedAt - LEAD - FALL;
      body.visible = shadow.visible = true;
      body.position.y = at.y;
      nextShine = time + 1.2;
    },
    drop(time, landed) {
      if (dropAt !== NONE) return;
      dropAt = time;
      onLand = landed;
      shadow.visible = true;
      shadow.alpha = 0;
    },
    update(time, dt) {
      for (let i = dust.length - 1; i >= 0; i--) {
        const p = dust[i];
        p.age += dt;
        const n = p.age / p.life;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= Math.exp(-dt * 5); p.vy *= Math.exp(-dt * 5);
        p.s.position.set(Math.round(p.x / 2) * 2, Math.round(p.y / 2) * 2);
        p.s.scale.set(p.base * (1 + 0.7 * n));
        p.s.alpha = 0.8 * stepped(1 - n, 3);
        if (n >= 1) { p.s.destroy(); dust.splice(i, 1); }
      }
      if (dropAt === NONE) return;
      const t = time - dropAt;
      // The shadow gathers as it nears, from a faint spot to its full footprint.
      const near = smooth(t / (LEAD + FALL));
      shadow.alpha = near;
      shadow.scale.set(0.45 + 0.55 * near, 0.6 + 0.4 * near);
      if (t < LEAD) return;
      body.visible = true;
      const f = Math.min(1, (t - LEAD) / FALL);
      // Falling: gathering speed all the way down.
      body.position.y = at.y - HEIGHT * B * (1 - f * f);
      if (f >= 1 && landedAt === NONE) {
        landedAt = time;
        body.position.y = at.y;
        burst();
        onLand?.();
        nextShine = time + 1.2;
      }
      if (landedAt === NONE) return;
      // A shine runs over the gold now and then, eased, a pixel a frame of the band.
      if (time >= nextShine) {
        const p = (time - nextShine) / SHINE;
        if (p >= 1) { cast.texture = frames[0]; nextShine = time + SHINE_EVERY * (0.8 + Math.random() * 0.4); }
        else cast.texture = frames[1 + Math.min(frames.length - 2, Math.floor(smooth(p) * (frames.length - 1)))];
      }
    },
  };
}
