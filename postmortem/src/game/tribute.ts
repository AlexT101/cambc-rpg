import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { B } from './foliage';
import { dot, glowTexture, pixelTexture, PX, setPixel, snap, stepped } from './fx/pixel';

export interface Point { x: number; y: number }

/** What a tribute needs of the game: where the gems leave from and go, and word as they land. */
export interface TributeHost {
  /** The champion's chest, world pixels, now. */
  from(): Point;
  /** The altar's glyph on its floating stone, world pixels, now (with its float). */
  crystal(): Point;
  /** The altar's foot, world pixels. */
  foot: Point;
  /** `n` of the flight's gems have landed. */
  landed(n: number): void;
  /** The altar takes the tribute: the light bursts. */
  burst(): void;
}

/** A gem lifting off the champion, then drawn into the altar. */
interface Bit { s: Sprite; launch: number; fan: Point; side: number; trail: number; done: boolean }
/** A spark: a pixel flung, falling to its floor and blinking out there; or a trail's, hanging where it was dropped. */
interface Spark { s: Sprite; x: number; y: number; vx: number; vy: number; floor: number; age: number; life: number; fall: boolean }

/** Seconds each gem rises off the champion, then flies to the altar. */
const RISE = 0.3, HOME = 0.45;
/** After the last gem lands, before the burst; and how long the burst plays. */
const HOLD = 0.25, BURST = 1.7;
/** The glyph's height over the altar's foot in the art's own pixels (its frame is 59 tall, its foot at 54). */
export const GLYPH = 36;

const PINK = 0xff9df2, PALE = 0xffe3fa, HOT = 0xff5fd2, VIOLET = 0xc9a2ff, GOLD = 0xffd56a;

