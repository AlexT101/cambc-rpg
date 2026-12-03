import { Container, Graphics, Sprite, type Filter } from 'pixi.js';
import { abilitiesFor } from '../abilities';
import type { Atlases, Frame } from '../atlas';
import { Body, contentBounds } from '../breath';
import { channelLit, channelPixels } from '../combat/visuals';
import { PX } from '../fx/pixel';
import { chirp, dashTrail, IMPACT_SHAKE, MELEE_RAM, type Effect, type EffectContext, type Origin, type Point } from '../effects';
import { B } from '../foliage';
import { HEALTH_BAR, HealthBar, settle, type Health } from '../health';
import { liftBody } from '../lift';
import type { LitBody } from '../rooms/night';
import {
  CAMP_ATTACKS, castSlash, healMotes, prismBeam, resetFists, ruinSlam, shieldBubble, StunOrbit, type Caster,
} from '../spells';
import type { StageSet, StagedCamp } from './stage';
import type { Ev, Fighter, Moment, RoundFrame, Side, Tile } from './types';

/**
 * A fight played back on the pit's set: each round's events in the engine's order, spread over the round as the
 * fighters take their turns, drawn as the visualiser draws them (its sprites, attacks and spells, team-coloured bars,
 * hit flashes and shakes, stuns, deaths), eased rather than stepped. Each round ends on the extract's own state,
 * so whatever the events leave out (or round off) settles there.
 */

/** Seconds a round takes at least; a round with nothing in it, to keep the pace; a step; a dash. */
const ROUND = 0.6, EMPTY = 0.28, STEP = 0.22, DASH = 0.12;
/** Seconds after a turn's first event its next one starts: after a step, after an attack or cast. */
const AFTER = { move: STEP, attack: 0.18, cast: 0.24 } as const;
/** Seconds between turns in a round: at most, and at least. */
const TURN = [0.26, 0.1];
/** Seconds a shield lasts: the game's 5 turn ends. */
const SHIELD = 5 * ROUND;
/** Seconds between the gems a tribute sends into its altar. */
const TRIBUTE_GEM = 0.35;
export const TEAM_COLOR: Record<Side, number> = { blue: HEALTH_BAR.teamColor, red: 0xe8534f };
const GEM_COLOR = 0xff9df2;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A champion's sprite, by the extract's name for it. */
export function championSprite(type: string): string {
  const t = type.toLowerCase();
  return t.startsWith('vesper') ? 'xayah' : t.startsWith('stellar') ? 'stella' : t.startsWith('heart') ? 'heart-of-ruin-sprite' : t.split(' ')[0];
}

interface Actor {
  frame: Frame; body: Body; bar: HealthBar; health: Health;
  /** Feet, world pixels. */
  x: number; y: number;
  hop: number; nudge: Point; flip: number;
  hitAt: number; hitSize: number;
  stun: StunOrbit | null;
  /** Blows in flight at it: its death and the round's settling wait for them to land. */
  pending: number;
  alive: boolean; dying: boolean;
  /** Shown (0 to 1), and where it heads: out of the window, beamed away, dead. */
  shown: number; show: number;
}
interface Fig extends Actor {
  f: Fighter; sprite: string; side: Side; tile: Point | null; maxHp: number; want: RoundFrame['end'][string] | null;
  /**
   * `want` is a round behind: its fighter has moved in the next round while a blow from the last was still in flight,
   * so only its health, shield and bag still hold, never its tile or stun, and never health back up.
   */
  late: boolean;
  /** Gems carried, as of the last round settled. */
  bag: number;
  /** Its frame's drawn bounds, once looked up. */
  cols?: { left: number; width: number };
  channel: Channel | null;
}
/**
 * A recall, tribute or teleport under way: a clock at the fighter's feet lit a step per turn end of the `turns` the
 * rules give it, and for a tribute, gems drifting into the altar it banks at.
 */
interface Channel { g: Graphics; color: number; turns: number; done: number; lit: number; altar: Point | null; gemAt: number; drawn?: string }
interface Camp extends Actor { c: StagedCamp }
interface Move { a: Actor; fx: number; fy: number; tx: number; ty: number; t: number; dur: number; hop: boolean }
interface Beat { t: number; ev?: Ev; settle?: RoundFrame }

export interface BoutHost {
  atlases: Atlases;
  sorted: Container;
  /** Over the dark, under nothing: the health bars. */
  bars: Container;
  /** Spells draw here, over the dark. */
  fx: EffectContext;
  /** For the fighters' bodies, so they read in the dark. */
  lift: Filter | null;
  shake(amount: number): void;
  cheer(): void;
  roar(): void;
}

