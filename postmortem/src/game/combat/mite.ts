import type { Origin, Point } from '../effects';
import { rythSkyBeams, vesperFeather } from '../spells';
import { cheb, dashTarget, freeAround, pickOne, stepToward, type Arena, type Boss, type BossBar, type Foe, type Target } from './boss';
import { DANGER, lineTiles, squareTiles, type Telegraph } from './telegraph';

/**
 * Mite, our grand-final opponent, as its Vesper Vale: the body that took its gold and made its kills. Its habits
 * are the ones we read off its replays:
 * - it retreats below 0.4 health and recalls, and any damage cancels a recall, as in the game;
 * - Vesper is its gold sink: gold appears on the floor, and each one it reaches is a Greed stack, hitting harder;
 * - it shoots the player's body with the lowest health (Cassi or Issac), and dashes and resets for a double shot;
 * - two lives: the grand final, then the bracket reset, fought at night, where its crew joins from the stands.
 */

/** Its health per life, in the game's damage units: about half a minute of a champion's blows each. */
const LIFE = 1600;
/** Damage, as a share of a 1000-health champion. */
const FEATHER = 0.07, FAN = 0.12, DOUBLE = 0.08, SKY = 0.1;
/** Seconds. */
const STEP = 0.26, RECALL = 5 * 0.75, CAPTURE = 1, STUN = 1, STUN_IMMUNE = 4;
const GREED_MAX = 3, GREED_DAMAGE = 0.25;
/** Feathers fly this long; a warning lands this long before its strike. */
const FLIGHT = 0.3;

type State = 'waiting' | 'fight' | 'retreat' | 'recall' | 'capture' | 'down' | 'won';

export class Mite implements Boss {
  readonly name = 'Mite';
  readonly reveal = { art: [{ splash: '/assets/splash/vesper_vale.png', crop: { x: 0.45, y: 0.36, zoom: 1.15 } }], name: 'Mite', subtitle: 'Grand final' };
  started = false;
  defeated = false;
  foes: Foe[] = [];
  private mite!: Foe;
  private crew: Foe | null = null;
  private gold: Foe | null = null;
  private state: State = 'waiting';
  private lives = 2;
  private greed = 0;
  private recalled = false;
  /** Bumped on any interruption: timers from before it are dropped. */
  private epoch = 0;
  private timers: { at: number; epoch: number; fn: () => void }[] = [];
  private busyUntil = 0;
  private nextStep = 0;
  private ready = { feather: 0, fan: 0, dash: 0, gold: 0, sky: 0 };

  /** `home`: where it waits and recalls to, at the floor's far end; `entry`: the player's way in. */
  constructor(arena: Arena, private home: Point, private entry: Point) {
    this.mite = arena.spawn('xayah', home, LIFE, 'boss', 'Mite');
    this.mite.facing = 1;
    this.foes = [this.mite];
  }

  wakes(p: Point) { return !this.started && this.state === 'waiting' && cheb(p, this.entry) >= 3; }

  start(arena: Arena) {
    this.started = true;
    this.state = 'fight';
    const t = arena.time;
    this.ready = { feather: t + 0.8, fan: t + 3, dash: t + 6, gold: t + 5, sky: t + 4 };
    arena.crowd('roar');
  }

  bar(): BossBar | null {
    if (!this.started || this.state === 'won') return null;
    return { name: 'Mite', hp: Math.max(0, this.mite.hp), lives: this.lives, livesMax: 2, stacks: this.greed, shield: 0 };
  }

  private get grandFinal() { return this.lives === 1; }
  private get power() { return 1 + GREED_DAMAGE * this.greed; }
  private later(delay: number, fn: () => void, time: number) { this.timers.push({ at: time + delay, epoch: this.epoch, fn }); }
  private interrupt(arena: Arena) { this.epoch++; arena.telegraphs.cancel(this.mite, arena.time); this.busyUntil = arena.time; }

  /** The body it hunts: the lowest health in reach, as Mite's basic attacks pick. */
  private target(arena: Arena): Target | null {
    const ts = arena.targets();
    if (!ts.length) return null;
    return ts.reduce((a, b) => (b.hp < a.hp - 1e-6 ? b : a));
  }

