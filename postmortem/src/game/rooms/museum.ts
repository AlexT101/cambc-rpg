import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { Frame } from '../atlas';
import { Body, contentBounds } from '../breath';
import { B } from '../foliage';
import { facets, glintFrames } from '../fx/glints';
import { bayer, FOOT_OFFSET, footSize, footTexture, glowTexture, pixelTexture, setPixel } from '../fx/pixel';
import { valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, World, type Entity } from '../world';
import type { RoomContext, RoomScene } from './index';
import {
  BAYS, bench, cloche, column, cushion, desk, DOOR_TOP, FACADE, frame, H, hourglassFrames, NORTH_FACE, P, paintFacade, paintGallery, planter, plinth,
  rope, SILL_FACE, stanchion, W,
} from './gallery';
import { banner, middle, placeX, statue } from './props';
import { BRONZE, MARBLE, TERRA } from './amphitheatre';
import { packTextures } from '../sheet';

/**
 * The museum: a foyer, and through a pillared doorway a hall of exhibits, each an object from the game on a plinth
 * with a story from our season, read with E. A runner leads up the nave to a dais where the altar floats between two
 * bronze champions; shafts of daylight fall from above.
 */

/** World pixels an art pixel; a character pixel. */
const PX = B / P, CPX = B / 40;

/** What stands on a plinth: a character sprite, an item under glass, a statue recast in bronze, or our own art. */
type Show =
  | { kind: 'sprite'; name: string; low?: boolean }
  | { kind: 'item'; row: number; column: number }
  | { kind: 'statue'; name: string }
  | { kind: 'altar' } | { kind: 'hourglass' } | { kind: 'ghost' };

interface Exhibit { x: number; y: number; label: string; show: Show; lines: string[] }

/**
 * The exhibits, a tour from the door: the first row about the economy and the clock, the second about risk, the dais
 * about the draft, the altar and the rival we feared. Every number is from research/CHANGES.md and EXPERIMENTS.md, but
 * the hourglass's finals count: our "Turn rollover" turns in replays/finals/ (603 of 686,031 champion turns over our 168
 * games, 97 of them in the 42 against Claudus Maximus); the fuel passes with GPT-6 Astra and Fish's OCaml finding are the
 * team's own account. The altar's floor is CHANGES 458, then 508.
 */
