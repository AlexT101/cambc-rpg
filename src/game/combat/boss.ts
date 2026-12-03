import { DEV } from '../../dev';
import type { Effect, EffectContext, Origin, Point } from '../effects';
import type { Entity, World } from '../world';
import type { Telegraph, Telegraphs } from './telegraph';

/**
 * Boss fights: rival teams' champions with scripted kits, ours. A boss's bodies are foes, which the game draws and
 * the player's attacks target as they do camps; the boss's script moves them and lays telegraphed attacks through
 * its arena.
 */

/** A slide from one tile to the next, in game seconds. */
export interface Motion { from: Point; to: Point; t0: number; dur: number; dash: boolean; hop: number }

export class Foe {
  /** Its health as a fraction, and its shield in the same units. */
  hp = 1;
  shield = 0;
  /** Game seconds when the shield lapses: kept apart from its boss's timers, which a stun calls off. */
  shieldUntil = 0;
  facing = -1;
  motion: Motion | null = null;
  /** Game seconds its motion ended at, if it ended this frame; null otherwise. */
  landedAt: number | null = null;
  /**
   * Game seconds a step taken now starts at: when its last motion landed, if that was this frame, so a body walking on
   * doesn't stand still a frame at each tile. A boss's step timer counts from this.
   */
  stepFrom(time: number) { return this.landedAt ?? time; }
  /** Game seconds until which it is stunned, and immune to another stun. */
  stunnedUntil = 0;
  stunImmuneUntil = 0;
  /** Unseen: drawn faint, and attacks can't target it. */
  hidden = false;
  /** Game seconds until which it stays seen though it would hide: walked into, as an unseen unit is in the game. */
  revealedUntil = 0;
  /** Untouchable (mid-leap, in a cutscene). */
  invulnerable = false;
  /** The game's tint over its sprite: a Greed stack's gold, an enrage. */
  tint = 0xffffff;
  /** Drawn this much larger than the game's sprites. */
  scale = 1;
  /** Seconds of a channel under way, and its total, for the ring at its feet. */
  channel: { from: number; until: number; color: number } | null = null;
  dead = false;
  constructor(readonly entity: Entity, readonly maxHealth: number, readonly kind: 'boss' | 'prop' = 'boss', readonly label = '') {}
  get sprite() { return this.entity.sprite; }
  get tile(): Point { return { x: this.entity.x, y: this.entity.y }; }
  stunned(time: number) { return time < this.stunnedUntil; }
}

/**
 * One of the player's bodies, as a boss sees it. `bush` is the bush cluster it stands in (-1 off bushes); `hidden`, that
 * it has stood in that cluster BUSH_HIDE or longer, so only a body in the same cluster sees it. `reach` is its basic
 * attack's range (1 melee, 3 ranged): every champion's type is known all game, as in the game.
 */
/** `stunned`: seconds until the body can move again (a stun on either of the player's bodies holds both). */
export interface Target { tile: Point; hp: number; dashing: boolean; partner: boolean; bush: number; hidden: boolean; reach: number; stunned: number }

/**
 * Whether a stunning attack with this windup may be laid on a body now: one already stunned is struck only inside its
 * stun, which is wasted, as stuns don't stack; one landing after it would chain a second stun with no time to step
 * off, so the attack waits for the body to be free and gives it the whole warning.
 */
export const fairStun = (t: Target, windup: number) => t.stunned <= 0 || windup < t.stunned;

/**
 * Seconds a body stands in one bush cluster before it can't be seen from outside it: the game hides it at once, but a
 * moment's grace lets a body be seen going in.
 */
export const BUSH_HIDE = 2;

/** What the HUD shows of a boss: its name, its health, its lives left, and any stacks it holds. */
export interface BossBar {
  name: string; hp: number; trail?: number; lives: number; livesMax: number; stacks: number; shield: number;
  /** Shares of gems a body carries (Prism's, each making her stronger), as a row of pink gems under the bar. */
  bag?: number;
}

/**
 * A full-screen reveal, draft-style: a panel of splash art per pick, side by side, and the team's name. `crop` puts the
 * splash point (fractions of the art) at the panel's centre, the art `zoom` panel widths wide.
 */
export interface RevealArt { splash: string; crop: { x: number; y: number; zoom: number } }
export interface Reveal { art: RevealArt[]; name: string; subtitle: string }

