import { prismBarrage, type Origin, type Point } from '../effects';
import { B } from '../foliage';
import { DARK, type CaveScene } from '../rooms/cave';
import { castSlash, prismBeam, prismBolt, ruinSlam } from '../spells';
import { cheb, dashTarget, freeAround, stepToward, type Arena, type Boss, type BossBar, type Foe, type Target } from './boss';
import { DANGER, lineTiles, squareTiles } from './telegraph';

/**
 * BattleCats in their cave, as their replays showed them: a fixed draft of Prism, Heart of Ruin and Marcella, and a
 * bank. Their habits:
 * - Prism keeps every share she mines and banks only when her bag covers the whole goal, escorted: if a bank
 *   completes, they have won. Damage doesn't stop it; a stun does, and the gems stay carried. Each gem is +1.5 Focus,
 *   so she hits harder as her bag fills. Her basic attacks go to the lowest health, her spells to the nearest body, and
 *   her beam needs a clear line, so pillars and rubble are cover;
 * - Heart of Ruin keeps by her and slams down on whoever comes near, and each slam shakes rock loose from the roof,
 *   which falls on anyone below, its own side too: a falling rock stuns as it lands;
 * - Marcella waits in the dark, seen only by her eyes, and falls on whoever is mining or hitting Prism a few rounds in,
 *   as their altar locks fell on tributes; she is immune to stuns, and slips back into the dark after.
 * Clusters in the walls are the bag's source and the player's: break one first and its gems are yours.
 */

/** Health in the game's damage units: base health, scaled so the three take about as long as Mite's two lives. */
const PRISM = 700 * 2, RUIN = 1000 * 1.6, MARCELLA = 1200 * 1.2;
/** A cluster's health: two or three blows. */
const VEIN = 100;
/** A gem cluster's capture share, and the bag Prism banks: a share from seven of the eight clusters. */
const SHARE = 7, NEED = 7, GOAL = SHARE * NEED;
/** Damage, as a share of a 1000-health champion. */
const BOLT = 0.05, BARRAGE = 0.07, BEAM = 0.08, SLAM = 0.13, RUIN_HIT = 0.07, ROCK = 0.1, SLASH = 0.11, CUT = 0.05;
/** A falling rock on one of their own, in game units. */
const ROCK_FOE = 60;
/** Seconds. A bank takes this per 10 gems, as a tribute takes a turn per 10. */
const STEP = 0.3, MINE = 3 * 0.75, BANK_TURN = 2, REGROW = 30, GOLD_REGROW = 30, STUN = 1, STUN_IMMUNE = 4;
/** Marcella falls on a miner this long after they start: three rounds. */
const AMBUSH_DELAY = 3 * 0.75;

type Who = 'prism' | 'ruin' | 'marcella';

export class BattleCats implements Boss {
  readonly name = 'BattleCats';
  readonly reveal = {
    art: [
      { splash: '/assets/splash/prism.png', crop: { x: 0.27, y: 0.3, zoom: 1.6 } },
      { splash: '/assets/splash/heart_of_ruin.png', crop: { x: 0.5, y: 0.42, zoom: 1.6 } },
      { splash: '/assets/splash/marcella.png', crop: { x: 0.48, y: 0.32, zoom: 1.6 } },
    ],
    name: 'BattleCats', subtitle: 'Prism, Heart of Ruin, Marcella',
  };
  started = false;
  defeated = false;
  foes: Foe[];
  private prism: Foe;
  private ruin: Foe;
  private marcella: Foe;
  /** Clusters standing in the walls, and when each mined one grows back. */
  private veins: { tile: Point; kind: 'gem' | 'gold'; foe: Foe | null; back: number }[];
  /** Falling rock's owner: a stun on Heart of Ruin doesn't hold up rock already loose. */
  private roof = {};
  private timers: { at: number; owner: object; fn: () => void }[] = [];
  private busy = new Map<Foe, number>();
  private nextStep = new Map<Foe, number>();
  private ready = { bolt: 0, barrage: 0, beam: 0, slam: 0, shield: 0, ambush: 0, bank: 0, lurk: 0 };
  private bag = 0;
  private mining: { vein: BattleCats['veins'][number] } | null = null;
  private banking = false;
  /** Whether she has set off for the altar with this bag. */
  private heading = false;
  private retreated = { prism: false };
  /** When the player began hitting a cluster or Prism, and last did: Marcella's cue. */
  private pressure = { from: -1, last: -1 };
  /** Where Marcella is creeping to, and whether she is out of the dark after a strike. */
  private lurk: Point | null = null;
  private exposedUntil = 0;
  private over = false;

