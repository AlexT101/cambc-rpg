import { Container, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import { facets, glintFrames } from '../fx/glints';
import { bayer, glowTexture, pixelTexture, setPixel } from '../fx/pixel';
import { hash, valueNoise } from '../noise';
import { canvasTexture, edgeOf, ellipseRows, inEllipse, type Raster } from '../pixelart';
import { Tile, World, type Entity } from '../world';
import { AH, AW, cavePlan, H, MOUTH, P, paintCave, paintMouth, rubble, stalagmite, W, type CaveArt, type Plan, type Pt } from './cavern';
import type { RoomContext, RoomScene } from './index';
import { fireTexture, FIRE_DEEP, FIRE_HOT, flicker, Night, type FireLight, type LitBody } from './night';
import { CAT_PLAQUE, catStatue } from './mementos';
import { flameFrames, middle, placeX, torch } from './props';
import { packTextures } from '../sheet';

/**
 * The cave under the mesa, where BattleCats bank their gems: a chamber of packed earth under a roof of rock, an apse at
 * its back where their altar stands between two torches, gems and gold still in the walls, and a tunnel down from the
 * mouth. It is always dark: a light map over it (`night.ts`) takes the light from its torches, the clusters at the
 * walls' feet, the gems in the faces, a shaft of daylight through a break in the roof onto the middle of the floor,
 * and the day at the tunnel's foot. Mined clusters go dark, so the cave darkens as a fight goes on.
 */

/** World pixels an art pixel; a character pixel. */
const PX = B / P, CPX = B / 40;

/**
 * Light, in the light map's units (1 lights a surface fully): `power` at the source's own point, falling to half at
 * `half` art pixels, gone by `reach`, in `color`. A light at `z` art pixels up lights faces turned toward it more.
 */
interface Light { x: number; gy: number; z: number; power: number; half: number; reach: number; color: number[] }
const TORCH = { power: 1.1, half: 46, reach: 170 };
const DAY = [0.86, 0.92, 1], SHAFT = [1, 0.95, 0.83], ALTAR = [0.68, 0.58, 1], PINK = [1, 0.5, 0.92], GOLDEN = [1, 0.74, 0.36];
/** The cave's ambient at full share: a cool, dim slate, its blue kept near its green so torchlight over it stays warm. */
const AMBIENT = [0.4, 0.42, 0.5];
/** A torch's flickering pool, tiles, and how strong. */
const POOL = { rx: 3, ry: 2.3, alpha: 0.42 };
/** A cluster's light while it stands: its pool's radii in tiles and strength. */
const CLUSTER = { gem: { rx: 1.7, ry: 1.15, alpha: 0.5, color: 0xff6fdc }, gold: { rx: 1.4, ry: 0.95, alpha: 0.4, color: 0xffb24a } };
/** The shaft: how bright its pool, its radius in tiles, and the beam's own strength over the dark. */
const SHAFT_POWER = 0.95, SHAFT_R = 3.4, BEAM_ALPHA = 0.11;
/** The floor's foreshortening under the shaft: its pool's and the beam's footprint's height over width. */
const SHAFT_FLAT = 0.8;
/** Light on a tile under which a body standing there can't be made out. */
export const DARK = 0.3;
/** Seconds rubble lies before it crumbles; a rock's fall at the end of its warning. */
const RUBBLE_LIFE = 12, FALL = 0.22;
/** The tile left clear under the shaft, where the memento of the fight stands. */
export const MEMENTO: Pt = { x: 20, y: 14 };
/**
 * Seconds from the win to the memento's fall (once the victory banner has cleared), the grit's lead before it, the
 * fall, and how far above the floor it starts, tiles: from the break in the roof.
 */
const PRIZE_AFTER = 6.2, PRIZE_LEAD = 1, PRIZE_FALL = 0.55, PRIZE_HEIGHT = 8;

export interface CaveScene extends RoomScene {
  readonly plan: Plan;
  /** Light on a tile now: under DARK it hides what stands there. */
  lux(x: number, y: number): number;
  /** Prism's gems, glowing round her: where (world pixels) and how strongly, 0 to 1. */
  glow(at: { x: number; y: number } | null, strength: number): void;
  /** A pair of eyes in the dark at a world point, or none. */
  eyes(at: { x: number; y: number } | null): void;
  /** Rock comes down on a tile in `seconds`: its shadow gathers, then it lands; `stay` leaves a heap that blocks walking and sight. */
  rock(tile: Pt, seconds: number, stay: boolean): void;
  /** The roof shakes: dust and grit fall all over. */
  quake(strength: number): void;
  /** For testing: the light map on (as always) or off, to see the art as painted. */
  lights(on: boolean): void;
}

export function caveWorld(): World {
  const plan = cavePlan(), w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, plan.floor[y * W + x] ? Tile.Ground : Tile.Wall);
  for (const p of plan.pillars) w.set(p.x, p.y, Tile.Wall);
  w.add({ sprite: 'altar', x: plan.altar.x, y: plan.altar.y });
  for (const p of plan.posts) w.add({ sprite: 'torch', x: p.x, y: p.y });
  w.exits.push({ x0: plan.exit.x0, y0: plan.exit.y, width: plan.exit.width, height: 1 });
  w.landmarks.altar = plan.altar;
  return w;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * The lights that never move, baked once over the art: each pixel takes each light by its distance from the light's
 * point to the surface's own point (on the ground or up a face) and by how far the surface turns toward it, cut into
 * dithered steps on the art's grid. Light that falls from above (the shaft, the day at the mouth) takes no turning.
 */
function bakeWash(art: CaveArt, lights: Light[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = AW; c.height = AH;
  // Read back more than once (the light per tile, the night's overlay): kept on the CPU, where readbacks are cheap.
  const ctx = c.getContext('2d', { willReadFrequently: true })!, img = ctx.createImageData(AW, AH), d = img.data, steps = 22;
  // A light reaches no pixel further from it across than its reach, as a distance is no less than that.
  const near = Array.from({ length: AW }, (_, px) => lights.filter(l => Math.abs(l.x - px) <= l.reach));
  for (let sy = 0; sy < AH; sy++) for (let px = 0; px < AW; px++) {
    const i = sy * AW + px, j = i * 4, gy = art.groundY[i];
    d[j + 3] = 255;
    if (gy < 0) continue;
    const z = art.z[i], nx = art.normal[i * 3], ny = art.normal[i * 3 + 1], nz = art.normal[i * 3 + 2];
    let r = 0, g = 0, b = 0;
    for (const l of near[px]) {
      // Light from far overhead falls by its distance across the ground only.
      const dy = l.gy - gy;
      if (Math.abs(dy) > l.reach) continue;
      const dx = l.x - px, dz = l.z - z, dist = l.z > 100 ? Math.hypot(dx, dy) : Math.hypot(dx, dy, dz);
      if (dist > l.reach) continue;
      const fall = (1 / (1 + (dist / l.half) ** 2)) * smooth((l.reach - dist) / (l.reach * 0.35));
      const turn = l.z > 100 ? 0.75 + 0.25 * nz : 0.5 + 0.5 * Math.max(0, (nx * dx + ny * dy + nz * dz) / (dist || 1));
      const v = l.power * fall * turn;
      r += v * l.color[0]; g += v * l.color[1]; b += v * l.color[2];
    }
    // Whole steps of the brightest channel, dithered at each seam; the hue kept.
    const m = Math.max(r, g, b);
    if (m <= 0) continue;
    const q = Math.max(0, Math.floor(Math.min(1, m) * steps + bayer(px, sy) - 0.5)) / steps, k = q / m;
    d[j] = Math.round(255 * r * k); d[j + 1] = Math.round(255 * g * k); d[j + 2] = Math.round(255 * b * k);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** A ripple's frames: a ring of art pixels widening on still water, the filled ellipse's edge so it never breaks. */
function rippleFrames(): Texture[] {
  return [3, 5, 7, 9].map(rx => {
    const w = rx * 2 + 1, h = Math.max(3, Math.round(w * 0.4) | 1), rows = ellipseRows(w, h);
    return pixelTexture(w, h, img => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
        if (edgeOf((i, j) => inEllipse(rows, w, h, i, j), x, y)) setPixel(img, x, y, 0xffffff, y < h / 2 ? 255 : 150);
    });
  });
}

/**
 * A beam of daylight `w` art pixels across, falling straight down `len` rows to the middle of where it lands: a core
 * and a dithered edge, fading in from the top. Its foot is the near half of its footprint on the floor, an ellipse
 * squashed by `SHAFT_FLAT`, so it ends on the floor rather than in a flat cut.
 */
function shaftTexture(w: number, len: number): Texture {
  const ry = (w / 2) * SHAFT_FLAT, fade = ry * 0.7;
  return pixelTexture(w, len + Math.ceil(ry), img => {
    for (let y = 0; y < len + ry; y++) for (let x = 0; x < w; x++) {
      // Three flat bands across it, dithered only for a pixel at each seam; down its length, flat steps fading in.
      const dx = (x + 0.5 - w / 2) / (w / 2);
      const across = Math.abs(dx) + (bayer(x, y) - 0.5) * 0.12;
      const level = across < 0.42 ? 3 : across < 0.72 ? 2 : across < 0.95 ? 1 : 0;
      const along = Math.min(1, Math.ceil(Math.min(1, (y / len) * 1.8) * 6) / 6);
      // Rows left above the foot's edge in this column, dithered a pixel as the seams are; flat steps fading out.
      const above = len + ry * Math.sqrt(Math.max(0, 1 - dx * dx)) - (y + 0.5) + (bayer(x, y) - 0.5) * 2;
      const foot = Math.ceil(Math.max(0, Math.min(1, above / fade)) * 4) / 4;
      if (level > 0 && foot > 0) setPixel(img, x, y, 0xffffff, Math.round(along * foot * [0, 70, 150, 255][level]));
    }
  });
}

export function buildCave(ctx: RoomContext): CaveScene {
  const { atlases, ground, sorted, shadows, over, world } = ctx;
  const t0 = performance.now();
  const plan = cavePlan(), art = paintCave(plan);
  const base = new Sprite(canvasTexture(art.base));
  base.scale.set(PX);
  ground.addChild(base);

  /** A raster standing with its foot's middle at art pixel (x, foot). */
  const stand = (r: Raster, x: number, foot: number, z = foot * PX) => {
    const s = new Sprite(r.texture());
    s.anchor.set(middle(r.w) / r.w, (r.h - 1) / r.h);
    s.scale.set(PX);
    s.position.set(placeX(x, r.w) * PX, foot * PX);
    s.zIndex = z;
    sorted.addChild(s);
    return s;
  };
  /** A soft dark pool on the ground under something standing, cast toward the east. */
  const footShadow = (x: number, y: number, rx: number, ry: number, alpha: number) => {
    const s = new Sprite(glowTexture(rx, ry, 3, 1.1));
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.tint = 0x050407;
    s.alpha = alpha;
    s.position.set((x + 0.5) * PX, (y + 0.5) * PX);
    shadows.addChild(s);
  };

  // ------------------------------------------------ stalagmites
  plan.pillars.forEach((p, n) => {
    const r = stalagmite(23 + 2 * (n % 2), 34 + ((n * 7) % 9), 50 + n), foot = (p.y + 1) * P - 2;
    stand(r, (p.x + 0.5) * P, foot);
    footShadow((p.x + 0.5) * P + 3, foot - 2, 12, 5, 0.55);
  });
  // Small ones crowding the walls' feet, on rock, out of the way.
  {
    let n = 0;
    for (let ty = 2; ty < H - 6 && n < 22; ty++) for (let tx = 2; tx < W - 2 && n < 22; tx++) {
      if (plan.floor[ty * W + tx] || !plan.floor[(ty + 1) * W + tx] || hash(tx, ty, 71) > 0.2) continue;
      const below = (ty + 1) * W + tx;
      if (plan.gems.concat(plan.gold).some(g => g.y * W + g.x === below) || Math.abs(tx - plan.altar.x) < 3) continue;
      const r = stalagmite(11 + 2 * Math.floor(hash(tx, ty, 72) * 3), 12 + Math.floor(hash(tx, ty, 73) * 12), tx * 31 + ty);
      stand(r, (tx + 0.25 + hash(tx, ty, 74) * 0.5) * P, (ty + 1) * P + 1);
      n++;
    }
  }

  // ------------------------------------------------ the altar
  // Floating over its tile as it does outdoors, its shadow on the ground under it.
  const altarFrame = atlases.sprite('characters', 'altar', 0), altar = new Sprite(altarFrame.texture);
  altar.anchor.set(altarFrame.anchorX / altarFrame.width, altarFrame.anchorY / altarFrame.height);
  altar.scale.set(CPX);
  const altarX = Math.round(((plan.altar.x + 0.5) * B) / CPX) * CPX, altarY = Math.round(((plan.altar.y + 0.62) * B) / CPX) * CPX;
  altar.position.set(altarX, altarY);
  altar.zIndex = (plan.altar.y + 0.72) * B;
  sorted.addChild(altar);
  footShadow((plan.altar.x + 0.5) * P, (plan.altar.y + 0.8) * P, 7, 3, 0.45);
  const altarPoints = facets(altarFrame);

  // ------------------------------------------------ light
  const lights: Light[] = [];
  // Torches on posts either side of the altar, and in sconces on the faces of the bays round the chamber.
  const fires: { flame: Sprite; frames: Texture[]; x: number; y: number; gx: number; gy: number; seed: number; lamp: ReturnType<Night['lamp']> | null; flick: number }[] = [];
  const poolTex = fireTexture(Math.round(POOL.rx * P), Math.round(POOL.ry * P));
  const sconces: Pt[] = [];
  // A sconce on the face above a bay's back: the face's lip found up the column from the floor's edge.
  for (const [tx, ty] of [[7, 10], [29, 7], [34, 16], [11, 20]]) {
    let y = ty;
    while (y > 0 && plan.floor[(y - 1) * W + tx]) y--;
    sconces.push({ x: (tx + 0.5) * P, y: y * P });
  }
  const torchFrames = (seed: number) => packTextures(flameFrames(8, seed, 7, 10).map(r => r.texture()));
  const addFire = (x: number, top: number, gy: number, z: number, seed: number) => {
    const frames = torchFrames(seed), flame = new Sprite(frames[0]);
    flame.anchor.set(middle(7) / 7, 1);
    flame.scale.set(PX);
    flame.position.set(placeX(x, 7) * PX, top * PX);
    flame.zIndex = z + 0.1;
    sorted.addChild(flame);
    fires.push({ flame, frames, x: placeX(x, 7) * PX, y: top * PX, gx: x * PX, gy: gy * PX, seed, lamp: null, flick: 1 });
    lights.push({ x, gy, z: gy - top + 4, ...TORCH, color: FIRE_DEEP.map((v, k) => (v + FIRE_HOT[k]) / 2) });
  };
  {
    const post = torch(16, false);
    plan.posts.forEach((p, n) => {
      const foot = (p.y + 1) * P - 5, x = (p.x + 0.5) * P;
      stand(post, x, foot);
      footShadow(x + 2, foot - 1, 5, 2, 0.5);
      addFire(x, foot - post.h + 2, foot, foot * PX, 30 + n);
    });
    const sconce = torch(7, true);
    sconces.forEach((s, n) => {
      const top = s.y - 26;
      const sp = new Sprite(sconce.texture());
      sp.anchor.set(middle(sconce.w) / sconce.w, 0);
      sp.scale.set(PX);
      sp.position.set(placeX(s.x, sconce.w) * PX, top * PX);
      ground.addChild(sp);
      addFire(s.x, top + 2, s.y + 2, s.y * PX - B, 40 + n);
    });
  }
  // The shaft's pool on the floor, the day at the tunnel's foot, and the altar's violet.
  const sx = (plan.shaft.x + 0.5) * P, sy = (plan.shaft.y + 0.5) * P;
  lights.push({ x: sx, gy: sy, z: 400, power: SHAFT_POWER, half: SHAFT_R * P * 0.62, reach: SHAFT_R * P * 1.5, color: SHAFT });
  lights.push({ x: 19.8 * P, gy: AH + 10, z: 400, power: 0.9, half: 2.4 * P, reach: 6.5 * P, color: DAY });
  lights.push({ x: (plan.altar.x + 0.5) * P, gy: (plan.altar.y + 0.6) * P, z: 18, power: 0.5, half: 30, reach: 90, color: ALTAR });
  // The gems and gold in the faces, each a little light of its own.
  for (const v of art.veins) lights.push({ x: v.x, gy: art.groundY[v.y * AW + v.x] + 3, z: art.z[v.y * AW + v.x], power: v.kind === 'gem' ? 0.34 : 0.22, half: 10, reach: 34, color: v.kind === 'gem' ? PINK : GOLDEN });
  const wash = bakeWash(art, lights);
  const night = new Night(
    ctx.renderer, art.ambient, wash, PX,
    { always: atlases.sprite('characters', 'prism', 0).texture.source, grey: atlases.sprite('effects', 'smoke', 0).texture.source }, AMBIENT,
  );
  night.set(true, true);
  for (const f of fires) {
    f.lamp = night.lamp(poolTex, f.frames[0]);
    f.lamp.core!.anchor.copyFrom(f.flame.anchor);
    f.lamp.core!.position.set(Math.round(f.x / PX), Math.round(f.y / PX));
  }
  // The clusters' light, while they stand; Prism's, as she carries gems.
  // A falling rock's shadow and a heap's, shared by every one.
  const rockShadeTex = glowTexture(11, 5, 3, 1.1), heapShadowTex = glowTexture(13, 5, 3, 1.1);
  const clusterTex = { gem: glowTexture(Math.round(CLUSTER.gem.rx * P), Math.round(CLUSTER.gem.ry * P), 5, 1.4), gold: glowTexture(Math.round(CLUSTER.gold.rx * P), Math.round(CLUSTER.gold.ry * P), 5, 1.4) };
  const clusterLights = [...plan.gems.map(t => ({ t, kind: 'gem' as const })), ...plan.gold.map(t => ({ t, kind: 'gold' as const }))].map(({ t, kind }, n) => {
    const l = night.lamp(clusterTex[kind]);
    l.pool.tint = CLUSTER[kind].color;
    l.pool.position.set(Math.round((t.x + 0.5) * P), Math.round((t.y + 0.55) * P));
    l.pool.alpha = 0;
    return { t, kind, l, on: 0, phase: n * 1.3 };
  });
  const prismLamp = night.lamp(glowTexture(Math.round(2.6 * P), Math.round(1.9 * P), 6, 1.5));
  prismLamp.pool.tint = 0xff7ae0;
  prismLamp.pool.alpha = 0;
  let glowAt: { x: number; y: number } | null = null, glowPower = 0, glowShown = 0;

  // The light per tile, for what the dark hides: the baked lights and ambient at the tile's middle, read once.
  const staticLux = new Float32Array(W * H);
  {
    const d = wash.getContext('2d')!.getImageData(0, 0, AW, AH).data;
    for (let ty = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++) {
      let sum = 0, n = 0;
      for (let j = 6; j < P; j += 6) for (let i = 4; i < P; i += 6) {
        const k = (((ty * P + j) * AW) + tx * P + i) * 4;
        sum += Math.max(d[k], d[k + 1], d[k + 2]) / 255; n++;
      }
      staticLux[ty * W + tx] = sum / n;
    }
  }

  const effects = new Container();
  over.addChild(night.overlay, night.effects, effects);
  // The shaft itself, over the dark, from the roof's break down onto its pool; dust turning in it.
  const beamLen = 182, beam = new Sprite(shaftTexture(36, beamLen));
  beam.scale.set(PX);
  beam.tint = 0xfff2d2;
  beam.blendMode = 'add';
  beam.position.set(Math.round(sx - 18) * PX, Math.round(sy - beamLen) * PX);
  effects.addChild(beam);
  const motes = Array.from({ length: 16 }, () => {
    const s = new Sprite(Texture.WHITE);
    s.setSize(PX, PX);
    s.tint = 0xfff6dc;
    s.blendMode = 'add';
    effects.addChild(s);
    return { s, u: Math.random(), v: Math.random(), phase: Math.random() * 6.3, speed: 0.012 + Math.random() * 0.014 };
  });

  // Glints on the gems and gold in the faces: a star now and then on a crystal's tip.
  const glint = { gem: glintFrames(0xffc4f0), gold: glintFrames(0xfff0b0), altar: glintFrames(0xe8d4ff) };
  let altarGlint = 1;
  const glinters = art.veins.map(v => ({ v, next: Math.random() * 4 }));
  const live: { s: Sprite; frames: Texture[]; age: number }[] = [];

  // Drips from the roof into the pools, and a ripple where each lands.
  const ripples = packTextures(rippleFrames());
  const drips: { s: Sprite; x: number; y: number; t: number; fall: number; ring: Sprite | null; age: number }[] = [];
  let nextDrip = 1;

  // Falling rock: a shadow gathering on the tile, a rock dropping onto it at the end, dust, and maybe a heap.
  const rockTex = atlases.sprite('effects', 'golem-rock', 0);
  const heaps = new Map<string, { s: Sprite; shadow: Sprite; until: number; tile: Pt; fade: number }>();
  const falls: { tile: Pt; t: number; at: number; stay: boolean; shade: Sprite; rock: Sprite }[] = [];
  const dust: { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number }[] = [];
  const puff = (x: number, y: number, n: number, spread: number) => {
    for (let k = 0; k < n; k++) {
      const s = new Sprite(Texture.WHITE);
      s.setSize(PX * (1 + (k % 2)), PX * (1 + (k % 2)));
      s.tint = 0x8a7b6c;
      effects.addChild(s);
      const a = Math.random() * Math.PI * 2;
      dust.push({ s, x, y, vx: Math.cos(a) * spread * (0.4 + Math.random()), vy: Math.sin(a) * spread * 0.5 - B * 0.2, age: 0, life: 0.5 + Math.random() * 0.5 });
    }
  };
  const heapTex = [0, 1, 2].map(k => rubble(90 + k).texture());

  // Eyes in the dark: two art pixels each, hot in their middles, in a faint glow of their own.
  const eyeTex = pixelTexture(6, 1, img => { for (const [x, c] of [[0, 0xd9893c], [1, 0xffdc8a], [4, 0xffdc8a], [5, 0xd9893c]] as const) setPixel(img, x, 0, c); });
  const eyeSprite = new Sprite(eyeTex), eyeGlow = new Sprite(glowTexture(7, 3, 3, 1.2));
  eyeSprite.anchor.set(0.5, 0.5);
  eyeSprite.scale.set(PX);
  eyeSprite.alpha = 0;
  eyeGlow.anchor.set(0.5);
  eyeGlow.scale.set(PX);
  eyeGlow.tint = 0xffa040;
  eyeGlow.blendMode = 'add';
  eyeGlow.alpha = 0;
  effects.addChild(eyeGlow, eyeSprite);
  let eyesAt: { x: number; y: number } | null = null, eyePos = { x: 0, y: 0 }, eyesShown = 0, blinkAt = 0;

  // ------------------------------------------------ the memento
  // A cat in black stone falls down the shaft onto the floor under it once BattleCats are beaten: grit trickles down
  // the beam and its shadow gathers, then it drops, lands with a quake, and its gem eyes light themselves.
  const cat = catStatue(), cw = cat.carving.w, ch = cat.carving.h;
  const catFrames = packTextures(cat.carving.shineFrames().map(r => r.texture()));
  const catSprite = new Sprite(catFrames[0]);
  catSprite.anchor.set(cat.ax / cw, cat.ay / ch);
  catSprite.scale.set(PX);
  const catX = placeX((MEMENTO.x + 0.5) * P, cw) * PX, catFoot = ((MEMENTO.y + 1) * P - 3) * PX;
  catSprite.position.set(catX, catFoot);
  catSprite.zIndex = catFoot;
  catSprite.visible = false;
  sorted.addChild(catSprite);
  // Its shadow: the plinth's footprint, a firm core with a dithered edge.
  const catShade = new Sprite(glowTexture(Math.round(cw * 0.55), 8, 4, 0.55));
  catShade.anchor.set(0.5);
  catShade.scale.set(PX);
  catShade.tint = 0x000000;
  catShade.alpha = 0;
  catShade.position.set(catX + PX, catFoot - 3 * PX);
  shadows.addChild(catShade);
  // Its eyes and throat light themselves over the dark, with a faint pink pool at the face.
  const gems = pixelTexture(cw, ch, img => { for (const [x, y] of [...cat.eyes, cat.gem]) setPixel(img, x, y, cat.carving.ramps[4][cat.carving.step[y * cw + x]]); });
  const catLamp = night.lamp(glowTexture(14, 8, 4, 1.5), gems);
  catLamp.pool.tint = 0xff6fdc;
  catLamp.pool.alpha = 0;
  catLamp.core!.anchor.copyFrom(catSprite.anchor);
  catLamp.core!.visible = false;
  // For the torches' shadows: the light map casts characters' frames, at 40 pixels a tile, so its silhouette scaled up to that.
  const catFrame = (() => {
    const k = 40 / P, c = document.createElement('canvas'), src = cat.carving.raster().canvas();
    c.width = Math.round(cw * k); c.height = Math.round(ch * k);
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.drawImage(src, 0, 0, c.width, c.height);
    return { texture: canvasTexture(c), width: c.width, height: c.height, anchorX: cat.ax * k, anchorY: cat.ay * k };
  })();
  const grit: { s: Sprite; x: number; y: number; vy: number; floor: number }[] = [];
  const smokeFrames = [0, 1, 2, 3].map(r => atlases.sprite('effects', 'smoke', r));
  const landDust: { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; base: number }[] = [];
  let prizeAt = -1, fellAt = -1, catLanded = -1, catShine = Infinity, catGlint = Infinity, onCatLanded: (() => void) | null = null;

  let quakeUntil = 0, quakePower = 0, wonAt = -1, lit = true;
  const reset = () => {
    for (const [, h] of heaps) { h.s.destroy(); h.shadow.destroy(); if (world.isWall(h.tile.x, h.tile.y)) world.set(h.tile.x, h.tile.y, Tile.Ground); }
    heaps.clear();
    for (const f of falls) { f.shade.destroy(); f.rock.destroy(); }
    falls.length = 0;
    eyesAt = null;
    glowAt = null;
    glowPower = 0;
  };

  const scene: CaveScene = {
    plan,
    entry: { ...plan.entry, facing: 1 },
    camera: {
      hold: { x0: 20 * B, y0: 9 * B, x1: 20 * B, y1: 23 * B },
      margin: 3 * B,
      bounds: { x0: 0, y0: 0, x1: W * B, y1: H * B },
    },
    // The boss keeps to the chamber, out of the tunnel.
    arena: (_x, y) => y < plan.exit.y - 7,
    effectLayer: () => night.effects,
    fighterFilter: () => (lit ? night.lift : null),
    darkness: () => (lit ? night.level : 0),
    sight: true,
    lux(x, y) {
      let v = staticLux[y * W + x] ?? 0;
      for (const c of clusterLights) {
        const d = Math.hypot(c.t.x - x, (c.t.y - y) * 1.3);
        v += c.on * CLUSTER[c.kind].alpha * Math.max(0, 1 - d / (CLUSTER[c.kind].rx + 0.5));
      }
      if (glowAt) v += glowShown * 0.9 * Math.max(0, 1 - Math.hypot(glowAt.x / B - 0.5 - x, glowAt.y / B - 0.7 - y) / 3);
      return v;
    },
    glow(at, strength) { glowAt = at; glowPower = strength; },
    eyes(at) { eyesAt = at; },
    rock(tile, seconds, stay) {
      const shade = new Sprite(rockShadeTex);
      shade.anchor.set(0.5);
      shade.scale.set(PX);
      shade.tint = 0x000000;
      shade.alpha = 0;
      shade.position.set((tile.x + 0.5) * B, (tile.y + 0.72) * B);
      shadows.addChild(shade);
      const rock = new Sprite(rockTex.texture);
      rock.anchor.set(rockTex.anchorX / rockTex.width, rockTex.anchorY / rockTex.height);
      rock.scale.set(CPX * 1.6);
      rock.visible = false;
      sorted.addChild(rock);
      falls.push({ tile, t: 0, at: Math.max(FALL, seconds), stay, shade, rock });
    },
    quake(strength) { quakeUntil = ctx.time() + 1.2; quakePower = strength; ctx.shake(0.06 + strength * 0.1); },
    lights(on) { lit = on; night.set(on, true); night.overlay.visible = on; effects.visible = on; },
    reset,
    trophy() { if (wonAt < 0) { wonAt = ctx.time(); prizeAt = wonAt + PRIZE_AFTER; } },
    focus() {
      // Eased onto the cat's middle as the grit starts to fall, held while it lands and settles, then eased back.
      const t = ctx.time(), since = catLanded < 0 ? -1 : t - catLanded;
      if (fellAt < 0 || since > 3.4) return null;
      const weight = since < 1.8 ? smooth((t - fellAt) / 0.9) : 1 - smooth((since - 1.8) / 1.6);
      // The camera aims 0.4 tiles above a focus, as above the player's feet.
      return { x: catX, y: catFoot - ch * PX * 0.5 + B * 0.4, weight };
    },
    update({ dt, time, view }) {
      // The fighters' shadows run from the torches and gather under them in the shaft.
      const bodies: LitBody[] = ctx.bodies().filter(b => b.fighter);
      if (catLanded >= 0) bodies.push({ frame: catFrame, x: catX, y: catFoot, alpha: 1, flip: 1, fighter: true });
      const sources: FireLight[] = [];
      for (const f of fires) {
        f.flick = flicker(time, f.seed);
        sources.push({ gx: f.gx, gy: f.gy, power: f.flick * 0.7, flick: f.flick });
      }
      // After the win, the day through the roof swells and holds a little brighter.
      const won = wonAt < 0 ? 0 : smooth((time - wonAt - 1) / 4);
      if (lit) night.update(dt, bodies, sources, 1 + 0.25 * won, (x, y) => 2.2 * Math.max(0, 1 - Math.hypot(x / PX - sx, (y / PX - sy) / SHAFT_FLAT) / (SHAFT_R * P)));
      for (const f of fires) {
        f.flame.texture = f.frames[Math.floor(time * 9 + f.seed * 3) % f.frames.length];
        if (!f.lamp) continue;
        f.lamp.pool.alpha = POOL.alpha * f.flick;
        f.lamp.pool.scale.set(1 + 0.35 * (f.flick - 1));
        const jx = Math.round((valueNoise(time * 2.7, f.seed, 47) - 0.5) * 2.4), jy = Math.round((valueNoise(time * 2.3, f.seed, 53) - 0.5) * 1.4);
        f.lamp.pool.position.set(Math.round(f.gx / PX) + jx, Math.round(f.gy / PX) - 4 + jy);
        f.lamp.core!.texture = f.flame.texture;
        f.lamp.core!.scale.set(1);
      }
      // A cluster's light goes out as it's broken and comes back with it.
      for (const c of clusterLights) {
        const id = world.entityAt(c.t.x, c.t.y), here = id >= 0 && (world.entities[id].sprite === 'gem-cluster' || world.entities[id].sprite === 'gold-cluster');
        c.on += ((here ? 1 : 0) - c.on) * Math.min(1, dt * 3);
        c.l.pool.alpha = CLUSTER[c.kind].alpha * c.on * (0.88 + 0.12 * Math.cos(time * 2.1 + c.phase));
      }
      glowShown += ((glowAt ? glowPower : 0) - glowShown) * Math.min(1, dt * 2.5);
      if (glowAt) prismLamp.pool.position.set(Math.round(glowAt.x / PX), Math.round(glowAt.y / PX));
      prismLamp.pool.alpha = 0.55 * glowShown;
      prismLamp.pool.scale.set(0.55 + 0.45 * glowShown);

      // The shaft breathes as clouds pass far overhead; dust turns slowly in it.
      const k = 0.8 + 0.3 * valueNoise(time * 0.13, 5, 91) + 0.5 * won;
      // The falling cat blocks the shaft: its beam dims until the cat stands, so the shadow it throws reads.
      const blocked = fellAt < 0 ? 0 : catLanded < 0 ? smooth((time - fellAt) / PRIZE_LEAD) : Math.max(0, 1 - (time - catLanded) / 0.8);
      beam.alpha = BEAM_ALPHA * k * (1 - 0.55 * blocked);
      for (const m of motes) {
        m.v = (m.v + dt * m.speed) % 1;
        const across = ((m.u + Math.sin(time * 0.6 + m.phase) * 0.1 + 1) % 1) * 30 + 3;
        m.s.position.set(Math.round(sx - 18 + across) * PX, Math.round(sy - beamLen + m.v * beamLen) * PX);
        m.s.alpha = 0.3 * Math.sin(Math.PI * m.v) * (0.6 + 0.4 * Math.sin(time * 2.1 + m.phase * 3)) * k;
      }

      altar.position.y = altarY - Math.round((0.05 * B * (1 + Math.cos(time * 1.6))) / CPX) * CPX;
      if (time >= altarGlint && altarPoints.length) {
        altarGlint = time + 1.8 + Math.random() * 3;
        const [gx, gy] = altarPoints[Math.floor(Math.random() * altarPoints.length)], s = new Sprite(glint.altar[0]);
        s.anchor.set(0.5);
        s.scale.set(CPX);
        s.blendMode = 'add';
        s.position.set(altar.position.x + (gx + 0.5) * CPX, altar.position.y + (gy + 0.5) * CPX);
        effects.addChild(s);
        live.push({ s, frames: glint.altar, age: 0 });
      }
      // Glints.
      for (const g of glinters) {
        const x = g.v.x * PX, y = g.v.y * PX;
        if (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1) continue;
        g.next -= dt;
        if (g.next > 0) continue;
        g.next = 2 + Math.random() * 4;
        const p = g.v.points[Math.floor(Math.random() * g.v.points.length)], s = new Sprite(glint[g.v.kind][0]);
        s.anchor.set(0.5);
        s.scale.set(PX * 0.62);
        s.blendMode = 'add';
        s.position.set((p.x + 0.5) * PX, (p.y + 0.5) * PX);
        effects.addChild(s);
        live.push({ s, frames: glint[g.v.kind], age: 0 });
      }
      for (let i = live.length - 1; i >= 0; i--) {
        const l = live[i];
        l.age += dt;
        const n = Math.floor(l.age / 0.07);
        if (n >= l.frames.length) { l.s.destroy(); live.splice(i, 1); continue; }
        l.s.texture = l.frames[n];
      }

      // Drips.
      if (time >= nextDrip) {
        nextDrip = time + 0.7 + Math.random() * 1.6;
        const p = plan.pools[Math.floor(Math.random() * plan.pools.length)];
        const x = Math.round(p.x + (Math.random() - 0.5) * p.rx), y = Math.round(p.y + (Math.random() - 0.5) * p.ry * 0.6);
        if (x * PX > view.x0 && x * PX < view.x1 && y * PX > view.y0 && y * PX < view.y1) {
          const s = new Sprite(Texture.WHITE);
          s.setSize(PX, PX * 2);
          s.tint = 0xb8d0dc;
          effects.addChild(s);
          drips.push({ s, x, y, t: 0, fall: 0.45, ring: null, age: 0 });
        }
      }
      for (let i = drips.length - 1; i >= 0; i--) {
        const d = drips[i];
        d.t += dt;
        if (d.t < d.fall) {
          const n = d.t / d.fall;
          d.s.position.set(d.x * PX, Math.round(d.y - 60 * (1 - n * n)) * PX);
          d.s.alpha = 0.5 * Math.min(1, n * 3);
          continue;
        }
        if (!d.ring) {
          d.s.visible = false;
          d.ring = new Sprite(ripples[0]);
          d.ring.anchor.set(0.5);
          d.ring.scale.set(PX);
          d.ring.tint = 0x9fbccb;
          d.ring.position.set((d.x + 0.5) * PX, (d.y + 0.5) * PX);
          effects.addChild(d.ring);
        }
        d.age += dt;
        const f = Math.floor(d.age / 0.16);
        if (f >= ripples.length) { d.s.destroy(); d.ring.destroy(); drips.splice(i, 1); continue; }
        d.ring.texture = ripples[f];
        d.ring.alpha = 0.32 * (1 - f / ripples.length);
      }

      // Rock coming down.
      for (let i = falls.length - 1; i >= 0; i--) {
        const f = falls[i];
        f.t += dt;
        const n = Math.min(1, f.t / f.at);
        f.shade.alpha = 0.5 * smooth(n);
        f.shade.scale.set(PX * (0.5 + 0.5 * smooth(n)));
        const drop = (f.t - (f.at - FALL)) / FALL;
        if (drop > 0) {
          f.rock.visible = true;
          f.rock.position.set((f.tile.x + 0.5) * B, (f.tile.y + 0.72) * B - (1 - drop * drop) * 5 * B);
          f.rock.zIndex = (f.tile.y + 0.75) * B;
        }
        if (f.t < f.at) continue;
        f.rock.destroy();
        f.shade.destroy();
        falls.splice(i, 1);
        puff((f.tile.x + 0.5) * B, (f.tile.y + 0.6) * B, 7, B * 0.9);
        const key = `${f.tile.x},${f.tile.y}`;
        if (!f.stay || heaps.has(key) || !world.walkable(f.tile.x, f.tile.y) || ctx.blocked(f.tile.x, f.tile.y)) continue;
        world.set(f.tile.x, f.tile.y, Tile.Wall);
        const s = new Sprite(heapTex[(f.tile.x + f.tile.y) % 3]);
        s.anchor.set(11 / 23, 24 / 25);
        s.scale.set(PX);
        s.position.set(placeX((f.tile.x + 0.5) * P, 23) * PX, ((f.tile.y + 1) * P - 3) * PX);
        s.zIndex = s.position.y;
        sorted.addChild(s);
        const shadow = new Sprite(heapShadowTex);
        shadow.anchor.set(0.5);
        shadow.scale.set(PX);
        shadow.tint = 0x050407;
        shadow.alpha = 0.5;
        shadow.position.set((f.tile.x + 0.6) * B, (f.tile.y + 0.84) * B);
        shadows.addChild(shadow);
        heaps.set(key, { s, shadow, until: time + RUBBLE_LIFE, tile: f.tile, fade: 1 });
      }
      for (const [key, h] of heaps) {
        if (time < h.until) continue;
        // It crumbles: grit spills, and the way is open again.
        if (h.fade === 1) { puff(h.s.position.x, h.s.position.y - B * 0.2, 6, B * 0.6); world.set(h.tile.x, h.tile.y, Tile.Ground); }
        h.fade -= dt / 0.4;
        h.s.alpha = h.shadow.alpha = Math.max(0, h.fade);
        h.s.scale.y = PX * Math.max(0.3, h.fade);
        if (h.fade <= 0) { h.s.destroy(); h.shadow.destroy(); heaps.delete(key); }
      }
      // A quake shakes grit loose from the roof all over the view.
      if (time < quakeUntil && Math.random() < dt * 30 * quakePower) {
        const x = view.x0 + Math.random() * (view.x1 - view.x0), y = view.y0 + Math.random() * (view.y1 - view.y0);
        const s = new Sprite(Texture.WHITE);
        s.setSize(PX, PX);
        s.tint = 0x9a8a78;
        effects.addChild(s);
        dust.push({ s, x, y: y - B * 2, vx: 0, vy: B * 3.2, age: 0, life: 0.5 + Math.random() * 0.4 });
      }
      for (let i = dust.length - 1; i >= 0; i--) {
        const d = dust[i];
        d.age += dt;
        if (d.age >= d.life) { d.s.destroy(); dust.splice(i, 1); continue; }
        d.x += d.vx * dt; d.y += d.vy * dt;
        d.vx *= Math.exp(-dt * 4);
        if (d.vy < B * 3) d.vy += B * 1.5 * dt;
        d.s.position.set(Math.round(d.x / PX) * PX, Math.round(d.y / PX) * PX);
        d.s.alpha = 0.55 * (1 - d.age / d.life);
      }

      // The memento: once its tile is clear, grit down the beam, its shadow gathering, the fall, the landing.
      if (prizeAt >= 0 && time >= prizeAt && world.walkable(MEMENTO.x, MEMENTO.y) && !ctx.blocked(MEMENTO.x, MEMENTO.y)) {
        prizeAt = -1;
        fellAt = time;
        // Its tile is taken from the start, so no one walks under it.
        const e = world.add({ sprite: 'memento', x: MEMENTO.x, y: MEMENTO.y });
        onCatLanded = () => { e.label = CAT_PLAQUE.label; e.lines = CAT_PLAQUE.lines; ctx.refresh(); };
      }
      if (fellAt >= 0) {
        const t = time - fellAt, f = Math.min(1, Math.max(0, (t - PRIZE_LEAD) / PRIZE_FALL));
        // Grit trickles down the beam, thickening until it falls; lit by the shaft, as everything under the light map is.
        if (catLanded < 0 && Math.random() < dt * (10 + 40 * smooth(t / PRIZE_LEAD))) {
          const s = new Sprite(Texture.WHITE);
          s.setSize(PX, PX * (1 + (Math.random() < 0.5 ? 1 : 0)));
          s.tint = Math.random() < 0.5 ? 0xb9a78f : 0x8a7b6c;
          s.zIndex = catFoot + B;
          sorted.addChild(s);
          const x = sx + (Math.random() - 0.5) * 22;
          grit.push({ s, x, y: sy - beamLen + Math.random() * 40, vy: B * (2.6 + Math.random() * 1.2), floor: sy + (Math.random() - 0.3) * 10 });
        }
        // Gathering from a blur to a firm patch as the cat nears the floor.
        const near = smooth(t / (PRIZE_LEAD + PRIZE_FALL));
        catShade.alpha = 0.85 * Math.sqrt(near);
        catShade.scale.set(PX * (0.55 + 0.45 * near), PX * (0.7 + 0.3 * near));
        if (t >= PRIZE_LEAD) {
          catSprite.visible = catLamp.core!.visible = true;
          catSprite.position.y = catFoot - PRIZE_HEIGHT * B * (1 - f * f);
        }
        if (f >= 1 && catLanded < 0) {
          catLanded = time;
          catSprite.position.y = catFoot;
          catShade.alpha = 0;
          ctx.shake(0.18);
          scene.quake(0.5);
          for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3, sm = new Sprite(smokeFrames[Math.floor(Math.random() * 4)].texture);
            sm.anchor.set(0.5, 0.8);
            sm.tint = 0xb4a690;
            effects.addChild(sm);
            const base = CPX * (0.6 + Math.random() * 0.35);
            sm.scale.set(base);
            landDust.push({ s: sm, x: catX + Math.cos(a) * cw * PX * 0.5, y: catFoot - B * 0.15 + Math.sin(a) * B * 0.3, vx: Math.cos(a) * B * 1.5, vy: Math.sin(a) * B * 0.55 - B * 0.12, age: 0, life: 0.55 + Math.random() * 0.25, base });
          }
          catShine = time + 1.4;
          catGlint = time + 0.8;
          onCatLanded?.();
        }
        catLamp.core!.position.set(Math.round(catSprite.position.x / PX), Math.round(catSprite.position.y / PX));
        catLamp.pool.position.set(Math.round(catX / PX), Math.round(catSprite.position.y / PX) - Math.round(ch * 0.72));
        catLamp.pool.alpha = 0.2 * smooth((t - PRIZE_LEAD) / 0.5) * (0.9 + 0.1 * Math.sin(time * 1.7));
      }
      for (let i = grit.length - 1; i >= 0; i--) {
        const g = grit[i];
        g.y += g.vy * dt;
        g.s.position.set(Math.round(g.x / PX) * PX, Math.round(g.y / PX) * PX);
        if (g.y >= g.floor) { g.s.destroy(); grit.splice(i, 1); }
      }
      for (let i = landDust.length - 1; i >= 0; i--) {
        const p = landDust[i];
        p.age += dt;
        const n = p.age / p.life;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= Math.exp(-dt * 5); p.vy *= Math.exp(-dt * 5);
        p.s.position.set(Math.round(p.x / PX) * PX, Math.round(p.y / PX) * PX);
        p.s.scale.set(p.base * (1 + 0.7 * n));
        p.s.alpha = 0.75 * Math.ceil(Math.max(0, 1 - n) * 3) / 3;
        if (n >= 1) { p.s.destroy(); landDust.splice(i, 1); }
      }
      if (catLanded >= 0) {
        // A sheen runs over the polished stone now and then; the gems catch the light.
        if (time >= catShine) {
          const p = (time - catShine) / 1.3;
          if (p >= 1) { catSprite.texture = catFrames[0]; catShine = time + 6 * (0.8 + Math.random() * 0.4); }
          else catSprite.texture = catFrames[1 + Math.min(catFrames.length - 2, Math.floor(smooth(p) * (catFrames.length - 1)))];
        }
        if (time >= catGlint) {
          catGlint = time + 2.2 + Math.random() * 3;
          const [gx, gy] = [...cat.eyes, cat.gem][Math.floor(Math.random() * (cat.eyes.length + 1))], s = new Sprite(glint.gem[0]);
          s.anchor.set(0.5);
          s.scale.set(PX * 0.62);
          s.blendMode = 'add';
          s.position.set(catX + (gx - cat.ax + 0.5) * PX, catFoot + (gy - cat.ay + 0.5) * PX);
          effects.addChild(s);
          live.push({ s, frames: glint.gem, age: 0 });
        }
      }

      // Eyes: they ease after the body, and blink now and then.
      if (eyesAt) {
        if (eyesShown <= 0.01) eyePos = { ...eyesAt };
        else { const k = Math.min(1, dt * 10); eyePos.x += (eyesAt.x - eyePos.x) * k; eyePos.y += (eyesAt.y - eyePos.y) * k; }
        eyeSprite.position.set(Math.round(eyePos.x / PX) * PX, Math.round(eyePos.y / PX) * PX);
        eyeGlow.position.copyFrom(eyeSprite.position);
      }
      if (time > blinkAt + 0.16) blinkAt = time + 2 + hash(Math.floor(time), 9, 4) * 3;
      const open = time >= blinkAt && time < blinkAt + 0.16 ? 0 : 1;
      eyesShown += ((eyesAt ? 1 : 0) - eyesShown) * Math.min(1, dt * 4);
      eyeSprite.alpha = 0.9 * eyesShown * open;
      eyeGlow.alpha = 0.22 * eyesShown * open;
    },
  };
  console.debug(`cave painted in ${Math.round(performance.now() - t0)} ms`);
  return scene;
}


// ---------------------------------------------------------------- the mouth outside

let mouthArt: { body: Texture; shadow: Texture; tips: Pt[] } | null = null;

/**
 * The cave's mouth on the mesa: the outcrop over it, its shadow, and a glint now and then on the crystals by the arch,
 * as on the clusters outside.
 */
export function caveMouth(e: Entity): { body: Container; shadow: Container; update(time: number): void } {
  if (!mouthArt) { const m = paintMouth(); mouthArt = { body: m.body.texture(), shadow: m.shadow.texture(), tips: m.tips }; }
  const art = mouthArt, scale = B / MOUTH.P, body = new Container(), shadow = new Container();
  const place = (t: Texture, ax: number, ay: number) => {
    const s = new Sprite(t);
    s.anchor.set(ax / t.width, ay / t.height);
    s.scale.set(scale);
    return s;
  };
  body.addChild(place(art.body, MOUTH.m, MOUTH.top));
  shadow.addChild(place(art.shadow, MOUTH.m, MOUTH.shadowTop));
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  const frames = glintFrames(0xffc4f0), live: { s: Sprite; t0: number }[] = [];
  let next = 1;
  return {
    body, shadow,
    update(time) {
      if (time >= next && art.tips.length) {
        next = time + 1.6 + Math.random() * 3;
        const p = art.tips[Math.floor(Math.random() * art.tips.length)], s = new Sprite(frames[0]);
        s.anchor.set(0.5);
        s.scale.set(scale);
        s.blendMode = 'add';
        s.position.set((p.x - MOUTH.m + 0.5) * scale, (p.y - MOUTH.top + 0.5) * scale);
        body.addChild(s);
        live.push({ s, t0: time });
      }
      for (let i = live.length - 1; i >= 0; i--) {
        const n = Math.floor((time - live[i].t0) / 0.07);
        if (n >= frames.length) { live[i].s.destroy(); live.splice(i, 1); continue; }
        live[i].s.texture = frames[n];
      }
    },
  };
}