export interface Arena {
  readonly time: number;
  readonly world: World;
  readonly ctx: EffectContext;
  readonly telegraphs: Telegraphs;
  /** The player's bodies; with a `viewer`, only those it can see (a hidden one only from inside its bush cluster). */
  targets(viewer?: Foe): Target[];
  /** Adds a foe on a free tile. */
  spawn(sprite: string, tile: Point, maxHealth: number, kind?: 'boss' | 'prop', label?: string): Foe;
  remove(foe: Foe): void;
  /** Slides a foe to a tile now (its tile changes at once, as the player's does). */
  move(foe: Foe, to: Point, seconds: number, dash?: boolean): void;
  /** Puts a foe on a tile with no slide: a leap's landing, a recall's arrival. */
  place(foe: Foe, to: Point): void;
  /**
   * Strikes the player's bodies on `tiles`, unless dashing: `damage` of a 1000-health champion; returns whether any was
   * hit. `thorns` false for a blow `by` didn't strike itself (a falling rock), which Ren's passive doesn't answer.
   */
  strike(tiles: Point[], damage: number, by: Foe, stun?: number, thorns?: boolean): boolean;
  /** Hits a body with no chance to dodge. */
  hurt(target: Target, damage: number, by: Foe): void;
  play(effect: Effect, onImpact?: () => void): void;
  /** A melee lunge at a tile: the body eases toward it and springs back. */
  lunge(foe: Foe, tile: Point): void;
  /** A shield's bubble round a body for `seconds`. */
  bubble(foe: Foe, seconds: number): void;
  /** A foe's sprite centre, live as it moves; a target's. */
  centre(foe: Foe): Origin;
  targetCentre(t: Target): Origin;
  /** Free for a foe to step onto: walkable and not a player's body. */
  free(x: number, y: number): boolean;
  /** A room's crowd: a cheer for the player, a gasp, a roar. */
  crowd(kind: 'cheer' | 'roar'): void;
  /** Words written large for a moment; a `victory` is bigger, gold, and holds longer. */
  banner(title: string, subtitle?: string, victory?: boolean): void;
  heal(amount: number): void;
  /** Camera shake, in tiles. */
  shake(amount: number): void;
  /** A room's night falls or lifts; a room's prize for the win arrives. */
  night(on: boolean): void;
  trophy(): void;
  /**
   * Gems and gold flying off a tile: to the player, who takes them (the bag of a body it brought down, a cluster it
   * broke), or to a body or a tile, for show (a cluster mined by the boss, a tribute).
   */
  loot(from: Point, gems: number, gold: number, to?: Foe | Point): void;
  /** A sound of the fight's own (`sound.ts`'s event), from a tile or the player's place: a recall, a rock falling. */
  sound(event: string, at?: Point): void;
  /** Cuts an event's sounds short, faded: a channel broken off. */
  hush(event: string): void;
  /** A blow on a foe from its own side's surroundings (falling rock): as the player's would land, stun and all. */
  hitFoe(foe: Foe, damage: number, stun: boolean): void;
}

export interface Boss {
  readonly reveal: Reveal;
  /** The death screen's name for it ("Mite"), a proper name so no article. */
  readonly name: string;
  /** Started once revealed. */
  started: boolean;
  /** Won by the player. */
  defeated: boolean;
  foes: Foe[];
  /** Whether the player has come close enough to wake it. */
  wakes(player: Point): boolean;
  start(arena: Arena): void;
  update(arena: Arena, dt: number): void;
  /**
   * A foe took `damage` (game units) and maybe a stun; the arena has already applied the damage. `byPlayer` false for
   * a blow from its own side's surroundings (`Arena.hitFoe`: falling rock).
   */
  hit(arena: Arena, foe: Foe, damage: number, stun: boolean, byPlayer?: boolean): void;
  bar(): BossBar | null;
  /** Its foes leave the level: on the player's death, before a fresh one waits again. */
  dispose(arena: Arena): void;
}

// ------------------------------------------------------------------ helpers for scripts

/**
 * A boss's pending moves, each its body's: a stun calls off that body's, and a body's death skips them. One that never
 * runs is `drop`ped instead (an effect built ahead of its delay, whose sprites are already in the scene).
 */
export class Timers {
  private list: { at: number; owner: Foe; fn: () => void; drop?: () => void }[] = [];
  add(owner: Foe, at: number, fn: () => void, drop?: () => void) { this.list.push({ at, owner, fn, drop }); }
  /** Calls off `owner`'s, or every one. */
  cancel(owner?: Foe) {
    this.list = this.list.filter(t => (owner && t.owner !== owner) || (t.drop?.(), false));
  }
  /** Runs those due; a callback may add more, or cancel some. */
  run(time: number) {
    for (let i = 0; i < this.list.length; i++) {
      const t = this.list[i];
      if (time < t.at) continue;
      this.list.splice(i--, 1);
      if (t.owner.dead) t.drop?.();
      else t.fn();
    }
  }
}

export const cheb = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** Each world's bush clusters, labelled once: bushes never change once planted. */
const clusters = new WeakMap<World, Int32Array>();

