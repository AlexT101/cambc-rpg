import { splashArt } from '../champions';
import type { Origin, Point } from '../effects';
import { cassiBlueBlast, cassiPurpleBlast, cassiStunWave, ruinSlam } from '../spells';
import { aimAt, BUSH_HIDE, bushCluster, cheb, dashable, fairStun, freeAround, pickOne, stepToward, Timers, unitWarning, type Arena, type Boss, type BossBar, type Foe, type Target } from './boss';
import { DANGER, lineTiles, squareTiles } from './telegraph';

/**
 * Intercontinental Fish, as the crew it fought in: Cassi & Issac, which it drafted in all but one game we saw, and
 * Heart of Ruin, packed together the way it farmed in crews of three. Its habits:
 * - Cassi waits in the bushes, unseen from outside them, as in the game: once she has stood BUSH_HIDE in a cluster,
 *   you see her only from inside it, or by walking into her; area spells hit her anyway. A player's body hides the
 *   same way from all three, who share where they last saw one and go probe it. Her stun is one body's and carries no
 *   damage, a peel;
 * - Issac charges in with his dash, which does no damage itself, and resets his attack for a second blow;
 * - Heart of Ruin slams down on whoever is stunned or hitting the pair, and hits harder the lower it gets;
 * - Cassi and Issac share a fate, as one pick: when either falls both do, so the fragile one hiding is the way in.
 * Both picks must fall to win: each falls once, so the pair or Heart of Ruin may fight on alone.
 */

/** Health in the game's damage units: their base health, scaled so the fight runs about a minute. */
const SCALE = 1.6;
const CASSI = 600 * SCALE, ISSAC = 900 * SCALE, RUIN = 1000 * SCALE;
/** Damage, as a share of a 1000-health champion, ours: Cassi's basic attack (BOLT) a little over her Strength's share. */
const BLAST = 0.11, BOLT = 0.035, STRIKE = 0.065, SLAM = 0.13, RUIN_HIT = 0.055;
/** Seconds a step takes; tiles from home the crew will chase before giving up the ground. */
const STEP = 0.3, TETHER = 18;
/** Issac's step on the chase: about the player's, as every champion steps once a turn in the game. */
const ISSAC_STEP = 0.22;
/** Seconds a body pulled to the tether walks back toward home before it will chase again. */
const LEASH = 3;
/** Cassi's basic attack: one a round, at range 3, as a ranged champion's. */
const ROUND = 0.75, CASSI_RANGE = 3, SPELL_RANGE = 4, SPELL_CD = 8 * ROUND;
/** Seconds a stun holds a body, and it is immune after, as the other bosses' are. */
const STUN = 1, STUN_IMMUNE = 4;

