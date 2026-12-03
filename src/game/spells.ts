import { Sprite, Texture } from 'pixi.js';
import type { Frame } from './atlas';
import { contentBounds, contentReach } from './breath';
import { B } from './foliage';
import { chirp, DASH_MOTION, Fx, middle, PRISM_BARRAGE, voiced, type Effect, type EffectContext, type EffectSound, type Origin, type Point } from './effects';

// Ports of the visualiser's other spell animations (its `championAnimations` and `actionAnimation`), in effects.ts's
// units. Its world stretches y by 1.25 against our square tiles; that factor is dropped here, as in prismBarrage.

const ART = B / 40;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const rand = Math.random, sym = () => rand() * 2 - 1;
const seed = () => Math.floor(rand() * 4294967296);
const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
function shuffle<T>(list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}
/** A point's place on screen, in world pixels. */
const project = (p: Origin) => ({ x: (p.x + 0.5 + p.offsetX) * B, y: (p.y + 0.5 - p.offsetY) * B });
const artLength = (a: Origin, b: Origin) => { const p = project(a), q = project(b); return Math.hypot(q.x - p.x, q.y - p.y) / ART; };

/** The visualiser's `Ji`: effects played together. */
function combine(effects: Effect[], impactMs: number): Effect {
  return {
    impactMs,
    durationMs: Math.max(0, ...effects.map(e => e.durationMs)),
    sample(ms) { for (const e of effects) e.sample(ms); },
    dispose() { for (const e of effects) e.dispose(); },
  };
}

// ------------------------------------------------------------------ settings (the visualiser's, by its names)

type PathKind = 'straight' | 'wave' | 'homing' | 'arc' | 'wisp';
interface FlightConfig { count: number; flightMs: number; launchIntervalMs: number; impactIntervalMs?: number; path: PathKind; height: number; spread: number; cycles: number }
/** `fall`: how far, in tiles, the sparks sink as they fade. */
interface BurstConfig { count: number; durationMs: number; spread: number; scale?: number; fall?: number }

const PROJECTILE: FlightConfig = { count: 1, flightMs: 500, launchIntervalMs: 0, path: 'straight', height: 0, spread: 0, cycles: 1.5 };
const STELLAR_STARS: FlightConfig = { ...PROJECTILE, count: 3, flightMs: 650, launchIntervalMs: 60, path: 'wave', spread: 0.35 };
const CASSI_STUN_WAVE: FlightConfig = { ...STELLAR_STARS, spread: 0.7 };
/** `cassiBlue`, which `supportMissiles` (heals and shields) copies. */
const CASSI_BLUE: FlightConfig = { ...PROJECTILE, count: 7, flightMs: 700, launchIntervalMs: 45, impactIntervalMs: 35, path: 'homing', spread: 2.5, height: 2.5 };
const TAVI_ARROW: FlightConfig = { ...PROJECTILE, flightMs: 650 / 1.15, path: 'arc', height: 1.3 };
const TAVI_SLEEP_ARROW: FlightConfig = TAVI_ARROW;
const CASSI_PURPLE: FlightConfig = { ...PROJECTILE, flightMs: 500 / 1.15 };
const VESPER_FEATHER: FlightConfig = { ...PROJECTILE, flightMs: 300 };
const WILLOW_WISPS: FlightConfig = { ...PROJECTILE, count: 3, flightMs: 750, launchIntervalMs: 100, path: 'wisp', height: 0.22 };
const STELLAR_SHOWER = { count: 10, flightMs: 450, intervalMs: 65, height: 6, diagonal: 3, fadeInMs: 100 };
const IMPACT_EXPLOSION: BurstConfig = { count: 12, durationMs: 450, spread: 0.55 };
const BEAM_EXPLOSION: BurstConfig = { ...IMPACT_EXPLOSION, count: 18, scale: 1.7, spread: 0.85 };
const PRISM_SPARKS: BurstConfig = { count: 14, durationMs: 300, scale: 1.15, spread: 0.7, fall: 0.15 };
const RESET_FISTS = { height: 0.7, scale: 1.5, spread: 0.65, contact: 0.2, recoil: 0.08, appearMs: 70, bumpMs: 130, holdMs: 65, fadeMs: 180 };
const SPELL_SLASH = { thickness: 9, curvature: 22, tipSharpness: 0.8, primaryColor: 13429503, coreColor: 16777215, coreWidth: 0.7, sweepMs: 120, trailDelayMs: 15, decayMs: 110 };

interface Band { color: number; width: number }
interface BeamConfig { thickness: number; fizzleNoise: number; holdMs: number; fizzleMs: number; travelMs?: number; startFade?: number; bands: Band[] }
const PRISM_BEAM: BeamConfig = {
  thickness: 14, holdMs: 100, fizzleMs: 220, fizzleNoise: 0.25,
  bands: [{ color: 9522395, width: 2 }, { color: 13994751, width: 1 }, { color: 16774399, width: 3 }, { color: 13994751, width: 1 }, { color: 9522395, width: 2 }],
};
const STELLAR_BEAM: BeamConfig = {
  ...PRISM_BEAM, thickness: 15,
  bands: [{ color: 5846901, width: 2 }, { color: 10252976, width: 2 }, { color: 16774589, width: 2 }, { color: 16766603, width: 2 }, { color: 14455217, width: 2 }],
};
const RYTH_SKY_BEAMS = {
  ...PRISM_BEAM, height: 3.5, startFade: 0.4, travelMs: 150, holdMs: 140, fizzleMs: 260,
  bands: [{ color: 15115566, width: 1 }, { color: 16768896, width: 2 }, { color: 16777215, width: 8 }, { color: 16768896, width: 2 }, { color: 15115566, width: 1 }],
  rubble: { count: 8, durationMs: PRISM_BARRAGE.rubbleMs, height: PRISM_BARRAGE.rubbleHeight, spread: PRISM_BARRAGE.rubbleSpread, scale: PRISM_BARRAGE.scale, spin: PRISM_BARRAGE.spin },
};

interface LightningConfig {
  thickness: number; thicknessVariation: number; bendTaper: number; jaggedness: number; bendSpacing: number; roughness: number;
  primaryColor: number; secondaryColor: number; glowColor: number; secondaryThickness: number; glowSize: number; glowOpacity: number;
  strandOpacity: number; branchCount: number; travelMs: number; fadeMs: number;
}
const PRISM_LIGHTNING: LightningConfig = {
  thickness: 1, thicknessVariation: 5, bendTaper: 0, jaggedness: 12, bendSpacing: 24, roughness: 0.55,
  primaryColor: 16774399, secondaryColor: 13994751, glowColor: 9522395, secondaryThickness: 0, glowSize: 1, glowOpacity: 0.2,
  strandOpacity: 0.4, branchCount: 2, travelMs: 60, fadeMs: 180,
};
/** Heart of Ruin's landing: a bolt from the sky onto each tile around, and spikes shaking at the tiles' corners. */
const RUIN_BOLT = { ...PRISM_LIGHTNING, primaryColor: 16777215, secondaryColor: 16751160, glowColor: 15227412, secondaryThickness: 1, skyHeight: 2.1, fadeMs: 400 };
const RUIN_SPIKES_FADE_MS = 220;
const RUIN_SPIKES = {
  padding: 0.24, positionJitter: 0.06, fadeMs: RUIN_SPIKES_FADE_MS, scale: 1,
  chirp: { durationMs: 180, amplitude: 0.08, startHz: 14, endHz: 32, frequencyVariation: 0.25 },
  rubble: { cornersPerTile: 1, count: 4, originSpread: 0.04, durationMs: Math.min(RUIN_SPIKES_FADE_MS, RUIN_BOLT.fadeMs) / 1.5, spread: 0.35, height: 0.4, scale: 1, spin: PRISM_BARRAGE.spin },
};
/** The camps' attacks: the wolf's bolt and monolith's beam recolour Prism's and Stellar's; the golem's `Xs` hurls a rock along a cubic ease. */
const WOLF_LIGHTNING: LightningConfig = { ...PRISM_LIGHTNING, primaryColor: 16768896, secondaryColor: 15115566, glowColor: 16761395 };
const MONOLITH_BEAM: BeamConfig = {
  ...STELLAR_BEAM,
  bands: [{ color: 15115566, width: 1 }, { color: 16768896, width: 2 }, { color: 16777164, width: 3 }, { color: 16768896, width: 2 }, { color: 15115566, width: 1 }],
};
const GOLEM_ROCK = { flightMs: 650 / 2, control1: 0.05 / 2, control2: 0.2 };
/** The camera's pitch, which flattens the stun stars' orbit. */
const CAMERA_PITCH = Math.PI / 2.75;

