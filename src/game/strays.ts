import { Container, Sprite, type Texture } from 'pixi.js';
import { B } from './foliage';
import { FOOT_OFFSET, footSize, footTexture, PX } from './fx/pixel';
import { clamp, mixColor } from './noise';
import { middle, placeX } from './rooms/props';
import { heart } from './rooms/studio-props';
import { packTextures } from './sheet';
import { COATS, strayFrames } from './strays-art';
import { Tile, type Entity, type Point, type World } from './world';
import { mover } from './zorder';

/**
 * Stray cats asleep by the cave mouth, where BattleCats bank their gems. Each breathes and now and then flicks its
 * tail; E pets one, as the workshop's cat: it wakes a moment, blinks slow, purrs, swishes its tail and sends up three
 * hearts. When a fight starts near them (a spell cast, a camp woken) they start awake and bolt for the cave, bound by
 * bound, into the dark of its arch; once a cat's own spot has been out of sight a while, it is back there, asleep.
 */

/** The characters' art pixels a tile, and world pixels an art pixel. */
const P = 40, K = B / P;
/** Seconds a petting lasts (as the workshop cat's), a breath takes, and the startle before a cat bolts. */
const PET = 4.2, BREATH = 3.4, STARTLE = 0.28;
/** Tiles from a cat that a fight startles it, and from a cat bolting that startles the others. */
const SCARE = 7, CHAIN = 5;
/** Seconds a cat's spot must be out of sight before it is back, as a camp's tile before it returns. */
const RETURN = 10;
/** Seconds a bound takes per tile it covers (plus a little), and how high it rises per tile, in world pixels. */
const BOUND = 0.1, BOUND_BASE = 0.06, ARC = 0.16 * B;
/** The feet's place in a tile, as the characters'. */
const FEET = 0.72;

interface Frames { curled: Texture[][][]; bound: Texture[] }
let sheet: { coats: Record<string, Frames>; heart: Texture } | null = null;

/** Every coat's frames and the heart, on one sheet, so a cat changing frame never changes its batch. */
function frames() {
  if (sheet) return sheet;
  const names = Object.keys(COATS), art = names.map(n => strayFrames(COATS[n]));
  const curled = art.map(a => a.curled.map(w => w.map(b => b.map(r => r.texture()))));
  const bound = art.map(a => a.bound.map(r => r.texture()));
  const [c, b, [h]] = packTextures([curled, bound, [heart().texture()]]) as [Texture[][][][], Texture[][], Texture[]];
  sheet = { coats: Object.fromEntries(names.map((n, i) => [n, { curled: c[i], bound: b[i] }])), heart: h };
  return sheet;
}

type State = 'asleep' | 'startled' | 'bolting' | 'gone';

interface Stray {
  e: Entity;
  label: string;
  home: Point;
  frames: Frames;
  sprite: Sprite;
  shadow: Sprite;
  hearts: { s: Sprite; x: number; y: number; at: number; sway: number }[];
  state: State;
  /** Breath's phase; the next tail flick; when it was last petted. */
  phase: number;
  flickAt: number;
  pettedAt: number;
  /** When a fight will startle it (Infinity: none coming), and when it started. */
  alarmAt: number;
  since: number;
  /** Bolting: the points it bounds through (world pixels, feet), the bound under way, and its facing. */
  route: Point[];
  leg: number;
  facing: number;
  /** Gone: seconds its spot has been out of sight. */
  unseen: number;
}

export class Strays {
  private cats: Stray[] = [];
  /** The cave's doorstep, the tile its arch opens onto, and the arch's foot (world pixels), where a cat goes into the dark. */
  private doorstep: Point;
  private arch: Point;