  constructor(arena: Arena, private cave: CaveScene) {
    const plan = cave.plan, altar = plan.altar;
    const near = (p: Point) => freeNear(arena, p) ?? p;
    this.prism = arena.spawn('prism', near({ x: altar.x, y: altar.y + 3 }), PRISM, 'boss', 'Prism');
    this.ruin = arena.spawn('heart-of-ruin-sprite', near({ x: altar.x + 1, y: altar.y + 4 }), RUIN, 'boss', 'Heart of Ruin');
    // Marcella waits in the darkest bay, off to one side of the floor.
    const dark = darkTiles(arena, cave).filter(p => cheb(p, altar) >= 5 && p.y < plan.entry.y - 8);
    const spot = dark.sort((a, b) => cave.lux(a.x, a.y) - cave.lux(b.x, b.y))[0] ?? near({ x: altar.x - 6, y: altar.y + 6 });
    this.marcella = arena.spawn('marcella', spot, MARCELLA, 'boss', 'Marcella');
    this.prism.facing = 1;
    this.foes = [this.prism, this.ruin, this.marcella];
    this.veins = [
      ...plan.gems.map(tile => ({ tile, kind: 'gem' as const, foe: null, back: 0 })),
      ...plan.gold.map(tile => ({ tile, kind: 'gold' as const, foe: null, back: 0 })),
    ];
    for (const v of this.veins) this.grow(arena, v);
    this.updateHidden(arena);
  }

  wakes(p: Point) { return !this.started && !this.over && (p.y < this.cave.plan.entry.y - 8 || cheb(p, this.prism.tile) <= 7); }

  start(arena: Arena) {
    this.started = true;
    const t = arena.time;
    this.ready = { bolt: t + 1, barrage: t + 3, beam: t + 5.5, slam: t + 2.5, shield: t, ambush: t + 6, bank: t, lurk: t };
  }

  bar(): BossBar | null {
    if (!this.started || this.defeated) return null;
    const hp = (f: Foe) => (f.dead ? 0 : Math.max(0, f.hp));
    const alive = this.foes.filter(f => !f.dead).length;
    return {
      name: this.name, hp: (hp(this.prism) + hp(this.ruin) + hp(this.marcella)) / 3, lives: alive, livesMax: 3, stacks: 0,
      shield: this.ruin.dead ? 0 : this.ruin.shield / 3,
      bag: this.prism.dead ? undefined : { have: Math.floor(this.bag / SHARE), need: NEED, full: this.bag >= GOAL },
    };
  }

  private later(owner: object, delay: number, fn: () => void, time: number) { this.timers.push({ at: time + delay, owner, fn }); }
  private interrupt(arena: Arena, foe: Foe) {
    this.timers = this.timers.filter(t => t.owner !== foe);
    arena.telegraphs.cancel(foe, arena.time);
    this.busy.set(foe, arena.time);
  }
  private free(foe: Foe, time: number) { return !foe.dead && !foe.invulnerable && !foe.stunned(time) && time >= (this.busy.get(foe) ?? 0); }
  private alone() { return this.foes.filter(f => !f.dead).length === 1; }

  private nearest(arena: Arena, p: Point): Target | null {
    let best: Target | null = null, d = Infinity;
    for (const t of arena.targets()) { const e = cheb(t.tile, p); if (e < d) { d = e; best = t; } }
    return best;
  }
  private weakest(arena: Arena): Target | null {
    const ts = arena.targets();
    return ts.length ? ts.reduce((a, b) => (b.hp < a.hp - 1e-6 ? b : a)) : null;
  }

  update(arena: Arena, _dt: number) {
    const time = arena.time;
    for (let i = 0; i < this.timers.length; i++) {
      const t = this.timers[i];
      if (time >= t.at) { this.timers.splice(i--, 1); if (!(t.owner as Foe).dead) t.fn(); }
    }
    this.updateHidden(arena);
    this.updateGlow(arena);
    if (!this.started || this.over) return;
    for (const v of this.veins) if (!v.foe && v.back && time >= v.back) this.grow(arena, v);
    for (const f of this.foes) {
      if (f.dead || f.motion || f.channel) continue;
      const t = this.nearest(arena, f.tile);
      if (t && t.tile.x !== f.tile.x) f.facing = Math.sign(t.tile.x - f.tile.x);
    }
    if (this.pressure.last >= 0 && time - this.pressure.last > 1.5) this.pressure = { from: -1, last: -1 };
    this.prismTurn(arena);
    this.ruinTurn(arena);
    this.marcellaTurn(arena);
  }