// ------------------------------------------------------------------ sprite effects

/** The visualiser's `Cs`: a projectile's sprite (row 0) and its trail's (rows 1 to `rows`). */
function withTrail(ctx: EffectContext, name: string, rows = 4) {
  return {
    sprite: ctx.atlases.sprite('effects', name, 0),
    trail: { ...PRISM_BARRAGE.trail, sprites: Array.from({ length: rows }, (_, i) => ctx.atlases.sprite('effects', name, i + 1)) },
  };
}
const rubbleFrames = (ctx: EffectContext) => [0, 1, 2, 3].map(r => ctx.atlases.sprite('effects', 'rubble', r));

interface Flight { target: Point; startMs: number; landMs: number; fadeInMs?: number; path(n: number): Origin }

/** The visualiser's `Xo`: `count` flights from one point to another along a kind of path. */
function flights(from: Origin, to: Origin, c: FlightConfig): Flight[] {
  const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
  return Array.from({ length: c.count }, (_, k) => {
    const phase = k * 2.4 + rand() * 1.5, angle = rand() * Math.PI * 2, loop = c.spread * (0.5 + rand() * 0.5), lift = c.height * rand();
    const jitter = k > 0 && (c.path === 'wave' || c.path === 'homing') ? rand() * c.launchIntervalMs * 0.25 : 0;
    return {
      // Live, as the path is: a unit spell's aim may follow its target until it locks.
      target: { get x() { return to.x; }, get y() { return to.y; } },
      startMs: Math.min(c.flightMs * 0.6, k * c.launchIntervalMs + jitter),
      landMs: c.flightMs + k * (c.impactIntervalMs ?? 0),
      path(r) {
        const env = Math.sin(Math.PI * r);
        const wave = c.path === 'wave' ? Math.sin(phase + r * Math.PI * 2 * c.cycles) * env * c.spread : 0;
        const swing = c.path === 'homing' ? 3 * (1 - r) ** 2 * r : 0;
        const p = c.path === 'homing' ? r * r * (3 - 2 * r) : r;
        const rise = c.path === 'arc' ? c.height * 4 * r * (1 - r) : c.path === 'wisp' ? Math.sin(phase + r * Math.PI * 2 * c.cycles) * env * c.height : swing * lift;
        return {
          x: from.x + (to.x - from.x) * p + nx * wave + swing * Math.cos(angle) * loop,
          y: from.y + (to.y - from.y) * p + ny * wave + swing * Math.sin(angle) * loop,
          offsetX: from.offsetX * (1 - p) + to.offsetX * p,
          offsetY: from.offsetY + (to.offsetY - from.offsetY) * p + rise,
        };
      },
    };
  });
}

/** The visualiser's `Zo`: rocks falling slantwise out of the sky onto every tile of an area. */
function showerFlights(tiles: Point[], c: typeof STELLAR_SHOWER): Flight[] {
  const order = shuffle([...tiles]);
  if (!order.length) return [];
  return Array.from({ length: Math.max(c.count, order.length) }, (_, k) => {
    const tile = order[k % order.length], land = { x: tile.x + sym() * 0.35, y: tile.y + sym() * 0.35 };
    const start = k === 0 ? 0 : (k + rand() * 0.4) * c.intervalMs, height = c.height * (0.85 + rand() * 0.3), diagonal = c.diagonal * (0.85 + rand() * 0.3);
    return { target: tile, startMs: start, landMs: start + c.flightMs, fadeInMs: c.fadeInMs, path: n => ({ ...land, offsetX: -diagonal * (1 - n), offsetY: height * (1 - n) }) };
  });
}

interface Trail { sprites: Frame[]; intervalMs: number; lifetimeMs: number; scale: number; opacity: number; drift: number; fall: number }
interface Projectiles {
  sprite: Frame; trail: Trail; scale: number; flights: Flight[]; faceTravel: boolean; burst?: BurstConfig;
  rubble?: { sprites: Frame[]; count: number; durationMs: number; spread: number; height: number };
}

/** The visualiser's `Yo`: sprites flying along flights, shedding a trail, bursting or throwing rubble where they land. */
function projectiles(ctx: EffectContext, o: Projectiles): Effect {
  const t = o.trail;
  // Each flight's landing, worked out once a sample (the flight's path read at its end, live as the path is) for its
  // rubble and burst to read.
  const shots = o.flights.map(f => ({ f, fx: new Fx(ctx.layer, o.sprite, o.scale), land: { x: 0, y: 0, offsetX: 0, offsetY: 0 } }));
  const parts: { fx: Fx; born: number; duration: number; point: Origin; dx: number; dy: number; height: number; fall: number; opacity: number; angle: number; spin: number }[] = [];
  const bursts: Effect[] = [];
  const add = (sprites: Frame[], born: number, duration: number, point: Origin, scale: number, dx: number, dy: number, height: number, fall: number, opacity: number, spin: boolean) => {
    if (!sprites.length || duration <= 0) return;
    parts.push({ fx: new Fx(ctx.layer, pick(sprites), scale), born, duration, point, dx, dy, height, fall, opacity, spin: spin ? sym() * Math.PI * 4 : 0, angle: spin ? sym() * Math.PI : 0 });
  };
  for (const { f, land } of shots) {
    if (t.intervalMs > 0) for (let ms = f.startMs + t.intervalMs; ms < f.landMs; ms += t.intervalMs) {
      const point = f.path((ms - f.startMs) / (f.landMs - f.startMs)), fade = f.fadeInMs ? Math.min(1, (ms - f.startMs) / f.fadeInMs) : 1;
      add(t.sprites, ms, t.lifetimeMs, point, o.scale * t.scale * (0.8 + rand() * 0.4), sym() * t.drift, 0, 0, t.fall * (0.7 + rand() * 0.6), t.opacity * fade, false);
    }
    // Read live (`land`, each sample), so a shot at a champion on the move bursts where it lands.
    if (o.burst && t.sprites.length) bursts.push(burst(ctx, { ...o.burst, scale: o.scale * t.scale }, t.sprites, land, f.landMs));
    const r = o.rubble;
    if (r) for (let k = 0; k < r.count; k++) {
      const a = ((k + rand()) / r.count) * Math.PI * 2, d = r.spread * (0.6 + rand() * 0.4);
      add(r.sprites, f.landMs, r.durationMs, land, o.scale * (0.7 + rand() * 0.6), Math.cos(a) * d, Math.sin(a) * d, r.height * (0.6 + rand() * 0.8), 0, 1, true);
    }
  }
  const first = Math.min(...o.flights.map(f => f.landMs));
  return {
    impactMs: Number.isFinite(first) ? first : 0,
    durationMs: Math.max(0, ...o.flights.map(f => f.landMs), ...parts.map(p => p.born + p.duration), ...bursts.map(b => b.durationMs)),
    sample(ms) {
      for (const { f, fx, land } of shots) {
        const r = clamp01((ms - f.startMs) / (f.landMs - f.startMs)), p = f.path(r), q = f.path(1);
        land.x = q.x; land.y = q.y; land.offsetX = q.offsetX; land.offsetY = q.offsetY;
        fx.x = p.x; fx.y = p.y; fx.xOffset = p.offsetX; fx.yOffset = p.offsetY;
        if (o.faceTravel) {
          const a = project(f.path(Math.max(0, r - 0.001))), b = project(f.path(Math.min(1, r + 0.001)));
          fx.rotation = Math.atan2(b.x - a.x, a.y - b.y);
        } else fx.rotation = 0;
        fx.opacity = ms < f.startMs || ms >= f.landMs || !ctx.visible(p) ? 0 : f.fadeInMs ? Math.min(1, (ms - f.startMs) / f.fadeInMs) : 1;
        fx.draw();
      }
      for (const p of parts) {
        const r = clamp01((ms - p.born) / p.duration), fx = p.fx;
        fx.x = p.point.x + p.dx * r;
        fx.y = p.point.y + p.dy * r;
        fx.xOffset = p.point.offsetX;
        fx.yOffset = Math.max(0, p.point.offsetY + p.height * 4 * r * (1 - r) - p.fall * r * r);
        fx.rotation = p.angle + p.spin * r;
        fx.opacity = ms < p.born || r === 1 || !ctx.visible(fx) ? 0 : p.opacity * (1 - r);
        fx.draw();
      }
      for (const b of bursts) b.sample(ms);
    },
    dispose() {
      for (const { fx } of [...shots, ...parts]) fx.sprite.destroy();
      for (const b of bursts) b.dispose();
    },
  };
}