/** The bush cluster a tile is in, edge-connected as the game clusters bushes (diagonal ones are apart), or -1 off bushes. */
export function bushCluster(world: World, p: Point): number {
  if (!world.isBush(p.x, p.y)) return -1;
  let labels = clusters.get(world);
  if (!labels) {
    const w = world.width, h = world.height;
    labels = new Int32Array(w * h).fill(-1);
    let next = 0;
    for (let i = 0; i < w * h; i++) {
      if (labels[i] >= 0 || !world.isBush(i % w, (i / w) | 0)) continue;
      labels[i] = next;
      const queue = [i];
      for (let k = 0; k < queue.length; k++) {
        const j = queue[k], x = j % w, y = (j / w) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, n = ny * w + nx;
          if (!world.inBounds(nx, ny) || labels[n] >= 0 || !world.isBush(nx, ny)) continue;
          labels[n] = next;
          queue.push(n);
        }
      }
      next++;
    }
    clusters.set(world, labels);
  }
  return labels[p.y * world.width + p.x];
}

/** Whether a boss body sees a target: always, unless it is hidden in a bush cluster the body isn't standing in. */
export const sees = (world: World, viewer: Foe, t: Target) => !t.hidden || bushCluster(world, viewer.tile) === t.bush;

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * The next tile on a shortest king-step path from `from` to within `within` of `goal`, or null. The search stops
 * after `limit` tiles: enough for paths past Fish's 18-tile tether outdoors (its king steps reach about 19 tiles
 * round over open ground) and for the whole cave, at about 0.2 ms when it finds nothing.
 */
export function stepToward(arena: Arena, from: Point, goal: Point, within = 0, limit = 1500): Point | null {
  if (cheb(from, goal) <= within) return null;
  const key = (p: Point) => p.y * arena.world.width + p.x;
  const prev = new Map<number, number>([[key(from), -1]]);
  const queue: Point[] = [from];
  for (let i = 0; i < queue.length && i < limit; i++) {
    const p = queue[i];
    if (cheb(p, goal) <= within) {
      let k = key(p), w = arena.world.width;
      while (prev.get(k) !== key(from)) k = prev.get(k)!;
      return { x: k % w, y: Math.floor(k / w) };
    }
    for (const [dx, dy] of DIRS) {
      const q = { x: p.x + dx, y: p.y + dy }, kq = key(q);
      if (prev.has(kq) || !arena.free(q.x, q.y)) continue;
      prev.set(kq, key(p));
      queue.push(q);
    }
  }
  return null;
}

/** Free tiles within `r` of a point, by Chebyshev distance. */
export function freeAround(arena: Arena, c: Point, r: number): Point[] {
  const out: Point[] = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (arena.free(c.x + dx, c.y + dy)) out.push({ x: c.x + dx, y: c.y + dy });
  return out;
}

/**
 * Whether a dash of up to 2 king steps from `from` reaches `to`, by a step between that isn't a wall: walls block a
 * dash's path, holes and bodies don't, and a diagonal step checks only the tile stepped onto.
 */
export function dashable(arena: Arena, from: Point, to: Point): boolean {
  const d = cheb(from, to), w = arena.world;
  if (d <= 1) return true;
  if (d > 2) return false;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = from.x + dx, y = from.y + dy;
    if ((dx || dy) && cheb({ x, y }, to) === 1 && w.inBounds(x, y) && !w.isWall(x, y)) return true;
  }
  return false;
}

/** The free tile a dash of up to 2 king steps from `from` would reach nearest `aim`, or null. */
export function dashTarget(arena: Arena, from: Point, aim: Point): Point | null {
  let best: Point | null = null, bestD = Infinity;
  for (const p of freeAround(arena, from, 2)) {
    if (!dashable(arena, from, p)) continue;
    const d = Math.hypot(p.x - aim.x, p.y - aim.y);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

export const pickOne = <T>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

/** A difficulty knob's value: its default, or in the dev server the URL's `?NAME=` (for tuning and playtests). */
export function knob(name: string, value: number): number {
  const v = DEV && typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get(name) ?? NaN) : NaN;
  return Number.isFinite(v) ? v : value;
}

/**
 * Seconds before a unit spell strikes that its warning stops following its target, ours: in the game a unit spell
 * takes its unit wherever it goes; here it follows the body until then, and stepping aside after it locks dodges it.
 * A difficulty knob (`?lock=`).
 */
export const LOCK = knob('lock', 0.4);

/** A unit spell's warning on one of the player's bodies, following it until LOCK before the strike, on its tile then. */
export function unitWarning(arena: Arena, t: Target, windup: number, color: number, owner: Foe, onStrike: (tile: Point) => void): Telegraph {
  const time = arena.time;
  const tg: Telegraph = {
    tiles: [{ ...t.tile }], from: time, at: time + windup, color, owner, lockAt: time + Math.max(0, windup - LOCK),
    follow: () => arena.targets().find(b => b.partner === t.partner)?.tile ?? null,
    onStrike: () => onStrike(tg.tiles[0]),
  };
  return arena.telegraphs.add(tg);
}

/** A warning's tile at a body's height, live as it follows: where a unit spell's projectile flies. */
export const aimAt = (tg: Telegraph): Origin => ({ get x() { return tg.tiles[0].x; }, get y() { return tg.tiles[0].y + 0.22; }, offsetX: 0, offsetY: 0.42 });
