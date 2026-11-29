import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import { bayer, glowTexture, pixelTexture, setPixel } from '../fx/pixel';
import { TEAMS, plaque } from '../hall/teams';
import { valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, World, type Portal } from '../world';
import { BRONZE, GOLD, STONE } from './amphitheatre';
import { bannerCloth, bannerRod, crossRod, LOOPS, ROD_ROW, trimFor } from './banners';
import { AX, CH, CW, DAIS_H, H, NICHE, NORTH_FACE, P, paintHall, pierFace, PLAN, W, WALL_H, type HallArt } from './hallart';
import type { RoomContext, RoomScene } from './index';
import { fireTexture, FIRE_DEEP, FIRE_HOT, flicker, Night, type FireLight, type LitBody } from './night';
import { brazier, flameFrames, middle, placeX, torch } from './props';

/**
 * The hall of banners, behind the coliseum's north gate: open once Mite is beaten. A long, dim nave of the
 * coliseum's travertine, a banner for each of the finals' sixteen teams hung along its walls in order of placing,
 * the lowest by the door, leading up to ours on the north wall over a dais, under the strongest light. Each side
 * banner hangs from a rod run out from its wall over a stone plinth whose plaque is read with E; ours, from a gilt
 * rod across an arched niche. Torches on the piers light each banner, braziers the dais and the door, and a shaft
 * from high above falls on ours. Dark throughout, through the night's light map (`night.ts`), as the cave is.
 */

/** World pixels an art pixel; a character pixel. */
const PX = B / P;
/** The coliseum's floor in front of its north gate: where the hall's door leads back. */
const BACK: Portal = { level: 'coliseum', x: 20, y: 11, facing: 1 };
/** Where the coliseum's north gate leads: inside the hall's door. */
export const HALL_ENTRY: Portal = { level: 'hall', x: Math.floor(W / 2), y: H - 2, facing: 1 };

/** The hall's ambient at full share: a cool, dim slate, as the cave's, a little warmer from the stone. */
const AMBIENT = [0.36, 0.37, 0.44];
/** Light, in the light map's units: `power` at its point, half by `half` art pixels, none past `reach`. */
interface Light { x: number; gy: number; z: number; power: number; half: number; reach: number; color: number[] }
const WARM = FIRE_DEEP.map((v, k) => (v + FIRE_HOT[k]) / 2), SHAFT = [1, 0.95, 0.83];
const TORCH = { power: 0.95, half: 44, reach: 190 }, BRAZIER = { power: 1.35, half: 66, reach: 280 };
/** A fire's flickering pool, tiles, and how strong: a torch's and a brazier's. */
const POOL = { torch: { rx: 2.4, ry: 1.8, alpha: 0.34 }, brazier: { rx: 3.4, ry: 2.6, alpha: 0.42 } };
/**
 * The art pixels a torch's flame stands above the floor on its pier, and a side banner's foot: each hangs just over
 * its plinth (10 tall), so the bigger banners of the better placings rise higher on the wall.
 */
const TORCH_Z = 56, FOOT_Z = 18;
/** The braziers by the door stand this far either side of the axis, art pixels. */
const VESTIBULE_FIRE = 62;
/** Side banners hang over these columns (pixel edges), west; the east mirror them. */
const BANNER_X = 80;
/** The shaft onto the dais's foot: its middle (ground), its width, its pool's radius in tiles and strength. */
const SHAFT_AT = { x: AX, gy: 252 }, SHAFT_W = 40, SHAFT_R = 2.2, SHAFT_POWER = 0.85, BEAM_ALPHA = 0.1;
/** Seconds a banner's sway takes; its reach at the foot, art pixels, at the least and the most. */
const SWAY = { period: 5.6, reach: [0.7, 1.4] };

/** Tiles: the view starts to lift toward our banner this far down the nave, and is fully lifted this much nearer. */
const LOOK_FROM = 18, LOOK_EASE = 7;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Where each team's banner hangs: ours over the dais, then bay by bay down the nave, west and east in turn. */
function slots() {
  return TEAMS.map((team, i) => {
    if (team.us) return { team, bay: -1, east: false, row: Math.floor(PLAN.dais.y0 / P) + 1, col: Math.floor(W / 2) - 1, w: 3 };
    const bay = i - 1, east = bay % 2 === 1, row = PLAN.piers.y0 / P + 2 * bay;
    return { team, bay, east, row, col: east ? W - 4 : 2, w: 2 };
  });
}