/** The visualiser's `Jo`: sparks flung out from a point, slowing and fading. */
function burst(ctx: EffectContext, c: BurstConfig, sprites: Frame[], origin: Origin, startMs: number): Effect {
  const n = Math.min(64, Math.max(0, Math.ceil(c.count))), scale = c.scale ?? 1;
  const parts = Array.from({ length: n }, (_, i) => {
    const a = ((i + rand()) / n) * Math.PI * 2, d = c.spread * (0.4 + rand() * 0.6);
    return { fx: new Fx(ctx.layer, pick(sprites), scale * (0.65 + rand() * 0.7)), dx: Math.cos(a) * d, dy: Math.sin(a) * d };
  });
  return {
    impactMs: startMs,
    durationMs: startMs + c.durationMs,
    sample(ms) {
      const t = clamp01((ms - startMs) / c.durationMs), out = 1 - (1 - t) ** 3, opacity = ms < startMs || !ctx.visible(origin) ? 0 : (1 - t) ** 2;
      // Read once: the origin may be live, worked out on each read.
      const x = origin.x, y = origin.y, ox = origin.offsetX, oy = origin.offsetY, fall = (c.fall ?? 0) * t * t;
      for (const p of parts) {
        const fx = p.fx;
        fx.x = x; fx.y = y; fx.xOffset = ox + p.dx * out; fx.yOffset = oy + p.dy * out - fall; fx.opacity = opacity;
        fx.draw();
      }
    },
    dispose() { for (const p of parts) p.fx.sprite.destroy(); },
  };
}

interface RubbleConfig { count: number; durationMs: number; height: number; spread: number; scale: number; spin: number; originSpread?: number }

/** The visualiser's `Go`: rubble thrown up around points on the ground. */
function rubble(ctx: EffectContext, c: RubbleConfig, sprites: Frame[], points: Point[], startMs: number): Effect {
  const spread = c.originSpread ?? 0.25;
  const parts = points.flatMap(p => Array.from({ length: c.count }, (_, k) => {
    const a = ((k + rand()) / c.count) * Math.PI * 2, d = c.spread * (0.6 + rand() * 0.4);
    const origin = { x: p.x + sym() * spread, y: p.y + sym() * spread };
    return {
      fx: new Fx(ctx.layer, pick(sprites), c.scale), origin, dx: Math.cos(a) * d, dy: Math.sin(a) * d,
      height: c.height * (0.6 + rand() * 0.8), angle: rand() * Math.PI * 2, spin: sym() * c.spin,
    };
  }));
  return {
    impactMs: startMs,
    durationMs: startMs + c.durationMs,
    sample(ms) {
      const n = clamp01((ms - startMs) / Math.max(1, c.durationMs));
      for (const p of parts) {
        const fx = p.fx;
        fx.x = p.origin.x + p.dx * n; fx.y = p.origin.y + p.dy * n; fx.yOffset = 4 * n * (1 - n) * p.height; fx.rotation = p.angle + p.spin * n;
        p.fx.opacity = ms < startMs || !ctx.visible(p.fx) ? 0 : 1 - n;
        p.fx.draw();
      }
    },
    dispose() { for (const p of parts) p.fx.sprite.destroy(); },
  };
}

// ------------------------------------------------------------------ procedural strips

interface Shape { width: number; height: number; paint(rgba: Uint8ClampedArray): void }

/**
 * A strip's canvas and texture with what goes with them, kept for the next strip of its size: a cast then reuses a
 * GPU texture (an update in place) rather than making and uploading a new one, and its buffers rather than
 * allocating them. Keyed by the exact size, so the texture, its UVs and each upload are as a new one's would be.
 */
interface StripBuffers {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly texture: Texture;
  readonly image: ImageData;
  readonly source: Uint8ClampedArray;
  readonly cols: Uint8Array;
  readonly fades: Float64Array;
  /** Whether the canvas may hold a past strip's texels (a new one is clear). */
  used: boolean;
  /** When it was last handed back, by `performance.now()`. */
  freed: number;
}

/** Spare buffers by size (`width * 65536 + height`). */
const spareStrips = new Map<number, StripBuffers[]>();
let spareCount = 0;
/** Spares unused this long go, as do the oldest past the cap. */
const SPARE_MS = 20000, MAX_SPARES = 48;

function takeStrip(w: number, h: number): StripBuffers {
  const list = spareStrips.get(w * 65536 + h), b = list?.pop();
  if (b) { spareCount--; return b; }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'nearest';
  return {
    canvas, context: canvas.getContext('2d')!, texture, image: new ImageData(w, h), source: new Uint8ClampedArray(w * h * 4),
    cols: new Uint8Array(w), fades: new Float64Array(w), used: false, freed: 0,
  };
}

function giveStrip(b: StripBuffers) {
  const now = performance.now();
  b.freed = now;
  const key = b.canvas.width * 65536 + b.canvas.height;
  let list = spareStrips.get(key);
  if (!list) spareStrips.set(key, list = []);
  list.push(b);
  spareCount++;
  // Trims the stale spares, then the oldest while there are too many (each list runs oldest first).
  for (const [k, l] of spareStrips) {
    while (l.length && now - l[0].freed > SPARE_MS) { l.shift()!.texture.destroy(true); spareCount--; }
    if (!l.length) spareStrips.delete(k);
  }
  while (spareCount > MAX_SPARES) {
    let oldest = -1, at = Infinity;
    for (const [k, l] of spareStrips) if (l[0].freed < at) { oldest = k; at = l[0].freed; }
    const l = spareStrips.get(oldest)!;
    l.shift()!.texture.destroy(true);
    spareCount--;
    if (!l.length) spareStrips.delete(oldest);
  }
}

/**
 * The visualiser's procedural sprites as `Ro` lays them: painted once, stretched so `span` texels run from one point
 * to another, revealed up to `clip` of the width, and hidden in fogged stretches. `threshold` strips read alpha as a
 * removal time (the `ALPHA_THRESHOLD` shader): a texel shows while dissolve < alpha <= reveal, at full alpha.
 */
