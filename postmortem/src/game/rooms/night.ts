import { Container, Graphics, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import { B } from '../foliage';
import { SOURCES } from '../fx/lights';
import { glowTexture } from '../fx/pixel';
import type { Telegraphs } from '../combat/telegraph';

/**
 * Night over a room: a light map one texel per art pixel, multiplied over everything under it, so light and dark
 * fall on the art's grid. The map is a cool ambient where the room has stone (darker on the floor) plus light
 * pools: lamps the room places, every spell sprite in its own hue, and the ground warnings in theirs. Spells draw
 * in `effects`, over the dark, so they keep their full colour and read as the light's source.
 */

/** Ambient over the stone (the painter's night mask darkens the floor's share of it). */
const AMBIENT = [0.34, 0.355, 0.44];
/** Seconds night takes to fall or lift. */
const FALL = 2.6, LIFT = 3;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const rgb = (r: number, g: number, b: number) => (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);

/** A texture's mean colour, weighted by alpha and raised to full brightness: the hue of the light it gives. */
const hues = new Map<number, number>();
function hueOf(t: Texture): number {
  const known = hues.get(t.uid);
  if (known !== undefined) return known;
  const src = t.source.resource as CanvasImageSource | undefined, f = t.frame;
  let out = 0xffffff;
  if (src && f.width > 0 && f.height > 0) {
    const w = Math.min(32, Math.ceil(f.width)), h = Math.min(32, Math.ceil(f.height));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    try {
      ctx.drawImage(src, f.x, f.y, f.width, f.height, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h).data;
      let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0; i < d.length; i += 4) { const k = d[i + 3]; r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; a += k; }
      // A canvas not painted yet (a beam before its first draw): ask again later.
      if (!a) return 0xffffff;
      const m = Math.max(r, g, b);
      // Halfway to white: a pure hue would light the floor in one channel only.
      out = rgb(0.5 + (0.5 * r) / m, 0.5 + (0.5 * g) / m, 0.5 + (0.5 * b) / m);
    } catch { /* an unreadable source lights white */ }
  }
  hues.set(t.uid, out);
  return out;
}

export interface Lamp { sprite: Sprite; core: Sprite | null }

export class Night {
  /** Multiplied over the room: add between its sprites and its health bars. */
  readonly overlay: Sprite;
  /** Spells' layer while it is dark, over the overlay. */
  readonly effects = new Container();
  private readonly rt: RenderTexture;
  private readonly lights = new Container();
  private readonly lamps = new Container();
  private readonly dynamic = new Container();
  private pool: Sprite[] = [];
  private readonly tiles = new Graphics();
  /** A tile in art pixels. */
  private readonly tile: number;
  private pooled = 0;
  private readonly poolTexture = glowTexture(24, 24, 4, 1.3);
  /** 0 by day, 1 at full night; `p` runs linearly toward `target`, the level eases. */
  level = 0;
  private p = 0;
  private target = 0;
  private delay = 0;

  /**
   * `ambient`: the room's stone in greys, the share of the ambient each pixel gets, clear where there is none;
   * `px` world pixels an art pixel; `unlit`: a texture source whose sprites give no light (dash afterimages).
   */
  constructor(private renderer: Renderer, ambient: HTMLCanvasElement, private px: number, private unlit?: unknown) {
    const w = ambient.width, h = ambient.height;
    this.rt = RenderTexture.create({ width: w, height: h, scaleMode: 'nearest' });
    this.overlay = new Sprite(this.rt);
    this.overlay.scale.set(px);
    this.overlay.blendMode = 'multiply';
    this.overlay.visible = false;
    const tex = Texture.from(ambient);
    tex.source.scaleMode = 'nearest';
    const stone = new Sprite(tex);
    stone.tint = rgb(AMBIENT[0], AMBIENT[1], AMBIENT[2]);
    this.tiles.blendMode = 'add';
    this.tile = B / px;
    this.lights.addChild(stone, this.lamps, this.dynamic, this.tiles);
    this.effects.sortableChildren = true;
  }

  /** Whether it is dark at all, or falling dark. */
  get on() { return this.target > 0 || this.level > 0; }

  set(on: boolean, instant = false, delay = 0) {
    this.target = on ? 1 : 0;
    this.delay = delay;
    if (instant) { this.p = this.level = this.target; this.delay = 0; }
  }

