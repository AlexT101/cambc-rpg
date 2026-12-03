import { Container, Graphics } from 'pixi.js';
import type { Atlases, Frame } from './atlas';
import { Body, contentBounds } from './breath';

/** The spotlights' warm white, the title card's lightest gold. */
const LIGHT = 0xfff1c4;
/** Seconds: the dark fading in, each light switching on (the champion's, then the monster's), and the fade out on retry. */
const FADE_IN = 0.45, LIGHT_AT = [0.55, 0.95], LIGHT_ON = 0.3, FADE_OUT = 0.4;
/** Art pixels between the two bodies, and around each in its pool of light. */
const GAP = 36, POOL_PAD = 6;
/** A partner stands this many art pixels behind its champion. */
const PARTNER_BEHIND = 14;
/**
 * The lights' bands, widest first, as shares of the light's width with each band's alpha: stacked, they come to
 * about 0.12 at the cone's core and 0.23 at the pool's.
 */
const CONE_BANDS = [[1, 0.032], [0.78, 0.032], [0.56, 0.032], [0.34, 0.032]];
const POOL_BANDS = [[1, 0.064], [0.8, 0.064], [0.6, 0.064], [0.4, 0.064]];
/** Brightness of a body before its light is on. */
const UNLIT = 0.06;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

interface Figure { body: Body; frame: Frame; flip: boolean }

/**
 * The death screen's stage: the champion and the monster that killed it facing each other in the dark, each under
 * a spotlight. Laid out on a grid of whole screen pixels per art pixel, so the lights' steps match the sprites'.
 */
export class DeathScene {
  readonly view = new Container();
  private dark = new Graphics();
  private lights = [new Graphics(), new Graphics()];
  /** The champion's bodies, front first, then the monster. */
  private sides: Figure[][];
  private t = 0;
  private leaving = -1;
  private laidOut = '';

  constructor(atlases: Atlases, champions: string[], monster: string, private voidColor: number, private breathPeriod: number) {
    const figure = (name: string, flip: boolean): Figure => {
      const frame = atlases.sprite('characters', name, 0);
      return { body: new Body(name, frame), frame, flip };
    };
    this.sides = [champions.map(n => figure(n, false)), [figure(monster, true)]];
    this.view.addChild(this.dark, ...this.lights);
    // Partners behind, drawn first.
    for (const side of this.sides) for (const f of [...side].reverse()) this.view.addChild(f.body);
  }

  /** Fades the scene out; `update` reports when it has gone. */
  leave() { if (this.leaving < 0) this.leaving = this.t; }

  /** Advances the scene; returns false once it has faded out. */
  update(dt: number, width: number, height: number): boolean {
    this.t += dt;
    const key = `${width}x${height}`;
    if (key !== this.laidOut) { this.laidOut = key; this.layout(width, height); }
    this.dark.alpha = smooth(this.t / FADE_IN);
    this.sides.forEach((side, i) => {
      const on = smooth((this.t - LIGHT_AT[i]) / LIGHT_ON), v = Math.round((UNLIT + (1 - UNLIT) * on) * 255);
      this.lights[i].alpha = on;
      for (const f of side) f.body.tint = (v << 16) | (v << 8) | v;
    });
    // The monster lives on; the champion stands still.
    this.sides[1][0].body.breathe(this.t / this.breathPeriod);
    if (this.leaving < 0) return true;
    const out = smooth((this.t - this.leaving) / FADE_OUT);
    this.view.alpha = 1 - out;
    if (out < 1) return true;
    this.view.destroy({ children: true });
    return false;
  }

  private layout(width: number, height: number) {
    const bounds = (f: Figure) => ({ ...contentBounds(f.frame), anchorX: f.frame.anchorX, tall: f.frame.anchorY - contentBounds(f.frame).top });
    const tallest = Math.max(...this.sides.flat().map(f => bounds(f).tall));
    // Screen pixels per art pixel: a whole number, the taller body about a third of the screen.
    const k = Math.max(1, Math.floor(Math.min(height / 180, (0.34 * height) / tallest)));
    const snap = (v: number) => Math.round(v / k) * k;
    const feet = snap(height * 0.56);

    this.dark.clear().rect(0, 0, width, height).fill(this.voidColor);
    this.sides.forEach((side, i) => {
      const front = bounds(side[0]), half = front.width / 2;
      // The bodies' fronts GAP apart about the middle: the champion's content centre to the left, the monster's to the right.
      const centre = snap(width / 2 + (i === 0 ? -1 : 1) * (GAP / 2 + half) * k);
      side.forEach((f, j) => {
        const b = bounds(f), mid = b.left + b.width / 2, dir = f.flip ? -1 : 1;
        f.body.scale.set(dir * k, k);
        f.body.position.set(centre - j * PARTNER_BEHIND * k + (b.anchorX - mid) * k * dir, feet);
      });
      const reach = half + POOL_PAD + (side.length - 1) * PARTNER_BEHIND / 2;
      this.drawLight(this.lights[i], centre - ((side.length - 1) * PARTNER_BEHIND * k) / 2, feet, reach, k);
    });
  }

  /**
   * A spotlight from above the screen onto the ground at (cx, feet): a cone widening down to a pool `reach` art
   * pixels each side, each in flat bands, row by art-pixel row.
   */
  private drawLight(g: Graphics, cx: number, feet: number, reach: number, k: number) {
    g.clear();
    const rows = Math.round(feet / k), top = reach * 0.3;
    for (const [share, alpha] of CONE_BANDS) {
      for (let r = 0; r < rows; r++) {
        const half = Math.round((top + ((reach - top) * r) / rows) * share);
        if (half > 0) g.rect(cx - half * k, r * k, 2 * half * k, k);
      }
      g.fill({ color: LIGHT, alpha });
    }
    const ry = Math.max(2, Math.round(reach * 0.28));
    for (const [share, alpha] of POOL_BANDS) {
      const rx = reach * share, h = ry * share;
      for (let j = -Math.ceil(h); j < Math.ceil(h); j++) {
        const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - ((j + 0.5) / h) ** 2)));
        if (half > 0) g.rect(cx - half * k, feet + j * k, 2 * half * k, k);
      }
      g.fill({ color: LIGHT, alpha });
    }
  }
}