class Strip {
  private buffers: StripBuffers | null;
  private readonly source: Uint8ClampedArray;
  private readonly image: ImageData;
  private readonly sprite: Sprite;
  /** Each segment's sight this draw, and each column's as last painted: shown (1) or not (0). */
  private readonly seen = new Uint8Array(64);
  private readonly cols: Uint8Array;
  /** Each column's start fade, which never changes. */
  private readonly fades: Float64Array;
  /** The dissolve and reveal the shown columns were last painted with (only threshold strips read them). */
  private dissolve = NaN;
  private reveal = NaN;
  /** Whether the whole canvas is still to be put: a reused one holds its last strip's texels. */
  private stale: boolean;
  constructor(private ctx: EffectContext, private shape: Shape, private span: number, private threshold: boolean, startFade = 0) {
    const { width: w, height: h } = shape, b = this.buffers = takeStrip(w, h);
    this.stale = b.used;
    b.used = true;
    this.source = b.source;
    if (this.stale) this.source.fill(0);
    shape.paint(this.source);
    this.image = b.image;
    // The colours never change, only the alphas: copied once. A column not yet painted is clear on the canvas, as
    // its alpha of 0 would put it.
    const out = this.image.data, src = this.source;
    for (let i = 0; i < out.length; i += 4) { out[i] = src[i]; out[i + 1] = src[i + 1]; out[i + 2] = src[i + 2]; out[i + 3] = 0; }
    this.cols = b.cols;
    this.cols.fill(0);
    this.fades = b.fades;
    for (let x = 0; x < w; x++) this.fades[x] = startFade > 0 ? smoothstep(0, startFade, (x + 0.5) / w) : 1;
    this.sprite = new Sprite(b.texture);
    this.sprite.anchor.set(0.5);
    // Hidden by its alpha rather than `visible`, whose every toggle rebuilds the layer's draw order.
    this.sprite.alpha = 0;
    ctx.layer.addChild(this.sprite);
  }

  draw(from: Origin, to: Origin, opacity: number, clip = 1, dissolve = 0, reveal = 1) {
    const a = project(from), b = project(to), d = Math.hypot(b.x - a.x, b.y - a.y), s = this.sprite;
    if (!(opacity > 0 && d >= 0.01 * B)) { s.alpha = 0; return; }
    s.position.set((a.x + b.x) / 2, (a.y + b.y) / 2);
    s.rotation = Math.atan2(b.y - a.y, b.x - a.x);
    s.scale.set(d / this.span, ART);
    s.alpha = opacity;
    s.zIndex = (Math.max(from.y, to.y) + 0.75) * B;
    const { width: w, height: h } = this.shape, src = this.source, out = this.image.data, seen = this.seen, cols = this.cols;
    const segments = clamp(Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) * 4), 1, 64);
    for (let i = 0; i < segments; i++) {
      const m = (i + 0.5) / segments;
      here.x = from.x + (to.x - from.x) * m;
      here.y = from.y + (to.y - from.y) * m;
      seen[i] = +this.ctx.visible(here);
    }
    // The texels depend on these alone (the opacity is the sprite's): a column shown or not as before, and if shown
    // with the same dissolve and reveal, stands, and so does the texture if every column does.
    const threshold = this.threshold, again = threshold && (dissolve !== this.dissolve || reveal !== this.reveal);
    if (threshold) { this.dissolve = dissolve; this.reveal = reveal; }
    let x0 = w, x1 = -1;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w, shown = u <= clip ? seen[Math.min(segments - 1, Math.floor(u * segments))] : 0;
      if (shown === cols[x] && !(shown && again)) continue;
      cols[x] = shown;
      if (x < x0) x0 = x;
      x1 = x;
      const fade = this.fades[x];
      for (let y = 0; y < h; y++) {
        const i = (y * w + x) * 4, alpha = src[i + 3] / 255;
        let keep = shown === 1 && alpha > 0;
        if (keep) keep = threshold ? alpha > dissolve && alpha <= reveal : alpha >= 0.5;
        out[i + 3] = keep ? Math.round(255 * (threshold ? fade : alpha)) : 0;
      }
    }
    // A reused canvas is put whole the first time the strip shows, its unpainted columns clear, as a new one's are.
    if (this.stale) { this.stale = false; x0 = 0; x1 = w - 1; }
    if (x1 < 0) return;
    this.buffers!.context.putImageData(this.image, 0, 0, x0, 0, x1 - x0 + 1, h);
    this.buffers!.texture.source.update();
  }

  /** Takes the sprite away and hands the canvas and texture back for the next strip of this size. */
  destroy() {
    if (!this.buffers) return;
    this.sprite.destroy();
    giveStrip(this.buffers);
    this.buffers = null;
  }
}

/** The point a strip's sight is sampled at, reused. */
const here: Point = { x: 0, y: 0 };

function smoothstep(a: number, b: number, x: number) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }

/** The visualiser's `Bo`: bands of colour across a beam, alpha seeding each texel's fizzle. */
function beamShape(c: BeamConfig, length: number, seedValue: number): Shape {
  const width = clamp(Math.round(length), 1, 512), height = clamp(Math.round(c.thickness), 1, 64);
  const bands = c.bands.filter(b => b.width > 0), total = bands.reduce((s, b) => s + b.width, 0), noise = clamp01(c.fizzleNoise), key = seedValue >>> 0;
  return {
    width, height,
    paint(e) {
      if (!total) return;
      for (let y = 0; y < height; y++) {
        const v = (y + 0.5) / height;
        let band = 0, edge = bands[0].width;
        while (band + 1 < bands.length && v * total > edge) edge += bands[++band].width;
        const color = bands[band].color, f = Math.abs(v * 2 - 1);
        for (let x = 0; x < width; x++) {
          let r = Math.imul((x + y * width) ^ key, 569420461);
          r = Math.imul(r ^ (r >>> 16), 1935289751);
          const n = ((r ^ (r >>> 15)) >>> 0) / 4294967296, i = (y * width + x) * 4;
          e[i] = color >>> 16; e[i + 1] = (color >>> 8) & 255; e[i + 2] = color & 255;
          e[i + 3] = 1 + Math.round(254 * (f * (1 - noise) + n * noise));
        }
      }
    },
  };
}

/** The visualiser's `Uo`: a crescent whose alpha runs along it, so a threshold sweeps it in and erases it tail first. */
function slashShape(c: typeof SPELL_SLASH, length: number): Shape & { span: number } {
  const t = clamp(Math.round(c.thickness), 1, 16), pad = Math.ceil(t / 2) + 1, span = clamp(Math.round(length), 1, 512 - 2 * pad);
  const bow = clamp(Math.round(Math.abs(c.curvature)), 2, 30 - pad), width = span + 2 * pad, height = 2 * (bow + pad);
  const sharp = Math.max(0.1, c.tipSharpness), core = clamp01(c.coreWidth);
  return {
    width, height, span,
    paint(e) {
      const steps = Math.ceil((span + bow) * 4);
      for (let k = 0; k <= steps; k++) {
        const f = k / steps, p = (f - 0.5) * Math.PI, mx = pad + span * Math.cos(p), my = height / 2 + bow * Math.sin(p);
        const g = Math.max(0.75, t * 0.5 * Math.sin(Math.PI * f) ** sharp);
        for (let y = Math.max(0, Math.floor(my - g)); y < Math.min(height, Math.ceil(my + g)); y++)
          for (let x = Math.max(0, Math.floor(mx - g)); x < Math.min(width, Math.ceil(mx + g)); x++) {
            const r = Math.hypot(x + 0.5 - mx, y + 0.5 - my);
            if (r > g) continue;
            const color = r <= g * core ? c.coreColor : c.primaryColor, i = (y * width + x) * 4;
            e[i] = color >>> 16; e[i + 1] = (color >>> 8) & 255; e[i + 2] = color & 255; e[i + 3] = 1 + Math.round(254 * f);
          }
      }
    },
  };
}

const bendPoints = new Int16Array(260), spine = new Int16Array(130), corners = new Float32Array(325);
let field = new Uint8Array(0);

/** The visualiser's `pa`: zeroes the distance field inside a triangle. */
function fillTriangle(e: Uint8Array, w: number, h: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(area) < 0.01) return;
  const s = Math.sign(area);
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++)
    if (s * ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) >= 0 && s * ((cx - bx) * (y - by) - (cy - by) * (x - bx)) >= 0 && s * ((ax - cx) * (y - cy) - (ay - cy) * (x - cx)) >= 0)
      e[y * w + x] = 0;
}