const EXHIBITS: Exhibit[] = [
  {
    x: 7, y: 14, label: 'Gem cluster', show: { kind: 'sprite', name: 'gem-cluster' },
    lines: [
      'Prism gains 1.5 Focus for every gem she carries, and her spells scale with Focus. So we stopped tributing her gems.',
      'Allies give her their camp captures, and she carries the team\'s gems until there are enough to win outright. That one change won 56.8% of 40,960 games against our previous bot.',
      'In half our games she ends up holding the winning bag: a median of 542 gems, which takes about 57 turns to tribute.',
      'Capping her bag lost 9 to 22 points. Losing it still hurts, though: we won 92.9% of games where she never died, and 60.4% where she did.',
    ],
  },
  {
    x: 13, y: 14, label: 'Gold cluster', show: { kind: 'sprite', name: 'gold-cluster' },
    lines: [
      'Early on, 16 of the top 18 teams were buying Treasure emblems. We weren\'t, and that\'s where almost all their extra gold came from.',
      'So we built an emblem lab that plays our bot against itself with random emblem choices. Its second run played 800,000 games and changed 42% of our choices.',
      'Our Prism buys Health shards first. A Focus shard only gives her 8 Focus, about five gems\' worth, and she already has the gems.',
      'Greed never paid for itself. Making it our sixth emblem lost 8.5 points.',
    ],
  },
  {
    x: 3, y: 14, label: 'Hourglass', show: { kind: 'hourglass' },
    lines: [
      'Every turn gets 100,000 fuel. Run out and you lose the rest of the turn.',
      'A fifth of our Prism\'s deaths came from her turns running out of fuel.',
      'Starting a new goal with under 4,000 fuel left ran out 98% of the time, so we stopped doing it.',
      'Our escape planner looks five turns ahead in a 15x15 area. With 43,000 fuel per plan it won 33.9% of games. With 10,000, it won 51.9%.',
      'In the finals our champions still ran out on 603 of 686,031 turns, about 3.6 a game. We ran pass after pass of fuel optimizations with GPT-6 Astra, but never got it down to zero.',
      'Intercontinental Fish found that bots written in OCaml got more favorable fuel limits. We didn\'t know about that until after the final submission deadline.',
    ],
  },
  {
    x: 17, y: 14, label: 'Ward', show: { kind: 'item', row: 7, column: 0 },
    lines: [
      'Our draft plans our wards before the game starts: one tile for each camp group and altar.',
      'With the plan, each champion placed 28 wards a game instead of 18, and surprise deaths fell by a quarter.',
      'When something we can\'t see hits us, we ward the bush covering at least a quarter of the spots it could be standing in.',
    ],
  },
  {
    x: 3, y: 10, label: 'Ghost', show: { kind: 'ghost' },
    lines: [
      'Our first rule for staying alive: never step onto a tile we\'d have to run from right away. Deaths fell by about 29%.',
      'A bush won\'t hide you if there\'s an enemy ward in it you can\'t see. Accounting for that prevented 196 deaths we\'d traced.',
      'We now count a fight as lost if our champion falls before any of theirs. Deaths went from 5.41 a game to 4.93.',
      'But making our Prism any more careful always lost. The farming she gave up cost more than the deaths she avoided.',
    ],
  },
  {
    x: 7, y: 10, label: 'Monolith', show: { kind: 'sprite', name: 'monolith', low: true },
    lines: [
      '200 gems and 20,000 health. On maps with one, the top teams captured it in more than half their games. We managed 17%.',
      'Now we only attack a Monolith when the team can clear it within 20 rounds. Our captures went from 121 to 208.',
      'If one is in reach of our spawn, we attack it from there and heal at the end of every turn. On one test map it fell in about 660 rounds instead of 1,400.',
    ],
  },
  {
    x: 13, y: 10, label: 'Teleport crystal', show: { kind: 'item', row: 7, column: 2 },
    lines: [
      'On a test map with every altar walled off by holes, our champions once stood still from round 150 on. The game ended 0 to 0.',
      'Now, when no altar can be reached on foot, we buy a crystal first. That map now ends in a 1,000-gem win at round 1,506.',
      'Mite used crystals to hop walls 5 to 12 times a game. Our own crystal shortcuts never beat walking.',
    ],
  },
  {
    x: 17, y: 10, label: 'Altar lock', show: { kind: 'item', row: 7, column: 1 },
    lines: [
      'Costs 10 gold, and you can carry one at a time. We buy one on every trip to the shop.',
      'In local tests, locks looked useless: never buying one scored 51%. On the live ladder, dropping our early locks cost about 2.7 points, and 6.6 on one-altar maps.',
      'We timed locks to land just before an enemy\'s tribute finished. It happened 53 times live, and they broke the lock in a median of 13 rounds and banked anyway.',
    ],
  },
  {
    x: 6, y: 5, label: 'Prism Statue', show: { kind: 'statue', name: 'prism' },
    lines: [
      'Our draft picked her in 90% of three-pick teams, 94% of four-pick teams and 95% of five.',
      'Our draft is a model trained on about a million self-play games with random drafts. It looks at 92 features of the map and the picks.',
      'Retraining it on our current bot\'s games was worth about 3 points. Old data hurt more than missing features.',
    ],
  },
  {
    x: 10, y: 5, label: 'Altar', show: { kind: 'altar' },
    lines: [
      'Small bags aren\'t worth the walk. Making champions farm on until they held 25 gems grew our tributes from about 20 gems to about 40.',
      'Our final bot works out each trip\'s floor instead: higher for a long walk or fast farming, lower while our carriers keep dying.',
      'We copied a feint from Mite: next to an altar, start a tribute at the end of every turn, since it\'s free, and cancel it next turn if needed.',
      'When an enemy started a winning tribute, rushing in to stun it got 63% of our runners killed within 25 rounds. Now we wait and arrive just in time to stop it.',
    ],
  },
  {
    x: 14, y: 5, label: 'Vesper Vale Statue', show: { kind: 'statue', name: 'xayah' },
    lines: [
      'The champion we feared most. Intercontinental Fish fed theirs gold until she could kill Prisms carrying hundreds of gems.',
      'When she got those kills, she had a median of 465 Strength and 6,200 health. Our Prism had 2,300.',
      'In games where Fish\'s Vesper died even once, we won 76.3%.',
      'Mite drafted her 86% of the time and gave her more than half their gold.',
    ],
  },
];

