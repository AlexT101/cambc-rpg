import { Container, Sprite, type Texture } from 'pixi.js';
import type { Atlases, Frame } from './atlas';
import { atlasPixels, contentBounds } from './breath';
import { B } from './foliage';
import { computeFov } from './fov';
import { clamp, lerp } from './noise';
import { edgeOf, Raster } from './pixelart';
import { WARD_SIGHT, type Entity, type Point, type World } from './world';

/**
 * A ward on the start islet's neck, drawn as the visualiser draws one: an orb in our team's blue, beating its wings, bobbing
 * over its shadow. Its first E sends it flying to its spot by the museum, the camera following; there the view eases
 * out over its 13x13 sight and the fog clears from it outward, then it says what it found and the view comes back.
 * It keeps watch there from then on (across visits, `save.ts`), its sight counted as the player's, and E reads its
 * lines again.
 */

/** World pixels an art pixel: 2.5 times the characters' (40 art pixels a tile), so the ward reads at a glance. */
const K = (2.5 * B) / 40;
/** The visualiser's: its wings' pale grey, and seconds each wingbeat frame holds. */
const WINGS = 0xd8e0eb, BEAT = 0.45;
/**
 * The orb's ramp, dark to light, round our team's blue (the visualiser's 0x3388ff, which tints its white orb, each
 * ring fading out toward the rim): ours is solid, shaded as a ball.
 */
const RAMP = [0x143a8a, 0x2160c8, 0x3388ff, 0x62a6ff, 0xa6d0ff];
/** Where its light comes from: up and to the west, toward the viewer, as a unit vector. */
const LIGHT = (() => { const v = [-0.5, -0.6, 0.62], n = Math.hypot(...v); return v.map(c => c / n); })();
/** Its bob, as the visualiser's for its size: world pixels up and down, and the seconds a bob takes. */
const BOB = 0.0875 * B, BOB_PERIOD = 5;
/** The feet's place in a tile, as the characters'. */
const FEET = 0.72;
/**
 * Seconds it takes to rise (it settles as the view eases out, over `OUT`), each wingbeat frame's seconds in flight,
 * how high it flies over its shadow and how much higher at the flight's middle (world pixels), and a flight's
 * seconds: a base and per tile.
 */
const RISE = 0.5, FLAP = 0.08, HOVER = 0.7 * B, ARC = 0.3 * B, FLIGHT = 0.6, PER_TILE = 0.09;
/**
 * Seconds the view takes to ease out over its sight as the ward settles, the fog then takes to clear from it outward,
 * stays cleared before it speaks, and takes to come back.
 */
const OUT = 1.1, CLEAR = 2.4, HOLD = 1.2, BACK = 1.1;

const smooth = (t: number) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };

type State = 'waiting' | 'showing' | 'talking' | 'returning' | 'placed';

/**
 * A ward's figure, as the visualiser draws one, for anywhere that shows one (the ward here, the Hedge Garden's): the
 * wings under a solid orb (`body`, what bobs and flies) and its shadow, to add to a shadow layer. `ramp` colours the
 * orb, dark to light (our team's blue by default).
 */
export function wardFigure(atlases: Atlases, ramp: readonly number[] = RAMP) {
  const orb = atlases.sprite('characters', 'wards', 0), base = atlases.sprite('characters', 'wards', 2);
  const beats = atlases.animation('characters', 'wards', 1);
  const sprite = (f: Frame, tint = 0xffffff) => {
    const s = new Sprite(f.texture);
    s.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
    s.scale.set(K);
    s.tint = tint;
    return s;
  };
  const wings = sprite(beats[0], WINGS), ball = sprite(orb), body = new Container(), shadow = sprite(base);
  ball.texture = solidOrb(orb, ramp);
  body.addChild(wings, ball);
  return {
    body, wings, shadow, orb, beats,
    /** Resting on the ground at (x, y) (its feet, in world pixels) at `time`: its wings beating, bobbing over its shadow. */
    rest(time: number, x: number, y: number, phase = 0) {
      const frame = beats[Math.floor(time / BEAT + phase * beats.length) % beats.length].texture;
      if (wings.texture !== frame) wings.texture = frame;
      body.position.set(x, y - BOB * Math.sin((time / BOB_PERIOD + phase) * 2 * Math.PI));
      shadow.position.set(x, y);
    },
  };
}