export class Bout {
  readonly figs: Fig[] = [];
  readonly camps = new Map<number, Camp>();
  private beats: Beat[] = [];
  private next = 0;
  private clock = 0;
  private running = false;
  private finished = -1;
  private moves: Move[] = [];
  private effects: { effect: Effect; t: number; onImpact?: () => void }[] = [];
  private gems: { g: Graphics; from: Point; to: () => Point; t: number; lift: number }[] = [];
  private puffs: { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number }[] = [];
  /** `bodies()`'s entries, kept from call to call. */
  private lit: LitBody[] = [];
  private time = 0;

  /** The host's effects, drawn only over the set: a fighter off it shows nothing it does. */
  private fx: EffectContext;

  constructor(private host: BoutHost, readonly moment: Moment, private stage: StageSet) {
    this.fx = { ...host.fx, visible: p => stage.onSet(p) };
    const { atlases } = host;
    const first = new Map<number, Tile>();
    for (const r of moment.rounds) for (const e of r.events) if ('a' in e && 'f' in e && e.f && !first.has(e.a)) first.set(e.a, e.f);
    for (const f of moment.fighters) {
      const sprite = championSprite(f.type);
      let frame: Frame;
      try { frame = atlases.sprite('characters', sprite, 0); } catch { continue; }
      const start: Tile = f.x !== undefined && f.y !== undefined ? [f.x, f.y] : first.get(f.id) ?? [moment.rounds[0].end[f.id]?.x ?? 0, moment.rounds[0].end[f.id]?.y ?? 0];
      const tile = stage.tile(start);
      const fig: Fig = {
        ...this.actor(sprite, frame, TEAM_COLOR[f.side], HEALTH_BAR.championDamageColor, f.hp / f.maxHp),
        f, sprite, side: f.side, tile, maxHp: f.maxHp, want: null, late: false, bag: f.gems, channel: null,
      };
      if (tile) { fig.x = (tile.x + 0.5) * B; fig.y = (tile.y + 0.72) * B; } else fig.shown = fig.show = 0;
      if (host.lift) liftBody(fig.body, host.lift);
      this.figs.push(fig);
    }
    // Facing the other side, as they square up.
    for (const f of this.figs) {
      const foes = this.figs.filter(o => o.side !== f.side && o.tile);
      if (foes.length) f.flip = foes.reduce((s, o) => s + o.x, 0) / foes.length >= f.x ? 1 : -1;
    }
    for (const c of stage.camps) {
      const camp: Camp = { ...this.actor(c.sprite, atlases.sprite('characters', c.sprite, 0), HEALTH_BAR.campColor, HEALTH_BAR.campDamageColor, c.hp / c.maxHp, c.body), c };
      camp.x = (c.tile.x + 0.5) * B; camp.y = (c.tile.y + 0.72) * B;
      this.camps.set(c.id, camp);
    }
    this.schedule();
    this.place(0);
  }

  private actor(sprite: string, frame: Frame, color: number, damage: number, hp: number, body?: Body): Actor {
    const b = body ?? new Body(sprite, frame);
    if (!body) { b.scale.set(B / 40); this.host.sorted.addChild(b); }
    const bar = new HealthBar(this.host.atlases, color, damage);
    this.host.bars.addChild(bar.view);
    return {
      frame, body: b, bar, health: { hp, trail: hp, shield: 0 }, x: b.x, y: b.y, hop: 0, nudge: { x: 0, y: 0 }, flip: 1,
      hitAt: -1, hitSize: 0, stun: null, pending: 0, alive: true, dying: false, shown: 1, show: 1,
    };
  }

  // ------------------------------------------------ the schedule

  /**
   * Each round's events laid on the clock: consecutive events by one actor are its turn, its step before its blow;
   * turns start a beat apart, overlapping as a round's do on the visualiser's fast speeds. Deaths and the round's
   * settling wait for the blows they follow.
   */
  private schedule() {
    let t = 0.15;
    for (const r of this.moment.rounds) {
      const turns: Ev[][] = [];
      let key = '';
      for (const e of r.events) {
        const k = 'a' in e ? `a${e.a}` : e.k === 'camp_attack' ? `c${e.camp}` : '';
        if (!k || k !== key || !turns.length) turns.push([e]);
        else turns[turns.length - 1].push(e);
        key = k;
      }
      const gap = clamp((ROUND * 0.85) / Math.max(1, turns.length), TURN[1], TURN[0]);
      let end = t;
      turns.forEach((turn, n) => {
        let at = t + n * gap;
        for (const e of turn) {
          this.beats.push({ t: at, ev: e });
          at += e.k === 'move' ? AFTER.move : e.k === 'attack' ? AFTER.attack : e.k === 'cast' ? (e.moved ? DASH + 0.08 : AFTER.cast) : 0;
        }
        end = Math.max(end, at);
      });
      const len = r.events.length ? Math.max(ROUND, end - t + 0.12) : EMPTY;
      this.beats.push({ t: t + len, settle: r });
      t += len;
    }
    this.beats.sort((a, b) => a.t - b.t);
  }