const CURATOR_LINES = [
  'Welcome to the museum! Each exhibit is something our bot learned this season, and every number on the plaques was measured in real games.',
  'We tested changes on 20,000 games or more. At a thousand, the noise is bigger than most gains.',
  'To make that possible, we built our own game runner. It plays 4.7 times as many games an hour, with replays identical to the official engine\'s.',
  'We shipped over 500 changes this season. Here are a few of them.',
];

/** Where the camp icons hang as paintings (atlas cells), west to east on the north wall, then the foyer's. */
const PAINTINGS = { north: [[0, 1], [1, 0]], foyer: [[0, 6], [0, 0]] };

/** The paintings' ground, darkest first: a cool slate, so the icons' warm colours stand off it. */
const CANVAS = [0x16151d, 0x1f2030, 0x2a2d40, 0x373c52];

/** A frame trimmed to its opaque pixels: the camp icons don't all sit in the middle of their cells. */
function trimmed(frame: Frame): Texture {
  const src = frame.texture.source.resource as CanvasImageSource, f = frame.texture.frame;
  const ctx = Object.assign(document.createElement('canvas'), { width: f.width, height: f.height }).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, f.x, f.y, f.width, f.height, 0, 0, f.width, f.height);
  const d = ctx.getImageData(0, 0, f.width, f.height).data;
  let x0 = f.width, y0 = f.height, x1 = -1, y1 = -1;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (d[(y * f.width + x) * 4 + 3]) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return frame.texture;
  return new Texture({ source: frame.texture.source, frame: new Rectangle(f.x + x0, f.y + y0, x1 - x0 + 1, y1 - y0 + 1) });
}

/** The doorway's columns, the foyer's furniture, and the posts of the rope before the dais, by tile. */
const COLUMNS = [8, 12], POSTS = [5, 8, 12, 15], PLANTERS = [[6, 21], [14, 21], [6, 27], [14, 27]];

/**
 * Daylight from high up, as the islands' sunbeams fall: shafts slanting down to the east a pixel every two rows, and
 * where each lands (art pixels) a pool on the floor. Additive, faint.
 */
const BEAMS = [{ x: 262, y: 140, w: 26 }, { x: 150, y: 300, w: 20 }, { x: 375, y: 300, w: 20 }];
const BEAM_ALPHA = 0.07, POOL_ALPHA = 0.16, BEAM_TOP = 14;

export function museumWorld(): World {
  const w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, Tile.Wall);
  const floor = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.set(x, y, Tile.Ground); };
  floor(1, 20, 4, 17);
  floor(8, 13, 17, 21);
  floor(6, 15, 21, 28);
  floor(9, 12, 28, 29);
  w.exits.push({ x0: 9, y0: 28, width: 3, height: 1 });
  for (const e of EXHIBITS) w.add({ sprite: 'exhibit', x: e.x, y: e.y, label: e.label, lines: e.lines });
  for (const x of COLUMNS) w.add({ sprite: 'column', x, y: 20 });
  for (const x of POSTS) w.add({ sprite: 'post', x, y: 7 });
  for (const x of [6, 7, 13, 14]) w.add({ sprite: 'rope', x, y: 7 });
  for (const [x, y] of PLANTERS) w.add({ sprite: 'planter', x, y });
  // Willow sits on the desk, so the desk is where she is spoken to.
  w.add({ sprite: 'desk', x: 6, y: 23, w: 2, label: 'Willow', lines: CURATOR_LINES });
  w.add({ sprite: 'bench', x: 13, y: 23, w: 2 });
  w.add({ sprite: 'willow', x: 6, y: 22, w: 2 });
  return w;
}

/**
 * A statue's marble recast in bronze by its tones' ranks, not their values, so statues cut from light and dark
 * sprites come out the same bronze: the brightest twelfth of its pixels catch the highlight, the rest share the
 * five darker steps evenly.
 */
export function bronzed(r: Raster): Raster {
  const count = new Array(MARBLE.length).fill(0);
  let total = 0;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const c = r.get(x, y);
    if (c >= 0) { count[MARBLE.indexOf(c)]++; total++; }
  }
  const to: number[] = [];
  let before = 0;
  count.forEach((n, i) => {
    const v = (before + n / 2) / total;
    to[i] = v < 1 / 12 ? 0 : Math.min(5, 1 + Math.floor(((v - 1 / 12) / (11 / 12)) * 5));
    before += n;
  });
  const out = new Raster(r.w, r.h);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const c = r.get(x, y);
    if (c >= 0) out.set(x, y, BRONZE[to[MARBLE.indexOf(c)]]);
  }
  return out;
}