  update(arena: Arena, _dt: number) {
    const time = arena.time, m = this.mite;
    for (let i = 0; i < this.timers.length; i++) {
      const t = this.timers[i];
      if (t.epoch !== this.epoch) { this.timers.splice(i--, 1); continue; }
      if (time >= t.at) { this.timers.splice(i--, 1); t.fn(); }
    }
    if (!this.started) return;
    const target = this.target(arena);
    if (target && m.tile.x !== target.tile.x && !m.motion) m.facing = Math.sign(target.tile.x - m.tile.x);
    switch (this.state) {
      case 'down': case 'won': case 'waiting': return;
      case 'recall':
        if (time >= m.channel!.until) this.arrive(arena);
        return;
      case 'retreat': return;
      case 'capture': {
        const g = this.gold;
        if (!g || g.dead) { m.channel = null; this.state = 'fight'; return; }
        if (time >= m.channel!.until) {
          m.channel = null;
          this.takeGold(arena);
          this.state = 'fight';
        }
        return;
      }
    }
    if (m.stunned(time) || !target) return;
    // The crew in the stands keeps casting through anything Mite does.
    if (this.grandFinal && this.crew && time >= this.ready.sky) this.skyBeams(arena, target);
    if (time < this.busyUntil) return;
    this.special(arena, target) || this.walk(arena, target);
    if (time >= this.ready.feather && cheb(m.tile, target.tile) <= 5 && time >= this.busyUntil) {
      this.ready.feather = time + (this.grandFinal ? 0.9 : 1.15);
      this.feather(arena, target.tile, FEATHER, 0.55);
    }
  }

  /** The bigger moves, each on its own cooldown; returns whether one began. */
  private special(arena: Arena, target: Target): boolean {
    const time = arena.time, m = this.mite, d = cheb(m.tile, target.tile), quick = this.grandFinal ? 0.8 : 1;
    if (time >= this.ready.gold && !this.gold) {
      this.ready.gold = time + 11 * quick;
      this.dropGold(arena, target);
    }
    if (this.gold && !this.gold.dead) {
      const g = this.gold.tile;
      if (cheb(m.tile, g) <= 1) {
        this.state = 'capture';
        m.channel = { from: time, until: time + CAPTURE, color: 0xffd56a };
        return true;
      }
    }
    if (time >= this.ready.fan && d <= 6) {
      this.ready.fan = time + 6.5 * quick;
      this.fan(arena, target);
      return true;
    }
    if (time >= this.ready.dash && d <= 6) {
      this.ready.dash = time + 7.5 * quick;
      this.doubleTap(arena);
      return true;
    }
    return false;
  }

  /** Keeps at its range, or heads for gold on the floor. */
  private walk(arena: Arena, target: Target) {
    const time = arena.time, m = this.mite;
    if (time < this.nextStep || m.motion) return;
    this.nextStep = time + STEP;
    let to: Point | null = null;
    if (this.gold && !this.gold.dead) to = stepToward(arena, m.tile, this.gold.tile, 1);
    else {
      const d = cheb(m.tile, target.tile);
      if (d > 4) to = stepToward(arena, m.tile, target.tile, 4);
      else if (d < 3) {
        // Backs off to the free neighbour farthest from the target, keeping off the walls' edge where it can.
        let best = -1;
        for (const p of freeAround(arena, m.tile, 1)) {
          const s = Math.hypot(p.x - target.tile.x, p.y - target.tile.y) + 0.3 * freeAround(arena, p, 1).length / 9;
          if (s > best) { best = s; to = p; }
        }
      }
    }
    if (to) arena.move(m, to, STEP);
  }

  // ------------------------------------------------------------------ attacks

  private warn(arena: Arena, tiles: Point[], windup: number, onStrike: () => void): Telegraph {
    const t = arena.time;
    return arena.telegraphs.add({ tiles, from: t, at: t + windup, color: DANGER, owner: this.mite, onStrike });
  }

  /** A feather at a tile, its warning first, landing as the warning flashes. */
  private feather(arena: Arena, tile: Point, damage: number, windup: number, from?: Point) {
    const m = this.mite;
    this.warn(arena, [tile], windup, () => arena.strike([tile], damage * this.power, m));
    this.later(Math.max(0, windup - FLIGHT), () => arena.play(vesperFeather(arena.ctx, arena.centre(m), at(from ?? tile))), arena.time);
  }