export class Fish implements Boss {
  readonly name = 'Intercontinental Fish';
  readonly reveal = {
    art: [
      { splash: splashArt('cassi_issac'), crop: { x: 0.56, y: 0.45, zoom: 1.6 } },
      { splash: splashArt('heart_of_ruin'), crop: { x: 0.5, y: 0.42, zoom: 1.6 } },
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
  private ready = { blast: 0, wave: 0, charge: 0, slam: 0, shield: 0, relocate: 0, bolt: 0, reset: 0 };
  /** Until when each body, pulled to the tether, walks home instead of chasing. */
  private leash = new Map<Foe, number>();
  /** Where Cassi is headed: a bush tile in another cluster, after she's found. */
  private hideout: Point | null = null;
  /** Cassi's bush cluster (-1 off bushes) and since when she has stood in it. */
  private bush = { cluster: -1, since: 0 };
  /**
   * Where the crew last saw a body of the player's (or was hit from, unseen), shared as their bots share memory; and a
   * tile a probe found a hidden body on, seen until `until` by the body that probed (`by`) only, as acting onto an
   * unseen unit reveals it to the actor alone.
   */
  private lastSeen: Point | null = null;
  private found = { tile: null as Point | null, until: 0, by: null as Foe | null };
  /** When Heart of Ruin's dash is back from its last slam. */
  private slamBack = 0;
  /** Since when the target has been out of Cassi's reach (-1: in it). */
  private outOfReach = -1;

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
    this.ready = { blast: t + 2.5, wave: t + 5, charge: t + 1.5, slam: t + 3.5, shield: t, relocate: t, bolt: t + 1.5, reset: t };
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

  /** The bodies `viewer` can see: in its sight, or on a tile its own probe found. */
  private visible(arena: Arena, viewer: Foe): Target[] {
    const f = this.found, seen = arena.targets(viewer);
    if (!f.tile || arena.time >= f.until || f.by !== viewer) return seen;
    const on = arena.targets().find(t => t.tile.x === f.tile!.x && t.tile.y === f.tile!.y);
    return on && !seen.some(t => t.partner === on.partner) ? [...seen, on] : seen;
  }

  /** The body nearest `around` that `viewer` can see. */
  private nearest(arena: Arena, around: Foe, viewer = around): Target | null {
    let best: Target | null = null, d = Infinity;
    for (const t of this.visible(arena, viewer)) { const e = cheb(t.tile, around.tile); if (e < d) { d = e; best = t; } }
    return best;
  }

  /**
   * No body in sight: to where one was last seen, and from beside it a probe of that tile, which finds a body hidden
   * there, as acting onto an unseen unit reveals it in the game. Nothing there, and the trail is lost.
   */
  private search(arena: Arena, f: Foe, step: number) {
    const goal = this.lastSeen;
    if (!goal) return;
    if (cheb(f.tile, goal) <= 1) {
      const there = arena.targets().some(t => t.tile.x === goal.x && t.tile.y === goal.y);
      if (there) this.found = { tile: goal, until: arena.time + 2.5, by: f };
      else this.lastSeen = null;
      return;
    }
    this.chase(arena, f, goal, 1, step);
  }

  update(arena: Arena, _dt: number) {
    const time = arena.time;
    this.timers.run(time);
    this.updateHidden(arena);
    if (!this.started || this.defeated) return;
    for (const f of this.foes) {
      const t = f.dead ? null : this.nearest(arena, f);
      if (t) this.lastSeen = t.tile;
      if (t && !f.motion && t.tile.x !== f.tile.x) f.facing = Math.sign(t.tile.x - f.tile.x);
    }
    this.cassiTurn(arena);
    this.issacTurn(arena);
    this.ruinTurn(arena);
  }

  // ------------------------------------------------------------------ Cassi

  /** Unseen once she has stood BUSH_HIDE in a bush cluster, unless a body of the player's is in it or bumped into her. */
  private updateHidden(arena: Arena) {
    const c = this.cassi, time = arena.time;
    if (c.dead) return;
    const cluster = bushCluster(arena.world, c.tile);
    if (cluster !== this.bush.cluster) this.bush = { cluster, since: time };
    c.hidden = cluster >= 0 && time - this.bush.since >= BUSH_HIDE && time >= c.revealedUntil && !arena.targets().some(t => t.bush === cluster);
  }

  private cassiTurn(arena: Arena) {
    const time = arena.time, c = this.cassi;
    if (!this.free(c, time)) return;
    const t = this.nearest(arena, c);
    // Found: she slips away to another patch.
    if (t && !c.hidden && time >= this.ready.relocate && cheb(c.tile, t.tile) <= 2) {
      this.ready.relocate = time + 6;
      this.hideout = farBush(arena, c.tile, t.tile, this.home);
    }
    // On her way there, whether or not she still sees anyone.
    if (this.hideout && !c.motion && time >= (this.nextStep.get(c) ?? 0)) {
      if (cheb(c.tile, this.hideout) === 0 || !arena.free(this.hideout.x, this.hideout.y)) this.hideout = null;
      else {
        const next = stepToward(arena, c.tile, this.hideout);
        if (next) { arena.move(c, next, STEP * 0.8); this.nextStep.set(c, c.stepFrom(time) + STEP * 0.8); return; }
        this.hideout = null;
      }
    }
    // No body in her sight: she moves up on where the crew last saw one.
    if (!t) { if (this.lastSeen && !this.hideout) this.cassiApproach(arena, this.lastSeen); return; }
    const d = cheb(c.tile, t.tile);
    // Both her spells take a body in sight within 4, as the game's unit spells do.
    if (time >= this.ready.wave && d <= SPELL_RANGE && fairStun(t, 0.9)) { this.stunWave(arena, t); return; }
    if (time >= this.ready.blast && d <= SPELL_RANGE) { this.blueBlast(arena, t); return; }
    // Her basic attack, every 1.4 rounds, on the lowest-health body in reach, as Fish's bots pick.
    const weak = this.weakest(arena, c, CASSI_RANGE);
    if (weak && time >= this.ready.bolt) { this.bolt(arena, weak); return; }
    this.cassiApproach(arena, t.tile);
  }

  /** The body in reach of `viewer` with the least health left, or null. */
  private weakest(arena: Arena, viewer: Foe, range: number): Target | null {
    let best: Target | null = null;
    for (const t of this.visible(arena, viewer)) if (cheb(t.tile, viewer.tile) <= range && (!best || t.hp < best.hp - 1e-6)) best = t;
    return best;
  }

  /**
   * Cassi keeps the fight within her spells' reach, as Fish's back line fought: through her own bush cluster, so she
   * stays unseen, to a tile 3 or 4 from the target; with none in it and the target out of reach a while, to another
   * cluster's, seen as she crosses.
   */
  private cassiApproach(arena: Arena, goal: Point) {
    const time = arena.time, c = this.cassi;
    if (c.motion || time < (this.nextStep.get(c) ?? 0) || this.leashed(c, time)) return;
    const d = cheb(c.tile, goal);
    if (d >= 3 && d <= SPELL_RANGE) { this.outOfReach = -1; return; }
    if (this.outOfReach < 0) this.outOfReach = time;
    const w = arena.world, mine = bushCluster(w, c.tile);
    const spots = freeAround(arena, c.tile, 8).filter(p => w.isBush(p.x, p.y) && cheb(p, goal) >= 3 && cheb(p, goal) <= SPELL_RANGE && cheb(p, this.home) <= TETHER);
    const own = mine >= 0 ? spots.filter(p => bushCluster(w, p) === mine) : [];
    const pool = own.length ? own : time - this.outOfReach > 2.5 ? spots : [];
    const to = pool.sort((a, b) => cheb(a, c.tile) - cheb(b, c.tile))[0];
    if (!to) return;
    let next = own.length ? stepWithin(arena, c.tile, to, q => bushCluster(w, q) === mine) : stepToward(arena, c.tile, to);
    // No way to it through her own cluster: as with no spot in it, she crosses once out of reach long enough.
    if (!next && own.length && time - this.outOfReach > 2.5) {
      const far = spots.sort((a, b) => cheb(a, c.tile) - cheb(b, c.tile))[0];
      next = far ? stepToward(arena, c.tile, far) : null;
    }
    if (!next) return;
    this.nextStep.set(c, c.stepFrom(time) + STEP);
    arena.move(c, next, STEP);
  }

  /** Her basic attack: a purple blast at one body, warned on its tile. */
  private bolt(arena: Arena, t: Target) {
    const time = arena.time, c = this.cassi, tile = t.tile, windup = 0.55;
    this.ready.bolt = time + ROUND * 1.4;
    this.busy.set(c, time + 0.3);
    arena.telegraphs.add({ tiles: [tile], from: time, at: time + windup, color: DANGER, owner: c, onStrike: () => arena.strike([tile], BOLT, c) });
    const fx = cassiPurpleBlast(arena.ctx, arena.centre(c), at(tile));
    this.later(c, Math.max(0, windup - fx.impactMs / 1000), () => arena.play(fx), time, () => fx.dispose());
  }

  /** Seven blue blasts curling in on the target, following it until they lock (a unit spell). */
  private blueBlast(arena: Arena, t: Target) {
    const time = arena.time, c = this.cassi, windup = 0.85;
    // A spell slot readies 8 rounds after its cast, as in the game.
    this.ready.blast = time + SPELL_CD;
    this.busy.set(c, time + 1);
    const tg = unitWarning(arena, t, windup, DANGER, c, tile => arena.strike([tile], BLAST, c));
    const fx = cassiBlueBlast(arena.ctx, arena.centre(c), aimAt(tg));
    this.later(c, Math.max(0, windup - fx.impactMs / 1000), () => arena.play(fx), time, () => fx.dispose());
  }

  /** Waves weaving out to the target's tile: a stun and no damage on one body, for the others to punish. */
  private stunWave(arena: Arena, t: Target) {
    const time = arena.time, c = this.cassi, windup = 0.9;
    this.ready.wave = time + 8;
    this.busy.set(c, time + 1.1);
    const tg = unitWarning(arena, t, windup, STUN_COLOR, c, tile => { if (arena.strike([tile], 0, c, 1.3)) this.hasten(arena.time + 0.2); });
    const fx = cassiStunWave(arena.ctx, arena.centre(c), aimAt(tg));
    this.later(c, Math.max(0, windup - fx.impactMs / 1000), () => arena.play(fx), time, () => fx.dispose());
  }

  // ------------------------------------------------------------------ Issac

  private issacTurn(arena: Arena) {
    const time = arena.time, s = this.issac;
    if (!this.free(s, time)) return;
    const t = this.nearest(arena, s);
    const d = t ? cheb(s.tile, t.tile) : Infinity;
    if (t && d === 1) {
      // His attack reset, a spell slot on the game's 8-round cooldown, makes a blow a double.
      const reset = time >= this.ready.reset;
      if (reset) this.ready.reset = time + SPELL_CD;
      this.strike(arena, s, t, STRIKE, reset);
      return;
    }
    if (this.leashed(s, time)) { this.goHome(arena, s, STEP); return; }
    if (!t) { this.search(arena, s, ISSAC_STEP); return; }
    if (d <= 3 && time >= this.ready.charge) { this.charge(arena, t); return; }
    this.chase(arena, s, t.tile, 1, ISSAC_STEP);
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
      // No one beside it for the reset's blow: it doesn't stand waiting out the swing.
      else this.busy.set(f, arena.time + 0.15);
    }, time);
  }