/** A sprite of art pixels, its anchor in texels, at `scale` art pixels a tile. */
function art(t: Texture, ax: number, ay: number, scale = P): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(B / scale);
  return s;
}

/** A shadow cast east and north from a footprint `w` by `d` art pixels: solid near it, dithered off at its end. */
export function castShadow(w: number, d: number, reach: number): Texture {
  const tw = w + reach + 1, th = d + Math.ceil(reach * 0.8) + 1;
  return pixelTexture(tw, th, img => {
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      // How far along the light the footprint must slide to cover this pixel.
      let t = Infinity;
      for (let s = 0; s <= reach; s++) {
        const fx = x - s, fy = y - (th - d) + Math.round(s * 0.8);
        if (fx >= 0 && fx < w && fy >= 0 && fy < d) { t = s; break; }
      }
      if (t === Infinity) continue;
      const f = t / Math.max(1, reach);
      if (f > 0.55 && bayer(x, y) < (f - 0.55) / 0.45) continue;
      setPixel(img, x, y, 0xffffff, f < 0.3 ? 255 : 170);
    }
  });
}

/** A shaft of light `w` art pixels across and `len` rows long, slanting a pixel east every two rows, fading in from the top. */
export function beamTexture(w: number, len: number): Texture {
  const tw = w + Math.ceil(len / 2) + 1;
  return pixelTexture(tw, len, img => {
    for (let y = 0; y < len; y++) for (let x = 0; x < tw; x++) {
      const u = x - (y >> 1);
      if (u < 0 || u >= w) continue;
      const across = Math.abs(u + 0.5 - w / 2) / (w / 2), along = y / len;
      // Two levels: a core and a dithered edge, the whole fading in down its first half.
      const v = (across < 0.55 ? 2 : across < 0.9 ? 1 : 0) * Math.min(1, along * 2);
      const level = Math.floor(v + bayer(x, y) * 0.999);
      if (level > 0) setPixel(img, x, y, 0xffffff, level >= 2 ? 255 : 130);
    }
  });
}

interface Glinter { sprite: Sprite; points: [number, number][]; frames: Texture[]; next: number; z: number }