  /**
   * @param refresh Called when a cat's prompt comes or goes, so the game can say what E does.
   */
  constructor(private world: World, entities: Entity[], den: Entity, sorted: Container, shadows: Container, private refresh: () => void) {
    const art = frames();
    this.doorstep = world.doorstep(den);
    this.arch = { x: (den.x + (den.w ?? 1) / 2) * B, y: (den.y + (den.h ?? 1)) * B + 2 * K };
    for (const e of entities) {
      const f = art.coats[e.coat ?? 'ginger'];
      const sprite = new Sprite(f.curled[0][0][0]);
      const w = sprite.texture.width, h = sprite.texture.height;
      sprite.anchor.set(middle(w) / w, (h - 1) / h);
      sorted.addChild(sprite);
      mover(sprite);
      const { rx, ry } = footSize(w), shadow = new Sprite(footTexture(rx, ry, 0.32));
      shadow.anchor.set(0.5);
      shadow.scale.set(PX);
      shadow.tint = 0x000000;
      shadows.addChild(shadow);
      const hearts = [0, 1, 2].map(k => {
        const s = new Sprite(art.heart);
        s.anchor.set(0.5, 1);
        s.scale.set(K);
        s.alpha = 0;
        sorted.addChild(s);
        return { s, x: 0, y: 0, at: -1e9, sway: k * 2.1 };
      });
      const cat: Stray = {
        e, label: e.label ?? 'Pet Cat', home: { x: e.x, y: e.y }, frames: f, sprite, shadow, hearts, state: 'asleep',
        phase: Math.random(), flickAt: 3 + Math.random() * 8, pettedAt: -1e9, alarmAt: Infinity, since: 0, route: [], leg: 0, facing: 1, unseen: 0,
      };
      this.cats.push(cat);
      this.settle(cat);
    }
  }

  /** Whether an entity is one of the strays. */
  owns(e: Entity) { return this.cats.some(c => c.e === e); }

  /** Pets the cat: it wakes a moment and purrs, and three hearts rise off it. Petted again while awake, it keeps purring. */
  pet(e: Entity, time: number) {
    const c = this.cats.find(c => c.e === e);
    if (!c || c.state !== 'asleep') return;
    const fresh = time - c.pettedAt > PET - 1;
    c.pettedAt = fresh ? time : time - 0.4;
    if (!fresh) return;
    // Over its head (the west end of the curled cat, mirrored with it), in world pixels.
    const head = { x: c.sprite.x + (8 - middle(c.sprite.texture.width)) * K * Math.sign(c.sprite.scale.x), y: c.sprite.y - 14 * K };
    c.hearts.forEach((h, k) => Object.assign(h, { x: head.x + (k - 1) * 6 * K, y: head.y - (k % 2) * 2 * K, at: time + 0.35 + k * 0.45 }));
  }

  /** A fight at a tile: every cat asleep near it startles in turn, nearest first. */
  disturb(at: Point, time: number, reach = SCARE) {
    for (const c of this.cats) {
      const d = Math.max(Math.abs(c.home.x - at.x), Math.abs(c.home.y - at.y));
      if (d > reach) continue;
      if (c.state === 'gone') { c.unseen = 0; continue; }
      if (c.state === 'asleep') c.alarmAt = Math.min(c.alarmAt, time + 0.06 + d * 0.04 + Math.random() * 0.12);
    }
  }

  /** `seen`: whether the player sees a tile (never, from a room). */
  update(dt: number, time: number, seen: (x: number, y: number) => boolean) {
    for (const c of this.cats) {
      if (c.state === 'asleep' && time >= c.alarmAt) this.startle(c, time);
      if (c.state === 'asleep') this.doze(c, time);
      else if (c.state === 'startled') {
        const t = (time - c.since) / STARTLE;
        if (t >= 1) this.bolt(c, time);
        else this.place(c, c.sprite.x, (c.home.y + FEET) * B, Math.sin(Math.PI * Math.min(1, t * 1.6)) * 3 * K, c.frames.curled[1][0][0]);
      } else if (c.state === 'bolting') this.bound(c, time);
      else {
        c.unseen = seen(c.home.x, c.home.y) ? 0 : c.unseen + dt;
        if (c.unseen >= RETURN && this.world.entityAt(c.home.x, c.home.y) < 0) this.settle(c);
      }
      this.updateHearts(c, time);
    }
  }