/** The visualiser's `fa`: a polyline of `count` points as a ribbon, widened by `variation` at its bends. */
function ribbon(e: Uint8Array, w: number, h: number, pts: Int16Array, count: number, thickness: number, variation: number, taper: number) {
  const half = thickness / 2 - 0.001, shift = thickness % 2 === 0 ? -0.5 : 0;
  for (let k = 0; k < count; k++) {
    const px = pts[k * 2] + shift, py = pts[k * 2 + 1] + shift, prev = Math.max(0, k - 1), next = Math.min(count - 1, k + 1);
    let ux = pts[k * 2] - pts[prev * 2], uy = pts[k * 2 + 1] - pts[prev * 2 + 1], vx = pts[next * 2] - pts[k * 2], vy = pts[next * 2 + 1] - pts[k * 2 + 1];
    const m = Math.hypot(ux, uy), n = Math.hypot(vx, vy);
    if (m) { ux /= m; uy /= m; }
    if (n) { vx /= n; vy /= n; }
    if (!m) { ux = vx; uy = vy; }
    if (!n) { vx = ux; vy = uy; }
    const g = Math.hypot(ux - vx, uy - vy), j = k * 5;
    corners[j + 4] = 0;
    if (g > 0.15 && m && n) {
      const bx = (ux - vx) / g, by = (uy - vy) / g, extra = Math.min(variation * Math.min(1.5, g), Math.min(m, n) * 0.36);
      const outer = ux * vy - uy * vx > 0 ? 2 : 0, inner = 2 - outer;
      corners[j + outer] = px + bx * (half + extra);
      corners[j + outer + 1] = py + by * (half + extra);
      corners[j + inner] = px - bx * half;
      corners[j + inner + 1] = py - by * half;
      corners[j + 4] = extra;
    } else {
      corners[j] = px - uy * half; corners[j + 1] = py + ux * half; corners[j + 2] = px + uy * half; corners[j + 3] = py - ux * half;
    }
  }
  for (let k = 1; k < count; k++) {
    const a = (k - 1) * 5, b = k * 5, dx = pts[k * 2] - pts[(k - 1) * 2], dy = pts[k * 2 + 1] - pts[(k - 1) * 2 + 1], d = Math.hypot(dx, dy);
    if (!d) continue;
    const mx = (pts[k * 2] + pts[(k - 1) * 2]) / 2 + shift, my = (pts[k * 2 + 1] + pts[(k - 1) * 2 + 1]) / 2 + shift;
    const r = half + Math.min(corners[a + 4], corners[b + 4]) * taper * 0.5;
    const lx = mx - (dy / d) * r, ly = my + (dx / d) * r, rx = mx + (dy / d) * r, ry = my - (dx / d) * r;
    fillTriangle(e, w, h, corners[a], corners[a + 1], corners[a + 2], corners[a + 3], lx, ly);
    fillTriangle(e, w, h, corners[a + 2], corners[a + 3], rx, ry, lx, ly);
    fillTriangle(e, w, h, lx, ly, rx, ry, corners[b], corners[b + 1]);
    fillTriangle(e, w, h, rx, ry, corners[b + 2], corners[b + 3], corners[b], corners[b + 1]);
  }
}

/** The visualiser's `ma`: a jagged seeded bolt with strands and branches, coloured by distance from its core. */
function lightningShape(c: LightningConfig, length: number, seedValue: number): Shape & { length: number; padding: number } {
  const t = clamp(Math.round(c.thickness), 1, 8), vary = clamp(c.thicknessVariation, 0, 8 - t), taper = clamp01(c.bendTaper);
  const second = clamp(Math.round(c.secondaryThickness), 0, 3), glow = clamp(Math.round(c.glowSize), 0, 4);
  const pad = Math.ceil(t + vary * 1.5) + second + glow + 1, len = clamp(Math.round(length), 1, 511 - 2 * pad);
  const jag = Math.max(0, Math.min(31 - pad, 26, Math.round(c.jaggedness))), bends = clamp(Math.ceil(len / Math.max(2, c.bendSpacing)), 1, 64);
  const width = len + 2 * pad + 1, height = 2 * (jag + pad) + 1;
  const glowAlpha = clamp01(c.glowOpacity), strand = clamp01(c.strandOpacity), rough = clamp01(c.roughness), branches = clamp(Math.round(c.branchCount), 0, 6);
  return {
    width, height, length: len, padding: pad,
    paint(e) {
      const size = width * height;
      if (field.length < size) field = new Uint8Array(size);
      field.fill(255, 0, size);
      let x = seedValue >>> 0;
      const next = () => (x = Math.imul(x ^ (x >>> 16), 569420461), x = (Math.imul(x ^ (x >>> 15), 1935289751) + 1) | 0, ((x ^ (x >>> 15)) >>> 0) / 4294967296);
      const mid = (height - 1) / 2;
      let w = 1, side = next() < 0.5 ? -1 : 1;
      bendPoints[0] = pad; bendPoints[1] = mid; spine[0] = pad; spine[1] = mid;
      for (let k = 1; k <= bends; k++) {
        const f = k === bends ? 1 : (k - 0.3 + next() * 0.6) / bends, px = pad + Math.round(len * f);
        if (next() < 0.8) side *= -1;
        const env = Math.min(1, f * 4, (1 - f) * 4), py = mid + Math.round(side * jag * (0.5 + next() * 0.5) * env);
        spine[k * 2] = px; spine[k * 2 + 1] = py;
        const ax = bendPoints[(w - 1) * 2], ay = bendPoints[(w - 1) * 2 + 1];
        if (px - ax > 3 && rough > 0) {
          const along = 0.35 + next() * 0.3, off = Math.min(jag, Math.hypot(px - ax, py - ay) * 0.12) * rough;
          bendPoints[w * 2] = Math.round(ax + (px - ax) * along);
          bendPoints[w++ * 2 + 1] = clamp(Math.round(ay + (py - ay) * along + (next() * 2 - 1) * off), mid - jag, mid + jag);
        }
        bendPoints[w * 2] = px; bendPoints[w++ * 2 + 1] = py;
      }
      const sc = c.secondaryColor & 0xffffff;
      // Bresenham: stamps the core into the field, or paints a strand of the secondary colour.
      const line = (x0: number, y0: number, x1: number, y1: number, stamp: boolean, alpha = 0) => {
        const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) {
          if (stamp) { for (let j = 0; j < t; j++) for (let i = 0; i < t; i++) field[(y0 + j - (t >> 1)) * width + x0 + i - (t >> 1)] = 0; }
          else { const i = (y0 * width + x0) * 4; e[i] = sc >>> 16; e[i + 1] = (sc >>> 8) & 255; e[i + 2] = sc & 255; e[i + 3] = alpha; }
          if (x0 === x1 && y0 === y1) break;
          const e2 = err * 2;
          if (e2 >= dy) { err += dy; x0 += sx; }
          if (e2 <= dx) { err += dx; y0 += sy; }
        }
      };
      for (let k = 1; k < w; k++) {
        const ax = bendPoints[(k - 1) * 2], ay = bendPoints[(k - 1) * 2 + 1], bx = bendPoints[k * 2], by = bendPoints[k * 2 + 1];
        if (vary === 0 || jag === 0) line(ax, ay, bx, by, true);
        if (strand > 0) line(ax, mid - Math.round((ay - mid) * 0.55), bx, mid - Math.round((by - mid) * 0.55), false, Math.round(strand * 255));
      }
      ribbon(field, width, height, spine, bends + 1, t, vary, taper);
      for (let b = 0; b < branches && w > 2; b++) {
        const k = 1 + Math.floor(next() * (w - 2)), bx = bendPoints[k * 2], by = bendPoints[k * 2 + 1];
        line(bx, by, Math.min(pad + len, bx + Math.round(6 + next() * 14)), clamp(by + Math.round((next() * 2 - 1) * jag), mid - jag, mid + jag), false, Math.round(strand * 255));
      }
      // A two-pass chamfer distance from the core.
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x;
        let d = field[i];
        if (x) d = Math.min(d, field[i - 1] + 1);
        if (y) {
          d = Math.min(d, field[i - width] + 1);
          if (x) d = Math.min(d, field[i - width - 1] + 1);
          if (x + 1 < width) d = Math.min(d, field[i - width + 1] + 1);
        }
        field[i] = d;
      }
      const colors = [c.primaryColor & 0xffffff, sc, c.glowColor & 0xffffff];
      for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
        const i = y * width + x;
        let d = field[i];
        if (x + 1 < width) d = Math.min(d, field[i + 1] + 1);
        if (y + 1 < height) {
          d = Math.min(d, field[i + width] + 1);
          if (x) d = Math.min(d, field[i + width - 1] + 1);
          if (x + 1 < width) d = Math.min(d, field[i + width + 1] + 1);
        }
        field[i] = d;
        if (d > second + glow) continue;
        const alpha = d <= second ? 255 : Math.round(255 * glowAlpha * ((second + glow - d + 1) / glow) ** 2), j = i * 4;
        const color = colors[d === 0 ? 0 : d <= second ? 1 : 2];
        if (alpha < e[j + 3]) continue;
        e[j] = color >>> 16; e[j + 1] = (color >>> 8) & 255; e[j + 2] = color & 255; e[j + 3] = alpha;
      }
    },
  };
}