export function hallWorld(): World {
  const w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, Tile.Wall);
  const x0 = PLAN.side[1] / P, x1 = W - x0, y0 = PLAN.north.y1 / P, y1 = PLAN.south.y0 / P;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.set(x, y, Tile.Ground);
  // The dais, and the piers' feet along the walls.
  for (let y = PLAN.dais.y0 / P; y < PLAN.dais.y1 / P; y++) for (let x = Math.floor(PLAN.dais.x0 / P); x < Math.ceil(PLAN.dais.x1 / P); x++) w.set(x, y, Tile.Wall);
  for (let k = 0; k < PLAN.piers.n; k++) { const y = Math.floor(pierFace(k) / P); w.set(x0, y, Tile.Wall); w.set(x1 - 1, y, Tile.Wall); }
  const door = PLAN.south.door.map(v => v / P);
  for (let x = door[0]; x < door[1]; x++) w.set(x, H - 1, Tile.Ground);
  w.exits.push({ x0: door[0], y0: H - 1, width: door[1] - door[0], height: 1, to: BACK });
  // The braziers either side of the door.
  for (const side of [-1, 1]) w.set(Math.floor((AX + side * VESTIBULE_FIRE) / P), Math.floor((PLAN.south.y0 - 18) / P), Tile.Wall);
  for (const s of slots()) w.add({ sprite: 'banner', x: s.col, y: s.row, w: s.w, label: s.team.name, lines: plaque(s.team) });
  return w;
}

/**
 * The fixed lights baked once over the art: each pixel takes each light by its distance from the light to the
 * surface's own point (on the ground or up a south face) and by how far the surface turns toward it, cut into
 * dithered steps on the art grid. Light from far overhead takes no turning.
 */