export class Ward {
  private state: State = 'waiting';
  /** The wings under the orb: what bobs and flies. Over the fog while it shows, so it is seen flying over it. */
  private body: Container;
  private wings: Sprite;
  private shadow: Sprite;
  private orb: Frame;
  private beats: Frame[];
  /** Its tiles, where it waits and where it keeps watch. */
  private from: Point;
  private to: Point;
  /** When it took off, and seconds its flight takes; when the player closed its lines. */
  private at = -1;
  private flight = 0;
  private back = -1;
  /** Wingbeats so far, in frames; the clock they were last counted to; its bob's phase. */
  private beat = 0;
  private last = 0;
  private phase = Math.random();
  /** The tiles its sight takes in (world indices), nearest first, with their distances in tiles. */
  readonly sight: number[] = [];
  private dist: number[] = [];
  /** How many of them the fog has cleared from so far. */
  private cleared = 0;

  constructor(private world: World, atlases: Atlases, readonly entity: Entity, private sorted: Container, shadows: Container, private over: Container) {
    const figure = wardFigure(atlases);
    ({ body: this.body, wings: this.wings, shadow: this.shadow, orb: this.orb, beats: this.beats } = figure);
    shadows.addChild(this.shadow);
    this.from = { x: entity.x, y: entity.y };
    this.to = entity.ward ?? this.from;
    this.body.zIndex = (this.from.y + FEET) * B;
    sorted.addChild(this.body);

    // Its sight from where it keeps watch, shadowcast as the player's.
    const { x, y } = this.to, seen = new Set<number>();
    computeFov(x, y, WARD_SIGHT, (tx, ty) => !world.inBounds(tx, ty) || world.isWall(tx, ty), (tx, ty) => {
      if (world.inBounds(tx, ty)) seen.add(ty * world.width + tx);
    });
    const d = (i: number) => Math.hypot((i % world.width) - x, Math.floor(i / world.width) - y);
    this.sight.push(...[...seen].sort((a, b) => d(a) - d(b)));
    this.dist = this.sight.map(d);
    this.pose(0);
  }

  owns(e: Entity) { return e === this.entity; }
  get waiting() { return this.state === 'waiting'; }
  /** How many of `sight`'s tiles it sees so far: none until the fog starts clearing, all once it has. */
  get seen() { return this.cleared; }

  /** The top middle of its drawn pixels where it waits, wings up, in world pixels: where an arrow over it points. */
  head(): Point {
    const f = this.orb, c = contentBounds(f), top = Math.min(...[f, ...this.beats].map(g => contentBounds(g).top));
    return { x: (this.from.x + 0.5) * B + (c.left + c.width / 2 - f.anchorX) * K, y: (this.from.y + FEET) * B - (f.anchorY - top) * K - BOB };
  }

  /** Takes off for its spot: its prompt goes, and its spot is taken there at once (the player is far off). */
  launch(time: number) {
    if (this.state !== 'waiting') return;
    this.state = 'showing';
    this.at = time;
    this.flight = FLIGHT + PER_TILE * Math.hypot(this.to.x - this.from.x, this.to.y - this.from.y);
    this.entity.label = undefined;
    this.world.vacate(this.entity);
    this.entity.x = this.to.x;
    this.entity.y = this.to.y;
    this.world.occupy(this.entity);
    this.over.addChild(this.body);
  }

  /** At its spot already, its sight clear, as once it has shown it: sent off on an earlier visit (`save.ts`). */
  place(time: number) {
    if (this.state !== 'waiting') return;
    this.state = 'placed';
    this.world.vacate(this.entity);
    this.entity.x = this.to.x;
    this.entity.y = this.to.y;
    this.world.occupy(this.entity);
    this.cleared = this.sight.length;
    this.body.zIndex = (this.to.y + FEET) * B;
    this.pose(time);
  }

  /** Its lines were closed: the view comes back to the player. */
  dismiss(time: number) {
    if (this.state !== 'talking') return;
    this.state = 'returning';
    this.back = time;
  }

  /** Seconds from take-off to its arrival over its spot, where it settles as the view eases out. */
  private get arrival() { return RISE + this.flight; }
  /** Seconds from take-off to its having settled, the view out: the fog starts clearing from it. */
  private get planted() { return this.arrival + OUT; }

  /**
   * What the camera frames while it shows: a point in world pixels it holds the view on (`hold` of the way from
   * the player's) and how fast that moves (world pixels a second), and how far it has eased out over its sight
   * (`out`), 0 to 1; null when it isn't showing.
   */
  shot(time: number): { x: number; y: number; vx: number; vy: number; hold: number; out: number } | null {
    if (this.state === 'waiting' || this.state === 'placed') return null;
    const t = time - this.at, out = smooth((t - this.arrival) / OUT);
    const back = this.state === 'returning' ? 1 - smooth((time - this.back) / BACK) : 1;
    // Over it as it flies (between its shadow and the orb); over its tile's middle, so its sight's square sits even
    // in the view, once out.
    const g = this.ground(t), y = lerp(g.y - this.height(t) / 2 - 0.3 * B, (this.to.y + 0.5) * B, out);
    // The shadow's speed along the flight: the derivative of its smoothstep.
    const u = this.state === 'showing' ? clamp((t - RISE) / this.flight, 0, 1) : 0, v = (6 * u * (1 - u) * B) / this.flight;
    return { x: g.x, y, vx: (this.to.x - this.from.x) * v, vy: (this.to.y - this.from.y) * v, hold: back, out: out * back };
  }

