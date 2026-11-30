import type { Origin, Point } from '../effects';
import { cassiBlueBlast, cassiStunWave, ruinSlam } from '../spells';
import { cheb, dashable, freeAround, pickOne, stepToward, Timers, type Arena, type Boss, type BossBar, type Foe, type Target } from './boss';
import { DANGER, lineTiles, squareTiles } from './telegraph';

/**
 * Intercontinental Fish, as the crew it fought in: Cassi & Issac, which it drafted in all but one game we saw, and
 * Heart of Ruin, packed together the way it farmed in crews of three. Its habits:
 * - Cassi waits in the bushes, unseen from outside them, as in the game: you see her only from next to her or from
 *   inside her patch, or by walking into her; area spells hit her anyway. Her stun carries no damage, a peel;
 * - Issac charges in with his dash, and resets his attack for a second blow;
 * - Heart of Ruin slams down on whoever is stunned or hitting the pair, and hits harder the lower it gets;
 * - Cassi and Issac share a fate, as one pick: when either falls both do, so the fragile one hiding is the way in.
 * Both picks must fall to win: each falls once, so the pair or Heart of Ruin may fight on alone.
 */

/** Health in the game's damage units: their base health, scaled so the fight runs about a minute. */
const SCALE = 1.6;
const CASSI = 600 * SCALE, ISSAC = 900 * SCALE, RUIN = 1000 * SCALE;
/** Damage, as a share of a 1000-health champion. */
const BLAST = 0.11, STRIKE = 0.08, CHARGE = 0.1, SLAM = 0.13, RUIN_HIT = 0.07;
/** Seconds a step takes; tiles from home the crew will chase before giving up the ground. */
const STEP = 0.3, TETHER = 18;

export class Fish implements Boss {
  readonly name = 'Intercontinental Fish';
  readonly reveal = {
    art: [
      { splash: '/assets/splash/cassi_issac.png', crop: { x: 0.56, y: 0.45, zoom: 1.6 } },
      { splash: '/assets/splash/heart_of_ruin.png', crop: { x: 0.5, y: 0.42, zoom: 1.6 } },
    ],
    name: 'Intercontinental Fish', subtitle: 'Cassi & Issac, Heart of Ruin',
  };
  started = false;
  defeated = false;
  foes: Foe[];
  private cassi: Foe;
  private issac: Foe;
  private ruin: Foe;
  private timers = new Timers();
  private busy = new Map<Foe, number>();
  private nextStep = new Map<Foe, number>();
  private ready = { blast: 0, wave: 0, charge: 0, slam: 0, shield: 0, relocate: 0 };
  /** Where Cassi is headed: a bush tile in another patch, after she's found. */
  private hideout: Point | null = null;

  constructor(arena: Arena, private home: Point) {
    const bush = nearestBush(arena, home) ?? home;
    this.cassi = arena.spawn('cassi', bush, CASSI, 'boss', 'Cassi');
    this.issac = arena.spawn('issac', freeNear(arena, { x: home.x + 1, y: home.y }) ?? home, ISSAC, 'boss', 'Issac');
    this.ruin = arena.spawn('heart-of-ruin-sprite', freeNear(arena, { x: home.x - 1, y: home.y + 1 }) ?? home, RUIN, 'boss', 'Heart of Ruin');
    this.foes = [this.cassi, this.issac, this.ruin];
    this.updateHidden(arena);
  }

  wakes(p: Point) { return !this.started && !this.defeated && (cheb(p, this.issac.tile) <= 6 || cheb(p, this.ruin.tile) <= 6); }

  start(arena: Arena) {
    this.started = true;
    const t = arena.time;
    this.ready = { blast: t + 2.5, wave: t + 5, charge: t + 1.5, slam: t + 3.5, shield: t, relocate: t };
  }

  private get pairDown() { return this.cassi.dead; }

  /** Both picks' health together, and a life diamond for each pick standing. */
  bar(): BossBar | null {
    if (!this.started || this.defeated) return null;
    const pair = this.pairDown ? 0 : Math.max(0, Math.min(this.cassi.hp, this.issac.hp)), ruin = this.ruin.dead ? 0 : Math.max(0, this.ruin.hp);
    return { name: this.name, hp: (pair + ruin) / 2, lives: +!this.pairDown + +!this.ruin.dead, livesMax: 2, stacks: 0, shield: 0 };
  }