/** The visualiser's `Vo`: a beam drawn out from one point to another, held, then fizzling away. */
function beam(ctx: EffectContext, c: BeamConfig, from: Origin, to: Origin, seedValue = seed()): Effect {
  const strip = new Strip(ctx, beamShape(c, artLength(from, to), seedValue), Math.max(1, Math.round(artLength(from, to))), true, c.startFade ?? 0);
  const travel = Math.max(0, c.travelMs ?? 0), hold = Math.max(0, c.holdMs), fizzle = Math.max(1, c.fizzleMs);
  return {
    impactMs: travel,
    durationMs: travel + hold + fizzle,
    sample(ms) {
      const t = clamp01((ms - travel - hold) / fizzle), n = travel > 0 ? clamp01(ms / travel) : 1;
      strip.draw(from, to, ms < 0 || t === 1 ? 0 : 1, n, t);
    },
    dispose: () => strip.destroy(),
  };
}

/** The visualiser's `zo`: a bolt racing from one point to another, then fading. */
function lightning(ctx: EffectContext, c: LightningConfig, from: Origin, to: Origin, seedValue = seed()): Effect {
  const shape = lightningShape(c, artLength(from, to), seedValue), strip = new Strip(ctx, shape, shape.length, false);
  return {
    impactMs: c.travelMs,
    durationMs: c.travelMs + c.fadeMs,
    sample(ms) {
      const t = clamp01(ms / c.travelMs), clip = (shape.padding + 0.5 + shape.length * t) / shape.width;
      strip.draw(from, to, ms <= 0 ? 0 : 1 - clamp01((ms - c.travelMs) / c.fadeMs), clip);
    },
    dispose: () => strip.destroy(),
  };
}

// ------------------------------------------------------------------ spells

/**
 * Each champion's voice on the sounds its kit shares with others (Slash, Attack Reset, Dash, Shield, Heal): a pitch, so
 * one sound serves several without their sounding alike, the heavy ones lowest; and its melee blow's sound by what it
 * strikes with (a ranged champion's shot carries its own). Its spells' own sounds are tagged on their effects below.
 */
export const VOICES: Record<string, { rate: number; melee?: string }> = {
  prism: { rate: 1.05 }, stella: { rate: 1.1 }, tavi: { rate: 1.05 }, willow: { rate: 1.12 }, xayah: { rate: 1.08 }, cassi: { rate: 1.1 },
  // Marcella's great sword, Vendetta's knives; Ren's fists and Ryth's gauntlets; Varg's and Heart of Ruin's claws, Issac's small ones.
  marcella: { rate: 0.95, melee: 'hit-blade' }, vendetta: { rate: 1.12, melee: 'hit-blade' },
  ren: { rate: 1.05, melee: 'hit-punch' }, ryth: { rate: 0.9, melee: 'hit-punch' },
  varg: { rate: 0.85, melee: 'hit-claw' }, 'heart-of-ruin-sprite': { rate: 0.75, melee: 'hit-claw' }, issac: { rate: 1.25, melee: 'hit-claw' },
};
/** The sounds a champion's voice pitches: those its kit shares; a spell's own sound plays as cut. */
const SHARED = new Set(['slash', 'attack-reset', 'dash', 'heal', 'shield-up', 'shield-pop', 'hit-blade', 'hit-punch', 'hit-claw']);
export const voiceRate = (sprite: string | undefined, event: string) => (sprite && SHARED.has(event) ? VOICES[sprite]?.rate ?? 1 : 1);

export type UnitEffect = (ctx: EffectContext, origin: Origin, target: Origin) => Effect;
/** The caster's frame and which way it faces now (-1 or 1), for effects drawn around its body. */
export interface Caster { frame: Frame; readonly flip: number }
export type SelfEffect = (ctx: EffectContext, centre: Origin, caster: Caster) => Effect;

/** The visualiser's `ws`: a projectile spell at a unit. */
const shot = (name: string, c: FlightConfig, faceTravel: boolean, withBurst: boolean, rows = 4): UnitEffect => (ctx, origin, target) =>
  projectiles(ctx, { ...withTrail(ctx, name, rows), scale: 1.4, flights: flights(origin, target, c), faceTravel, burst: withBurst ? IMPACT_EXPLOSION : undefined });

/** A unit spell with its sounds, heard from the caster as cast and on the target as it lands. */
const voice = (f: UnitEffect, s: Omit<EffectSound, 'from' | 'at'>): UnitEffect => (ctx, origin, target) => voiced(f(ctx, origin, target), { ...s, from: origin, at: target });

/** Cassi's damage spell: seven blue blasts curling in on the target. */
export const cassiBlueBlast = voice(shot('cassi-blue-blast', CASSI_BLUE, true, true), { cast: 'cassi-blue-blast', hit: 'cassi-blue-hit' });
/** Cassi's stun: three waves weaving toward the target. */
export const cassiStunWave = voice(shot('cassi-stun-wave', CASSI_STUN_WAVE, false, true, 3), { cast: 'cassi-stun-wave' });
/** Tavi's stun: a sleep arrow lobbed onto the target. */
export const taviSleepArrow = voice(shot('tavi-sleep-arrow', TAVI_SLEEP_ARROW, true, false), { cast: 'bow-shot', hit: 'sleep-arrow-hit' });

// The visualiser's ranged basic attacks; melee ones lunge (effects.ts's MELEE_RAM).
// Each fires its own shot and lands with a hit shared by kind (`rate` sets one apart from another).
export const stellarStars = voice(shot('stellar-star', STELLAR_STARS, false, true), { cast: 'stellar-stars', hit: 'hit-magic' });
export const cassiPurpleBlast = voice(shot('cassi-purple-blast', CASSI_PURPLE, true, true), { cast: 'cassi-blast', hit: 'hit-magic', rate: 0.85 });
export const taviArrow = voice(shot('tavi-arrow', TAVI_ARROW, true, false), { cast: 'bow-shot', hit: 'hit-arrow' });
export const vesperFeather = voice(shot('vesper-vale-feather', VESPER_FEATHER, true, false), { cast: 'vesper-feather', hit: 'hit-arrow', rate: 1.15 });
export const willowWisps = voice(shot('willow-gold-wisp', WILLOW_WISPS, false, true), { cast: 'willow-wisps', hit: 'hit-magic', rate: 1.15 });
/** Prism's: a bolt of lightning, then crystal sparks falling from the target. */
export const prismBolt: UnitEffect = voice((ctx, origin, target) => {
  const bolt = lightning(ctx, PRISM_LIGHTNING, origin, target);
  return combine([bolt, burst(ctx, PRISM_SPARKS, withTrail(ctx, 'prism-crystal-barrage').trail.sprites, target, bolt.impactMs)], bolt.impactMs);
}, { hit: 'prism-bolt' });

/** The golem's rock: one throw, slow off the hand and fast at the end. */
const golemRock: UnitEffect = (ctx, origin, target) => {
  const c = GOLEM_ROCK;
  const flight: Flight = {
    target: { x: target.x, y: target.y }, startMs: 0, landMs: c.flightMs,
    path(n) {
      const t = 3 * (1 - n) ** 2 * n * c.control1 + 3 * (1 - n) * n * n * c.control2 + n ** 3;
      return {
        x: origin.x + (target.x - origin.x) * t, y: origin.y + (target.y - origin.y) * t,
        offsetX: origin.offsetX + (target.offsetX - origin.offsetX) * t, offsetY: origin.offsetY + (target.offsetY - origin.offsetY) * t,
      };
    },
  };
  return projectiles(ctx, { ...withTrail(ctx, 'golem-rock', 3), scale: 1.4, flights: [flight], faceTravel: true, burst: IMPACT_EXPLOSION });
};

