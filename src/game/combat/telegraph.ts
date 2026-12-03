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
  /** A tell that strikes nothing (Issac's dash path): no threat to step around. */
  tell?: boolean;
  /**
   * A unit spell's: its one tile follows its target body (`follow` gives its tile, or null once gone) until `lockAt`,
   * drawn as an outline only, then holds and fills until the strike, so the fill is the time left to step aside.
   */
  follow?: () => Point | null;
  lockAt?: number;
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
  /** How much firmer warnings draw than by day: a dark room dims them with the floor they are painted on. */
  boost = 1;
  /**
   * Each warning's fill and outline, drawn opaque with their alphas on the Graphics, which multiply into each rect as
   * a fill's own would: the outline is drawn once, the fill again only when it grows by a pixel.
   */
  private list: { t: Telegraph; fill: Graphics; edge: Graphics; inner: number }[] = [];

  add(t: Telegraph): Telegraph {
    const fill = new Graphics(), edge = new Graphics();
    this.view.addChild(fill, edge);
    outline(edge, t.tiles, t.color);
    this.list.push({ t, fill, edge, inner: 0 });
    return t;
  }

  /** Withdraws an owner's pending warnings, which fade without striking. */
  cancel(owner: unknown, time: number) {
    for (const { t } of this.list) if (t.owner === owner && t.struck === undefined && t.cancelled === undefined) t.cancelled = time;
  }

  /**
   * Whether a pending blow, laid at least `seen` seconds before `time`, will strike `tile`. A unit spell's is laid
   * when it locks: until then it follows its body, and threatens no tile.
   */
  threatens(tile: Point, time: number, seen = 0): boolean {
    for (const { t } of this.list) {
      const laid = t.lockAt ?? t.from;
      if (t.tell || t.struck !== undefined || t.cancelled !== undefined || time < laid || time - laid < seen) continue;
      if (onTiles(t.tiles, tile)) return true;
    }
    return false;
  }

  clear() {
    for (const { fill, edge } of this.list) { fill.destroy(); edge.destroy(); }
    this.list = [];
  }

  update(time: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i], t = w.t;
      // A unit spell's tile follows its target until it locks.
      if (t.follow && t.lockAt !== undefined && time < t.lockAt && t.cancelled === undefined) {
        const p = t.follow();
        if (p && !onTiles(t.tiles, p)) {
          t.tiles = [{ ...p }];
          outline(w.edge.clear(), t.tiles, t.color);
          w.inner = -1;
        }
      }
      if (t.cancelled === undefined && t.struck === undefined && time >= t.at) { t.struck = time; t.onStrike(); }
      const end = t.struck !== undefined ? t.struck + FLASH : t.cancelled !== undefined ? t.cancelled + FADE : Infinity;
      if (time >= end) { w.fill.destroy(); w.edge.destroy(); this.list.splice(i, 1); continue; }
      this.draw(w, time);
    }
  }

  private draw(w: { t: Telegraph; fill: Graphics; edge: Graphics; inner: number }, time: number) {
    const t = w.t, from = t.lockAt ?? t.from;
    const span = Math.max(1e-3, t.at - from), n = Math.max(0, Math.min(1, (time - from) / span));
    const fade = t.cancelled !== undefined ? 1 - smooth((time - t.cancelled) / FADE) : 1;
    const flash = t.struck !== undefined ? 1 - smooth((time - t.struck) / FLASH) : 0;
    // Faint on landing, firmer toward the strike, so the last moment reads.
    const edge = Math.min(1, (0.35 + 0.45 * smooth(n)) * fade * this.boost), fill = (0.1 + 0.16 * n) * fade * this.boost;
    w.edge.alpha = t.struck !== undefined ? flash : edge;
    w.fill.alpha = Math.min(1, t.struck !== undefined ? 0.55 * flash : fill);
    // The fill grows from the tile's middle in whole art pixels.
    const tile = Math.round(B / PX), inner = Math.max(0, Math.round(((tile - 2) / 2) * n));
    if (inner === w.inner) return;
    w.inner = inner;
    const g = w.fill.clear(), c = tile / 2, a = Math.round(c - inner) * PX, size = 2 * inner * PX;
    for (const p of t.tiles) g.rect(p.x * B + a, p.y * B + a, size, size).fill(t.color);
  }
}

/** The outline of a struck area as a whole: only the sides no neighbour shares. */
function outline(edge: Graphics, tiles: Point[], color: number) {
  const keys = new Set(tiles.map(p => `${p.x},${p.y}`));
  for (const p of tiles) {
    const x0 = p.x * B, y0 = p.y * B, side = (dx: number, dy: number) => !keys.has(`${p.x + dx},${p.y + dy}`);
    if (side(0, -1)) edge.rect(x0, y0, B, PX).fill(color);
    if (side(0, 1)) edge.rect(x0, y0 + B - PX, B, PX).fill(color);
    if (side(-1, 0)) edge.rect(x0, y0, PX, B).fill(color);
    if (side(1, 0)) edge.rect(x0 + B - PX, y0, PX, B).fill(color);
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