  private later(owner: Foe, delay: number, fn: () => void, time: number, drop?: () => void) { this.timers.add(owner, time + delay, fn, drop); }
  /** Calls off a body's pending moves: a stun's interruption. */
  private interrupt(arena: Arena, foe: Foe) {
    this.timers.cancel(foe);
    arena.telegraphs.cancel(foe, arena.time);
    this.busy.set(foe, arena.time);
  }
  private free(foe: Foe, time: number) { return !foe.dead && !foe.invulnerable && !foe.stunned(time) && time >= (this.busy.get(foe) ?? 0); }

  private nearest(arena: Arena, foe: Foe): Target | null {
    let best: Target | null = null, d = Infinity;
    for (const t of arena.targets()) { const e = cheb(t.tile, foe.tile); if (e < d) { d = e; best = t; } }
    return best;
  }

  update(arena: Arena, _dt: number) {
    const time = arena.time;
    this.timers.run(time);
    this.updateHidden(arena);
    if (!this.started || this.defeated) return;
    for (const f of this.foes) {
      const t = this.nearest(arena, f);
      if (t && !f.motion && t.tile.x !== f.tile.x && !f.dead) f.facing = Math.sign(t.tile.x - f.tile.x);
    }
    this.cassiTurn(arena);
    this.issacTurn(arena);
    this.ruinTurn(arena);
  }

  // ------------------------------------------------------------------ Cassi

  /** Unseen on a bush unless a body of the player's is beside her or inside her patch, or she was bumped into. */
  private updateHidden(arena: Arena) {
    const c = this.cassi, w = arena.world;
    if (c.dead) return;
    if (!w.isBush(c.tile.x, c.tile.y) || arena.time < c.revealedUntil) { c.hidden = false; return; }
    const patch = bushPatch(arena, c.tile);
    c.hidden = !arena.targets().some(t => cheb(t.tile, c.tile) <= 1 || patch.has(key(arena, t.tile)));
  }

  private cassiTurn(arena: Arena) {
    const time = arena.time, c = this.cassi;
    if (!this.free(c, time)) return;
    const t = this.nearest(arena, c);
    if (!t) return;
    const d = cheb(c.tile, t.tile);
    // Found: she slips away to another patch.
    if (!c.hidden && time >= this.ready.relocate && d <= 2) {
      this.ready.relocate = time + 6;
      this.hideout = farBush(arena, c.tile, t.tile);
    }
    if (this.hideout && !c.motion && time >= (this.nextStep.get(c) ?? 0)) {
      if (cheb(c.tile, this.hideout) === 0 || !arena.free(this.hideout.x, this.hideout.y)) this.hideout = null;
      else {
        const next = stepToward(arena, c.tile, this.hideout);
        if (next) { arena.move(c, next, STEP * 0.8); this.nextStep.set(c, time + STEP * 0.8); return; }
        this.hideout = null;
      }
    }
    if (time >= this.ready.wave && d <= 6) { this.stunWave(arena, t); return; }
    if (time >= this.ready.blast && d <= 5) this.blueBlast(arena, t);
  }

  /** Seven blue blasts curling in on where the target stands. */
  private blueBlast(arena: Arena, t: Target) {
    const time = arena.time, c = this.cassi, tile = t.tile, windup = 0.85;
    this.ready.blast = time + 3.2;
    this.busy.set(c, time + 1);
    arena.telegraphs.add({ tiles: [tile], from: time, at: time + windup, color: DANGER, owner: c, onStrike: () => arena.strike([tile], BLAST, c) });
    const fx = cassiBlueBlast(arena.ctx, arena.centre(c), at(tile));
    this.later(c, Math.max(0, windup - fx.impactMs / 1000), () => arena.play(fx), time, () => fx.dispose());
  }

  /** Waves weaving out along a line through the target: a stun and no damage, for the others to punish. */
  private stunWave(arena: Arena, t: Target) {
    const time = arena.time, c = this.cassi, windup = 0.9;
    this.ready.wave = time + 8;
    this.busy.set(c, time + 1.1);
    const tiles = lineTiles(c.tile, t.tile, Math.max(4, cheb(c.tile, t.tile) + 2)).filter(p => arena.world.isLand(p.x, p.y) && !arena.world.isWall(p.x, p.y));
    if (!tiles.length) return;
    arena.telegraphs.add({
      tiles, from: time, at: time + windup, color: STUN_COLOR, owner: c,
      onStrike: () => { if (arena.strike(tiles, 0, c, 1.3)) this.ready.slam = Math.min(this.ready.slam, arena.time + 0.2); },
    });
    const fx = cassiStunWave(arena.ctx, arena.centre(c), at(tiles[tiles.length - 1]));
    this.later(c, Math.max(0, windup - fx.impactMs / 1000), () => arena.play(fx), time, () => fx.dispose());
  }

  // ------------------------------------------------------------------ Issac

