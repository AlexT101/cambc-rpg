import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import { bayer, glowTexture, pixelTexture, setPixel } from '../fx/pixel';
import { TEAMS, plaque, type FinalsTeam } from '../hall/teams';
import { valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, World, type Portal } from '../world';
import { BRONZE, GOLD, STONE } from './amphitheatre';
import { bannerCloth, bannerRod, crossRod, LOOPS, ROD_ROW, SILVER, STANDARD, standardCloth, trimFor } from './banners';
import { AX, CH, CW, DAIS_H, H, NICHE, NORTH_FACE, P, paintHall, PANEL_D, pierFace, PLAN, W, WALL_H, type HallArt } from './hallart';
import { VIEW_TILES, type RoomContext, type RoomScene } from './index';
import { fireTexture, FIRE_DEEP, FIRE_HOT, flicker, type FireLight, type Night } from './night';
import { brazier, flameFrames, middle, placeX, torch } from './props';
import { packTextures } from '../sheet';

/**
 * The hall of banners, behind the coliseum's north gate: open once Mite is beaten. A long, dim nave of the
 * coliseum's travertine, a banner for each of the finals' sixteen teams in order of placing: the lowest by the door,
 * up the side walls to 3rd, then the north wall over a dais, where ours and 2nd's flank the competition's standard,
 * the Cambridge Battlecode lion, in an arched niche under the strongest light. Each side banner hangs from a rod run
 * out from its wall over a stone plinth whose plaque is read with E; the north wall's hang from rods across it, their
 * plinths on the dais. Torches on the piers light each side banner, a line of fires flanks the runner from the
 * door's braziers to the dais's, and a shaft from high above falls on the standard. Dark throughout, through the
 * night's light map (`night.ts`), as the cave is.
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
const TORCH = { power: 0.95, half: 44, reach: 190 }, BRAZIER = { power: 1.35, half: 66, reach: 280 }, TORCHERE = { power: 0.45, half: 28, reach: 130 };
/** A fire's flickering pool, tiles, and how strong: a torch's and a brazier's. */
const POOL = { torch: { rx: 2.4, ry: 1.8, alpha: 0.34 }, brazier: { rx: 3.4, ry: 2.6, alpha: 0.42 } };
/**
 * The art pixels a torch's flame stands above the floor on its pier, and a side banner's foot: each hangs just over
 * its plinth (10 tall), so the bigger banners of the better placings rise higher on the wall.
 */
const TORCH_Z = 56, FOOT_Z = 18;
/**
 * The line of fires flanking the runner, this far either side of the axis (art pixels, on a pixel's middle as the
 * axis is): the door's braziers, torchères every two bays up the nave, and the dais's great braziers before the
 * niche's pilasters.
 */
const FIRE_D = 57;
/** The torchères' feet, ground rows: every two bays north of the door's braziers, while a bay clear of the dais. */
const TORCHERES = Array.from({ length: Math.floor((PLAN.south.y0 - 18 - PLAN.dais.y1 - 50) / 100) }, (_, k) => PLAN.south.y0 - 18 - 100 * (k + 1));
/** Side banners hang over these columns (pixel edges), west; the east mirror them. */
const BANNER_X = 84;
/** The competition, as the standard's plaque names it; its entrants, as ours counts them (`teams.ts`). */
const COMPETITION = { name: 'Cambridge Battlecode Autumn 2026', teams: 831 };
/** The podium's banners hang from rods this high on the north wall, art pixels. */
const PANEL_ROD_Z = 114;
/** The shaft onto the dais's foot: its middle (ground), its width, its pool's radius in tiles and strength. */
const SHAFT_AT = { x: AX, gy: 252 }, SHAFT_W = 40, SHAFT_R = 2.2, SHAFT_POWER = 0.85, BEAM_ALPHA = 0.13;
/** Seconds a banner's sway takes; its reach at the foot, art pixels, at the least and the most. */
const SWAY = { period: 5.6, reach: [0.7, 1.4] };

/**
 * The view near the dais, tiles: it lifts over the last `ease` tiles of the walk up to the dais's foot, where the
 * player's feet stand at `feet`, until it shows the north wall from just over its coping (`top`) to `below` under the
 * feet, zooming out only as far as that takes.
 */