  // ------------------------------------------------------------------ clusters

  private grow(arena: Arena, v: BattleCats['veins'][number]) {
    if (!arena.free(v.tile.x, v.tile.y)) { v.back = arena.time + 1; return; }
    v.foe = arena.spawn(v.kind === 'gem' ? 'gem-cluster' : 'gold-cluster', v.tile, VEIN, 'prop');
    v.back = 0;
  }

  private veinOf(foe: Foe) { return this.veins.find(v => v.foe === foe); }

  private take(arena: Arena, v: BattleCats['veins'][number]) {
    if (v.foe && !v.foe.dead) arena.remove(v.foe);
    v.foe = null;
    v.back = arena.time + (v.kind === 'gem' ? REGROW : GOLD_REGROW);
  }

  // ------------------------------------------------------------------ Prism

  /** Her gems' light on her, fuller as her bag fills; her Focus, from them. */
  private updateGlow(arena: Arena) {
    const p = this.prism;
    if (p.dead) { this.cave.glow(null, 0); return; }
    const c = arena.centre(p);
    this.cave.glow({ x: (c.x + 0.5) * B, y: (c.y + 0.5) * B }, 0.3 + 0.7 * Math.min(1, this.bag / GOAL));
  }
  private get focus() { return 1 + (1.5 * this.bag) / 90; }

  private prismTurn(arena: Arena) {
    const time = arena.time, p = this.prism;
    if (p.dead) return;
    if (this.banking) {
      if (time >= p.channel!.until) this.banked(arena);
      return;
    }
    if (this.mining) {
      const v = this.mining.vein;
      if (!v.foe || v.foe.dead) { this.mining = null; p.channel = null; }
      else if (time >= p.channel!.until) {
        p.channel = null;
        this.mining = null;
        arena.loot(v.tile, SHARE, 0, p);
        this.take(arena, v);
        this.bag += SHARE;
      }
      return;
    }
    if (!this.free(p, time)) return;
    const t = this.nearest(arena, p.tile);
    if (!t) return;
    const altar = this.cave.plan.altar;
    // A full bag goes to the altar.
    if (this.bag >= GOAL && time >= this.ready.bank) {
      if (!this.heading) { this.heading = true; arena.banner('Full bag', 'Prism heads for the altar'); }
      if (cheb(p.tile, altar) <= 1) { this.bank(arena); return; }
      if (this.cast(arena, t)) return;
      this.walk(arena, p, altar, 1, STEP * 0.9);
      return;
    }
    if (this.cast(arena, t)) return;
    const v = this.bag < GOAL ? this.pickVein(arena) : null;
    if (v) {
      if (cheb(p.tile, v.tile) <= 1) {
        this.mining = { vein: v };
        p.channel = { from: time, until: time + MINE, color: 0xff8ae6 };
        return;
      }
      this.walk(arena, p, v.tile, 1, STEP);
      return;
    }
    // Nothing to mine: she keeps at her range.
    const d = cheb(p.tile, t.tile);
    if (d > 4) this.walk(arena, p, t.tile, 4, STEP);
    else if (d < 3) this.backOff(arena, p, t.tile);
  }

  /** The cluster she heads for: the nearest gem cluster not crowded by the player. */
  private pickVein(arena: Arena) {
    const p = this.prism.tile, ts = arena.targets();
    let best: BattleCats['veins'][number] | null = null, score = Infinity;
    for (const v of this.veins) {
      if (v.kind !== 'gem' || !v.foe || v.foe.dead) continue;
      const crowded = ts.some(t => cheb(t.tile, v.tile) <= 2) ? 12 : 0, s = cheb(p, v.tile) + crowded;
      if (s < score) { score = s; best = v; }
    }
    return best;
  }