  private issacTurn(arena: Arena) {
    const time = arena.time, s = this.issac;
    if (!this.free(s, time)) return;
    const t = this.nearest(arena, s);
    if (!t) return;
    const d = cheb(s.tile, t.tile);
    if (d === 1) { this.strike(arena, s, t, STRIKE, true); return; }
    if (d <= 3 && time >= this.ready.charge) { this.charge(arena, t); return; }
    this.chase(arena, s, t.tile, 1, STEP);
  }

  /** A melee blow at an adjacent target, warned on its tile; Issac's resets for a second. */
  private strike(arena: Arena, f: Foe, t: Target, damage: number, again: boolean) {
    const time = arena.time, tile = t.tile, windup = 0.5;
    this.busy.set(f, time + windup + (again ? 0.9 : 0.45));
    arena.telegraphs.add({ tiles: [tile], from: time, at: time + windup, color: DANGER, owner: f, onStrike: () => arena.strike([tile], damage * this.ruinPower(f), f) });
    this.later(f, windup - 0.09, () => arena.lunge(f, tile), time);
    if (again) this.later(f, windup + 0.15, () => {
      const n = this.nearest(arena, f);
      if (n && cheb(n.tile, f.tile) === 1) this.strike(arena, f, n, damage, false);
    }, time);
  }

  /** Issac's dash: the path and the target's tile warned, then a dash in beside it and a blow. */
  private charge(arena: Arena, t: Target) {
    const time = arena.time, s = this.issac, windup = 0.65;
    this.ready.charge = time + 5;
    this.busy.set(s, time + windup + 0.5);
    const tiles = lineTiles(s.tile, t.tile, cheb(s.tile, t.tile));
    arena.telegraphs.add({ tiles, from: time, at: time + windup, color: DANGER, owner: s, onStrike: () => arena.strike(tiles, CHARGE, s) });
    this.later(s, windup - 0.09, () => {
      const land = freeAround(arena, t.tile, 1).filter(p => dashable(arena, s.tile, p)).sort((a, b) => cheb(a, s.tile) - cheb(b, s.tile)).pop();
      if (land) arena.move(s, land, 0.09, true);
    }, time);
  }

  // ------------------------------------------------------------------ Heart of Ruin

  /** All Heart of Ruin's damage grows as its health falls, as its passive does. */
  private ruinPower(f: Foe) { return f === this.ruin ? 1 + 0.5 * (1 - f.hp) : 1; }

  private ruinTurn(arena: Arena) {
    const time = arena.time, r = this.ruin;
    if (!this.free(r, time)) return;
    // The crew's tank keeps its shield up once it's hurt.
    if (r.hp < 0.6 && time >= this.ready.shield) {
      this.ready.shield = time + 12;
      r.shield = 0.15;
      r.shieldUntil = time + 5 * 0.75;
      arena.bubble(r, 5 * 0.75);
    }
    // It peels for the pair: whoever is nearest them, else nearest it.
    const t = this.pairDown ? this.nearest(arena, r) : this.nearest(arena, this.cassi.hidden ? this.issac : this.cassi);
    if (!t) return;
    const d = cheb(r.tile, t.tile);
    if (time >= this.ready.slam && d <= 3 && d >= 1) { this.slam(arena, t); return; }
    if (d === 1) { this.strike(arena, r, t, RUIN_HIT, false); return; }
    // Packed with Issac: it never strays far from him.
    const goal = cheb(r.tile, this.issac.tile) > 3 && !this.issac.dead ? this.issac.tile : t.tile;
    this.chase(arena, r, goal, 1, STEP * 1.15);
  }

  /** The dash slam: lands beside the target, striking and stunning the square around the landing. */
  private slam(arena: Arena, t: Target) {
    const time = arena.time, r = this.ruin, windup = 0.95;
    const land = freeAround(arena, t.tile, 1).filter(p => dashable(arena, r.tile, p)).sort((a, b) => cheb(b, t.tile) - cheb(a, t.tile)).pop()
      ?? (cheb(r.tile, t.tile) === 1 ? r.tile : null);
    if (!land) return;
    this.ready.slam = time + 6.5;
    this.busy.set(r, time + windup + 0.6);
    const area = squareTiles(land, 1).filter(p => arena.world.isLand(p.x, p.y) && !arena.world.isWall(p.x, p.y));
    arena.telegraphs.add({ tiles: area, from: time, at: time + windup, color: DANGER, owner: r, onStrike: () => arena.strike(area, SLAM * this.ruinPower(r), r, 1) });
    this.later(r, windup - 0.09, () => {
      if (land.x !== r.tile.x || land.y !== r.tile.y) { if (!arena.free(land.x, land.y)) return; arena.move(r, land, 0.09, true); }
      const ring = area.filter(p => p.x !== land.x || p.y !== land.y);
      arena.play(ruinSlam(arena.ctx, ring, ring.map(p => ({ ...p, offsetX: 0, offsetY: 0 }))));
      arena.shake(0.08);
    }, time);
  }