function bakeWash(art: HallArt, lights: Light[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CW; c.height = CH;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(CW, CH), d = img.data, steps = 22;
  for (let sy = 0; sy < CH; sy++) for (let px = 0; px < CW; px++) {
    const i = sy * CW + px, j = i * 4, gy = art.groundY[i];
    d[j + 3] = 255;
    if (gy < 0) continue;
    const z = art.z[i], top = art.top[i];
    let r = 0, g = 0, b = 0;
    for (const l of lights) {
      const dx = l.x - px, dy = l.gy - gy, dz = l.z - z, high = l.z > 300, dist = high ? Math.hypot(dx, dy) : Math.hypot(dx, dy, dz);
      if (dist > l.reach) continue;
      const fall = (1 / (1 + (dist / l.half) ** 2)) * smooth((l.reach - dist) / (l.reach * 0.35));
      const turn = high ? 0.75 + 0.25 * top : 0.5 + 0.5 * Math.max(0, (top ? dz : dy) / (dist || 1));
      const v = l.power * fall * turn;
      r += v * l.color[0]; g += v * l.color[1]; b += v * l.color[2];
    }
    const m = Math.max(r, g, b);
    if (m <= 0) continue;
    const q = Math.max(0, Math.floor(Math.min(1, m) * steps + bayer(px, sy) - 0.5)) / steps, k = q / m;
    d[j] = Math.round(255 * r * k); d[j + 1] = Math.round(255 * g * k); d[j + 2] = Math.round(255 * b * k);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * A plinth under a banner: a travertine block `w` art pixels wide (even, to centre between two pixels), its top
 * seen 8 rows deep over a 10-row face with a plaque let into it, lit from the west. Its foot's middle at (w / 2, 17).
 */
export function plinth(w: number, metal: number[]): Raster {
  const r = new Raster(w, 18), top = 8;
  for (let y = 0; y < 18; y++) for (let x = 0; x < w; x++) {
    let c: number;
    if (y < top) c = y === 0 ? STONE[2] : y === top - 1 ? STONE[0] : x === 0 ? STONE[0] : x === w - 1 ? STONE[3] : STONE[1];
    else {
      const z = 17 - y;
      c = z === 9 ? STONE[2] : z === 0 ? STONE[5] : x === 0 ? STONE[2] : x >= w - 2 ? STONE[5] : STONE[3];
      // The plaque: bevelled, two lines of lettering too small to read from the floor.
      const px0 = Math.round(w * 0.22), px1 = w - 1 - px0;
      if (z >= 2 && z <= 7 && x >= px0 && x <= px1) {
        c = x === px0 || z === 7 ? metal[1] : x === px1 || z === 2 ? metal[4] : metal[2];
        if ((z === 5 || z === 4) && x > px0 + 1 && x < px1 - 1 && (x + z) % 4 !== 0) c = z === 5 ? metal[0] : metal[3];
      }
    }
    r.set(x, y, c);
  }
  return r;
}

/** A brazier on a stone pedestal `h` art pixels tall, 13 wide, its foot's middle at (6, bottom). */
export function standingBrazier(h: number): Raster {
  const bowl = brazier(), r = new Raster(13, 10 + h);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 13; x++) { const c = bowl.get(x, y); if (c >= 0) r.set(x, y, c); }
  for (let y = 10; y < 10 + h; y++) {
    const z = 9 + h - y, wide = z < 3 || y < 12 ? 6 : 4;
    for (let x = 6 - wide; x <= 6 + wide; x++) {
      const o = x - 6, edgeW = o === -wide, edgeE = o === wide || o === wide - 1;
      r.set(x, y, z === 0 ? STONE[5] : z === 2 || y === 10 ? STONE[1] : edgeW ? STONE[1] : edgeE ? STONE[4] : z % 6 === 5 ? STONE[3] : STONE[2]);
    }
  }
  return r;
}

/**
 * A beam of light `w` art pixels across falling straight down `len` rows: a core and a dithered edge, fading in
 * from the top, its foot the near half of its footprint on the floor.
 */
function shaftTexture(w: number, len: number): Texture {
  const ry = (w / 2) * 0.8, fade = ry * 0.7;
  return pixelTexture(w, len + Math.ceil(ry), img => {
    for (let y = 0; y < len + ry; y++) for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / (w / 2), across = Math.abs(dx) + (bayer(x, y) - 0.5) * 0.12;
      const level = across < 0.42 ? 3 : across < 0.72 ? 2 : across < 0.95 ? 1 : 0;
      const along = Math.min(1, Math.ceil(Math.min(1, (y / len) * 1.8) * 6) / 6);
      const above = len + ry * Math.sqrt(Math.max(0, 1 - dx * dx)) - (y + 0.5) + (bayer(x, y) - 0.5) * 2;
      const foot = Math.ceil(Math.max(0, Math.min(1, above / fade)) * 4) / 4;
      if (level > 0 && foot > 0) setPixel(img, x, y, 0xffffff, Math.round(along * foot * [0, 70, 150, 255][level]));
    }
  });
}

interface Fire { flame: Sprite; frames: Texture[]; x: number; y: number; gx: number; gy: number; seed: number; lamp: ReturnType<Night['lamp']> | null; flick: number; pool: { rx: number; ry: number; alpha: number } }
interface Banner { rows: Sprite[]; x: number; phase: number; reach: number; clothTop: number; h: number; lamp: ReturnType<Night['lamp']>; light: number; fire: Fire | null }

export function buildHall(ctx: RoomContext): RoomScene {
  const { sorted, shadows, ground, over } = ctx;
  const t0 = performance.now();
  const art = paintHall();
  const base = new Sprite(canvasTexture(art.base));
  base.scale.set(PX);
  ground.addChild(base);

  /** A raster standing with its foot's middle at art pixel (x, foot), sorted at its foot's depth. */
  const stand = (r: Raster | Texture, x: number, foot: number, z = foot * PX, parent: Container = sorted) => {
    const t = r instanceof Raster ? r.texture() : r, s = new Sprite(t);
    s.anchor.set(middle(t.width) / t.width, (t.height - 1) / t.height);
    s.scale.set(PX);
    s.position.set(placeX(x, t.width) * PX, foot * PX);
    s.zIndex = z;
    parent.addChild(s);
    return s;
  };
  /** A soft dark pool on the ground under something standing, cast away from the key light (east and north). */
  const footShadow = (x: number, y: number, rx: number, ry: number, alpha: number) => {
    const s = new Sprite(glowTexture(rx, ry, 3, 1.1));
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.tint = 0x050407;
    s.alpha = alpha;
    s.position.set((x + 0.5) * PX, (y + 0.5) * PX);
    shadows.addChild(s);
  };

  // ------------------------------------------------ fire
  const lights: Light[] = [], fires: Fire[] = [];
  const addFire = (x: number, flameFoot: number, gy: number, z: number, seed: number, big: boolean, depth: number) => {
    const frames = (big ? flameFrames(8, seed) : flameFrames(8, seed, 7, 10)).map(f => f.texture());
    const flame = stand(frames[0], x, flameFoot, depth + 0.1);
    const f: Fire = { flame, frames, x: flame.position.x, y: flameFoot * PX, gx: x * PX, gy: gy * PX, seed, lamp: null, flick: 1, pool: big ? POOL.brazier : POOL.torch };
    fires.push(f);
    lights.push({ x, gy, z, ...(big ? BRAZIER : TORCH), color: WARM });
    return f;
  };
  // Torches in sconces on the piers' faces, one beside each side banner's foot on the pier just
  // south of it, clear of its rod.
  const sconce = torch(8, true);
  const torchOf = new Map<number, Fire>();
  for (const s of slots()) {
    if (s.bay < 0) continue;
    const face = pierFace(s.bay + 1), x = s.east ? CW - PLAN.side[1] - PLAN.piers.w / 2 : PLAN.side[1] + PLAN.piers.w / 2;
    const top = face - TORCH_Z;
    stand(sconce, x, top + sconce.h - 1, face * PX - 1, ground);
    torchOf.set(s.bay, addFire(x, top + 2, face + 2, TORCH_Z, 40 + s.bay, false, face * PX));
  }
  // Braziers on the dais either side of our banner, and either side of the door.
  const great = standingBrazier(26), lowB = standingBrazier(14);
  for (const side of [-1, 1]) {
    const x = AX + side * 74, foot = PLAN.dais.y0 + 16;
    stand(great, x, foot - DAIS_H[0]);
    footShadow(x + 3, foot - DAIS_H[0] - 1, 8, 3, 0.45);
    addFire(x, foot - DAIS_H[0] - great.h + 5, foot, great.h + DAIS_H[0], 7 + side, true, foot * PX);
  }
  for (const side of [-1, 1]) {
    const x = AX + side * VESTIBULE_FIRE, foot = PLAN.south.y0 - 18;
    stand(lowB, x, foot);
    footShadow(x + 3, foot - 1, 7, 3, 0.45);
    addFire(x, foot - lowB.h + 5, foot, lowB.h, 20 + side, true, foot * PX);
  }
  // The shaft's light on the dais's foot.
  lights.push({ x: SHAFT_AT.x, gy: SHAFT_AT.gy, z: 400, power: SHAFT_POWER, half: SHAFT_R * P * 0.62, reach: SHAFT_R * P * 1.6, color: SHAFT });

  const night = new Night(
    ctx.renderer, art.ambient, bakeWash(art, lights), PX,
    { always: ctx.atlases.sprite('characters', 'prism', 0).texture.source, grey: ctx.atlases.sprite('effects', 'smoke', 0).texture.source }, AMBIENT,
  );
  night.set(true, true);
  const poolTex = { torch: fireTexture(Math.round(POOL.torch.rx * P), Math.round(POOL.torch.ry * P)), brazier: fireTexture(Math.round(POOL.brazier.rx * P), Math.round(POOL.brazier.ry * P)) };
  for (const f of fires) {
    f.lamp = night.lamp(f.pool === POOL.brazier ? poolTex.brazier : poolTex.torch, f.frames[0]);
    f.lamp.core!.anchor.copyFrom(f.flame.anchor);
    f.lamp.core!.position.set(Math.round(f.x / PX), Math.round(f.y / PX));
  }

  // ------------------------------------------------ the banners
  const banners: Banner[] = [];
  for (const s of slots()) {
    const t = s.team, trim = trimFor(t), cloth = bannerCloth(t), tex = cloth.texture();
    const us = !!t.us;
    // Side banners hang at the plinth's depth, ours on the north wall's face.
    const depth = us ? NORTH_FACE : s.row * P + 12;
    const cx = us ? AX : s.east ? CW - BANNER_X : BANNER_X, rodZ = us ? NICHE.spring + NICHE.rise - 8 : FOOT_Z + cloth.h - ROD_ROW;
    const rodRow = depth - rodZ, clothTop = rodRow - ROD_ROW;
    const x0 = Math.round(cx - cloth.w / 2);
    // The rod: from the wall to past the cloth for a side banner, across the niche for ours.
    if (us) {
      const rod = crossRod(NICHE.half * 2 - 7), r = new Sprite(rod.texture());
      r.scale.set(PX);
      r.position.set((Math.round(AX - rod.w / 2)) * PX, (rodRow - 2) * PX);
      r.zIndex = depth * PX - 0.2;
      sorted.addChild(r);
    } else {
      const reach = Math.round(BANNER_X + cloth.w / 2 - PLAN.side[1]) + 1, rod = bannerRod(t, reach, s.east), r = new Sprite(rod.texture());
      r.scale.set(PX);
      r.position.set((s.east ? CW - PLAN.side[1] - rod.w : PLAN.side[1]) * PX, (rodRow - 2) * PX);
      r.zIndex = depth * PX - 0.2;
      sorted.addChild(r);
    }
    // The cloth in rows, each its own sprite, so it can sway as cloth does: the foot furthest, eased, never stepped.
    const box = new Container();
    box.zIndex = depth * PX;
    box.position.set(x0 * PX, clothTop * PX);
    sorted.addChild(box);
    const rows: Sprite[] = [];
    for (let y = 0; y < cloth.h; y++) {
      const row = new Sprite(new Texture({ source: tex.source, frame: new Rectangle(0, y, cloth.w, 1) }));
      row.scale.set(PX);
      row.position.set(0, y * PX);
      box.addChild(row);
      rows.push(row);
    }
    // Its own light in the dark: the torch beside it, or for ours the shaft and the dais's fires.
    const lamp = night.lamp(glowTexture(Math.round(cloth.w * 0.85), Math.round(cloth.h * 0.62), 5, 1.2));
    lamp.pool.tint = us ? 0xfff0d2 : 0xffc890;
    lamp.pool.position.set(Math.round(cx), Math.round(clothTop + cloth.h * 0.48));
    const light = us ? 0.62 : 0.22 + 0.2 * Math.max(0, (16 - t.place[0]) / 14);
    lamp.pool.alpha = light;
    const rank = TEAMS.indexOf(t);
    banners.push({
      rows, x: x0 * PX, phase: rank * 1.37, reach: us ? SWAY.reach[0] : SWAY.reach[0] + (SWAY.reach[1] - SWAY.reach[0]) * (trim.h / 68),
      clothTop, h: cloth.h, lamp, light, fire: us ? null : torchOf.get(s.bay) ?? null,
    });
    // The plinth under it with its plaque, on the floor (ours on the dais's front step).
    const plinthW = us ? 34 : cloth.w + 8, metal = us ? GOLD : BRONZE;
    if (us) {
      const foot = PLAN.dais.y1 - 4;
      stand(plinth(plinthW, metal), AX, foot - DAIS_H[1]);
      footShadow(AX + 3, foot - DAIS_H[1] - 2, 18, 4, 0.4);
    } else {
      const foot = s.row * P + 20;
      stand(plinth(plinthW, metal), cx, foot);
      footShadow(cx + 3, foot - 2, 22, 5, 0.42);
    }
  }

  // ------------------------------------------------ the shaft
  const effects = new Container();
  over.addChild(night.overlay, night.effects, effects);
  const beamLen = SHAFT_AT.gy - 10, beam = new Sprite(shaftTexture(SHAFT_W, beamLen));
  beam.scale.set(PX);
  beam.tint = 0xfff2d2;
  beam.blendMode = 'add';
  beam.position.set(Math.round(SHAFT_AT.x - SHAFT_W / 2) * PX, (SHAFT_AT.gy - beamLen) * PX);
  effects.addChild(beam);
  const motes = Array.from({ length: 14 }, () => {
    const s = new Sprite(Texture.WHITE);
    s.setSize(PX, PX);
    s.tint = 0xfff6dc;
    s.blendMode = 'add';
    effects.addChild(s);
    return { s, u: Math.random(), v: Math.random(), phase: Math.random() * 6.3, speed: 0.012 + Math.random() * 0.014 };
  });

  let playerY = HALL_ENTRY.y * B;
  const scene: RoomScene = {
    entry: { x: HALL_ENTRY.x, y: HALL_ENTRY.y, facing: 1 },
    camera: {
      // Down the nave: the view follows the player along it, from our banner's niche to the door.
      hold: { x0: AX * PX, x1: AX * PX, y0: 10 * B, y1: (H - 6) * B },
      margin: 3 * B,
      bounds: { x0: 0, y0: (PLAN.north.y0 - WALL_H - 8) * PX, x1: CW * PX, y1: CH * PX },
    },
    // Near the dais the view lifts to take in our banner over it, as far as keeping the player in view allows.
    focus: () => {
      const near = smooth((LOOK_FROM - playerY / B) / LOOK_EASE);
      return near > 0 ? { x: AX * PX, y: (NORTH_FACE - NICHE.spring) * PX, weight: near } : null;
    },
    effectLayer: () => night.effects,
    fighterFilter: () => night.lift,
    darkness: () => night.level,
    update({ dt, time, player }) {
      playerY = player.y;
      const bodies: LitBody[] = ctx.bodies().filter(b => b.fighter);
      const sources: FireLight[] = [];
      for (const f of fires) {
        f.flick = flicker(time, f.seed);
        sources.push({ gx: f.gx, gy: f.gy, power: f.flick * 0.7, flick: f.flick });
      }
      night.update(dt, bodies, sources, 1, (x, y) => 2 * Math.max(0, 1 - Math.hypot(x / PX - SHAFT_AT.x, (y / PX - SHAFT_AT.gy) / 0.8) / (SHAFT_R * P)));
      for (const f of fires) {
        f.flame.texture = f.frames[Math.floor(time * 9 + f.seed * 3) % f.frames.length];
        if (!f.lamp) continue;
        f.lamp.pool.alpha = f.pool.alpha * f.flick;
        f.lamp.pool.scale.set(1 + 0.35 * (f.flick - 1));
        const jx = Math.round((valueNoise(time * 2.7, f.seed, 47) - 0.5) * 2.4), jy = Math.round((valueNoise(time * 2.3, f.seed, 53) - 0.5) * 1.4);
        f.lamp.pool.position.set(Math.round(f.gx / PX) + jx, Math.round(f.y / PX) + 6 + jy);
        f.lamp.core!.texture = f.flame.texture;
      }
      // The banners sway in the hall's draught: each hangs from its rod and swings from it, its foot furthest, a
      // slow ripple running down it; all stir together as the draught rises and falls.
      const draught = 0.65 + 0.35 * valueNoise(time * 0.17, 3, 61);
      for (const b of banners) {
        const w = ((time + b.phase) / SWAY.period) * 2 * Math.PI;
        for (let y = LOOPS; y < b.rows.length; y++) {
          const k = Math.min(1, (y - LOOPS) / Math.max(1, b.h - LOOPS - 1));
          const off = b.reach * draught * (k ** 1.4 * Math.sin(w) + 0.35 * k * k * Math.sin(w * 1.9 - k * 2.4 + b.phase));
          b.rows[y].position.x = off * PX;
        }
        b.lamp.pool.alpha = b.light * (b.fire ? 0.85 + 0.15 * b.fire.flick : 0.92 + 0.08 * valueNoise(time * 0.13, 5, 91));
      }
      // The shaft breathes as clouds pass far overhead; dust turns slowly in it.
      const k = 0.8 + 0.3 * valueNoise(time * 0.13, 5, 91);
      beam.alpha = BEAM_ALPHA * k;
      for (const m of motes) {
        m.v = (m.v + dt * m.speed) % 1;
        const along = m.v * beamLen, across = ((m.u + Math.sin(time * 0.7 + m.phase) * 0.12 + 1) % 1) * SHAFT_W;
        m.s.position.set(Math.round(SHAFT_AT.x - SHAFT_W / 2 + across) * PX, Math.round(SHAFT_AT.gy - beamLen + along) * PX);
        m.s.alpha = 0.32 * Math.sin(Math.PI * m.v) * (0.6 + 0.4 * Math.sin(time * 2.3 + m.phase * 3)) * k;
      }
    },
  };
  console.debug(`hall painted in ${Math.round(performance.now() - t0)} ms`);
  return scene;
}