  /** Her spells, on their cooldowns; returns whether one began. */
  private cast(arena: Arena, near: Target): boolean {
    const time = arena.time, p = this.prism, d = cheb(p.tile, near.tile), quick = this.alone() ? 0.75 : 1;
    if (time >= this.ready.beam && d <= 6) {
      const line = this.sightLine(arena, p.tile, near.tile);
      if (line) { this.ready.beam = time + 8 * quick; this.beam(arena, line); return true; }
    }
    if (time >= this.ready.barrage && d <= 5) { this.ready.barrage = time + 6 * quick; this.barrage(arena, near); return true; }
    const weak = this.weakest(arena);
    if (weak && time >= this.ready.bolt && cheb(p.tile, weak.tile) <= 4 && this.sightLine(arena, p.tile, weak.tile)) {
      this.ready.bolt = time + 1.3 * quick;
      this.bolt(arena, weak);
    }
    return false;
  }

  /** The tiles from one point to another and two on, if nothing opaque stands between them. */
  private sightLine(arena: Arena, from: Point, to: Point): Point[] | null {
    const w = arena.world, d = cheb(from, to), out: Point[] = [];
    for (const q of lineTiles(from, to, d + 2)) {
      if (!w.isLand(q.x, q.y) || w.isWall(q.x, q.y)) { if (out.length < d) return null; break; }
      out.push(q);
    }
    return out;
  }

  private bolt(arena: Arena, t: Target) {
    const time = arena.time, p = this.prism, tile = t.tile, windup = 0.55;
    arena.telegraphs.add({ tiles: [tile], from: time, at: time + windup, color: DANGER, owner: p, onStrike: () => arena.strike([tile], BOLT, p) });
    const fx = prismBolt(arena.ctx, arena.centre(p), at(tile));
    this.later(p, Math.max(0, windup - fx.impactMs / 1000), () => arena.play(fx), time);
    this.busy.set(p, time + 0.35);
  }

  /** Crystals raining on the square round the nearest body. */
  private barrage(arena: Arena, t: Target) {
    const time = arena.time, p = this.prism, windup = 1;
    const tiles = squareTiles(t.tile, 1).filter(q => arena.world.isLand(q.x, q.y) && !arena.world.isWall(q.x, q.y));
    this.busy.set(p, time + 0.7);
    const damage = BARRAGE * this.focus;
    arena.telegraphs.add({ tiles, from: time, at: time + windup, color: DANGER, owner: p, onStrike: () => arena.strike(tiles, damage, p) });
    const fx = prismBarrage(arena.ctx, arena.centre(p), tiles);
    this.later(p, Math.max(0, windup - fx.impactMs / 1000), () => arena.play(fx), time);
  }

  /** The stun beam down a clear line: off the line or behind cover, it misses. */
  private beam(arena: Arena, line: Point[]) {
    const time = arena.time, p = this.prism, windup = 0.95, end = line[line.length - 1];
    this.busy.set(p, time + windup + 0.3);
    const damage = BEAM * this.focus;
    arena.telegraphs.add({ tiles: line, from: time, at: time + windup, color: DANGER, owner: p, onStrike: () => arena.strike(line, damage, p, STUN) });
    this.later(p, windup - 0.05, () => arena.play(prismBeam(arena.ctx, arena.centre(p), at(end))), time);
  }

  private bank(arena: Arena) {
    const time = arena.time, p = this.prism;
    this.banking = true;
    p.channel = { from: time, until: time + BANK_TURN * Math.ceil(this.bag / 10), color: 0xff8ae6 };
    arena.banner('Prism banks', `${this.bag} gems`);
    arena.shake(0.05);
  }

  /** The bank completes: their goal, and the fight, are theirs. */
  private banked(arena: Arena) {
    const p = this.prism;
    p.channel = null;
    this.banking = false;
    this.over = true;
    arena.loot(p.tile, this.bag, 0, this.cave.plan.altar);
    this.later(p, 0.9, () => arena.defeat(p, 'outbanked'), arena.time);
  }

  /** A stun ends a bank or a mining channel; the gems stay carried. */
  private cancelChannel(arena: Arena) {
    const p = this.prism;
    if (this.banking) { this.banking = false; this.ready.bank = arena.time + 4; arena.banner('Bank stopped'); }
    this.mining = null;
    p.channel = null;
  }

  // ------------------------------------------------------------------ Heart of Ruin

  private ruinPower() { return 1 + 0.5 * (1 - this.ruin.hp); }