  /** Back on its spot, curled up asleep, with its prompt. */
  private settle(c: Stray) {
    c.state = 'asleep';
    c.alarmAt = Infinity;
    c.pettedAt = -1e9;
    c.e.label = c.label;
    this.world.occupy(c.e);
    c.sprite.alpha = c.shadow.alpha = 1;
    c.sprite.tint = 0xffffff;
    // On whole art pixels, an odd width on its middle pixel; curled with its head west unless flipped.
    const x = placeX((c.home.x + 0.5) * P, c.frames.curled[0][0][0].width) * K;
    c.facing = c.e.flip ? 1 : -1;
    this.place(c, x, (c.home.y + FEET) * B, 0, c.frames.curled[0][0][0]);
    this.refresh();
  }

  /** Asleep: breathing slow, a tail flick now and then; petted, awake a moment, purring. */
  private doze(c: Stray, time: number) {
    let breath = Math.sin(((time / BREATH) + c.phase) * Math.PI * 2) > 0.1 ? 1 : 0;
    let tail = 0;
    const since = time - c.flickAt;
    if (since > 0) {
      tail = since < 0.12 ? 1 : since < 0.42 ? 2 : since < 0.56 ? 1 : 0;
      if (since > 0.6) c.flickAt = time + 5 + Math.random() * 9;
    }
    const pet = time - c.pettedAt;
    let awake = false;
    if (pet < PET) {
      awake = pet > 0.18 && !(pet > 1.5 && pet < 1.85) && pet < 3.1;
      if (pet > 0.3 && pet < 3.6) breath = Math.floor(pet / 0.16) % 2;
      const swish = pet - 0.5;
      if (swish > 0 && swish < 1.6) { const u = swish % 0.8; tail = u < 0.15 ? 1 : u < 0.5 ? 2 : u < 0.65 ? 1 : 0; }
    }
    const t = c.frames.curled[awake ? 1 : 0][breath][tail];
    if (c.sprite.texture !== t) c.sprite.texture = t;
  }

  /** Eyes open and a jump where it lies: it gives up its spot and its prompt. */
  private startle(c: Stray, time: number) {
    c.state = 'startled';
    c.since = time;
    c.alarmAt = Infinity;
    c.pettedAt = -1e9;
    c.e.label = undefined;
    this.world.vacate(c.e);
    for (const h of c.hearts) { h.at = -1e9; h.s.alpha = 0; }
    this.refresh();
    // Its bolting startles the others near it.
    this.disturb(c.home, time, CHAIN);
  }

  /** Off for the cave: a route of bounds to its doorstep, then one into the arch. */
  private bolt(c: Stray, time: number) {
    const path = this.path(c.home, this.doorstep);
    c.route = [{ x: c.sprite.x, y: (c.home.y + FEET) * B }];
    if (path) {
      // Bounds of two tiles, the last one short if need be.
      for (let i = 2; i < path.length; i += 2) c.route.push(this.feet(path[i]));
      if ((path.length - 1) % 2) c.route.push(this.feet(path[path.length - 1]));
    }
    c.route.push({ ...this.arch });
    c.state = 'bolting';
    c.leg = 0;
    c.since = time;
  }