  start() { this.running = true; }
  get started() { return this.running; }
  /** Seconds since the last round settled, or -1 while it plays. */
  get over() { return this.finished < 0 ? -1 : this.time - this.finished; }

  // ------------------------------------------------ geometry

  /** Feet in effect tiles (tile centres on whole numbers). */
  private feet(a: Actor): Point { return { x: a.x / B - 0.5, y: a.y / B - 0.5 }; }
  /** The sprite's centre, as the visualiser aims at it; following the body as it moves and lunges. */
  private centre(a: Actor): Origin {
    const f = a.frame, offsetY = (f.anchorY - f.height / 2) / 40;
    return {
      get x() { return (a.x + a.nudge.x) / B - 0.5; },
      get y() { return (a.y - a.hop + a.nudge.y) / B - 0.5; },
      get offsetX() { return ((f.width / 2 - f.anchorX) / 40) * a.flip; },
      offsetY,
    };
  }
  private tileOrigin(t: Point): Origin { return { x: t.x, y: t.y + 0.22, offsetX: 0, offsetY: 0.4 }; }
  private fig(id: number | undefined) { return id === undefined ? undefined : this.figs.find(f => f.f.id === id); }
  private face(a: Actor, x: number) { if (Math.abs(x - a.x) > 1) a.flip = x > a.x ? 1 : -1; }
  private caster(a: Actor): Caster { return { frame: a.frame, get flip() { return a.flip; } }; }

  private play(effect: Effect, onImpact?: () => void) { this.effects.push({ effect, t: 0, onImpact }); }

  /** A melee lunge, the visualiser's ram: toward the target and back. */
  private lunge(a: Actor, to: Point): Effect {
    const c = MELEE_RAM, dx = (to.x - a.x) * c.distance, dy = (to.y - a.y) * c.distance;
    const place = (d: number) => { a.nudge = { x: dx * d, y: dy * d }; };
    return {
      impactMs: c.impactMs, durationMs: c.impactMs + c.returnMs,
      sample: ms => place(ms <= c.impactMs ? (Math.max(0, ms) / c.impactMs) ** 2 : (1 - Math.min(1, (ms - c.impactMs) / c.returnMs)) ** 3),
      dispose: () => place(0),
    };
  }

  private walk(a: Actor, to: Point, dur: number, hop = true) {
    this.moves = this.moves.filter(m => m.a !== a);
    this.moves.push({ a, fx: a.x, fy: a.y, tx: (to.x + 0.5) * B, ty: (to.y + 0.72) * B, t: 0, dur, hop });
    this.face(a, (to.x + 0.5) * B);
  }

  /** A map tile's place in the room, moving a fighter onto it (or out of the window, where it fades). */
  private moveTo(f: Fig, t: Tile, dur: number, hop = true) {
    const tile = this.stage.tile(t);
    f.tile = tile;
    if (tile) { this.walk(f, tile, dur, hop); if (f.alive) f.show = 1; }
    else {
      // Out of the window: it walks off the edge toward where it went, fading.
      const from = this.feet(f), dx = Math.sign(t[0] - (this.moment.window.x0 + this.moment.window.w / 2)), dy = -Math.sign(t[1] - (this.moment.window.y0 + this.moment.window.h / 2));
      this.walk(f, { x: Math.round(from.x) + dx, y: Math.round(from.y - 0.22) + dy }, dur, hop);
      f.show = 0;
    }
  }

  // ------------------------------------------------ hits

  private hurt(a: Actor, amount: number, max: number) {
    if (!a.alive) return;
    const frac = amount / max;
    if (frac <= 0) return;
    let left = frac;
    if (a.health.shield > 0) { const s = Math.min(a.health.shield, left); a.health.shield -= s; left -= s; }
    a.health.hp = Math.max(0, a.health.hp - left);
    a.hitAt = this.time;
    a.hitSize = frac;
    if (frac > 0.2) this.host.cheer();
  }

  /** Where a blow's damage lands: champions by `dmg`, camps by `cdmg` (or by `dmg` naming the camp hit, in older extracts). */
  private hitsOf(e: Extract<Ev, { k: 'attack' | 'cast' }>) {
    const figs: [Fig, number][] = [], camps: [Camp, number][] = [];
    for (const [id, n] of e.dmg ?? []) {
      const camp = !e.cdmg && e.camp === id && e.tgt === undefined ? this.camps.get(id) : undefined;
      if (camp) camps.push([camp, n]);
      else { const f = this.fig(id); if (f) figs.push([f, n]); }
    }
    for (const [id, n] of e.cdmg ?? []) { const c = this.camps.get(id); if (c) camps.push([c, n]); }
    return { figs, camps };
  }