  private ruinTurn(arena: Arena) {
    const time = arena.time, r = this.ruin;
    if (!this.free(r, time)) return;
    if (r.hp < 0.6 && time >= this.ready.shield) {
      this.ready.shield = time + 12;
      r.shield = 0.15;
      arena.bubble(r, 5 * 0.75);
      this.later(r, 5 * 0.75, () => { r.shield = 0; }, time);
    }
    const p = this.prism, ward = p.dead ? r.tile : p.tile;
    const t = this.nearest(arena, ward);
    if (!t) return;
    const d = cheb(r.tile, t.tile), threat = p.dead || cheb(t.tile, p.tile) <= 4 || d <= 3;
    if (threat && time >= this.ready.slam && d <= 3 && d >= 1 && this.slam(arena, t)) return;
    if (d === 1) { this.strike(arena, t); return; }
    // The escort: by Prism unless someone comes at her.
    if (threat && (p.dead || cheb(t.tile, p.tile) <= 6)) this.walk(arena, r, t.tile, 1, STEP * 1.15);
    else if (!p.dead) this.walk(arena, r, p.tile, 1, STEP * 1.15);
  }

  private strike(arena: Arena, t: Target) {
    const time = arena.time, r = this.ruin, tile = t.tile, windup = 0.5;
    this.busy.set(r, time + windup + 0.45);
    arena.telegraphs.add({ tiles: [tile], from: time, at: time + windup, color: DANGER, owner: r, onStrike: () => arena.strike([tile], RUIN_HIT * this.ruinPower(), r) });
    this.later(r, windup - 0.09, () => arena.lunge(r, tile), time);
  }

  /** The dash slam beside the target, stunning the square round its landing; the roof answers it. */
  private slam(arena: Arena, t: Target): boolean {
    const time = arena.time, r = this.ruin, windup = 0.95;
    const land = freeAround(arena, t.tile, 1).filter(p => cheb(p, r.tile) <= 2).sort((a, b) => cheb(b, t.tile) - cheb(a, t.tile)).pop()
      ?? (cheb(r.tile, t.tile) === 1 ? r.tile : null);
    if (!land) return false;
    this.ready.slam = time + (this.alone() ? 5 : 6.5);
    this.busy.set(r, time + windup + 0.6);
    const area = squareTiles(land, 1).filter(p => arena.world.isLand(p.x, p.y) && !arena.world.isWall(p.x, p.y));
    arena.telegraphs.add({
      tiles: area, from: time, at: time + windup, color: DANGER, owner: r,
      onStrike: () => { arena.strike(area, SLAM * this.ruinPower(), r, STUN); this.rockfall(arena, land, t.tile); },
    });
    this.later(r, windup - 0.09, () => {
      if (land.x !== r.tile.x || land.y !== r.tile.y) { if (!arena.free(land.x, land.y)) return; arena.move(r, land, 0.09, true); }
      const ring = area.filter(p => p.x !== land.x || p.y !== land.y);
      arena.play(ruinSlam(arena.ctx, ring, ring.map(p => ({ ...p, offsetX: 0, offsetY: 0 }))));
      arena.shake(0.08);
    }, time);
    return true;
  }

  /**
   * Rock shaken loose by a slam, round its landing and clear of the square it struck: each warned by its shadow
   * gathering, landing after a stun from the slam has worn off, and lying as rubble a while. Hurt, Heart of Ruin brings
   * one down where its target stood.
   */
  private rockfall(arena: Arena, land: Point, aim: Point) {
    const time = arena.time, n = 3 + (this.ruin.hp < 0.5 ? 1 : 0) + (this.alone() ? 1 : 0);
    const spots = freeAround(arena, land, 4).filter(p => cheb(p, land) >= 2 && !this.veins.some(v => cheb(v.tile, p) === 0));
    const picked: Point[] = [];
    while (picked.length < n && spots.length) {
      const i = Math.floor(Math.random() * spots.length), p = spots.splice(i, 1)[0];
      if (picked.every(q => cheb(q, p) >= 2)) picked.push(p);
    }
    if (this.ruin.hp < 0.5 && !picked.some(q => cheb(q, aim) === 0)) picked.push(aim);
    arena.shake(0.05);
    this.cave.quake(0.6);
    picked.forEach((p, k) => this.rock(arena, p, STUN + 0.55 + k * 0.22, time));
  }

