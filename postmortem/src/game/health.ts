import { Container, Graphics, Sprite } from 'pixi.js';
import type { Atlases } from './atlas';
import { B } from './foliage';

/** The visualiser's health bar settings (its `*HealthBar*` constants and `teamColors[0]`). */
export const HEALTH_BAR = {
  /** Tiles wide, and tiles clear above the sprite's frame. */
  width: 0.9, gap: 0.2,
  /** Fractions of max health a second: the damage trail draining, and a heal filling in. */
  damageDecayPerSecond: 0.5, healRevealPerSecond: 1,
  teamColor: 0x3388ff, championDamageColor: 0xffdc45, campColor: 0xd9b76f, campDamageColor: 0xd94f85, shieldColor: 0xdce8ed,
};

/** The bar's frame in ui-atlas row 16 (column 0; column 1 is its fill): 44x8, the fill inset 2 pixels each side. */
const W = 44, H = 8, INSET = 2;
/** The fill's rows, `[y, x0, x1]` in frame pixels: rounded off at the corners. */
const FILL_ROWS = [[2, 3, 41], [3, 2, 42], [4, 2, 42], [5, 3, 41]];
const halve = (c: number) => ((c >> 17) & 0x7f) << 16 | ((c >> 9) & 0x7f) << 8 | ((c >> 1) & 0x7f);

/** A unit's health, the trail the bar drains or fills toward it, and its shield, all as fractions of max health. */
export interface Health { hp: number; trail: number; shield: number }

/** Moves the trail toward the health at the visualiser's rates; returns whether the bar is still needed. */
export function settle(h: Health, dt: number): boolean {
  const d = h.hp - h.trail, step = dt * (d > 0 ? HEALTH_BAR.healRevealPerSecond : HEALTH_BAR.damageDecayPerSecond);
  h.trail = Math.abs(d) <= step ? h.hp : h.trail + Math.sign(d) * step;
  return h.hp < 1 || h.trail !== h.hp;
}

/** The visualiser's health bar (`z_`): its frame sprite, filled with health, a heal filling in, the damage trail and shield. */
export class HealthBar {
  readonly view = new Container();
  private fill = new Graphics();
  /** The health last drawn: hp, trail and shield. */
  private drawn = [NaN, NaN, NaN];

  constructor(atlases: Atlases, private color: number, private damageColor: number) {
    const frame = new Sprite(atlases.frame('ui-atlas', 16, 0).texture);
    frame.position.set(-W / 2, -H / 2);
    this.fill.position.set(-W / 2, -H / 2);
    this.view.addChild(frame, this.fill);
    this.view.scale.set((HEALTH_BAR.width * B) / W);
  }

  /** Over a sprite whose feet are at (x, y) in world pixels and whose frame stands `anchorY` sprite pixels above them. */
  place(x: number, y: number, anchorY: number) {
    this.view.position.set(x, y - (anchorY / 40 + HEALTH_BAR.gap) * B - (H / 2) * this.view.scale.y);
  }

  draw(h: Health) {
    const d = this.drawn;
    if (h.hp === d[0] && h.trail === d[1] && h.shield === d[2]) return;
    d[0] = h.hp; d[1] = h.trail; d[2] = h.shield;
    // As the visualiser splits it: the bar spans max health, or more when a shield pushes past it.
    const t = h.hp, damage = Math.max(0, h.trail - t), healing = Math.max(0, t - h.trail), n = Math.max(0, h.shield);
    const total = Math.max(1, t + damage + n), span = W - 2 * INSET;
    const g = this.fill.clear();
    const segment = (a: number, b: number, color: number) => {
      if (b <= a) return;
      const x0 = INSET + (span * a) / total, x1 = INSET + (span * b) / total;
      for (const [y, r0, r1] of FILL_ROWS) {
        const l = Math.max(x0, r0), r = Math.min(x1, r1);
        if (r > l) g.rect(l, y, r - l, 1).fill(color);
      }
    };
    segment(0, t - healing, this.color);
    segment(t - healing, t, halve(this.color));
    segment(t, t + damage, this.damageColor);
    segment(t + damage, t + damage + n, HEALTH_BAR.shieldColor);
  }

  destroy() { this.view.destroy({ children: true }); }
}
