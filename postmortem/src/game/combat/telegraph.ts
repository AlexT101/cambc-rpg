import { Container, Graphics } from 'pixi.js';
import { B } from '../foliage';
import { PX } from '../fx/pixel';
import type { Point } from '../effects';

/**
 * Ground warnings for attacks that land after a windup, ours (the game resolves every attack at once): the tiles
 * a blow will strike, outlined on the art-pixel grid, filling in from their middles as the windup runs, then a flash
 * as it lands. A champion off them when they flash is missed.
 */
export interface Telegraph {
  tiles: Point[];
  /** Game seconds: when it was laid, and when it strikes. */
  from: number;
  at: number;
  color: number;
  onStrike(): void;
  /** Whose it is: a stun to the caster can cancel its pending warnings. */
  owner?: unknown;
  /** Set on striking, or cancelled: a short flash, or a fade out. */
  struck?: number;
  cancelled?: number;
}

/** Seconds the strike's flash and a cancelled warning's fade take. */
const FLASH = 0.22, FADE = 0.25;
export const DANGER = 0xff5a3c;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class Telegraphs {
  readonly view = new Container();
  private list: { t: Telegraph; g: Graphics; keys: Set<string> }[] = [];

  add(t: Telegraph): Telegraph {
    const g = new Graphics();
    this.view.addChild(g);
    this.list.push({ t, g, keys: new Set(t.tiles.map(p => `${p.x},${p.y}`)) });
    return t;
  }

  /** Withdraws an owner's pending warnings, which fade without striking. */
  cancel(owner: unknown, time: number) {
    for (const { t } of this.list) if (t.owner === owner && t.struck === undefined && t.cancelled === undefined) t.cancelled = time;
  }

  clear() {
    for (const { g } of this.list) g.destroy();
    this.list = [];
  }

  /** Each warning's tiles and how firmly it shows (as its outline does), for a dark room to light. */
  glows(time: number): { tiles: Point[]; color: number; strength: number }[] {
    return this.list.map(({ t }) => {
      const n = Math.min(1, (time - t.from) / Math.max(1e-3, t.at - t.from));
      const fade = t.cancelled !== undefined ? 1 - smooth((time - t.cancelled) / FADE) : 1;
      const strength = t.struck !== undefined ? 1 - smooth((time - t.struck) / FLASH) : (0.35 + 0.45 * smooth(n)) * fade;
      return { tiles: t.tiles, color: t.color, strength };
    });
  }

  update(time: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const { t, g, keys } = this.list[i];
      if (t.cancelled === undefined && t.struck === undefined && time >= t.at) { t.struck = time; t.onStrike(); }
      const end = t.struck !== undefined ? t.struck + FLASH : t.cancelled !== undefined ? t.cancelled + FADE : Infinity;
      if (time >= end) { g.destroy(); this.list.splice(i, 1); continue; }
      this.draw(g, t, keys, time);
    }
  }

  private draw(g: Graphics, t: Telegraph, keys: Set<string>, time: number) {
    g.clear();
    const span = Math.max(1e-3, t.at - t.from), n = Math.min(1, (time - t.from) / span);
    const fade = t.cancelled !== undefined ? 1 - smooth((time - t.cancelled) / FADE) : 1;
    const flash = t.struck !== undefined ? 1 - smooth((time - t.struck) / FLASH) : 0;
    // Faint on landing, firmer toward the strike, so the last moment reads.
    const edge = (0.35 + 0.45 * smooth(n)) * fade, fill = (0.1 + 0.16 * n) * fade;
    const tile = Math.round(B / PX), inner = Math.max(0, Math.round(((tile - 2) / 2) * n));
    for (const p of t.tiles) {
      const x0 = p.x * B, y0 = p.y * B;
      // The fill grows from the tile's middle in whole art pixels.
      if (inner > 0) {
        const c = tile / 2, a = Math.round(c - inner) * PX, w = 2 * inner * PX;
        g.rect(x0 + a, y0 + a, w, w).fill({ color: t.color, alpha: t.struck !== undefined ? 0.55 * flash : fill });
      }
      // The outline of the struck area as a whole: only the sides no neighbour shares.
      const side = (dx: number, dy: number) => !keys.has(`${p.x + dx},${p.y + dy}`);
      const o = { color: t.color, alpha: t.struck !== undefined ? flash : edge };
      if (side(0, -1)) g.rect(x0, y0, B, PX).fill(o);
      if (side(0, 1)) g.rect(x0, y0 + B - PX, B, PX).fill(o);
      if (side(-1, 0)) g.rect(x0, y0, PX, B).fill(o);
      if (side(1, 0)) g.rect(x0 + B - PX, y0, PX, B).fill(o);
    }
  }
}

/** Tiles from `from` toward `to` and on, `length` long: a Bresenham line, the start excluded. */
export function lineTiles(from: Point, to: Point, length: number): Point[] {
  const dx = to.x - from.x, dy = to.y - from.y, d = Math.max(Math.abs(dx), Math.abs(dy)) || 1;
  const out: Point[] = [];
  for (let i = 1; i <= length; i++) out.push({ x: Math.round(from.x + (dx * i) / d), y: Math.round(from.y + (dy * i) / d) });
  return out;
}

/** The square of tiles `r` around a point. */
export function squareTiles(c: Point, r: number): Point[] {
  const out: Point[] = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) out.push({ x: c.x + dx, y: c.y + dy });
  return out;
}

export const onTiles = (tiles: Point[], p: Point) => tiles.some(t => t.x === p.x && t.y === p.y);