  /** One rock on a tile in `seconds`: it strikes the player and their own side alike. */
  private rock(arena: Arena, tile: Point, seconds: number, time: number) {
    this.cave.rock(tile, seconds, true);
    arena.telegraphs.add({
      tiles: [tile], from: time, at: time + seconds, color: DANGER, owner: this.roof,
      onStrike: () => {
        arena.strike([tile], ROCK, this.ruin);
        for (const f of [this.prism, this.marcella]) if (!f.dead && cheb(f.tile, tile) === 0) arena.hitFoe(f, ROCK_FOE, true);
      },
    });
  }

  // ------------------------------------------------------------------ Marcella

  /** Unseen on a dark tile, unless a body of the player's is beside her, she was walked into, or she's just struck. */
  private updateHidden(arena: Arena) {
    const m = this.marcella, time = arena.time;
    if (m.dead) { this.cave.eyes(null); return; }
    const dark = this.cave.lux(m.tile.x, m.tile.y) < DARK;
    m.hidden = dark && time >= this.exposedUntil && time >= m.revealedUntil && !arena.targets().some(t => cheb(t.tile, m.tile) <= 1);
    if (!m.hidden) { this.cave.eyes(null); return; }
    const c = arena.centre(m);
    this.cave.eyes({ x: (c.x + 0.5 + c.offsetX * 0.3) * B, y: (c.y + 0.5 - c.offsetY * 1.45) * B });
  }

  private marcellaTurn(arena: Arena) {
    const time = arena.time, m = this.marcella;
    if (!this.free(m, time)) return;
    const t = this.nearest(arena, m.tile);
    if (!t) return;
    const d = cheb(m.tile, t.tile), cue = this.pressure.from >= 0 && time - this.pressure.from >= AMBUSH_DELAY;
    const idle = time >= this.ready.ambush + (this.alone() ? 0 : 3);
    if (time >= this.ready.ambush && d <= 3 && (cue || idle) && this.ambush(arena, t)) return;
    // Creeping through the dark: closer while someone is mining, at a distance otherwise.
    const want = cue || this.pressure.from >= 0 ? [2, 3] : [3, 5];
    if (!this.lurk || time >= this.ready.lurk || cheb(this.lurk, t.tile) < want[0] || cheb(this.lurk, t.tile) > want[1] + 1) {
      this.ready.lurk = time + 2.5;
      const spots = darkTiles(arena, this.cave).filter(p => { const e = cheb(p, t.tile); return e >= want[0] && e <= want[1]; });
      this.lurk = spots.sort((a, b) => cheb(a, m.tile) - cheb(b, m.tile))[0] ?? null;
    }
    if (this.lurk && cheb(this.lurk, m.tile) > 0) {
      const step = cue ? STEP * 0.75 : STEP * 1.1;
      if (m.motion || time < (this.nextStep.get(m) ?? 0)) return;
      const next = darkStep(arena, this.cave, m.tile, this.lurk) ?? stepToward(arena, m.tile, this.lurk);
      this.nextStep.set(m, time + step);
      if (next) arena.move(m, next, step);
    }
  }

  /** Out of the dark: a slash along a warned line as she dashes in, then a blow that stuns, then back into the dark. */
  private ambush(arena: Arena, t: Target): boolean {
    const time = arena.time, m = this.marcella, windup = 0.75;
    const land = freeAround(arena, t.tile, 1).filter(p => cheb(p, m.tile) <= 2).sort((a, b) => cheb(b, m.tile) - cheb(a, m.tile)).pop()
      ?? (cheb(m.tile, t.tile) === 1 ? m.tile : null);
    if (!land) return false;
    this.ready.ambush = time + (this.alone() ? 5 : 7);
    this.pressure = { from: -1, last: -1 };
    this.exposedUntil = time + windup + 2.6;
    this.busy.set(m, time + windup + 1.2);
    const line = lineTiles(m.tile, t.tile, cheb(m.tile, t.tile)).filter(p => arena.world.isLand(p.x, p.y) && !arena.world.isWall(p.x, p.y));
    arena.telegraphs.add({ tiles: line, from: time, at: time + windup, color: DANGER, owner: m, onStrike: () => arena.strike(line, SLASH, m) });
    this.later(m, windup - 0.12, () => {
      if (land.x !== m.tile.x || land.y !== m.tile.y) { if (!arena.free(land.x, land.y)) return; arena.move(m, land, 0.09, true); }
      arena.play(castSlash(arena.ctx, arena.centre(m), at(t.tile)));
    }, time);
    // Her attack reset: the next blow stuns, on wherever the body is now.
    this.later(m, windup + 0.15, () => {
      const n = this.nearest(arena, m.tile);
      if (!n || cheb(n.tile, m.tile) > 1) return;
      const tile = n.tile, w2 = 0.5;
      arena.telegraphs.add({ tiles: [tile], from: arena.time, at: arena.time + w2, color: DANGER, owner: m, onStrike: () => arena.strike([tile], CUT, m, STUN) });
      this.later(m, w2 - 0.09, () => arena.lunge(m, tile), arena.time);
    }, time);
    this.later(m, windup + 1.2, () => this.slip(arena), time);
    return true;
  }