  /** A light pool `rx` by `ry` art pixels, positioned (in world pixels) and dimmed by its owner. */
  lamp(rx: number, ry: number, color: number, core?: Texture): Lamp {
    const sprite = new Sprite(glowTexture(rx, ry, 5, 1.25));
    sprite.anchor.set(0.5);
    sprite.tint = color;
    sprite.blendMode = 'add';
    this.lamps.addChild(sprite);
    let c: Sprite | null = null;
    if (core) {
      // The fire lights itself: its own shape added over the dark, so the flame keeps its colours and nothing round
      // it shows a halo. Its owner keeps the texture and anchor in step with the flame's.
      c = new Sprite(core);
      c.blendMode = 'add';
      this.lamps.addChild(c);
    }
    return { sprite, core: c };
  }

  /** Puts a lamp at a point in world pixels. */
  place(l: Lamp, x: number, y: number) {
    l.sprite.position.set(Math.round(x / this.px), Math.round(y / this.px));
    l.core?.position.set(Math.round(x / this.px), Math.round(y / this.px));
  }

  private light(x: number, y: number, r: number, color: number, alpha: number, flat = 1) {
    let s = this.pool[this.pooled];
    if (!s) {
      s = new Sprite(this.poolTexture);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      this.dynamic.addChild(s);
      this.pool.push(s);
    }
    this.pooled++;
    s.visible = true;
    s.position.set(Math.round(x / this.px), Math.round(y / this.px));
    // r in world pixels; the texture's radius is 24 art pixels.
    s.scale.set(r / this.px / 24, (r * flat) / this.px / 24);
    s.tint = color;
    s.alpha = alpha;
  }

  update(dt: number, telegraphs: Telegraphs, warnTime: number, bodies: { sprite: string; x: number; y: number; alpha: number }[]) {
    if (this.delay > 0) this.delay -= dt;
    else {
      const rate = dt / (this.target > this.p ? FALL : LIFT);
      this.p = this.target > this.p ? Math.min(this.target, this.p + rate) : Math.max(this.target, this.p - rate);
    }
    this.level = smooth(this.p);
    this.overlay.visible = this.level > 0.001;
    if (!this.overlay.visible) return;
    this.overlay.alpha = this.level;

    this.pooled = 0;
    // Spells light what is round them, in their own hue: a light along each sprite's length, as wide as it is tall.
    for (const c of this.effects.children) {
      if (!c.visible || c.alpha <= 0.02 || !(c instanceof Sprite) || c.texture.source === this.unlit) continue;
      const t = c.texture, len = Math.abs(t.frame.width * c.scale.x), thick = Math.abs(t.frame.height * c.scale.y);
      const r = Math.max(0.45 * B, Math.min(1.3 * B, thick * 0.9 + 0.35 * B)), n = Math.min(6, Math.max(1, Math.round(len / (r * 2.2))));
      const cos = Math.cos(c.rotation), sin = Math.sin(c.rotation), color = hueOf(t), a = Math.min(1, c.alpha) * (n > 1 ? 0.7 : 0.55);
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0 : (i / (n - 1) - 0.5) * len * 0.85;
        if (this.pooled < 220) this.light(c.x + cos * f, c.y + sin * f, r, color, a);
      }
    }
    // Gold and gems shine in the dark as they do outdoors, a little wider.
    for (const b of bodies) {
      const src = SOURCES[b.sprite];
      if (src && b.alpha > 0 && this.pooled < 230) this.light(b.x, b.y - B * 0.15, src.rx * 1.3 * B, src.color, Math.min(1, src.alpha * 2) * b.alpha, src.ry / src.rx);
    }
    // Warnings light their own tiles, square, firmer toward the strike, with a faint spill round them.
    this.tiles.clear();
    for (const w of telegraphs.glows(warnTime)) for (const p of w.tiles) {
      this.tiles.rect(p.x * this.tile, p.y * this.tile, this.tile, this.tile).fill({ color: w.color, alpha: 0.42 * w.strength });
      if (this.pooled < 300) this.light((p.x + 0.5) * B, (p.y + 0.5) * B, B * 0.9, w.color, 0.16 * w.strength, 0.85);
    }
    for (let i = this.pooled; i < this.pool.length; i++) this.pool[i].visible = false;

    this.renderer.render({ container: this.lights, target: this.rt, clear: true, clearColor: [1, 1, 1, 1] });
  }
}