  /**
   * Once a frame outdoors. `free`: nothing else holds the screen, so it may speak. Returns `talk` when its lines are
   * due, and `done` once the view is back with the player.
   */
  update(time: number, free: boolean): 'talk' | 'done' | null {
    const t = time - this.at;
    let event: 'talk' | 'done' | null = null;
    if (this.state === 'showing') {
      // Cleared outward once it has settled, quick at first and slowing as the ring widens over more ground.
      const k = clamp((t - this.planted) / CLEAR, 0, 1), r = k > 0 ? (this.dist[this.dist.length - 1] + 0.5) * (1 - (1 - k) * (1 - k)) : -1;
      while (this.cleared < this.dist.length && this.dist[this.cleared] <= r) this.cleared++;
      if (k >= 1 && t >= this.planted + CLEAR + HOLD && free) {
        this.state = 'talking';
        this.entity.label = 'Ward';
        // Back among what stands, its tile clear of fog by now.
        this.body.zIndex = (this.to.y + FEET) * B;
        this.sorted.addChild(this.body);
        event = 'talk';
      }
    } else if (this.state === 'returning' && time - this.back >= BACK) {
      this.state = 'placed';
      event = 'done';
    }
    this.pose(time);
    return event;
  }

  /** Where its shadow is, `t` seconds after take-off, in world pixels. */
  private ground(t: number): Point {
    const tile = this.state === 'waiting' ? this.from : this.state === 'showing' ? null : this.to;
    if (tile) return { x: (tile.x + 0.5) * B, y: (tile.y + FEET) * B };
    const u = smooth((t - RISE) / this.flight);
    return { x: (lerp(this.from.x, this.to.x, u) + 0.5) * B, y: (lerp(this.from.y, this.to.y, u) + FEET) * B };
  }

  /**
   * How high it flies over where it rests, `t` seconds after take-off: up, across with a rise mid-way, and down as
   * the view eases out.
   */
  private height(t: number) {
    if (this.state !== 'showing') return 0;
    const air = smooth(t / RISE) - smooth((t - this.arrival) / OUT);
    return HOVER * air + ARC * Math.sin(Math.PI * clamp((t - RISE) / this.flight, 0, 1));
  }

  private pose(time: number) {
    const t = time - this.at, g = this.ground(t), h = this.height(t);
    // Its wings beat faster the higher it is, counted on so the beat doesn't jump as it quickens.
    const air = clamp(h / HOVER, 0, 1);
    this.beat += Math.max(0, time - this.last) / lerp(BEAT, FLAP, air);
    this.last = time;
    const frame = this.beats[Math.floor(this.beat + this.phase * this.beats.length) % this.beats.length].texture;
    if (this.wings.texture !== frame) this.wings.texture = frame;
    const bob = BOB * Math.sin((time / BOB_PERIOD + this.phase) * 2 * Math.PI);
    this.body.position.set(g.x, g.y - h - bob);
    this.shadow.position.set(g.x, g.y);
    // Smaller and fainter the higher it flies.
    this.shadow.scale.set(K * (1 - 0.35 * air));
    this.shadow.alpha = 1 - 0.45 * air;
  }
}

/**
 * The visualiser's orb, solid and shaded as a ball lit from `LIGHT`: its frame's shape (wherever it has any alpha),
 * each pixel a whole step of `ramp` (five, dark to light) by how its surface faces the light, the outline a step
 * darker, and the brightest step only as a highlight up to the west. The same size as the frame, so it keeps its anchor.
 */
function solidOrb(f: Frame, ramp: readonly number[] = RAMP): Texture {
  const px = atlasPixels(f), w = f.texture.source.width, { x: fx, y: fy, width, height } = f.texture.frame;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && px[((fy + y) * w + fx + x) * 4 + 3] > 0;
  let x0 = width, x1 = -1, y0 = height, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    if (inside(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, R = Math.max(x1 - x0 + 1, y1 - y0 + 1) / 2, r = new Raster(width, height);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (!inside(x, y)) continue;
    const nx = (x + 0.5 - cx) / R, ny = (y + 0.5 - cy) / R, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const lit = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
    // Lit faces 0 to 3 by steps, the outline a step down, and the highlight where it faces the light nearly square.
    let step = clamp(Math.round(0.4 + lit * 3), 0, 3);
    if (edgeOf(inside, x, y)) step = Math.max(0, step - 1);
    else if (lit > 0.93) step = 4;
    r.set(x, y, ramp[step]);
  }
  return r.texture();
}