  /** A blow's targets, counted as in flight until `land` runs. */
  private aim(e: Extract<Ev, { k: 'attack' | 'cast' }>) {
    const { figs, camps } = this.hitsOf(e);
    const all: Actor[] = [...figs.map(h => h[0]), ...camps.map(h => h[0])];
    for (const a of all) a.pending++;
    return () => {
      for (const a of all) a.pending--;
      for (const [f, n] of figs) this.hurt(f, n, f.maxHp);
      for (const [c, n] of camps) this.hurt(c, n, c.c.maxHp);
      for (const id of e.stun ?? []) { const f = this.fig(id); if (f) this.stunned(f, true); }
      // Ren's thorns: damage reflected back onto the attacker.
      const refl = typeof e.refl === 'number' ? [[e.a, e.refl] as [number, number]] : e.refl ?? [];
      for (const [id, n] of refl) { const f = this.fig(id); if (f) this.hurt(f, n, f.maxHp); }
    };
  }

  /** A fighter moves: a round's end still waiting on a blow in flight is a round behind (`late`). */
  private movesOn(f: Fig) { if (f.want) f.late = true; }

  private stunned(f: Fig, on: boolean) {
    if (on && !f.stun && f.alive) f.stun = new StunOrbit(this.fx);
    if (!on && f.stun) { f.stun.destroy(); f.stun = null; }
  }

  // ------------------------------------------------ events

  private run(e: Ev) {
    const fx = this.fx;
    switch (e.k) {
      case 'move': {
        const f = this.fig(e.a);
        if (f && f.alive) { this.movesOn(f); this.moveTo(f, e.to, STEP); }
        return;
      }
      case 'attack': {
        const f = this.fig(e.a);
        if (!f || !f.alive) return;
        const target: Actor | undefined = this.fig(e.tgt) ?? (e.camp !== undefined ? this.camps.get(e.camp) : undefined);
        const toTile = this.stage.tile(e.to);
        const aim = target ? this.centre(target) : toTile ? this.tileOrigin(toTile) : null;
        const land = this.aim(e);
        if (!aim) { land(); return; }
        this.face(f, (aim.x + 0.5) * B);
        const basic = abilitiesFor(f.sprite)[0];
        const ranged = basic?.kind === 'attack' ? basic.effect : undefined;
        this.play(ranged ? ranged(fx, this.centre(f), aim) : this.lunge(f, { x: (aim.x + 0.5) * B, y: (aim.y + 0.72) * B }), land);
        return;
      }
      case 'cast': return this.cast(e);
      case 'camp_attack': {
        const c = this.camps.get(e.camp), f = this.fig(e.tgt);
        if (!c || !c.alive || !f) return;
        f.pending++;
        const extra = (e.xdmg ?? []).map(([id, n]) => [this.fig(id), n] as const).filter(([g]) => g);
        for (const [g] of extra) g!.pending++;
        const land = () => {
          f.pending--;
          this.hurt(f, e.dmg, f.maxHp);
          for (const [g, n] of extra) { g!.pending--; this.hurt(g!, n, g!.maxHp); }
        };
        const attack = CAMP_ATTACKS[c.c.sprite];
        this.face(c, f.x);
        this.play(attack ? attack(fx, this.centre(c), this.centre(f)) : this.lunge(c, { x: f.x, y: f.y }), land);
        return;
      }
      case 'death': {
        const f = this.fig(e.v);
        if (!f || !f.alive) return;
        f.dying = true;
        this.deaths.push({ f, by: this.fig(e.by), gems: e.gems ?? 0 });
        return;
      }
      case 'camp_death': {
        const c = this.camps.get(e.camp);
        if (c && c.alive) this.deaths.push({ c });
        return;
      }
      case 'recall_start': case 'tribute_start': case 'teleport_start': {
        const f = this.fig(e.a);
        if (f && f.alive) this.channel(f, e.k);
        return;
      }
      case 'recall_cancel': case 'tribute_cancel': {
        const f = this.fig(e.a);
        if (f) this.channel(f, null);
        return;
      }
      case 'recall_end': {
        // Beamed home: up and gone.
        const f = this.fig(e.a);
        if (!f) return;
        this.movesOn(f);
        this.channel(f, null);
        f.show = 0;
        f.tile = null;
        return;
      }
      case 'tribute_end': {
        // The gems go into the altar nearest.
        const f = this.fig(e.a);
        if (!f) return;
        this.channel(f, null);
        const altar = this.altarBy(f);
        if (altar) this.flyGems({ x: f.x, y: f.y }, 10, () => altar);
        return;
      }
      case 'teleport_end': {
        const f = this.fig(e.a);
        if (!f || !e.at) return;
        this.movesOn(f);
        this.channel(f, null);
        const tile = this.stage.tile(e.at);
        f.tile = tile;
        if (!tile) return;
        f.x = (tile.x + 0.5) * B; f.y = (tile.y + 0.72) * B;
        f.shown = 0; f.show = 1;
        f.hop = B * 1.2;
        this.moves.push({ a: f, fx: f.x, fy: f.y, tx: f.x, ty: f.y, t: 0, dur: 0.3, hop: false });
        return;
      }
    }
  }