const LOOK = { ease: 12, feet: PLAN.dais.y1 / P + 0.72, top: (PLAN.north.y0 - WALL_H - 5) / P, below: 2.2 };
/** Tiles the view's centre stands above the player's feet as it follows them: `Game`'s own. */
const AIM = 0.4;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** The lesser of two values, rounded over `k` either side of where they cross, so a stop has no corner. */
const softMin = (a: number, b: number, k: number) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - (h * h * k) / 4; };

type Slot = {
  team: FinalsTeam | null; label: string; lines: string[]; kind: 'standard' | 'podium' | 'side';
  bay: number; east: boolean; row: number; col: number; w: number; cx: number;
};
/**
 * Where each banner hangs: the competition's standard in the niche over the dais, ours and 2nd's on the north wall
 * either side of it (ours on the west, the standard's right hand), then bay by bay down the nave from 3rd, west and
 * east in turn.
 */
function slots(): Slot[] {
  const dais = Math.floor(PLAN.dais.y0 / P) + 1;
  const standard: Slot = {
    team: null, label: COMPETITION.name, lines: [`${COMPETITION.teams} teams; ${TEAMS.length} in the finals.`],
    kind: 'standard', bay: -1, east: false, row: dais, col: Math.floor(W / 2) - 1, w: 3, cx: AX,
  };
  return [standard, ...TEAMS.map((team, i): Slot => {
    const named = { team, label: team.name, lines: plaque(team) };
    if (team.place[0] <= 2) {
      const east = !team.us, cx = east ? CW - (AX - PANEL_D) : AX - PANEL_D;
      return { ...named, kind: 'podium', bay: -1, east, row: dais, col: Math.floor(cx / P) - 1, w: 3, cx };
    }
    const bay = i - 2, east = bay % 2 === 1, row = PLAN.piers.y0 / P + 2 * bay;
    return { ...named, kind: 'side', bay, east, row, col: east ? W - 5 : 2, w: 3, cx: east ? CW - BANNER_X : BANNER_X };
  })];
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
  // The line of fires either side of the runner: the door's braziers and the torchères.
  for (const side of [-1, 1]) for (const gy of [PLAN.south.y0 - 18, ...TORCHERES]) w.set(Math.floor((AX + side * FIRE_D) / P), Math.floor(gy / P), Tile.Wall);
  // The dais's last: the prompt names the last entity in reach, so in front of our plinth, also a diagonal step from
  // 3rd's, E reads ours.
  const order = slots().sort((a, b) => Number(a.kind !== 'side') - Number(b.kind !== 'side'));
  for (const s of order) w.add({ sprite: 'banner', x: s.col, y: s.row, w: s.w, label: s.label, lines: s.lines });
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
  // A light reaches no pixel further from it across than its reach, as a distance is no less than that.
  const near = Array.from({ length: CW }, (_, px) => lights.filter(l => Math.abs(l.x - px) <= l.reach));
  for (let sy = 0; sy < CH; sy++) for (let px = 0; px < CW; px++) {
    const i = sy * CW + px, j = i * 4, gy = art.groundY[i];
    d[j + 3] = 255;
    if (gy < 0) continue;
    const z = art.z[i], top = art.top[i];
    let r = 0, g = 0, b = 0;
    for (const l of near[px]) {
      const dy = l.gy - gy;
      if (Math.abs(dy) > l.reach) continue;
      const dx = l.x - px, dz = l.z - z, high = l.z > 300, dist = high ? Math.hypot(dx, dy) : Math.hypot(dx, dy, dz);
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
 * A torchère: a bronze brazier's bowl raised on a slender shaft with two knops, over its tripod; `shaft` art pixels
 * of shaft, 13 wide, its feet's middle at (6, bottom).
 */
export function torchere(shaft: number): Raster {
  const bowl = brazier(), r = new Raster(13, 14 + shaft), c = 6;
  // The bowl and its stem from the brazier, then the shaft, lit down its west edge; each knop lit on top.
  for (let y = 3; y < 10; y++) for (let x = 0; x < 13; x++) { const v = bowl.get(x, y); if (v >= 0) r.set(x, y - 3, v); }
  const knops = [Math.round(shaft * 0.3), Math.round(shaft * 0.68)];
  for (let y = 0; y < shaft; y++) {
    const top = knops.includes(y), under = knops.includes(y - 1), side = (o: number) => (o < 0 ? 0 : o === 0 ? 1 : 2);
    for (let o = top || under ? -2 : -1; o <= (top || under ? 2 : 1); o++)
      r.set(c + o, 7 + y, BRONZE[(top ? 1 : under ? 3 : 1) + side(o) + (!top && !under && o > 0 ? 1 : 0)]);
  }
  // A collar over the legs, then the brazier's tripod.
  for (let o = -2; o <= 2; o++) r.set(c + o, 7 + shaft, o < 0 ? BRONZE[2] : o === 0 ? BRONZE[3] : BRONZE[4]);
  for (let y = 10; y < 16; y++) for (let x = 0; x < 13; x++) { const v = bowl.get(x, y); if (v >= 0) r.set(x, y - 2 + shaft, v); }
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
/** World pixels past the view a banner's sway is still kept up to date in. */
const VIEW_MARGIN = 2 * B;

interface Banner { rows: Sprite[]; x: number; w: number; phase: number; reach: number; clothTop: number; h: number; lamp: ReturnType<Night['lamp']>; light: number; fire: Fire | null }

export function buildHall(ctx: RoomContext): RoomScene {
  const { sorted, shadows, ground, over } = ctx;
  const t0 = performance.now();
  const art = paintHall();
  const base = new Sprite(canvasTexture(art.base));
  base.scale.set(PX);
  ground.addChild(base);
  for (const o of art.occluders) {
    const s = new Sprite(canvasTexture(o.canvas));
    s.scale.set(PX);
    s.position.set(o.x0 * PX, o.y0 * PX);
    // Sorted by the solid's north edge: whoever stands behind it is hidden by it, and their shadow is cut there.
    s.zIndex = (o.north + 0.5) * PX;
    sorted.addChild(s);
  }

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
  const addFire = (x: number, flameFoot: number, gy: number, z: number, seed: number, big: boolean, depth: number, light = big ? BRAZIER : TORCH, size = big ? [11, 15] : [7, 10]) => {
    const frames = packTextures(flameFrames(8, seed, size[0], size[1]).map(f => f.texture()));
    const flame = stand(frames[0], x, flameFoot, depth + 0.1);
    const f: Fire = { flame, frames, x: flame.position.x, y: flameFoot * PX, gx: x * PX, gy: gy * PX, seed, lamp: null, flick: 1, pool: big ? POOL.brazier : POOL.torch };
    fires.push(f);
    lights.push({ x, gy, z, ...light, color: WARM });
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
  // The line of fires up the runner: braziers either side of the door, torchères, and great braziers on the dais
  // before the niche's pilasters.
  const great = standingBrazier(26), lowB = standingBrazier(14), stem = torchere(24);
  for (const side of [-1, 1]) {
    const x = AX + side * FIRE_D, foot = PLAN.dais.y0 + 16;
    stand(great, x, foot - DAIS_H[0]);
    footShadow(x + 3, foot - DAIS_H[0] - 1, 8, 3, 0.45);
    addFire(x, foot - DAIS_H[0] - great.h + 5, foot, great.h + DAIS_H[0], 7 + side, true, foot * PX);
    TORCHERES.forEach((foot, k) => {
      stand(stem, x, foot);
      footShadow(x + 2, foot - 1, 5, 2, 0.4);
      addFire(x, foot - stem.h + 2, foot, stem.h, 60 + k * 2 + side, false, foot * PX, TORCHERE, [9, 12]);
    });
  }
  for (const side of [-1, 1]) {
    const x = AX + side * FIRE_D, foot = PLAN.south.y0 - 18;
    stand(lowB, x, foot);
    footShadow(x + 3, foot - 1, 7, 3, 0.45);
    addFire(x, foot - lowB.h + 5, foot, lowB.h, 20 + side, true, foot * PX);
  }
  // The shaft's light on the dais's foot.
  lights.push({ x: SHAFT_AT.x, gy: SHAFT_AT.gy, z: 400, power: SHAFT_POWER, half: SHAFT_R * P * 0.62, reach: SHAFT_R * P * 1.6, color: SHAFT });

  // The fighters' shadows run from the fires, as `update` leaves them each frame, and gather in under them in the
  // shaft's light, which falls from overhead.
  const fireLight: FireLight[] = [];
  const lightFrame = { fires: fireLight, overhead: (x: number, y: number) => 2 * Math.max(0, 1 - Math.hypot(x / PX - SHAFT_AT.x, (y / PX - SHAFT_AT.gy) / 0.8) / (SHAFT_R * P)) };
  const night = ctx.light({
    ambient: art.ambient, wash: bakeWash(art, lights), px: PX, color: AMBIENT,
    // Painted as a heightfield, its floor open round the fighters (no bench or machine to stand against): they take
    // the light map under each of their pixels, as the room does.
    fighters: 'map',
    frame: () => lightFrame,
  });
  // The side walls and piers stand in front of whoever is north of them: their shadows don't fall across their tops.
  for (const s of art.standing) night.shadowSolid(canvasTexture(s.canvas), s.x0, s.y0, (s.north + 0.5) * PX);
  const poolTex = { torch: fireTexture(Math.round(POOL.torch.rx * P), Math.round(POOL.torch.ry * P)), brazier: fireTexture(Math.round(POOL.brazier.rx * P), Math.round(POOL.brazier.ry * P)) };
  for (const f of fires) {
    f.lamp = night.lamp(f.pool === POOL.brazier ? poolTex.brazier : poolTex.torch, f.frames[0]);
    f.lamp.core!.anchor.copyFrom(f.flame.anchor);
    f.lamp.core!.position.set(Math.round(f.x / PX), Math.round(f.y / PX));
  }

  // ------------------------------------------------ the banners
  const banners: Banner[] = [];
  for (const s of slots()) {
    const t = s.team, trim = t ? trimFor(t) : STANDARD, cloth = t ? bannerCloth(t) : standardCloth(), tex = cloth.texture();
    const standard = s.kind === 'standard', side = s.kind === 'side';
    // Side banners hang at the plinth's depth, the podium's on the north wall's face.
    const depth = side ? s.row * P + 12 : NORTH_FACE;
    const cx = s.cx, rodZ = standard ? NICHE.spring + NICHE.rise - 8 : side ? FOOT_Z + cloth.h - ROD_ROW : PANEL_ROD_Z;
    const rodRow = depth - rodZ, clothTop = rodRow - ROD_ROW;
    const x0 = Math.round(cx - cloth.w / 2);
    // The rod: from the wall to past the cloth for a side banner, across the niche for ours, across the wall for the
    // podium's either side.
    if (!side) {
      const rod = standard ? crossRod(NICHE.half * 2 - 7) : crossRod(cloth.w + 10, trim.rod), r = new Sprite(rod.texture());
      r.scale.set(PX);
      r.position.set((Math.round(cx - rod.w / 2)) * PX, (rodRow - 2) * PX);
      r.zIndex = depth * PX - 0.2;
      sorted.addChild(r);
    } else {
      const reach = Math.round(BANNER_X + cloth.w / 2 - PLAN.side[1]) + 1, rod = bannerRod(t!, reach, s.east), r = new Sprite(rod.texture());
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
    lamp.pool.tint = standard ? 0xfff0d2 : 0xffc890;
    lamp.pool.position.set(Math.round(cx), Math.round(clothTop + cloth.h * 0.48));
    const light = !t ? 0.7 : side ? 0.22 + 0.2 * Math.max(0, (16 - t.place[0]) / 14) : 0.24;
    lamp.pool.alpha = light;
    const rank = t ? TEAMS.indexOf(t) : -1;
    banners.push({
      // Those flat on the north wall stir least.
      rows, x: x0 * PX, w: cloth.w * PX, phase: rank * 1.37, reach: side ? SWAY.reach[0] + (SWAY.reach[1] - SWAY.reach[0]) * Math.min(1, trim.h / 68) : SWAY.reach[0],
      clothTop, h: cloth.h, lamp, light, fire: side ? torchOf.get(s.bay) ?? null : null,
    });
    // The plinth under it with its plaque, on the floor (the podium's on the dais's front step, in their metals).
    const plinthW = standard ? 46 : side ? cloth.w + 8 : 40, metal = !t || t.us ? GOLD : t.place[0] === 2 ? SILVER : BRONZE;
    if (!side) {
      const foot = PLAN.dais.y1 - 4;
      stand(plinth(plinthW, metal), cx, foot - DAIS_H[1]);
      footShadow(cx + 3, foot - DAIS_H[1] - 2, plinthW / 2 + 1, 4, 0.4);
    } else {
      const foot = s.row * P + 20;
      stand(plinth(plinthW, metal), cx, foot);
      footShadow(cx + 3, foot - 2, 22, 5, 0.42);
    }
  }

  // ------------------------------------------------ the shaft
  const effects = new Container();
  over.addChild(effects);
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

  const scene: RoomScene = {
    entry: { x: HALL_ENTRY.x, y: HALL_ENTRY.y, facing: 1 },
    camera: {
      hold: { x0: AX * PX, x1: AX * PX, y0: LOOK.feet * B, y1: (H - VIEW_TILES / 2) * B },
      margin: 3 * B,
      bounds: { x0: 0, y0: (PLAN.north.y0 - WALL_H - 8) * PX, x1: CW * PX, y1: CH * PX },
    },
    // Down the nave the view follows the player, easing to a stop short of the door. Over the last tiles to the dais
    // it lifts: where the feet sit in the view eases down toward its foot as the view widens a little, both by one
    // eased share of the walk, until the north wall shows whole over the player. Every edge of the view moves the way
    // the player does, so walking up or back only ever moves it one way, and stopping stops it.
    view: p => {
      const feet = Math.max(LOOK.feet, p.y / B), e = smooth((LOOK.feet + LOOK.ease - feet) / LOOK.ease);
      const tall = LOOK.feet + LOOK.below - LOOK.top, zoom = Math.min(1, VIEW_TILES / tall) ** e;
      // Where the feet sit, as a share of the view's height down from its top: following, then framed.
      const at = (VIEW_TILES / 2 + AIM) / VIEW_TILES, framed = (LOOK.feet - LOOK.top) / tall;
      const high = VIEW_TILES / zoom, y = feet - (at + (framed - at) * e) * high + high / 2;
      return { x: AX * PX, y: softMin(y, H - VIEW_TILES / 2, 3) * B, zoom };
    },
    update({ dt, time, view }) {
      fireLight.length = 0;
      for (const f of fires) {
        f.flick = flicker(time, f.seed);
        fireLight.push({ gx: f.gx, gy: f.gy, power: f.flick * 0.7, flick: f.flick });
      }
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
        b.lamp.pool.alpha = b.light * (b.fire ? 0.85 + 0.15 * b.fire.flick : 0.92 + 0.08 * valueNoise(time * 0.13, 5, 91));
        // A cloth wholly out of view (its widest swing, and a margin for the camera's next move) keeps its rows where
        // they were: their places are the time's alone, so they are right again once it is back in view.
        const swing = 1.35 * b.reach * PX + VIEW_MARGIN;
        if (b.x + b.w + swing < view.x0 || b.x - swing > view.x1 || (b.clothTop + b.h) * PX + VIEW_MARGIN < view.y0 || b.clothTop * PX - VIEW_MARGIN > view.y1) continue;
        const w = ((time + b.phase) / SWAY.period) * 2 * Math.PI;
        for (let y = LOOPS; y < b.rows.length; y++) {
          const k = Math.min(1, (y - LOOPS) / Math.max(1, b.h - LOOPS - 1));
          const off = b.reach * draught * (k ** 1.4 * Math.sin(w) + 0.35 * k * k * Math.sin(w * 1.9 - k * 2.4 + b.phase));
          b.rows[y].position.x = off * PX;
        }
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