  /** Back into the dark: two dashes away from the nearest body, toward a dark tile. */
  private slip(arena: Arena) {
    const m = this.marcella, t = this.nearest(arena, m.tile);
    if (!t) return;
    const spots = darkTiles(arena, this.cave).filter(p => cheb(p, t.tile) >= 4 && cheb(p, t.tile) <= 7);
    const goal = spots.sort((a, b) => cheb(a, m.tile) - cheb(b, m.tile))[0];
    if (!goal) return;
    this.lurk = goal;
    this.ready.lurk = arena.time + 3;
    const hop = () => { const to = dashTarget(arena, m.tile, goal); if (to && !m.dead) arena.move(m, to, 0.12, true); };
    hop();
    this.later(m, 0.3, hop, arena.time);
  }

  // ------------------------------------------------------------------ shared

  private walk(arena: Arena, f: Foe, goal: Point, within: number, step: number) {
    const time = arena.time;
    if (f.motion || time < (this.nextStep.get(f) ?? 0)) return;
    this.nextStep.set(f, time + step);
    const next = stepToward(arena, f.tile, goal, within);
    if (next) arena.move(f, next, step);
  }

  private backOff(arena: Arena, f: Foe, from: Point) {
    const time = arena.time;
    if (f.motion || time < (this.nextStep.get(f) ?? 0)) return;
    this.nextStep.set(f, time + STEP);
    let best = -1, to: Point | null = null;
    for (const p of freeAround(arena, f.tile, 1)) {
      const s = Math.hypot(p.x - from.x, p.y - from.y) + (0.3 * freeAround(arena, p, 1).length) / 9;
      if (s > best) { best = s; to = p; }
    }
    if (to) arena.move(f, to, STEP);
  }

  hit(arena: Arena, foe: Foe, _damage: number, stun: boolean) {
    const time = arena.time, vein = this.veinOf(foe);
    if (vein) {
      this.press(time);
      if (foe.hp > 0) return;
      // Broken first: its gems, or its gold, are the player's.
      arena.loot(vein.tile, vein.kind === 'gem' ? SHARE : 0, vein.kind === 'gold' ? 25 : 0);
      arena.heal(vein.kind === 'gem' ? 0.06 : 0.15);
      if (this.mining?.vein === vein) { this.mining = null; this.prism.channel = null; }
      this.take(arena, vein);
      return;
    }
    if (this.over || foe.dead) return;
    if (foe === this.prism) this.press(time);
    if (foe.hp <= 0) { this.fall(arena, foe); return; }
    // Marcella is immune to stuns, as in the game.
    if (stun && foe !== this.marcella && time >= foe.stunImmuneUntil) {
      this.interrupt(arena, foe);
      foe.stunnedUntil = time + STUN;
      foe.stunImmuneUntil = time + STUN + STUN_IMMUNE;
      if (foe === this.prism) this.cancelChannel(arena);
    }
    // Low, Prism falls back on her escort once: two dashes away from whoever hit her.
    if (foe === this.prism && foe.hp < 0.1 && !this.retreated.prism && !this.banking) {
      this.retreated.prism = true;
      this.cancelChannel(arena);
      const away = () => {
        const t = this.nearest(arena, foe.tile);
        if (!t || foe.dead || foe.stunned(arena.time)) return;
        const aim = this.ruin.dead ? { x: 2 * foe.tile.x - t.tile.x, y: 2 * foe.tile.y - t.tile.y } : this.ruin.tile;
        const to = dashTarget(arena, foe.tile, aim);
        if (to) arena.move(foe, to, 0.09, true);
      };
      away();
      this.later(foe, 0.35, away, time);
      this.busy.set(foe, time + 1);
    }
  }