  /**
   * Issac's dash, which deals no damage in the game: its path shown as a short tell, then the dash in beside wherever
   * the target stands by then, and his blow on its tile, warned from the landing. Nowhere to land, and it's off.
   */
  private charge(arena: Arena, t: Target) {
    const time = arena.time, s = this.issac, tell = 0.45, blow = 0.42;
    this.ready.charge = time + 5;
    this.busy.set(s, time + tell + blow + 0.45);
    const path = lineTiles(s.tile, t.tile, cheb(s.tile, t.tile) - 1);
    if (path.length) arena.telegraphs.add({ tiles: path, from: time, at: time + tell, color: TELL_COLOR, owner: s, tell: true, onStrike: () => {} });
    this.later(s, tell, () => {
      const now = arena.time, n = arena.targets(s).find(b => b.partner === t.partner) ?? this.nearest(arena, s);
      // The near side of the target, as a dash can't pass through a champion in sight; none past the tether.
      const land = n && freeAround(arena, n.tile, 1).filter(p => dashable(arena, s.tile, p) && cheb(p, this.home) <= TETHER).sort((a, b) => cheb(b, s.tile) - cheb(a, s.tile)).pop();
      if (!n || !land) { this.busy.set(s, now + 0.2); return; }
      const tile = { ...n.tile };
      arena.move(s, land, 0.09, true);
      arena.telegraphs.add({ tiles: [tile], from: now, at: now + blow, color: DANGER, owner: s, onStrike: () => arena.strike([tile], STRIKE, s) });
      this.later(s, blow - 0.09, () => arena.lunge(s, tile), now);
    }, time);
  }