/** The visualiser's `campAttacks`, by camp sprite; gem and gold clusters have none. */
export const CAMP_ATTACKS: Record<string, UnitEffect> = {
  wolf: (ctx, origin, target) => lightning(ctx, WOLF_LIGHTNING, origin, target),
  elk: shot('monolith-missile', CASSI_BLUE, true, true, 3),
  'golem-sprite': golemRock,
  monolith: (ctx, origin, target) => beam(ctx, MONOLITH_BEAM, origin, target),
};

/** The visualiser's `Ts`: a beam onto the target, which bursts into the spell's sparks. */
const beamSpell = (c: BeamConfig, sparks: string): UnitEffect => (ctx, origin, target) => combine([
  beam(ctx, c, origin, target),
  burst(ctx, BEAM_EXPLOSION, withTrail(ctx, sparks).trail.sprites, target, 0),
], 0);
/** Prism's stun. */
export const prismBeam = voice(beamSpell(PRISM_BEAM, 'prism-crystal-barrage'), { cast: 'prism-beam', hit: 'prism-beam-hit' });
/** Stellar's damage spell. */
export const stellarBeam = voice(beamSpell(STELLAR_BEAM, 'stellar-star'), { cast: 'stellar-beam' });

/** The visualiser's `castSlash` (`Wo`), Marcella's and Ren's unit spells: a crescent swept from the caster to the target. */
export const castSlash: UnitEffect = voice((ctx, origin, target) => {
  const c = SPELL_SLASH, sweep = Math.max(1, c.sweepMs), delay = Math.max(0, c.trailDelayMs), decay = Math.max(1, c.decayMs);
  const shape = slashShape(c, Math.max(1, Math.round(artLength(origin, target)))), strip = new Strip(ctx, shape, shape.span, true);
  return {
    impactMs: sweep / 2,
    durationMs: sweep + delay + decay,
    sample(ms) {
      const v = clamp01((ms - sweep - delay) / decay);
      strip.draw(origin, target, ms < 0 ? 0 : 1 - v, 1, v, clamp01(ms / sweep));
    },
    dispose: () => strip.destroy(),
  };
}, { cast: 'slash' });

/** Ryth's stun: a beam down out of the sky onto every tile of the area, throwing up rubble. */
export function rythSkyBeams(ctx: EffectContext, _origin: Origin, tiles: Point[]): Effect {
  const c = RYTH_SKY_BEAMS, s = seed();
  const beams = tiles.map((t, i) => beam(ctx, c, { ...t, offsetX: 0, offsetY: c.height }, { ...t, offsetX: 0, offsetY: 0 }, s ^ Math.imul(i + 1, 83492791)));
  const impact = beams[0]?.impactMs ?? 0;
  return voiced(combine([...beams, rubble(ctx, c.rubble, rubbleFrames(ctx), tiles, impact)], impact), { hit: 'sky-beams', at: middle(tiles) });
}

/** Stellar's ground spell: asteroids raining slantwise onto the area. */
export function stellarShower(ctx: EffectContext, origin: Origin, tiles: Point[]): Effect {
  const b = PRISM_BARRAGE;
  return voiced(projectiles(ctx, {
    ...withTrail(ctx, 'stellar-asteroid'), scale: 1.4, flights: showerFlights(tiles, STELLAR_SHOWER), faceTravel: true,
    rubble: { sprites: rubbleFrames(ctx), count: b.rubblePerImpact, durationMs: b.rubbleMs, spread: b.rubbleSpread, height: b.rubbleHeight },
  }), { cast: 'stellar-shower', hit: 'stellar-shower-hit', from: origin, at: middle(tiles) });
}

/** The visualiser's `resetFists`, every attack reset: two fists bumping over the champion. */
export const resetFists: SelfEffect = (ctx, centre) => {
  const c = RESET_FISTS, bump = c.appearMs + c.bumpMs, hold = bump + c.holdMs;
  const fists = [0, 1].map(i => Object.assign(new Fx(ctx.layer, ctx.atlases.sprite('effects', 'fists', 0, i), c.scale), { front: true }));
  return voiced({
    impactMs: bump,
    durationMs: hold + c.fadeMs,
    sample(ms) {
      const a = clamp01((ms - c.appearMs) / c.bumpMs), fade = clamp01((ms - hold) / c.fadeMs), back = clamp01((ms - bump) / c.holdMs);
      const gap = c.spread + (c.contact - c.spread) * a * a + c.recoil * back;
      const opacity = ms < 0 || !ctx.visible(centre) ? 0 : Math.min(1, ms / c.appearMs) * (1 - fade);
      for (let i = 0; i < fists.length; i++) {
        const fx = fists[i];
        fx.x = centre.x; fx.y = centre.y; fx.xOffset = centre.offsetX + (i === 0 ? -gap : gap); fx.yOffset = centre.offsetY + c.height; fx.opacity = opacity;
        fx.draw();
      }
    },
    dispose() { for (const fx of fists) fx.sprite.destroy(); },
  }, { hit: 'attack-reset', at: centre });
};

/** The visualiser's heal (`Os`, its `supportMissiles`): motes looping out and homing in on the champion. */
export const healMotes: SelfEffect = (ctx, centre) => voiced(
  projectiles(ctx, { ...withTrail(ctx, 'heal'), scale: 1.4, flights: flights(centre, centre, CASSI_BLUE), faceTravel: false, burst: IMPACT_EXPLOSION }),
  { cast: 'heal', from: centre },
);

/**
 * A shield's bubble, ours (the visualiser shows shields only on the health bar): it fades in swelling out to the body's
 * size as a ripple runs off it, shimmers while the shield lasts, and fades out at expiry. `pad` is art pixels clear of
 * the drawn body; `shimmerMs` is the hold's slow pulse.
 */
const SHIELD_BUBBLE = { inMs: 300, from: 0.84, rippleDelayMs: 90, rippleMs: 520, rippleTo: 1.22, outMs: 420, pad: 2, shimmerMs: 1700 };
/** `RIM` is the rim's thickness in art pixels. */
const BUBBLE_RIM = 0xdce8ed, BUBBLE_TINT = 0x9cc8ff, LIGHT_STEPS = 6, RIM = 2;
const bubbles = new Map<string, Texture>();

/**
 * A pixel-art bubble of `radius` art pixels: a crisp rim and a stepped inner glow, lit from the upper left and fading
 * in LIGHT_STEPS toward the lower right, a faint fill, and a glint up and left.
 */
function bubbleTexture(radius: number, rimOnly: boolean): Texture {
  const key = `${radius}:${rimOnly}`;
  let texture = bubbles.get(key);
  if (texture) return texture;
  const size = radius * 2 + 2, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!, img = g.createImageData(size, size), mid = size / 2;
  // A fleck just past the glint's lower end.
  const dotA = (-3 * Math.PI) / 4 - 0.85, dotX = Math.cos(dotA) * (radius - 4.5), dotY = Math.sin(dotA) * (radius - 4.5);
  const put = (i: number, color: number, alpha: number) => img.data.set([color >> 16, (color >> 8) & 255, color & 255, Math.round(alpha * 255)], i * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = x + 0.5 - mid, dy = y + 0.5 - mid, d = Math.hypot(dx, dy), edge = radius - d, i = y * size + x;
    if (edge <= 0) continue;
    // The angle from straight up-left, where the light catches it; `lit` runs from 1 there to 0 at the lower right.
    const a = Math.atan2(dy, dx), glint = Math.abs(a + (3 * Math.PI) / 4);
    const lit = Math.round(((1 + Math.cos(glint)) / 2) * LIGHT_STEPS) / LIGHT_STEPS;
    if (edge <= RIM) { put(i, BUBBLE_RIM, 0.12 + 0.5 * lit); continue; }
    if (rimOnly) continue;
    const dot = Math.hypot(dx - dotX, dy - dotY);
    if ((edge > RIM + 1 && edge <= RIM + 3.5 && glint < 0.5) || dot < 1.3) put(i, 0xffffff, 0.9);
    else if (edge <= RIM + 1) put(i, BUBBLE_RIM, 0.08 + 0.22 * lit);
    else if (edge <= RIM + 2) put(i, BUBBLE_RIM, 0.03 + 0.1 * lit);
    else put(i, BUBBLE_TINT, 0.08);
  }
  g.putImageData(img, 0, 0);
  texture = Texture.from(c);
  texture.source.scaleMode = 'nearest';
  bubbles.set(key, texture);
  return texture;
}