let gemTex: Texture | null = null;
/** A cut gem of 7 by 7 art pixels: outlined, lit from the top left, a white glint. */
function gemTexture() {
  if (gemTex) return gemTex;
  const rows = ['...o...', '..ohl..', '.ohllo.', 'ohlppdo', '.olpdo.', '..odo..', '...o...'];
  const tone: Record<string, number> = { o: 0x6e1a5a, h: 0xffffff, l: PINK, p: HOT, d: 0xa82e8c };
  gemTex = pixelTexture(7, 7, img => rows.forEach((r, y) => [...r].forEach((c, x) => { if (tone[c] !== undefined) setPixel(img, x, y, tone[c]); })));
  return gemTex;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const easeOut = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

/**
 * Gems given at the altar: they lift off the champion one after another in a fan, swirl in to the altar's glyph
 * trailing sparks, each lighting it a step brighter as it lands, its stone rising and trembling as it fills. Then it
 * takes them: a flash, a column of light up into the sky, rings racing out over the ground, sparks raining round it,
 * and the count given rising off it as the stone drops back to its float.
 */
export class Tribute {
  /** Over the bodies (in the sorted layer, on top), and on the ground under them. */
  readonly view = new Container({ isRenderGroup: true });
  readonly ground = new Container({ isRenderGroup: true });
  /** Tiles the altar's stone is raised, and art pixels it trembles across. */
  lift = 0;
  shake = 0;
  private t = 0;
  private bits: Bit[] = [];
  private sparks: Spark[] = [];
  private landedCount = 0;
  private readonly lastLanding: number;
  private burstAt = Infinity;
  private bump = 0;
  private readonly aura: Sprite;
  private readonly flash: Sprite;
  private readonly pool: Sprite;
  private readonly beam = new Graphics();
  private readonly rings = new Graphics();
  private label: Text | null = null;

  constructor(private readonly host: TributeHost, readonly gems: number) {
    this.view.zIndex = 1e9;
    const n = Math.min(24, Math.max(5, Math.round(Math.sqrt(gems) * 2.2))), gap = Math.min(0.09, 1.1 / n);
    for (let k = 0; k < n; k++) {
      const s = new Sprite(gemTexture());
      s.anchor.set(0.5);
      s.scale.set(PX);
      s.alpha = 0;
      this.view.addChild(s);
      // Fanned out over the champion's head, alternating sides, each swinging in from its own side.
      const side = k % 2 ? 1 : -1, a = (k / Math.max(1, n - 1) - 0.5) * 2.4;
      this.bits.push({ s, launch: k * gap, fan: { x: Math.sin(a) * 0.8 * B, y: -(0.85 + 0.35 * Math.cos(a) + Math.random() * 0.2) * B }, side, trail: 0, done: false });
    }
    this.lastLanding = (n - 1) * gap + RISE + HOME;

    const glow = (rx: number, ry: number, tint: number) => {
      const s = new Sprite(glowTexture(rx, ry, 4));
      s.anchor.set(0.5);
      s.scale.set(PX);
      s.tint = tint;
      s.blendMode = 'add';
      s.alpha = 0;
      return s;
    };
    this.aura = glow(11, 20, HOT);
    this.flash = glow(30, 30, PALE);
    this.pool = glow(Math.round((3 * B) / PX), Math.round((1.5 * B) / PX), PINK);
    this.pool.position.set(snap(host.foot.x), snap(host.foot.y - B * 0.15));
    this.beam.blendMode = 'add';
    this.ground.addChild(this.pool, this.rings);
    this.view.addChild(this.beam, this.aura, this.flash);
  }

  /** Gems still on their way: the purse counts them as carried until they land. */
  get remaining() { return this.gems - Math.round((this.gems * this.landedCount) / this.bits.length); }

  /** Steps it on; false once it has played out. */
  update(dt: number): boolean {
    this.t += dt;
    const t = this.t, c = this.host.crystal();
    this.flyBits(t, dt, c);
    this.bump = Math.max(0, this.bump - dt * 4);
    const charge = this.landedCount / this.bits.length;

    if (this.burstAt === Infinity && t >= this.lastLanding + HOLD) {
      this.burstAt = t;
      this.burst(c);
      this.host.burst();
    }
    const b = t - this.burstAt;
    // The stone rises and trembles as it fills, pops up as it takes them and settles back with a bounce.
    if (b < 0) {
      this.lift = 0.12 * charge + 0.04 * this.bump;
      this.shake = charge > 0.5 && Math.random() < charge * 0.6 ? (Math.random() < 0.5 ? -1 : 1) : 0;
    } else {
      const k = b / 1.3;
      this.lift = k >= 1 ? 0 : 0.4 * Math.exp(-4 * k) * Math.cos(k * Math.PI * 3) * (1 - smooth(k));
      this.shake = 0;
    }
    this.aura.position.set(snap(c.x), snap(c.y));
    const glowing = b < 0 ? 0.18 + 0.5 * charge + 0.35 * this.bump + (charge > 0 ? 0.06 * Math.sin(t * 30) : 0) : 0.9 * (1 - b / 1.2);
    this.aura.alpha = stepped(glowing, 5);
    this.updateBurst(b, c);
    this.updateSparks(dt);
    return !(b > BURST && this.sparks.length === 0);
  }

  private flyBits(t: number, dt: number, c: Point) {
    for (const bit of this.bits) {
      if (bit.done) continue;
      const age = t - bit.launch;
      if (age < 0) continue;
      let x: number, y: number;
      if (age < RISE) {
        // Off the champion's chest, out over its head.
        const f = this.host.from(), e = easeOut(age / RISE);
        x = f.x + bit.fan.x * e;
        y = f.y + bit.fan.y * e;
      } else {
        // Drawn in faster and faster, swinging round its side of the altar.
        const f = this.host.from(), p0 = { x: f.x + bit.fan.x, y: f.y + bit.fan.y }, u = Math.min(1, (age - RISE) / HOME), e = u * u;
        const p1 = { x: (p0.x + c.x) / 2 + bit.side * 1.4 * B, y: Math.min(p0.y, c.y) - 1.2 * B };
        x = (1 - e) ** 2 * p0.x + 2 * (1 - e) * e * p1.x + e * e * c.x;
        y = (1 - e) ** 2 * p0.y + 2 * (1 - e) * e * p1.y + e * e * c.y;
        if (u >= 1) { this.land(bit, c); continue; }
      }
      bit.s.alpha = 1;
      bit.s.position.set(snap(x), snap(y));
      bit.trail -= dt;
      if (bit.trail <= 0) {
        bit.trail = 0.03;
        const colors = [PINK, PALE, VIOLET];
        this.spark(bit.s.x, bit.s.y, 0, B * 0.3, colors[Math.floor(Math.random() * 3)], 0.28, false);
      }
    }
  }

  private land(bit: Bit, c: Point) {
    bit.done = true;
    bit.s.destroy();
    this.landedCount++;
    this.bump = 1;
    this.host.landed(this.landedCount);
    // A little splash of light where it went in.
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      this.spark(c.x, c.y, Math.cos(a) * B * 2.2, Math.sin(a) * B * 2.2, k % 2 ? PALE : PINK, 0.22, false);
    }
  }

  private burst(c: Point) {
    // Sparks thrown up and out, raining down round the altar.
    const colors = [PINK, PINK, PALE, VIOLET, HOT, GOLD];
    for (let k = 0; k < 44; k++) {
      const a = Math.random() * Math.PI * 2, speed = (1.6 + Math.random() * 2.8) * B;
      const floor = this.host.foot.y + (Math.random() - 0.5) * 1.6 * B;
      this.spark(c.x, c.y, Math.cos(a) * speed, -Math.abs(Math.sin(a)) * speed - B * 1.5, colors[k % colors.length], 0.5 + Math.random() * 0.6, true, floor, k % 5 === 0 ? 2 : 1);
    }
    this.label = new Text({
      text: `+${this.gems}`, resolution: 3, textureStyle: { scaleMode: 'nearest' },
      style: { fontFamily: 'Silkscreen', fontSize: 16, fill: PALE, stroke: { color: 0x4a1240, width: 4 } },
    });
    this.label.anchor.set(0.5, 1);
    this.view.addChild(this.label);
  }

  private updateBurst(b: number, c: Point) {
    const foot = this.host.foot;
    this.beam.clear();
    this.rings.clear();
    if (b < 0) return;
    // The flash, and the light pooled on the ground.
    this.flash.position.set(snap(c.x), snap(c.y));
    this.flash.alpha = stepped(1 - b / 0.45, 4);
    this.pool.alpha = 0.8 * stepped(1 - b / 1.1, 4);
    // A column of light up from the altar into the sky, narrowing away in whole art pixels.
    const width = Math.round(15 * (1 - easeOut(b / 0.9)) * Math.min(1, b / 0.06));
    if (width > 0) {
      const top = foot.y - 12 * B, x = snap(c.x);
      const band = (w: number, alpha: number, color: number) => {
        if (w <= 0) return;
        const left = x - Math.floor(w / 2) * PX, h = snap(foot.y - B * 0.2) - top;
        // Fading out up the sky in three steps.
        for (let s = 0; s < 3; s++) this.beam.rect(left, top + (h * s) / 3, w * PX, h / 3 + PX).fill({ color, alpha: alpha * (0.4 + 0.3 * s) });
      };
      band(width, 0.35, HOT);
      band(width - 4, 0.6, PINK);
      band(Math.max(1, width - 9), 0.95, 0xffffff);
    }
    // Two rings racing out over the ground, pixel by pixel.
    for (const [delay, color] of [[0, PINK], [0.16, VIOLET]] as const) {
      const r = b - delay;
      if (r < 0 || r > 0.9) continue;
      const rx = (0.5 + 3.4 * easeOut(r / 0.9)) * B, ry = rx * 0.5, alpha = stepped(1 - r / 0.9, 3);
      const n = Math.ceil((Math.PI * (rx + ry)) / PX);
      const seen = new Set<string>();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, px = snap(foot.x + Math.cos(a) * rx), py = snap(foot.y - B * 0.15 + Math.sin(a) * ry), key = `${px},${py}`;
        if (seen.has(key)) continue;
        seen.add(key);
        this.rings.rect(px - PX / 2, py - PX / 2, PX, PX);
      }
      this.rings.fill({ color, alpha });
    }
    // The count given, rising off the stone.
    if (this.label) {
      const k = easeOut(b / 1.2);
      this.label.position.set(snap(c.x), snap(c.y - B * (0.9 + 0.8 * k)));
      this.label.alpha = b < 0.08 ? stepped(b / 0.08, 2) : stepped(1 - (b - 1.1) / 0.6, 3);
      this.label.scale.set(b < 0.12 ? 1.5 : 1);
    }
  }

  private spark(x: number, y: number, vx: number, vy: number, color: number, life: number, fall: boolean, floor = Infinity, size = 1) {
    const s = dot(color, size);
    s.anchor.set(0.5);
    s.position.set(snap(x), snap(y));
    this.view.addChild(s);
    this.sparks.push({ s, x, y, vx, vy, floor, age: 0, life, fall });
  }

  private updateSparks(dt: number) {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.age += dt;
      if (p.fall) {
        if (p.y < p.floor) {
          p.vy += 9 * B * dt;
          p.x += p.vx * dt;
          p.y = Math.min(p.floor, p.y + p.vy * dt);
        }
        // Lying on the ground, it blinks before it goes.
        p.s.alpha = p.y >= p.floor ? (Math.floor(p.age * 14) % 2 ? 0.4 : 1) : 1;
        if (p.age > p.life + 0.5) { p.s.destroy(); this.sparks.splice(i, 1); continue; }
      } else {
        p.vx *= 1 - dt * 6;
        p.vy *= 1 - dt * 6;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.s.alpha = stepped(1 - p.age / p.life, 3);
        if (p.age >= p.life) { p.s.destroy(); this.sparks.splice(i, 1); continue; }
      }
      p.s.position.set(snap(p.x), snap(p.y));
    }
  }

  destroy() {
    this.view.destroy({ children: true });
    this.ground.destroy({ children: true });
  }
}