export function buildMuseum(ctx: RoomContext): RoomScene {
  const { atlases, ground, sorted, shadows, over } = ctx;
  const t0 = performance.now();
  const gallery = paintGallery();
  ground.addChild(art(canvasTexture(gallery.base), 0, 0));
  const lintel = art(canvasTexture(gallery.lintel), 0, 0);
  lintel.zIndex = (SILL_FACE + 1) * PX;
  sorted.addChild(lintel);

  // Paintings and banners on the walls: the visualiser's camp icons in gilt frames over a dark ground.
  {
    const wall = new Container();
    const hang = (cell: number[], cx: number, faceRow: number) => {
      const f = atlases.frame('camp-icons-atlas', cell[0], cell[1]), size = 37, fr = frame(size, size);
      const x0 = cx - (fr.w - 1) / 2, y0 = faceRow - 63;
      // A painted ground lit softly behind the subject, in whole steps dithered at their seams: the icons' black
      // outlines and shadows vanish into a flat dark one.
      const back = new Raster(size, size);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const d = Math.hypot(x + 0.5 - size / 2, (y + 0.5 - size * 0.44) * 1.1) / (size * 0.62);
        back.set(x, y, CANVAS[Math.max(0, Math.min(CANVAS.length - 1, Math.floor((1 - d) * CANVAS.length + bayer(x, y) - 0.5)))]);
      }
      const tex = trimmed(f), b = art(back.texture(), 0, 0), pic = new Sprite(tex), fs = art(fr.texture(), 0, 0);
      b.position.set((x0 + 3) * PX, (y0 + 3) * PX);
      pic.scale.set(PX);
      pic.position.set((x0 + 3 + Math.floor((size - tex.width) / 2)) * PX, (y0 + 3 + Math.floor((size - tex.height) / 2)) * PX);
      fs.position.set(x0 * PX, y0 * PX);
      wall.addChild(b, pic, fs);
    };
    const mirror = (x: number) => W * P - 1 - x;
    hang(PAINTINGS.north[0], BAYS.painting, NORTH_FACE);
    hang(PAINTINGS.north[1], mirror(BAYS.painting), NORTH_FACE);
    hang(PAINTINGS.foyer[0], BAYS.painting, SILL_FACE);
    hang(PAINTINGS.foyer[1], mirror(BAYS.painting), SILL_FACE);
    const flag = banner(TERRA).texture();
    for (const x of [BAYS.banner, mirror(BAYS.banner)]) {
      const s = art(flag, 4, 0);
      s.position.set(x * PX, (NORTH_FACE - 64) * PX);
      wall.addChild(s);
    }
    ground.addChild(wall);
  }

  // Light pools where the shafts land, under everything; the shafts themselves over everything.
  const pools: Sprite[] = [], shafts: Sprite[] = [];
  for (const b of BEAMS) {
    const pool = new Sprite(glowTexture(Math.round(b.w * 1.1), Math.round(b.w * 0.6), 3, 1.2));
    pool.anchor.set(0.5);
    pool.scale.set(PX);
    pool.tint = 0xfff2cf;
    pool.blendMode = 'add';
    pool.position.set((b.x + 0.5) * PX, (b.y + 0.5) * PX);
    ground.addChild(pool);
    pools.push(pool);
    const len = b.y - BEAM_TOP, tex = beamTexture(b.w, len), s = new Sprite(tex);
    s.scale.set(PX);
    s.tint = 0xfff0c2;
    s.blendMode = 'add';
    // Its foot's middle lands on the pool.
    s.position.set(Math.round(b.x - b.w / 2 - len / 2) * PX, BEAM_TOP * PX);
    over.addChild(s);
    shafts.push(s);
  }
  // Dust turning in the shafts.
  const motes: { s: Sprite; beam: number; u: number; v: number; phase: number; speed: number }[] = [];
  BEAMS.forEach((_, i) => {
    for (let n = 0; n < 9; n++) {
      const s = new Sprite(Texture.WHITE);
      s.setSize(PX, PX);
      s.tint = 0xfff6dc;
      s.blendMode = 'add';
      over.addChild(s);
      motes.push({ s, beam: i, u: Math.random(), v: Math.random(), phase: Math.random() * 6.3, speed: 0.01 + Math.random() * 0.012 });
    }
  });

  // ------------------------------------------------ props
  const footOf = (ty: number, inset = 5) => (ty + 1) * P - inset;
  const tileX = (tx: number) => tx * P + 12;
  const shadowTint = 0x0a0b10;
  const shadow = (tex: Texture, x0: number, y0: number, alpha: number) => {
    const s = new Sprite(tex);
    s.scale.set(PX);
    s.tint = shadowTint;
    s.alpha = alpha;
    s.position.set(x0 * PX, y0 * PX);
    shadows.addChild(s);
  };
  /** A raster standing with its anchor (middle, foot) at art pixel (x, foot). */
  const stand = (r: Raster, x: number, foot: number, z = foot) => {
    const s = art(r.texture(), middle(r.w), r.h - 1);
    s.position.set(placeX(x, r.w) * PX, foot * PX);
    s.zIndex = z * PX;
    sorted.addChild(s);
    return s;
  };

  const tall = plinth(23, 11, 16), low = plinth(27, 13, 8);
  const tallShadow = castShadow(23, 11, 4), lowShadow = castShadow(27, 13, 4);
  const glow: { s: Sprite; base: number; phase: number; rate: number }[] = [];
  const glinters: Glinter[] = [];
  const animated: { s: Sprite; frames: Texture[]; rate: number; phase: number }[] = [];
  const floats: { s: Sprite; y: number; amp: number; rate: number; phase: number }[] = [];
  const pool = (x: number, y: number, rx: number, ry: number, color: number, alpha: number) => {
    const s = new Sprite(glowTexture(Math.round(rx * P), Math.round(ry * P), 4));
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.tint = color;
    s.blendMode = 'add';
    s.position.set((x + 0.5) * PX, (y + 0.5) * PX);
    ground.addChild(s);
    glow.push({ s, base: alpha, phase: glow.length * 1.7, rate: 1.6 + 0.3 * (glow.length % 3) });
  };
  /** A character frame standing at art pixel (x, y), its feet there; on the characters' grid. */
  const figure = (f: Frame | Texture, x: number, y: number, z: number, anchor?: { x: number; y: number }) => {
    const tex = 'texture' in f ? f.texture : f;
    const s = new Sprite(tex);
    const ax = anchor?.x ?? (f as Frame).anchorX, ay = anchor?.y ?? (f as Frame).anchorY;
    s.anchor.set(Math.round(ax) / tex.width, Math.round(ay) / tex.height);
    s.scale.set(CPX);
    s.position.set(Math.round(((x + 0.5) * PX) / CPX) * CPX, Math.round(((y + 1) * PX) / CPX) * CPX);
    s.zIndex = z;
    sorted.addChild(s);
    return s;
  };
  const SHINY: Record<string, number> = { 'gem-cluster': 0xffc4f0, 'gold-cluster': 0xfff0b0, altar: 0xe8d4ff, monolith: 0xcfe0ff };
  const shine = (sprite: Sprite, name: string, z: number) => {
    const f = atlases.sprite('characters', name, 0), points = facets(f);
    if (points.length) glinters.push({ sprite, points, frames: glintFrames(SHINY[name]), next: Math.random() * 3, z });
  };

  for (const e of EXHIBITS) {
    const x = tileX(e.x), show = e.show;
    const big = show.kind === 'statue' || (show.kind === 'sprite' && show.low);
    if (show.kind === 'altar') {
      // The altar floats over the dais's medallion, as it does outdoors.
      const f = atlases.sprite('characters', 'altar', 0), feet = e.y * P + 20;
      const s = figure(f, x, feet - 1, feet * PX);
      floats.push({ s, y: s.position.y, amp: 0.05 * B, rate: 1.6, phase: 0 });
      s.position.y -= 0.08 * B;
      shine(s, 'altar', feet * PX + 1);
      pool(x, feet - 6, 2.2, 1.3, 0xb9a6ff, 0.22);
      const fs = new Sprite(footTexture(7, 3, 1));
      fs.anchor.set(0.5);
      fs.scale.set(PX);
      fs.tint = shadowTint;
      fs.alpha = 0.3;
      fs.position.set((x + 0.5) * PX, (feet - 1.5) * PX);
      shadows.addChild(fs);
      continue;
    }
    const pl = big ? low : tall, foot = footOf(e.y, big ? 4 : 5), r = pl.raster;
    stand(r, x, foot);
    shadow(big ? lowShadow : tallShadow, x - middle(r.w), foot - (big ? 13 : 11) - Math.ceil(4 * 0.8), 0.2);
    // The exhibit stands on its plinth's top, a little shadow under it.
    const top = foot - (r.h - 1) + pl.stand, z = foot * PX + 0.5;
    const contact = new Sprite(footTexture(big ? 8 : 6, 2, 1));
    contact.anchor.set(0.5);
    contact.scale.set(PX);
    contact.tint = shadowTint;
    contact.alpha = 0.28;
    contact.position.set((x + 0.5) * PX, (top + 0.5) * PX);
    contact.zIndex = z - 0.2;
    sorted.addChild(contact);
    switch (show.kind) {
      case 'sprite': {
        const s = figure(atlases.sprite('characters', show.name, 0), x, top, z);
        if (SHINY[show.name]) shine(s, show.name, z + 1);
        if (show.name === 'gem-cluster') pool(x, foot - 4, 1.4, 0.85, 0xff4fcf, 0.34);
        if (show.name === 'gold-cluster') pool(x, foot - 4, 1.2, 0.75, 0xffb830, 0.28);
        if (show.name === 'monolith') pool(x, foot - 5, 1.5, 0.9, 0xd36bff, 0.22);
        break;
      }
      case 'statue': {
        const cut = statue(atlases.sprite('characters', show.name, 0), 1), s = art(bronzed(cut.raster).texture(), cut.ax, cut.ay, 40);
        s.position.set(Math.round(((x + 0.5) * PX) / CPX) * CPX, Math.round(((top + 1) * PX) / CPX) * CPX);
        // Facing the nave.
        if (e.x > 10) s.scale.x *= -1;
        s.zIndex = z;
        sorted.addChild(s);
        break;
      }
      case 'item': {
        const c = cushion(), dome = cloche();
        stand(c, x, top + 2, foot + 0.3);
        const f = atlases.frame('items-atlas', show.row, show.column);
        const item = new Sprite(f.texture);
        item.anchor.set(0.5, 1);
        item.scale.set(PX);
        item.position.set((x + 0.5) * PX, (top - 1) * PX);
        item.zIndex = (foot + 0.4) * PX;
        sorted.addChild(item);
        floats.push({ s: item, y: item.position.y, amp: PX * 0.6, rate: 1.1, phase: e.x });
        const d = stand(dome, x, top + 3, foot + 0.5);
        glinters.push({ sprite: d, points: [[-7, -19], [-6, -20], [-8, -15]], frames: glintFrames(0xe8f4ff), next: 1 + Math.random() * 4, z: (foot + 0.6) * PX });
        break;
      }
      case 'hourglass': {
        const frames = packTextures(hourglassFrames().map(r => r.texture())), s = art(frames[0], 5, 18);
        s.position.set(placeX(x, 11) * PX, (top + 1) * PX);
        s.zIndex = z;
        sorted.addChild(s);
        animated.push({ s, frames, rate: 7, phase: 0 });
        break;
      }
      case 'ghost': {
        // The visualiser's ghost of a fallen champion, in the first team's colour, adrift over its plinth.
        const s = figure(atlases.animation('characters', 'ren-ghost')[0], x, top - 3, z);
        s.alpha = 0.72;
        floats.push({ s, y: s.position.y, amp: PX * 1.5, rate: 0.9, phase: 1 });
        break;
      }
    }
  }

  // The doorway's columns, carrying the lintel.
  {
    const col = column(DOOR_TOP);
    for (const tx of COLUMNS) stand(col, tx === 8 ? 207 : W * P - 1 - 207, SILL_FACE);
  }
  // The rope before the dais, on gilt posts.
  {
    const post = stanchion(), foot = 7 * P + 13;
    for (const tx of POSTS) stand(post, tileX(tx), foot);
    for (const [a, b] of [[5, 8], [12, 15]]) {
      const span = tileX(b) - tileX(a), r = rope(span, 6), s = art(r.texture(), 0, 0);
      s.position.set(tileX(a) * PX, (foot - 16 + 1) * PX);
      s.zIndex = foot * PX - 0.5;
      sorted.addChild(s);
    }
  }
  // The foyer: planters in its corners, the curator's desk and a bench across the runner from it.
  {
    PLANTERS.forEach(([tx, ty], n) => {
      const foot = footOf(ty, 3), r = planter(40 + n);
      stand(r, tileX(tx), foot);
      shadow(castShadow(19, 7, 5), tileX(tx) - 9, foot - 7 - 4, 0.2);
    });
    const d = desk(), b = bench(), foot = footOf(23, 3);
    stand(d, 175, foot);
    stand(b, W * P - 1 - 175, foot);
    shadow(castShadow(45, 9, 5), 175 - 22, foot - 9 - 4, 0.2);
    shadow(castShadow(41, 7, 4), W * P - 1 - 175 - 20, foot - 7 - 4, 0.2);
  }
  // Willow keeps the desk.
  let curatorArrow: { dismiss(): void } | null = null;
  const curator = (() => {
    const frame = atlases.sprite('characters', 'willow', 0), body = new Body('willow', frame), x = 7 * B, y = (footOf(23, 3) - 21) * PX;
    body.scale.set(CPX, CPX);
    body.position.set(x, y);
    body.zIndex = y;
    sorted.addChild(body);
    const ft = footSize(frame.width), foot = new Sprite(footTexture(ft.rx, ft.ry, 1));
    foot.anchor.set(0.5);
    foot.scale.set(PX);
    foot.tint = shadowTint;
    foot.alpha = 0.3;
    foot.position.set((Math.floor((x + B * FOOT_OFFSET.x) / PX) + 0.5) * PX, (Math.floor((y + B * FOOT_OFFSET.y) / PX) + 0.5) * PX);
    shadows.addChild(foot);
    // An arrow over her head until she is first spoken to, as over the fight pit's bookie (by the signed scale, as
    // `Game.headOf` measures a head: she faces east, the bookie west).
    const c = contentBounds(frame);
    curatorArrow = ctx.marker({ x: x + (c.left + c.width / 2 - frame.anchorX) * body.scale.x, y: y - (frame.anchorY - c.top) * CPX }, 'down');
    return body;
  })();
  // Daylight through the door, warm on the mat.
  pool(262, 712, 1.6, 0.7, 0xffe2a8, 0.18);

  const live: { s: Sprite; frames: Texture[]; age: number; ride: Sprite; dx: number; dy: number }[] = [];
  const scene: RoomScene = {
    entry: { x: 10, y: 27, facing: 1 },
    camera: {
      hold: { x0: 10.5 * B, y0: 5.8 * B, x1: 10.5 * B, y1: 24 * B },
      margin: 3 * B,
      bounds: { x0: 0, y0: 0.2 * B, x1: W * B, y1: 29.4 * B },
    },
    use(e: Entity) {
      // She is spoken to at the desk: her arrow has done its work, and the game shows her lines.
      if (e.sprite === 'desk') { curatorArrow?.dismiss(); curatorArrow = null; }
      return false;
    },
    update({ dt, time, view }) {
      curator.breathe(time / 2.9 + 0.3);
      for (const f of floats) f.s.position.y = f.y - f.amp * (1 + Math.cos(time * f.rate + f.phase)) * 0.5;
      for (const a of animated) a.s.texture = a.frames[Math.floor(time * a.rate + a.phase) % a.frames.length];
      for (const g of glow) g.s.alpha = g.base * (0.85 + 0.15 * Math.cos(time * g.rate + g.phase));
      // The shafts brighten and dim as clouds pass far overhead, each in its own time.
      shafts.forEach((s, i) => {
        const k = 0.8 + 0.35 * valueNoise(time * 0.12, i, 91);
        s.alpha = BEAM_ALPHA * k;
        pools[i].alpha = POOL_ALPHA * k;
      });
      for (const m of motes) {
        const b = BEAMS[m.beam], len = b.y - BEAM_TOP;
        m.v = (m.v + dt * m.speed) % 1;
        const along = m.v * len, sway = Math.sin(time * 0.7 + m.phase) * 0.12;
        const across = ((m.u + sway + 1) % 1) * b.w;
        const x = b.x - b.w / 2 - len / 2 + across + along / 2, y = BEAM_TOP + along;
        m.s.position.set(Math.round(x) * PX, Math.round(y) * PX);
        // Dust shows where the light catches it: brightest mid-shaft, twinkling.
        m.s.alpha = 0.32 * Math.sin(Math.PI * m.v) * (0.6 + 0.4 * Math.sin(time * 2.3 + m.phase * 3));
      }
      // Glints on what shines: a star now and then on a facet, gone in half a second.
      for (const g of glinters) {
        const s = g.sprite;
        if (s.position.x < view.x0 || s.position.x > view.x1 || s.position.y < view.y0 || s.position.y > view.y1) continue;
        g.next -= dt;
        if (g.next > 0) continue;
        g.next = 1.6 + Math.random() * 3.2;
        const [px, py] = g.points[Math.floor(Math.random() * g.points.length)], fl = new Sprite(g.frames[0]);
        fl.anchor.set(0.5);
        fl.scale.set(CPX);
        fl.blendMode = 'add';
        fl.zIndex = g.z;
        sorted.addChild(fl);
        // It rides what it shines on, so a floating altar carries its glint.
        const dx = px * CPX * (Math.sign(s.scale.x) || 1) + CPX / 2, dy = py * CPX + CPX / 2;
        fl.position.set(s.position.x + dx, s.position.y + dy);
        live.push({ s: fl, frames: g.frames, age: 0, ride: s, dx, dy });
      }
      for (let i = live.length - 1; i >= 0; i--) {
        const l = live[i];
        l.age += dt;
        const k = Math.floor(l.age / 0.07);
        if (k >= l.frames.length) { l.s.destroy(); live.splice(i, 1); continue; }
        l.s.texture = l.frames[k];
        l.s.position.set(l.ride.position.x + l.dx, l.ride.position.y + l.dy);
      }
    },
  };
  console.debug(`museum painted in ${Math.round(performance.now() - t0)} ms`);
  return scene;
}

// ---------------------------------------------------------------- the building outside

let facadeArt: { body: Texture; shadow: Texture } | undefined;

/** The temple front on its footprint, and its cast shadow. */
export function museumBuilding(e: Entity): { body: Container; shadow: Container } {
  if (!facadeArt) {
    const f = paintFacade();
    facadeArt = { body: f.body.texture(), shadow: f.shadow.texture() };
  }
  const body = new Container(), shadow = new Container();
  body.addChild(art(facadeArt.body, 0, FACADE.oy, FACADE.P));
  shadow.addChild(art(facadeArt.shadow, 0, FACADE.shadowOy, FACADE.P));
  body.position.set(e.x * B, e.y * B);
  shadow.position.set(e.x * B, e.y * B);
  body.zIndex = (e.y + (e.h ?? 1)) * B - 1;
  return { body, shadow };
}
