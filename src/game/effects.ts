import { Container, Sprite } from 'pixi.js';
import type { Atlases, Frame } from './atlas';
import { B } from './foliage';
import { mover } from './zorder';

// Ports of the official visualiser's animations. Points are in tiles with tile centres on whole numbers; offsets
// lift a sprite off its ground point, in tiles (x right, y up); sprite scales are multiples of the art's 40 px tile.

export interface Point { x: number; y: number }
export interface Origin extends Point { offsetX: number; offsetY: number }

/** An animation sampled at a time in ms; `impactMs` is when its hits land; `sound`, what it sounds like. */
export interface Effect { durationMs: number; impactMs: number; sample(ms: number): void; dispose(): void; sound?: EffectSound }

/**
 * An effect's sounds (`src/audio/sound.ts`'s events), played by whoever plays the effect, so the player's casts and a
 * boss's sound alike: `cast` as it starts, from `from`; `hit` as it lands (`impactMs`), on `at`; `end` as it runs out
 * (a shield's bubble popping). Points are tiles, read when the sound plays, so a live origin is heard where it is then.
 */
export interface EffectSound { cast?: string; hit?: string; end?: string; from?: Point; at?: Point; rate?: number }

/** Tags an effect with its sounds. */
export const voiced = <E extends Effect>(effect: E, sound: EffectSound): E => Object.assign(effect, { sound });

/** The middle of an area's tiles: where its landing is heard. */
export const middle = (tiles: Point[]): Point | undefined =>
  tiles.length ? { x: tiles.reduce((s, t) => s + t.x, 0) / tiles.length, y: tiles.reduce((s, t) => s + t.y, 0) / tiles.length } : undefined;

export interface EffectContext { atlases: Atlases; layer: Container; visible(p: Point): boolean }

/** The visualiser's `prismBarrage`: crystals lobbed onto every tile of the area, shedding sparks, kicking up rubble. */
export const PRISM_BARRAGE = {
  count: 10, flightMs: 650, arcHeight: 1.8, arcVariation: 0.5, scatter: 0.4, spin: Math.PI * 4, scale: 1.4,
  rubblePerImpact: 4, rubbleMs: 500, rubbleHeight: 0.65, rubbleSpread: 0.95,
  trail: { intervalMs: 35, lifetimeMs: 450, scale: 1.15, opacity: 0.9, drift: 0.12, fall: 0.18 },
};
/** The visualiser's `dashMotion`: a straight 90 ms slide leaving fading afterimages. */
export const DASH_MOTION = { durationMs: 90, trailIntervalMs: 15, trailLifetimeMs: 180, trailOpacity: 0.4 };
/** The visualiser's `meleeRam`, every melee basic attack: a lunge `distance` of the way to the target and back. */
export const MELEE_RAM = { distance: 0.7, impactMs: 90, returnMs: 75 };
/** The visualiser's hit shake on a damaged unit (its `impactShake*` settings). */
export const IMPACT_SHAKE = { durationMs: 280, amplitude: 0.45, minDamageFraction: 0.14, startHz: 12, endHz: 26 };

const ART = B / 40;
const snap = (v: number) => Math.round(v / ART) * ART;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** One of the visualiser's effect entities: a sprite on a ground point. `front` draws it over everything (`foreground`). */
export class Fx {
  readonly sprite: Sprite;
  x = 0; y = 0; xOffset = 0; yOffset = 0; rotation = 0; opacity = 0; front = false;
  constructor(layer: Container, frame: Frame, scale: number, flip = 1) {
    this.sprite = new Sprite(frame.texture);
    this.sprite.anchor.set(frame.anchorX / frame.width, frame.anchorY / frame.height);
    this.sprite.scale.set(scale * ART * flip, scale * ART);
    // Hidden by its alpha rather than `visible`, whose every toggle rebuilds the layer's draw order.
    this.sprite.alpha = 0;
    layer.addChild(this.sprite);
    // A shot's depth can lag past the blades it flies clear of (zorder.ts).
    mover(this.sprite);
  }
  draw() {
    const s = this.sprite;
    if (!(this.opacity > 0)) { s.alpha = 0; return; }
    s.position.set(snap((this.x + 0.5 + this.xOffset) * B), snap((this.y + 0.5 - this.yOffset) * B));
    // Just in front of a unit standing on the same tile, so a crystal landing on a camp shows over it.
    s.zIndex = this.front ? 1e9 : (this.y + 0.75) * B;
    s.rotation = this.rotation;
    s.alpha = this.opacity;
  }
}

interface Flight {
  fx: Fx; from: Point; to: Point; debris: boolean; start: number; duration: number;
  xOffset: number; yOffset: number; height: number; bend: number; angle: number; spin: number;
}

/** The visualiser's `Ki`: a point along a flight's arc at progress n. */
function fly(fx: Fx, f: Flight, n: number) {
  const arc = 4 * n * (1 - n);
  fx.x = f.from.x + (f.to.x - f.from.x) * n;
  fx.y = f.from.y + (f.to.y - f.from.y) * n;
  fx.xOffset = f.xOffset * (1 - n) + f.bend * arc;
  fx.yOffset = f.yOffset * (1 - n) + f.height * arc;
  fx.rotation = f.angle + f.spin * n;
}