  private cast(e: Extract<Ev, { k: 'cast' }>) {
    const f = this.fig(e.a), fx = this.fx;
    if (!f || !f.alive) return;
    const land = this.aim(e);
    // Dashes: a slide leaving afterimages; Heart of Ruin's ends in a slam round where it lands.
    if (e.moved || /dash/i.test(e.ab)) {
      this.movesOn(f);
      const to = this.stage.tile(e.moved ?? e.to), from = this.feet(f);
      if (to) {
        this.play(dashTrail(fx, f.frame, (to.x + 0.5) * B >= f.x ? 1 : -1, from, { x: to.x, y: to.y + 0.22 }));
        this.moveTo(f, e.moved ?? e.to, DASH, false);
      } else this.moveTo(f, e.moved ?? e.to, DASH, false);
      if (f.sprite === 'heart-of-ruin-sprite' && to) {
        const tiles: Point[] = [];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) tiles.push({ x: to.x + dx, y: to.y + dy });
        const targets = tiles.map(t => this.tileOrigin(t));
        this.later(DASH, () => this.play(ruinSlam(fx, tiles, targets), land));
      } else land();
      return;
    }
    const spell = abilitiesFor(f.sprite).find(a => a.id === `${f.sprite}-${e.slot}` || (f.sprite === 'prism' && e.slot === 1 && a.id === 'barrage'));
    const target = this.fig(e.tgt) ?? (e.camp !== undefined ? this.camps.get(e.camp) : undefined);
    const toTile = this.stage.tile(e.to);
    // Shields and heals land on whoever the extract says took them, the caster's own effect round them.
    if (e.shield?.length || /shield/i.test(e.ab)) {
      for (const [id, n] of e.shield ?? [[e.a, 0]]) {
        const t = this.fig(id) ?? f;
        if (n) t.health.shield = n / t.maxHp;
        this.play(shieldBubble(SHIELD)(fx, this.centre(t), this.caster(t)));
      }
      land();
      return;
    }
    if (e.heal?.length || /heal/i.test(e.ab)) {
      for (const [id, n] of e.heal ?? [[e.a, 0]]) {
        const t = this.fig(id) ?? f;
        t.pending++;
        this.play(healMotes(fx, this.centre(t), this.caster(t)), () => { t.pending--; t.health.hp = Math.min(1, t.health.hp + n / t.maxHp); });
      }
      land();
      return;
    }
    if (/reset/i.test(e.ab) || spell?.kind === 'self') {
      this.play((spell?.kind === 'self' ? spell.effect : resetFists)(fx, this.centre(f), this.caster(f)), land);
      return;
    }
    if (spell?.kind === 'ground' || (!spell && /aoe/i.test(e.ab))) {
      const at = toTile ?? (target ? { x: Math.round(this.feet(target).x), y: Math.round(this.feet(target).y - 0.22) } : null);
      if (!at) { land(); return; }
      this.face(f, (at.x + 0.5) * B);
      const tiles: Point[] = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) tiles.push({ x: at.x + dx, y: at.y + dy });
      const effect = spell?.kind === 'ground' ? spell.effect(fx, this.centre(f), tiles) : null;
      if (effect) this.play(effect, land); else land();
      return;
    }
    const aim = target ? this.centre(target) : toTile ? this.tileOrigin(toTile) : null;
    if (!aim) { land(); return; }
    this.face(f, (aim.x + 0.5) * B);
    const unit = spell?.kind === 'unit' ? spell.effect : f.sprite === 'marcella' || f.sprite === 'ren' ? castSlash : prismBeam;
    this.play(unit(fx, this.centre(f), aim), land);
  }

  private timers: { at: number; run: () => void }[] = [];
  private later(s: number, run: () => void) { this.timers.push({ at: this.time + s, run }); }

  /** Where gems go into the altar nearest a fighter on the set, world pixels, or null if none is on the set. */
  private altarBy(f: Fig): Point | null {
    const altar = (this.moment.altars ?? []).map(a => this.stage.tile(a)).filter(Boolean)
      .sort((p, q) => Math.hypot(p!.x * B - f.x, p!.y * B - f.y) - Math.hypot(q!.x * B - f.x, q!.y * B - f.y))[0];
    return altar ? { x: (altar.x + 0.5) * B, y: (altar.y + 0.3) * B } : null;
  }

  /** A champion's channel starting, or (kind null) ending; its length in turn ends is the rules'. */
  private channel(f: Fig, kind: 'recall_start' | 'tribute_start' | 'teleport_start' | null) {
    if (f.channel) { f.channel.g.destroy(); f.channel = null; }
    if (!kind) return;
    const has = (e: string) => f.f.emblems.includes(e);
    const b = Math.max(1, Math.ceil(f.bag / 10));
    const turns = kind === 'tribute_start' ? (has('Tribute') ? b - Math.floor(0.33 * b) : b) : kind === 'recall_start' ? (has('Home') ? 3 : 5) : 3;
    const g = new Graphics();
    this.fx.layer.addChild(g);
    f.channel = {
      g, color: kind === 'tribute_start' ? 0xff8ae6 : kind === 'recall_start' ? 0xffffff : 0x9fd2ff, turns, done: 0, lit: 0,
      altar: kind === 'tribute_start' ? this.altarBy(f) : null, gemAt: this.time + 0.2,
    };
  }

  /**
   * The clock, its back arc left out where the body stands in front of it, so lit from the front: a long tribute's
   * first turns would light only the hidden top.
   */
  private drawChannel(f: Fig, c: Channel) {
    const g = c.g, x = f.x, y = f.y - B * 0.08, ox = Math.round(x / PX) * PX, oy = Math.round(y / PX) * PX;
    g.alpha = f.shown;
    const body = this.bodyCols(f), key = `${ox},${oy},${c.color},${body[0]},${body[1]},${channelLit(c.lit, 0.5)}`;
    // Redrawn only when a pixel of it would change.
    if (c.drawn === key) return;
    c.drawn = key;
    const { lit, dim } = channelPixels(c.lit, 0.5);
    const front = ([i, j]: [number, number]) => { const px = ox + (i + 0.5) * PX; return j >= 0 || px < body[0] || px > body[1]; };
    const on = lit.filter(front), off = dim.filter(front);
    g.clear();
    for (const [i, j] of [...off, ...on]) g.rect(ox + i * PX, oy + j * PX, PX, PX);
    for (const [i, j] of on) g.rect(ox + i * PX, oy + (j + 1) * PX, PX, PX);
    g.fill({ color: 0x14110c, alpha: 0.45 });
    for (const [i, j] of on) g.rect(ox + i * PX, oy + j * PX, PX, PX);
    g.fill({ color: c.color, alpha: 1 });
  }

  /** The world x span of a fighter's drawn body, as it faces now. */
  private bodyCols(f: Fig): [number, number] {
    const b = (f.cols ??= contentBounds(f.frame)), art = B / 40;
    const a = f.x + (b.left - f.frame.anchorX) * art * f.flip, z = f.x + (b.left + b.width - f.frame.anchorX) * art * f.flip;
    return [Math.min(a, z), Math.max(a, z)];
  }

  private deaths: ({ f: Fig; by?: Fig; gems: number } | { c: Camp })[] = [];

  private die(a: Actor) {
    a.alive = false;
    a.show = 0;
    a.health.hp = 0;
    this.host.shake(0.12);
    // A burst of dust where it fell.
    const smoke = [0, 1, 2, 3].map(r => this.host.atlases.sprite('effects', 'smoke', r));
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + Math.random() * 0.4, s = new Sprite(smoke[i % 4].texture);
      s.anchor.set(0.5, 0.8);
      s.scale.set((B / 40) * (0.5 + Math.random() * 0.3));
      s.tint = 0xb9ad9c;
      this.fx.layer.addChild(s);
      this.puffs.push({ s, x: a.x + Math.cos(ang) * B * 0.2, y: a.y - B * 0.1 + Math.sin(ang) * B * 0.1, vx: Math.cos(ang) * B * 1.1, vy: Math.sin(ang) * B * 0.4 - B * 0.3, age: 0, life: 0.5 + Math.random() * 0.3 });
    }
  }

  private flyGems(from: Point, gems: number, to: () => Point) {
    const n = Math.min(12, Math.max(2, Math.ceil(gems / 6)));
    for (let k = 0; k < n; k++) {
      const g = new Graphics().rect(-1.5, -1.5, 3, 3).fill(GEM_COLOR);
      g.rotation = Math.PI / 4;
      g.zIndex = 1e9;
      this.fx.layer.addChild(g);
      this.gems.push({ g, from: { x: from.x + (Math.random() - 0.5) * B * 0.6, y: from.y - B * 0.4 }, to, t: -k * 0.05 - Math.random() * 0.1, lift: 0.6 + Math.random() * 0.8 });
    }
  }

  /** The round's own end state: health, shields, stuns, and where each fighter stands. */
  private settleRound(r: RoundFrame) {
    // A channel ticks at each of its fighter's turn ends, the one it started in included.
    for (const f of this.figs) if (f.channel) f.channel.done = Math.min(f.channel.turns, f.channel.done + 1);
    for (const f of this.figs) {
      const s = r.end[f.f.id];
      if (!s) continue;
      if (f.pending > 0) { f.want = s; f.late = false; continue; }
      this.settleFig(f, s);
    }
  }
  private settleFig(f: Fig, s: RoundFrame['end'][string]) {
    const late = f.late;
    f.want = null;
    f.late = false;
    if (!f.alive) return;
    if (!s.alive) { if (!f.dying) { f.dying = true; this.deaths.push({ f, gems: 0 }); } return; }
    if (late) {
      // Settled after the next round's events began: blows landed since aren't undone, nor the moves made since.
      f.health.hp = Math.min(f.health.hp, clamp(s.hp / f.maxHp, 0, 1));
      f.health.shield = Math.min(f.health.shield, Math.max(0, s.shield / f.maxHp));
      f.bag = s.gems;
      return;
    }
    f.health.hp = clamp(s.hp / f.maxHp, 0, 1);
    f.health.shield = Math.max(0, s.shield / f.maxHp);
    f.bag = s.gems;
    this.stunned(f, s.stunned);
    const tile = this.stage.tile([s.x, s.y]);
    const at = f.tile;
    if (f.show === 0 && tile && !at) {
      // Back in the window (walked in from off it, or arrived): it fades in where it stands.
      f.x = (tile.x + 0.5) * B; f.y = (tile.y + 0.72) * B; f.tile = tile; f.show = 1;
    } else if (tile && (!at || at.x !== tile.x || at.y !== tile.y)) { f.tile = tile; this.walk(f, tile, STEP); f.show = 1; }
    else if (!tile && at) { this.moveTo(f, [s.x, s.y], STEP); }
  }

  // ------------------------------------------------ the frame

  update(dt: number, time: number): void {
    this.time = time;
    if (this.running && this.finished < 0) {
      this.clock += dt;
      while (this.next < this.beats.length && this.beats[this.next].t <= this.clock) {
        const b = this.beats[this.next++];
        if (b.ev) this.run(b.ev);
        if (b.settle) this.settleRound(b.settle);
      }
      if (this.next >= this.beats.length && !this.effects.length && !this.deaths.length && !this.moves.length && !this.timers.length) this.finished = time;
    }
    for (let i = this.timers.length - 1; i >= 0; i--) if (time >= this.timers[i].at) { this.timers[i].run(); this.timers.splice(i, 1); }
    // Effects, as the game runs them.
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.t += dt * 1000;
      e.effect.sample(e.t);
      if (e.onImpact && e.t >= e.effect.impactMs) { e.onImpact(); e.onImpact = undefined; }
      if (e.t >= e.effect.durationMs) { e.effect.dispose(); this.effects.splice(i, 1); }
    }
    // Deaths once their last blow has landed.
    for (let i = this.deaths.length - 1; i >= 0; i--) {
      const d = this.deaths[i];
      const a = 'f' in d ? d.f : d.c;
      if (a.pending > 0) continue;
      this.deaths.splice(i, 1);
      if (!a.alive) continue;
      this.die(a);
      if ('f' in d) {
        this.stunned(d.f, false);
        this.channel(d.f, null);
        this.host.roar();
        const by = d.by;
        if (d.gems > 0 && by) this.flyGems({ x: a.x, y: a.y }, d.gems, () => ({ x: by.x, y: by.y - B * 0.5 }));
      }
    }
    for (const f of this.figs) if (f.want && f.pending <= 0) this.settleFig(f, f.want);
    // Steps and slides.
    for (let i = this.moves.length - 1; i >= 0; i--) {
      const m = this.moves[i];
      m.t += dt;
      const k = Math.min(1, m.t / m.dur), e = m.hop ? smooth(k) : 1 - (1 - k) ** 2;
      m.a.x = m.fx + (m.tx - m.fx) * e;
      m.a.y = m.fy + (m.ty - m.fy) * e;
      if (m.hop) m.a.hop = Math.sin(Math.PI * k) * B * 0.12;
      if (k >= 1) { m.a.hop = 0; this.moves.splice(i, 1); }
    }
    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      g.t += dt / 0.65;
      const t = clamp(g.t, 0, 1), e = smooth(t), to = g.to();
      g.g.visible = g.t > 0;
      g.g.position.set(g.from.x + (to.x - g.from.x) * e, g.from.y + (to.y - g.from.y) * e - Math.sin(Math.PI * t) * B * g.lift);
      if (g.t >= 1) { g.g.destroy(); this.gems.splice(i, 1); }
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      const n = p.age / p.life;
      if (n >= 1) { p.s.destroy(); this.puffs.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= Math.exp(-dt * 5); p.vy *= Math.exp(-dt * 5);
      p.s.position.set(Math.round(p.x / 2) * 2, Math.round(p.y / 2) * 2);
      p.s.alpha = 0.7 * Math.ceil((1 - n) * 3) / 3;
    }
    this.place(dt);
  }

  private place(dt: number) {
    for (const a of this.figs) this.placeOne(a, dt);
    for (const a of this.camps.values()) this.placeOne(a, dt);
    for (const f of this.figs) if (f.channel) {
      const c = f.channel;
      c.lit += (c.done / c.turns - c.lit) * Math.min(1, dt * 8);
      this.drawChannel(f, c);
      // A tribute's gems drift into the altar while it lasts, a few at a time, so the stand still reads as banking.
      if (c.altar && f.shown > 0.5 && this.time >= c.gemAt) {
        c.gemAt = this.time + TRIBUTE_GEM;
        this.flyGems({ x: f.x, y: f.y }, 1, () => c.altar!);
      }
    }
  }

  /** A fighter's or camp's body, bar and stun, eased and placed for the frame. */
  private placeOne(a: Actor, dt: number) {
    const s = IMPACT_SHAKE, art = B / 40;
    a.shown += (a.show - a.shown) * Math.min(1, dt * (a.show ? 8 : 5));
    if (Math.abs(a.show - a.shown) < 0.01) a.shown = a.show;
    const age = this.time - a.hitAt, hit = a.hitAt >= 0 && age < s.durationMs / 1000;
    const shake = hit ? Math.round(chirp(age, s.durationMs / 1000, clamp(a.hitSize, s.minDamageFraction, 0.5), s.startHz, s.endHz) * s.amplitude * 40) * art : 0;
    const b = a.body;
    // A dying body sinks as it fades.
    const sink = a.alive ? 0 : (1 - a.shown) * B * 0.25;
    b.position.set(a.x + a.nudge.x + shake, a.y - a.hop + a.nudge.y + sink);
    b.scale.set(a.flip * (B / 40), B / 40);
    b.zIndex = a.y;
    b.alpha = a.shown;
    b.visible = a.shown > 0.01;
    b.tint = hit && age < 0.09 ? 0xff4a4a : hit && age < 0.18 ? 0xff9a9a : 0xffffff;
    b.breathe(this.time / 3.2 + (a.x * 0.013) % 1);
    settle(a.health, dt);
    a.bar.place(a.x + a.nudge.x, a.y - a.hop + a.nudge.y, a.frame.anchorY);
    a.bar.draw(a.health);
    const camp = !('f' in a);
    a.bar.view.visible = b.visible && a.alive && (!camp || a.health.hp < 1 || a.health.trail < 1);
    a.bar.view.alpha = a.shown;
    if (a.stun) a.stun.place({ x: b.position.x / B - 0.5, y: (a.y + a.nudge.y) / B - 0.5 }, a.frame.anchorY / 40);
  }

  /** The fighters on the set, for the light map's shadows: onto `out`, as entries kept and filled again on each call. */
  bodies(out: LitBody[]) {
    let n = 0;
    for (const f of this.figs) {
      if (!(f.shown > 0.05)) continue;
      let l = this.lit[n++];
      if (!l) this.lit.push((l = { frame: f.frame, x: 0, y: 0, alpha: 0, flip: 1, fighter: true, key: f.body }));
      l.frame = f.frame; l.x = f.x + f.nudge.x; l.y = f.y + f.nudge.y; l.alpha = f.shown; l.flip = f.flip; l.key = f.body;
      out.push(l);
    }
  }

  destroy() {
    for (const e of this.effects) e.effect.dispose();
    this.effects = [];
    for (const g of this.gems) g.g.destroy();
    for (const p of this.puffs) p.s.destroy();
    for (const f of this.figs) { f.body.destroy(); f.bar.destroy(); f.stun?.destroy(); f.channel?.g.destroy(); }
    for (const c of this.camps.values()) { c.bar.destroy(); c.stun?.destroy(); }
  }
}