  // ------------------------------------------------------------------ Heart of Ruin

  /**
   * Heart of Ruin's slam comes as soon as `at` for a stunned body or one hitting the pair, but never before its dash is
   * back from its last (a spell slot's cooldown).
   */
  private hasten(at: number) { this.ready.slam = Math.max(this.slamBack, Math.min(this.ready.slam, at)); }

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
    const t = this.pairDown ? this.nearest(arena, r) : this.nearest(arena, this.cassi.hidden ? this.issac : this.cassi, r);
    if (!t) {
      // No one in sight: its slam lands on whoever stands round its landing, seen or not, as the game's does, so it
      // slams down where the crew last saw a body (or was hit from), waiting out a stun as any stunning blow does.
      const g = this.lastSeen;
      if (g && time >= this.ready.slam && cheb(r.tile, g) <= 3 && cheb(r.tile, g) >= 1 && !this.leashed(r, time) && arena.targets().every(b => fairStun(b, 0.95)) && this.slam(arena, g)) return;
      if (this.leashed(r, time)) this.goHome(arena, r, STEP * 1.15);
      else this.search(arena, r, STEP * 1.15);
      return;
    }
    const d = cheb(r.tile, t.tile);
    if (time >= this.ready.slam && d <= 3 && d >= 1 && fairStun(t, 0.95) && this.slam(arena, t.tile)) return;
    if (d === 1) { this.strike(arena, r, t, RUIN_HIT, false); return; }
    if (this.leashed(r, time)) { this.goHome(arena, r, STEP * 1.15); return; }
    // Packed with Issac: it never strays far from him.
    const goal = cheb(r.tile, this.issac.tile) > 3 && !this.issac.dead ? this.issac.tile : t.tile;
    this.chase(arena, r, goal, 1, STEP * 1.15);
  }

  /** The dash slam: lands beside the target's tile, striking and stunning the square around the landing. */
  private slam(arena: Arena, tile: Point): boolean {
    const time = arena.time, r = this.ruin, windup = 0.95;
    // The near side of the target, the shortest dash; none past the tether.
    const land = freeAround(arena, tile, 1).filter(p => dashable(arena, r.tile, p) && cheb(p, this.home) <= TETHER).sort((a, b) => cheb(b, r.tile) - cheb(a, r.tile)).pop()
      ?? (cheb(r.tile, tile) === 1 ? r.tile : null);
    if (!land) return false;
    this.ready.slam = this.slamBack = time + 6.5;
    this.busy.set(r, time + windup + 0.6);
    const area = squareTiles(land, 1).filter(p => arena.world.isLand(p.x, p.y) && !arena.world.isWall(p.x, p.y));
    arena.telegraphs.add({ tiles: area, from: time, at: time + windup, color: DANGER, owner: r, onStrike: () => arena.strike(area, SLAM * this.ruinPower(r), r, 1) });
    this.later(r, windup - 0.09, () => {
      if (land.x !== r.tile.x || land.y !== r.tile.y) {
        // Its landing taken in the windup (a body stepped onto it): the dash fails, and the slam with it.
        if (!arena.free(land.x, land.y)) { arena.telegraphs.cancel(r, arena.time); return; }
        arena.move(r, land, 0.09, true);
      }
      const ring = area.filter(p => p.x !== land.x || p.y !== land.y);
      arena.play(ruinSlam(arena.ctx, ring, ring.map(p => ({ ...p, offsetX: 0, offsetY: 0 }))));
      arena.shake(0.08);
    }, time);
    return true;
  }

  // ------------------------------------------------------------------ shared

  private chase(arena: Arena, f: Foe, goal: Point, within: number, step: number) {
    const time = arena.time;
    if (f.motion || time < (this.nextStep.get(f) ?? 0)) return;
    const next = stepToward(arena, f.tile, goal, within);
    if (!next) return;
    // They chase, but not far from their ground: pulled to its edge, a body walks back a while rather than stand there
    // to be shot, and the fight ends once the player is out of sight for long enough.
    if (cheb(next, this.home) > TETHER) { this.leash.set(f, time + LEASH); this.goHome(arena, f, step); return; }
    this.nextStep.set(f, f.stepFrom(time) + step);
    arena.move(f, next, step);
  }

  private leashed(f: Foe, time: number) { return time < (this.leash.get(f) ?? 0); }

  private goHome(arena: Arena, f: Foe, step: number) {
    const time = arena.time;
    if (f.motion || time < (this.nextStep.get(f) ?? 0)) return;
    this.nextStep.set(f, f.stepFrom(time) + step);
    const next = stepToward(arena, f.tile, this.home, 2);
    if (next) arena.move(f, next, step);
  }

  hit(arena: Arena, foe: Foe, _damage: number, stun: boolean) {
    const time = arena.time;
    if (stun && time >= foe.stunImmuneUntil) {
      this.interrupt(arena, foe);
      foe.stunnedUntil = time + STUN;
      foe.stunImmuneUntil = time + STUN + STUN_IMMUNE;
    }
    // Hitting the pair draws Heart of Ruin's slam sooner.
    if (foe !== this.ruin) this.hasten(time + 1.2);
    // Hit by a body it can't see: the crew goes to where the blow came from.
    if (!this.nearest(arena, foe)) {
      let from: Target | null = null;
      for (const t of arena.targets()) if (!from || cheb(t.tile, foe.tile) < cheb(from.tile, foe.tile)) from = t;
      if (from) this.lastSeen = from.tile;
    }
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
/** Issac's dash path: a pale tell, which strikes nothing, apart from the blow's red at its end. */
const TELL_COLOR = 0xf2e6c8;

const at = (p: Point): Origin => ({ x: p.x, y: p.y + 0.22, offsetX: 0, offsetY: 0.42 });

function freeNear(arena: Arena, p: Point): Point | null {
  for (let r = 0; r < 6; r++) {
    const ring = freeAround(arena, p, r).filter(q => cheb(q, p) === r);
    if (ring.length) return ring[0];
  }
  return null;
}

function nearestBush(arena: Arena, p: Point): Point | null {
  for (let r = 0; r < 10; r++) {
    const ring = freeAround(arena, p, r).filter(q => cheb(q, p) === r && arena.world.isBush(q.x, q.y));
    if (ring.length) return ring[0];
  }
  return null;
}

/** A free bush tile in another cluster, 4 to 8 tiles off, away from the player, and within the crew's tether of home. */
function farBush(arena: Arena, from: Point, player: Point, home: Point): Point | null {
  const mine = bushCluster(arena.world, from);
  const options = freeAround(arena, from, 8).filter(q => arena.world.isBush(q.x, q.y) && bushCluster(arena.world, q) !== mine && cheb(q, from) >= 4 && cheb(q, player) > cheb(from, player) && cheb(q, home) <= TETHER);
  return pickOne(options) ?? null;
}

/** The next tile on a shortest king-step path from `from` to `to` over tiles that pass `keep`, or null. */
function stepWithin(arena: Arena, from: Point, to: Point, keep: (p: Point) => boolean): Point | null {
  const w = arena.world.width, key = (p: Point) => p.y * w + p.x, prev = new Map<number, number>([[key(from), -1]]), queue = [from];
  for (let i = 0; i < queue.length && i < 600; i++) {
    const p = queue[i];
    if (p.x === to.x && p.y === to.y) {
      let k = key(p);
      while (prev.get(k) !== key(from)) k = prev.get(k)!;
      return { x: k % w, y: Math.floor(k / w) };
    }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const q = { x: p.x + dx, y: p.y + dy }, kq = key(q);
      if ((!dx && !dy) || prev.has(kq) || !arena.free(q.x, q.y) || !keep(q)) continue;
      prev.set(kq, key(p));
      queue.push(q);
    }
  }
  return null;
}