/** Prism's ground spell, as the visualiser's `qi` draws it, from the caster's sprite centre onto `targets`. */
export function prismBarrage(ctx: EffectContext, origin: Origin, targets: Point[]): Effect {
  const c = PRISM_BARRAGE, t = c.trail, rand = Math.random, sym = () => rand() * 2 - 1;
  const crystal = ctx.atlases.sprite('effects', 'prism-crystal-barrage', 0);
  const sparks = [1, 2, 3, 4].map(r => ctx.atlases.sprite('effects', 'prism-crystal-barrage', r));
  const rubble = [0, 1, 2, 3].map(r => ctx.atlases.sprite('effects', 'rubble', r));
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  const flights: Flight[] = [];
  const trails: { fx: Fx; start: number; xOffset: number; yOffset: number; drift: number; fall: number }[] = [];
  const order = [...targets];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const count = order.length ? Math.max(c.count, order.length) : 0;
  for (let i = 0; i < count; i++) {
    const tile = order[i % order.length], land = { x: tile.x + sym() * 0.35, y: tile.y + sym() * 0.35 };
    flights.push({
      fx: new Fx(ctx.layer, crystal, c.scale), from: origin, to: land, debris: false, start: 0, duration: c.flightMs,
      xOffset: origin.offsetX, yOffset: origin.offsetY, height: c.arcHeight + sym() * c.arcVariation, bend: sym() * c.scatter,
      angle: rand() * Math.PI * 2, spin: sym() * c.spin,
    });
    for (let j = 0; j < c.rubblePerImpact; j++) {
      const a = ((j + rand()) / c.rubblePerImpact) * Math.PI * 2, r = c.rubbleSpread * (0.6 + rand() * 0.4);
      flights.push({
        fx: new Fx(ctx.layer, pick(rubble), c.scale), from: land, to: { x: land.x + Math.cos(a) * r, y: land.y + Math.sin(a) * r },
        debris: true, start: c.flightMs, duration: c.rubbleMs, xOffset: 0, yOffset: 0,
        height: c.rubbleHeight * (0.6 + rand() * 0.8), bend: 0, angle: rand() * Math.PI * 2, spin: sym() * c.spin,
      });
    }
  }
  for (const f of flights) {
    if (f.debris) continue;
    for (let ms = t.intervalMs; ms < c.flightMs; ms += t.intervalMs) {
      const fx = new Fx(ctx.layer, pick(sparks), c.scale * t.scale * (0.8 + rand() * 0.4));
      fly(fx, f, ms / c.flightMs);
      fx.rotation = 0;
      trails.push({ fx, start: ms, xOffset: fx.xOffset, yOffset: fx.yOffset, drift: sym() * t.drift, fall: t.fall * (0.7 + rand() * 0.6) });
    }
  }
  return voiced({
    impactMs: c.flightMs,
    durationMs: Math.max(c.flightMs + c.rubbleMs, ...trails.map(s => s.start + t.lifetimeMs)),
    sample(ms) {
      for (const f of flights) {
        const n = clamp01((ms - f.start) / f.duration);
        fly(f.fx, f, n);
        f.fx.opacity = ms < f.start || !ctx.visible(f.fx) ? 0 : f.debris ? 1 - n : +(n < 1);
        f.fx.draw();
      }
      for (const s of trails) {
        const n = clamp01((ms - s.start) / t.lifetimeMs);
        s.fx.xOffset = s.xOffset + s.drift * n;
        s.fx.yOffset = Math.max(0, s.yOffset - s.fall * n * n);
        s.fx.opacity = ms < s.start || !ctx.visible(s.fx) ? 0 : t.opacity * (1 - n);
        s.fx.draw();
      }
    },
    dispose() { for (const f of [...flights, ...trails]) f.fx.sprite.destroy(); },
  }, { cast: 'prism-barrage-cast', hit: 'prism-barrage-hit', from: origin, at: middle(targets) });
}

/** The visualiser's dash afterimages (`Fi`): copies of the dasher's frame, laid along the path as it passes. */
export function dashTrail(ctx: EffectContext, frame: Frame, flip: number, from: Point, to: Point): Effect {
  const c = DASH_MOTION;
  const n = Math.min(32, Math.ceil(c.durationMs / c.trailIntervalMs));
  const ghosts = Array.from({ length: n }, (_, i) => {
    const fx = new Fx(ctx.layer, frame, 1, flip);
    fx.x = from.x + ((to.x - from.x) * i) / n;
    fx.y = from.y + ((to.y - from.y) * i) / n;
    return { fx, start: (i / n) * c.durationMs };
  });
  return voiced({
    impactMs: 0,
    durationMs: c.durationMs + c.trailLifetimeMs,
    sample(ms) {
      for (const { fx, start } of ghosts) {
        const age = ms - start;
        fx.opacity = age < 0 || age >= c.trailLifetimeMs || !ctx.visible(fx) ? 0 : c.trailOpacity * (1 - age / c.trailLifetimeMs);
        fx.draw();
        // Behind the dasher, whose feet are on this line.
        fx.sprite.zIndex = (fx.y + 0.5) * B - 0.5;
      }
    },
    dispose() { for (const g of ghosts) g.fx.sprite.destroy(); },
  }, { cast: 'dash', from });
}

/** The visualiser's `Ks`: a decaying chirp from startHz to endHz over `duration` seconds, peaking at `amplitude`. */
export function chirp(t: number, duration: number, amplitude: number, startHz: number, endHz: number): number {
  if (duration <= 0 || t <= 0 || t >= duration) return 0;
  const a = t / duration, phase = 2 * Math.PI * (startHz * t + ((endHz - startHz) * t * t) / (2 * duration));
  return amplitude * (1 - a) ** 2 * Math.sin(phase);
}