  // ------------------------------------------------------------------ shared

  private chase(arena: Arena, f: Foe, goal: Point, within: number, step: number) {
    const time = arena.time;
    if (f.motion || time < (this.nextStep.get(f) ?? 0)) return;
    this.nextStep.set(f, time + step);
    const next = stepToward(arena, f.tile, goal, within);
    // They chase, but not far from their ground: the fight ends once the player is out of sight for long enough.
    if (next && cheb(next, this.home) <= TETHER) arena.move(f, next, step);
  }

  hit(arena: Arena, foe: Foe, _damage: number, stun: boolean) {
    const time = arena.time;
    if (stun && time >= foe.stunImmuneUntil) {
      this.interrupt(arena, foe);
      foe.stunnedUntil = time + 1;
      foe.stunImmuneUntil = time + 4;
    }
    // Hitting the pair draws Heart of Ruin's slam sooner.
    if (foe !== this.ruin) this.ready.slam = Math.min(this.ready.slam, time + 1.2);
    if (foe.hp > 0 || this.defeated) return;
    // One pick, two bodies: when either falls, both do.
    const fallen = foe === this.ruin ? [this.ruin] : [this.cassi, this.issac];
    for (const f of fallen) {
      this.interrupt(arena, f);
      f.hp = 0;
      arena.remove(f);
    }
    if (this.pairDown && this.ruin.dead) {
      this.defeated = true;
      arena.banner('Victory', 'Intercontinental Fish defeated', true);
      arena.shake(0.12);
      arena.trophy();
      return;
    }
    arena.banner(foe === this.ruin ? 'Heart of Ruin down' : 'Cassi & Issac down', this.pairDown ? 'Heart of Ruin fights on' : 'Cassi & Issac fight on');
    arena.shake(0.1);
  }

  dispose(arena: Arena) {
    this.timers.cancel();
    for (const f of this.foes) if (!f.dead) arena.remove(f);
  }
}

/** The stun wave's warning: Cassi's blue, apart from the blows' red. */
const STUN_COLOR = 0x7fb2ff;

const at = (p: Point): Origin => ({ x: p.x, y: p.y + 0.22, offsetX: 0, offsetY: 0.42 });
const key = (arena: Arena, p: Point) => p.y * arena.world.width + p.x;

function freeNear(arena: Arena, p: Point): Point | null {
  for (let r = 0; r < 6; r++) {
    const ring = freeAround(arena, p, r).filter(q => cheb(q, p) === r);
    if (ring.length) return ring[0];
  }
  return null;
}

const EDGES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** The last patch found, by world and tile: Cassi's is asked for every frame, and bushes never change once planted. */
let lastPatch: { world: unknown; key: number; patch: Set<number> } | null = null;

/** A bush patch: the bush tiles edge-connected to one, as the game clusters them. Read only: it may be shared. */
function bushPatch(arena: Arena, from: Point): Set<number> {
  const w = arena.world, start = key(arena, from);
  if (lastPatch && lastPatch.world === w && lastPatch.key === start) return lastPatch.patch;
  const seen = new Set([start]), queue = [from];
  for (let i = 0; i < queue.length && i < 200; i++) {
    const p = queue[i];
    for (const [dx, dy] of EDGES) {
      const q = { x: p.x + dx, y: p.y + dy }, k = key(arena, q);
      if (seen.has(k) || !w.isBush(q.x, q.y)) continue;
      seen.add(k);
      queue.push(q);
    }
  }
  lastPatch = { world: w, key: start, patch: seen };
  return seen;
}

function nearestBush(arena: Arena, p: Point): Point | null {
  for (let r = 0; r < 10; r++) {
    const ring = freeAround(arena, p, r).filter(q => cheb(q, p) === r && arena.world.isBush(q.x, q.y));
    if (ring.length) return ring[0];
  }
  return null;
}

/** A free bush tile in another patch, 4 to 8 tiles off, away from the player. */
function farBush(arena: Arena, from: Point, player: Point): Point | null {
  const mine = bushPatch(arena, from);
  const options = freeAround(arena, from, 8).filter(q => arena.world.isBush(q.x, q.y) && !mine.has(key(arena, q)) && cheb(q, from) >= 4 && cheb(q, player) > cheb(from, player));
  return pickOne(options) ?? null;
}