  private press(time: number) {
    if (this.pressure.from < 0) this.pressure.from = time;
    this.pressure.last = time;
  }

  private fall(arena: Arena, foe: Foe) {
    this.interrupt(arena, foe);
    foe.hp = 0;
    const who: Who = foe === this.prism ? 'prism' : foe === this.ruin ? 'ruin' : 'marcella', spilled = who === 'prism' && this.bag > 0;
    if (who === 'prism') {
      // Her bag spills to whoever brought her down.
      if (this.bag) arena.loot(foe.tile, this.bag, 0);
      this.bag = 0;
      this.mining = null;
      this.banking = false;
      foe.channel = null;
    }
    arena.remove(foe);
    if (this.foes.every(f => f.dead)) {
      this.defeated = true;
      this.over = true;
      this.cave.eyes(null);
      arena.banner('Victory', 'BattleCats defeated', true);
      arena.shake(0.12);
      arena.trophy();
      return;
    }
    const names: Record<Who, string> = { prism: 'Prism', ruin: 'Heart of Ruin', marcella: 'Marcella' };
    const left = this.foes.filter(f => !f.dead).map(f => names[f === this.prism ? 'prism' : f === this.ruin ? 'ruin' : 'marcella']);
    const subtitle = spilled ? 'Her bag spills'  : `${left.join(' and ')} fight${left.length === 1 ? 's' : ''} on`;
    arena.banner(`${names[who]} down`, subtitle);
    arena.shake(0.1);
    // Heart of Ruin brings the roof down as it falls.
    if (who === 'ruin') {
      this.cave.quake(1);
      const t = this.nearest(arena, foe.tile);
      const spots = freeAround(arena, foe.tile, 5).filter(p => cheb(p, foe.tile) >= 2 && (!t || cheb(p, t.tile) >= 1));
      for (let k = 0; k < 5 && spots.length; k++) this.rock(arena, spots.splice(Math.floor(Math.random() * spots.length), 1)[0], 1.2 + k * 0.25, arena.time);
    }
  }

  dispose(arena: Arena) {
    this.timers = [];
    this.over = true;
    this.cave.glow(null, 0);
    this.cave.eyes(null);
    for (const f of this.foes) if (!f.dead) arena.remove(f);
    for (const v of this.veins) if (v.foe && !v.foe.dead) arena.remove(v.foe);
  }
}

const at = (p: Point): Origin => ({ x: p.x, y: p.y + 0.22, offsetX: 0, offsetY: 0.42 });

function freeNear(arena: Arena, p: Point): Point | null {
  for (let r = 0; r < 6; r++) {
    const ring = freeAround(arena, p, r).filter(q => cheb(q, p) === r);
    if (ring.length) return ring[0];
  }
  return null;
}

/** Free tiles of the fight's floor dark enough to hide in. */
function darkTiles(arena: Arena, cave: CaveScene): Point[] {
  const w = arena.world, out: Point[] = [];
  for (let y = 0; y < w.height; y++) for (let x = 0; x < w.width; x++) if (cave.lux(x, y) < DARK && arena.free(x, y)) out.push({ x, y });
  return out;
}

/** The next step on a king-step path to `goal` through dark tiles only, or null. */
function darkStep(arena: Arena, cave: CaveScene, from: Point, goal: Point): Point | null {
  const w = arena.world.width, key = (p: Point) => p.y * w + p.x;
  const prev = new Map<number, number>([[key(from), -1]]), queue: Point[] = [from];
  for (let i = 0; i < queue.length && i < 600; i++) {
    const p = queue[i];
    if (p.x === goal.x && p.y === goal.y) {
      let k = key(p);
      while (prev.get(k) !== key(from)) k = prev.get(k)!;
      return { x: k % w, y: Math.floor(k / w) };
    }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const q = { x: p.x + dx, y: p.y + dy }, kq = key(q);
      if ((!dx && !dy) || prev.has(kq) || !arena.free(q.x, q.y) || cave.lux(q.x, q.y) >= DARK) continue;
      prev.set(kq, key(p));
      queue.push(q);
    }
  }
  return null;
}