/** The bubble around a caster for `seconds`, on its live `centre` (its feet), just in front of it. */
export const shieldBubble = (seconds: number): SelfEffect => (ctx, centre, caster) => {
  const c = SHIELD_BUBBLE, f = caster.frame, body = contentBounds(f), tall = f.anchorY - body.top, cx = body.left + body.width / 2;
  // Round the drawn body's middle, wide enough for every pixel of it, claws and horns included.
  const radius = Math.ceil(contentReach(f, cx, f.anchorY - tall / 2)) + c.pad, midX = cx - f.anchorX;
  const sprite = (rimOnly: boolean) => {
    const s = new Sprite(bubbleTexture(radius, rimOnly));
    s.anchor.set(0.5);
    s.visible = false;
    ctx.layer.addChild(s);
    return s;
  };
  const bubble = sprite(false), ripple = sprite(true), total = seconds * 1000;
  const put = (s: Sprite, scale: number, alpha: number, shown: boolean, x: number, y: number) => {
    s.visible = shown && alpha > 0;
    s.position.set(x, y);
    s.scale.set(scale * ART);
    s.alpha = alpha;
    // In front of the caster, whose feet are at y + tall / 2, and behind the row below.
    s.zIndex = y + (tall / 2) * ART + B * 0.3;
  };
  return voiced({
    impactMs: 0,
    durationMs: total,
    sample(ms) {
      const shown = ctx.visible(centre);
      const x = (centre.x + 0.5) * B + midX * ART * caster.flip, y = (centre.y + 0.5) * B - (tall / 2) * ART;
      const grow = 1 - (1 - clamp01(ms / c.inMs)) ** 3, out = clamp01((ms - (total - c.outMs)) / c.outMs);
      const shimmer = 0.9 + 0.1 * Math.cos((2 * Math.PI * Math.max(0, ms - c.inMs)) / c.shimmerMs);
      const r = clamp01((ms - c.rippleDelayMs) / c.rippleMs);
      put(bubble, c.from + (1 - c.from) * grow + 0.04 * out * out, grow * (1 - out) * shimmer, shown, x, y);
      put(ripple, 1 + (c.rippleTo - 1) * (1 - (1 - r) ** 2), ms < c.rippleDelayMs ? 0 : 0.7 * (1 - r) ** 2, shown, x, y);
    },
    dispose() { bubble.destroy(); ripple.destroy(); },
  }, { cast: 'shield-up', end: 'shield-pop', from: centre, at: centre });
};

/**
 * Heart of Ruin's dash landing, after the dash's own slide: spikes shaking at the corners of each tile around, a bolt
 * from the sky onto each (onto the camp standing there, if any), and rubble. `targets` pairs with `tiles`.
 */
export function ruinSlam(ctx: EffectContext, tiles: Point[], targets: Origin[]): Effect {
  const c = RUIN_SPIKES, land = DASH_MOTION.durationMs, pad = clamp(c.padding, 0, 0.49), jitter = Math.min(c.positionJitter, pad, 0.49 - pad);
  const spikes = tiles.flatMap(t => {
    const frames = shuffle([0, 1, 2, 3].map(r => ctx.atlases.sprite('effects', 'heart-of-ruin-spikes', r)));
    return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j], k) => {
      const fx = new Fx(ctx.layer, frames[k], c.scale);
      fx.x = t.x + i * pad + sym() * jitter;
      fx.y = t.y + j * pad + sym() * jitter;
      return { fx, tile: t, frequency: 1 + sym() * c.chirp.frequencyVariation, direction: rand() < 0.5 ? -1 : 1 };
    });
  });
  const debris = tiles.flatMap((_, n) => shuffle(spikes.slice(n * 4, n * 4 + 4).map(s => ({ x: s.fx.x, y: s.fx.y }))).slice(0, c.rubble.cornersPerTile));
  const thrown = rubble(ctx, c.rubble, rubbleFrames(ctx), debris, land);
  const bolts = tiles.map((t, n) => lightning(ctx, RUIN_BOLT, { ...t, offsetX: 0, offsetY: RUIN_BOLT.skyHeight }, targets[n]));
  return voiced({
    impactMs: land,
    durationMs: Math.max(land + c.fadeMs, thrown.durationMs, land + RUIN_BOLT.fadeMs),
    sample(ms) {
      thrown.sample(ms);
      for (const b of bolts) b.sample(ms < land ? 0 : ms - land + b.impactMs);
      const a = ms < land ? 0 : Math.max(0, 1 - (ms - land) / c.fadeMs), h = c.chirp;
      for (const s of spikes) {
        s.fx.opacity = ctx.visible(s.tile) ? a : 0;
        s.fx.xOffset = chirp((ms - land) / 1000, h.durationMs / 1000, h.amplitude * s.direction, h.startHz * s.frequency, h.endHz * s.frequency);
        s.fx.draw();
      }
    },
    dispose() {
      thrown.dispose();
      for (const b of bolts) b.dispose();
      for (const s of spikes) s.fx.sprite.destroy();
    },
  }, { hit: 'ruin-slam', at: middle(tiles) });
}

/**
 * The visualiser's stun orbit (`nv`): three comets of four stars on a flattened ring over a stunned unit's head. It
 * holds them still; they only move with the unit.
 */
export class StunOrbit {
  private stars: { fx: Fx; dx: number; dy: number; opacity: number }[] = [];
  constructor(private ctx: EffectContext) {
    const tilt = Math.sin(CAMERA_PITCH), start = Math.PI / 6, at = (a: number) => ({ x: Math.cos(a + start), y: Math.sin(a + start) * tilt });
    // The ring's arc lengths, so the stars sit evenly along it as seen.
    const lengths = [0];
    let prev = at(start);
    for (let k = 1; k <= 96; k++) { const p = at(start + (k * Math.PI * 2) / 96); lengths.push(lengths[k - 1] + Math.hypot(p.x - prev.x, p.y - prev.y)); prev = p; }
    for (let r = 0; r < 3; r++) for (const [row, lag, opacity] of [[0, 0, 1], [3, 0.1, 0.85], [1, 0.17, 0.65], [2, 0.24, 0.4]]) {
      const progress = (r / 3 - lag + 1) % 1, target = lengths[96] * progress;
      let k = 1;
      while (k < 96 && lengths[k] < target) k++;
      const f = start + (k - 1 + (target - lengths[k - 1]) / (lengths[k] - lengths[k - 1])) * ((Math.PI * 2) / 96);
      const radius = 0.22;
      this.stars.push({ fx: new Fx(ctx.layer, ctx.atlases.sprite('effects', 'stun', row), 1), dx: Math.cos(f + start) * radius, dy: Math.sin(f + start) * radius * tilt, opacity });
    }
  }

  /** Over a unit whose feet are at `feet` (tiles) and whose sprite stands `height` tiles tall. */
  place(feet: Point, height: number) {
    const seen = this.ctx.visible(feet);
    for (const s of this.stars) {
      Object.assign(s.fx, { x: feet.x + s.dx, y: feet.y + s.dy, yOffset: height + 0.12, opacity: seen ? s.opacity : 0 });
      s.fx.draw();
    }
  }

  destroy() { for (const s of this.stars) s.fx.sprite.destroy(); }
}