  /** Feathers fanned along lines toward the target: the gaps between them widen with distance. */
  private fan(arena: Arena, target: Target) {
    const time = arena.time, m = this.mite, n = 3 + Math.min(2, this.greed), spread = (n - 1) * 0.42;
    const base = Math.atan2(target.tile.y - m.tile.y, target.tile.x - m.tile.x), windup = 0.85;
    this.busyUntil = time + windup + 0.35;
    const lines: Point[][] = [];
    for (let i = 0; i < n; i++) {
      const a = base + (n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1));
      const end = { x: Math.round(m.tile.x + Math.cos(a) * 7), y: Math.round(m.tile.y + Math.sin(a) * 7) };
      lines.push(lineTiles(m.tile, end, 7).filter(p => arena.world.isLand(p.x, p.y) && !arena.world.isWall(p.x, p.y)));
    }
    const all = lines.flat();
    this.warn(arena, all, windup, () => arena.strike(all, FAN * this.power, m));
    this.later(windup - FLIGHT, () => {
      for (const l of lines) if (l.length) arena.play(vesperFeather(arena.ctx, arena.centre(m), at(l[l.length - 1])));
    }, time);
  }

  /** The kit's dash and attack reset: a hop aside, then two quick shots, the second at wherever the target went. */
  private doubleTap(arena: Arena) {
    const time = arena.time, m = this.mite, t = this.target(arena)!;
    const dx = t.tile.x - m.tile.x, dy = t.tile.y - m.tile.y, side = Math.random() < 0.5 ? 1 : -1;
    const aim = { x: m.tile.x - dy * side * 2, y: m.tile.y + dx * side * 2 };
    const to = dashTarget(arena, m.tile, aim);
    if (to) arena.move(m, to, 0.09, true);
    this.busyUntil = time + 1.3;
    this.later(0.12, () => { const a = this.target(arena); if (a) this.feather(arena, a.tile, DOUBLE, 0.45); }, time);
    this.later(0.55, () => { const a = this.target(arena); if (a) this.feather(arena, a.tile, DOUBLE, 0.4); }, time);
  }

  /** Its crew's Ryth, in the loge: Sky Beams on the target's square, stunning. */
  private skyBeams(arena: Arena, target: Target) {
    const time = arena.time, c = this.crew!;
    this.ready.sky = time + 5.5;
    const tiles = squareTiles(target.tile, 1).filter(p => arena.world.isLand(p.x, p.y) && !arena.world.isWall(p.x, p.y));
    const windup = 1.1;
    arena.telegraphs.add({ tiles, from: time, at: time + windup, color: DANGER, owner: c, onStrike: () => arena.strike(tiles, SKY, c, 1.1) });
    this.later(windup - 0.15, () => arena.play(rythSkyBeams(arena.ctx, arena.centre(c), tiles)), time);
  }

  // ------------------------------------------------------------------ gold

  private dropGold(arena: Arena, target: Target) {
    const m = this.mite;
    const spots = freeAround(arena, m.tile, 9).filter(p => cheb(p, m.tile) >= 5 && cheb(p, target.tile) >= 3 && freeAround(arena, p, 1).length >= 6);
    const at = pickOne(spots);
    if (at) this.gold = arena.spawn('gold-cluster', at, 1, 'prop');
  }

  private takeGold(arena: Arena) {
    if (this.gold) arena.remove(this.gold);
    this.gold = null;
    this.greed = Math.min(GREED_MAX, this.greed + 1);
    this.mite.tint = [0xffffff, 0xfff0c8, 0xffe3a0, 0xffd27a][this.greed];
    arena.crowd('roar');
  }

  // ------------------------------------------------------------------ being hit

  hit(arena: Arena, foe: Foe, _damage: number, stun: boolean) {
    const time = arena.time;
    if (foe === this.gold) {
      if (foe.hp <= 0) {
        arena.remove(foe);
        this.gold = null;
        if (this.state === 'capture') { this.mite.channel = null; this.state = 'fight'; }
        arena.heal(0.15);
        arena.crowd('cheer');
      }
      return;
    }
    if (foe !== this.mite || this.state === 'down' || this.state === 'won') return;
    const m = this.mite;
    if (m.hp <= 0) { this.knockout(arena); return; }
    if (this.state === 'recall') {
      // Damage cancels a recall: a flinch, and an opening.
      m.channel = null;
      this.state = 'fight';
      m.stunnedUntil = time + STUN;
      m.stunImmuneUntil = time + STUN + STUN_IMMUNE;
      arena.crowd('cheer');
      return;
    }
    if (stun && time >= m.stunImmuneUntil && this.state !== 'retreat') {
      // A stun interrupts what it was winding up.
      this.interrupt(arena);
      m.stunnedUntil = time + STUN;
      m.stunImmuneUntil = time + STUN + STUN_IMMUNE;
      if (this.state === 'capture') { m.channel = null; this.state = 'fight'; }
    }
    if (m.hp < 0.4 && !this.recalled && (this.state === 'fight' || this.state === 'capture')) this.retreat(arena);
  }

  /** Two dashes away from the target, then the recall's channel. */
  private retreat(arena: Arena) {
    const m = this.mite;
    this.recalled = true;
    this.interrupt(arena);
    m.channel = null;
    this.state = 'retreat';
    const away = () => {
      const t = this.target(arena);
      if (!t) return;
      const aim = { x: m.tile.x + Math.sign(m.tile.x - t.tile.x) * 3, y: m.tile.y + Math.sign(m.tile.y - t.tile.y || 1) * 3 };
      const to = dashTarget(arena, m.tile, aim);
      if (to) arena.move(m, to, 0.09, true);
    };
    const time = arena.time;
    away();
    this.later(0.35, away, time);
    this.later(0.7, away, time);
    this.later(1.0, () => {
      this.state = 'recall';
      m.channel = { from: arena.time, until: arena.time + RECALL, color: 0xffffff };
    }, time);
  }

  /** The recall completes: back at its end of the floor, healed. */
  private arrive(arena: Arena) {
    const m = this.mite;
    m.channel = null;
    const spot = arena.free(this.home.x, this.home.y) ? this.home : pickOne(freeAround(arena, this.home, 2));
    if (spot) arena.place(m, spot);
    m.hp = 1;
    this.state = 'fight';
    this.busyUntil = arena.time + 0.8;
    arena.crowd('roar');
  }

  private knockout(arena: Arena) {
    const m = this.mite, time = arena.time;
    this.interrupt(arena);
    m.channel = null;
    m.hp = 0;
    m.invulnerable = true;
    this.lives--;
    if (this.gold) { arena.remove(this.gold); this.gold = null; }
    arena.shake(0.12);
    if (this.lives <= 0) {
      this.state = 'won';
      this.defeated = true;
      if (this.crew) { arena.remove(this.crew); this.crew = null; }
      arena.banner('Champions', 'Mite defeated', true);
      arena.crowd('cheer');
      // Day breaks over the floor, and the trophy comes down once the banner clears.
      arena.night(false);
      arena.trophy();
      this.later(1.2, () => arena.remove(m), time);
      return;
    }
    this.state = 'down';
    arena.banner('Bracket reset');
    arena.crowd('roar');
    // The reset is fought at night, by torchlight.
    arena.night(true);
    this.later(3, () => {
      m.hp = 1;
      m.invulnerable = false;
      this.greed = 0;
      m.tint = 0xffffff;
      this.recalled = false;
      this.state = 'fight';
      const t = arena.time;
      this.ready = { feather: t + 0.6, fan: t + 2, dash: t + 4, gold: t + 4, sky: t + 2.5 };
      // Its crew's Ryth takes the loge for the reset, up in the stands over the floor's far end.
      if (!this.crew) {
        this.crew = arena.spawn('ryth', { x: this.home.x, y: this.home.y - 3 }, 1, 'prop');
        this.crew.invulnerable = true;
        this.crew.facing = 1;
        this.foes.push(this.crew);
      }
      const away = pickOne(freeAround(arena, this.home, 3).filter(p => p.y > this.home.y + 1));
      if (away) arena.place(m, away);
      arena.crowd('roar');
    }, time);
  }

  dispose(arena: Arena) {
    this.epoch++;
    this.timers = [];
    for (const f of [this.mite, this.crew, this.gold]) if (f && !f.dead) arena.remove(f);
  }
}

/** A tile's point at a body's height, where a shot at whoever stands there lands. */
const at = (p: Point): Origin => ({ x: p.x, y: p.y + 0.22, offsetX: 0, offsetY: 0.42 });