  /** The bound under way along the route: an arc, gathered at take-off and landing, stretched in the air. */
  private bound(c: Stray, time: number): void {
    const a = c.route[c.leg], b = c.route[c.leg + 1];
    const tiles = Math.hypot(b.x - a.x, b.y - a.y) / B, dur = BOUND_BASE + BOUND * Math.max(1, tiles);
    const t = clamp((time - c.since) / dur, 0, 1), last = c.leg + 2 === c.route.length;
    if (Math.abs(b.x - a.x) > 1) c.facing = Math.sign(b.x - a.x);
    const lift = Math.sin(Math.PI * t) * ARC * Math.min(2, tiles);
    const f = c.frames.bound[t > 0.18 && t < 0.82 ? 1 : 0];
    this.place(c, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, lift, f, true);
    // Into the arch's dark: fading and darkening over the last bound's second half.
    if (last) {
      const k = clamp((t - 0.35) / 0.65, 0, 1), fade = k * k * (3 - 2 * k);
      c.sprite.alpha = c.shadow.alpha = 1 - fade;
      c.sprite.tint = mixColor(0xffffff, 0x1a1820, fade);
    }
    if (t < 1) return;
    // The next bound starts when this one landed, not now, and is drawn at once, so the cat doesn't stand still most of
    // a frame between bounds.
    c.leg++;
    c.since += dur;
    if (c.leg + 1 < c.route.length) return this.bound(c, time);
    c.state = 'gone';
    c.unseen = 0;
    c.sprite.alpha = c.shadow.alpha = 0;
  }

  /** The cat's feet at (x, y) in world pixels, raised `lift` off the ground, on whole art pixels, drawn with `t`. */
  private place(c: Stray, x: number, y: number, lift: number, t: Texture, bounding = false) {
    if (c.sprite.texture !== t) {
      c.sprite.texture = t;
      const w = t.width, h = t.height;
      c.sprite.anchor.set(middle(w) / w, (h - 1) / h);
    }
    // `facing` is the way its head points: the curled cat is drawn with its head west, the bound's east.
    c.sprite.scale.set((bounding ? c.facing : -c.facing) * K, K);
    const px = Math.round(x / K) * K, py = Math.round(y / K) * K;
    c.sprite.position.set(px, Math.round((y - lift) / K) * K);
    c.sprite.zIndex = py;
    c.shadow.position.set(px + B * FOOT_OFFSET.x, py + B * FOOT_OFFSET.y);
    c.shadow.scale.set(PX * (1 - clamp(lift / B, 0, 0.5) * 0.6));
  }

  private feet(p: Point): Point { return { x: (p.x + 0.5) * B, y: (p.y + FEET) * B }; }

  /** The shortest walk between two tiles over open ground, past nothing standing but strays and the player. */
  private path(from: Point, to: Point): Point[] | null {
    const w = this.world, W = w.width, prev = new Int32Array(W * w.height).fill(-2);
    const open = (x: number, y: number) => {
      const t = w.at(x, y), id = w.entityAt(x, y);
      return (t === Tile.Ground || t === Tile.Bush) && (id < 0 || this.cats.some(c => c.e.id === id));
    };
    const start = from.y * W + from.x, goal = to.y * W + to.x;
    prev[start] = -1;
    for (let q = [start], i = 0; i < q.length && prev[goal] === -2; i++) {
      const n = q[i], x = n % W, y = (n / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const m = (y + dy) * W + x + dx;
        // No cutting a corner past something standing.
        if ((dx || dy) && open(x + dx, y + dy) && open(x + dx, y) && open(x, y + dy) && prev[m] === -2) { prev[m] = n; q.push(m); }
      }
    }
    if (prev[goal] === -2) return null;
    const out: Point[] = [];
    for (let n = goal; n >= 0; n = prev[n]) out.push({ x: n % W, y: (n / W) | 0 });
    return out.reverse();
  }

  /** The hearts rising off a petted cat, swaying, fading in and out. */
  private updateHearts(c: Stray, time: number) {
    for (const h of c.hearts) {
      const u = (time - h.at) / 1.8;
      if (u < 0 || u >= 1) { if (h.s.alpha) h.s.alpha = 0; continue; }
      const s = (v: number) => { const k = clamp(v, 0, 1); return k * k * (3 - 2 * k); };
      h.s.position.set(Math.round(h.x / K + Math.sin(u * 5 + h.sway) * 1.5) * K, Math.round(h.y / K - 18 * s(u)) * K);
      h.s.zIndex = c.sprite.zIndex + 1;
      h.s.alpha = s(u / 0.15) * (1 - s((u - 0.6) / 0.4));
    }
  }
}
