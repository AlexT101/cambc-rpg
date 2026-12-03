import { Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import type { Frame } from '../atlas';
import { Body, contentBounds } from '../breath';
import { channelRing } from '../combat/visuals';
import { B } from '../foliage';
import { facets, glintFrames } from '../fx/glints';
import { bayer, FOOT_OFFSET, footSize, footTexture, glowTexture, pixelTexture, setPixel } from '../fx/pixel';
import { valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, World, type Entity } from '../world';
import type { RoomContext, RoomScene } from './index';
import {
  BAYS, bench, cloche, column, cushion, desk, DOOR_TOP, FACADE, frame, H, hourglassFrames, manual, NORTH_FACE, P, paintFacade, paintGallery, planter, plinth,
  rope, SILL_FACE, stanchion, W, weaponTrophy,
} from './gallery';
import { transceiver } from './garage-props';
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

/**
 * What stands on a plinth: a character sprite, an item under glass, a statue recast in bronze, our own art, a champion
 * starting a recall and cancelling it, or the garage's radio.
 */
type Show =
  | { kind: 'sprite'; name: string; low?: boolean }
  | { kind: 'item'; row: number; column: number }
  | { kind: 'statue'; name: string }
  | { kind: 'recall'; name: string }
  | { kind: 'altar' } | { kind: 'hourglass' } | { kind: 'ghost' } | { kind: 'manual' } | { kind: 'weapons' } | { kind: 'radio' };

interface Exhibit { x: number; y: number; label: string; show: Show; lines: string[] }

/** The recall's loop, seconds: it starts, its clock lights one turn end of five, it is cancelled, and it rests. */
const RECALL_LOOP = { start: 0.6, tick: 0.7, cancel: 2.6, fade: 0.25, period: 4.2 };
/** Its clock, sized to sit on a plinth's top (23 by 11). */
const RECALL_RING = { w: 20, h: 10 };
/** The radio's TX lamp, a step every 0.14 s: lit on each 1, a short call and then a pause. */
const TX_KEYING = '1010111011100000000000000000';

/**
 * The exhibits, a tour from the door: two rows of six, the first about the economy and the clock, the second about
 * risk, and the dais about the draft, the altar and the rival we feared. Every number is from references/CHANGES.md and
 * EXPERIMENTS.md, but the hourglass's finals count: our "Turn rollover" turns in replays/finals/ (603 of 686,031
 * champion turns over our 168 games, 97 of them in the 42 against Claudus Maximus). The hourglass's deaths, the
 * distance-map check (32-55k held back though `Pathing::to_group` is cached for the game; "dropped ~8% of the Prism's
 * gems") and what it skipped (farm's carry picks, `prism_eta`, `leave_for_prism`, which returns Leave::no short of
 * fuel): CHANGES 520; the 4k goal check, CHANGES 521; the checks themselves, references/finals `fuel_ok` gates (bot.cc
 * `goal_least`, farm.cc and capture.cc `group_ready`). The escape planner: EXPERIMENTS "Escape planner fuel" and
 * CHANGES 478 (oc-escape-v1 ~43k a build, 33.9% against the previous bot; the exact rewrite ~10k, oc-esc-f9 51.3%,
 * as bots/ocean plays; 600,725 out-of-fuel turns against 90,034). The ward's 23%: references/finals params.h `reveal_mass`
 * (0.234, tuned from CHANGES' 0.25). The bush: CHANGES 98 (196 deaths in v38's ladder replays; "deaths on stepping
 * into a bush 63 vs 81", -22%). The Monolith's 20 rounds: CHANGES 144 (`params::burst_rounds`). The fuel passes with GPT-6 Astra
 * and Fish's OCaml finding are the team's own account. The altar's floor is CHANGES 458, then 508. The rules manual's
 * token and coverage counts are the team's own; its example is cambc-rules.yaml's `fuel.end_turn`, found by
 * tools/probes' `probe-endturn-fuel` and in no doc. The recall: cambc-rules.yaml's `recall.channel`; the feint, CHANGES
 * 252 and 440 (Fish and Mite feint too); the ~90% of rounds it showed in self-play, EXPERIMENTS' lessons. The radio:
 * cambc-rules.yaml's `rounds.team_order`, `vision.visible_champions` and `memory.shared`; CHANGES 141 (the claim and
 * support intents in a 16-bit payload under an order-preserving rank) and the chase bit (bit 11, "Rosters count a
 * chasing ally from 7 tiles in place of 4"); Fish's low 20 bits, EXPERIMENTS "The priority's low 20 bits" (244 live
 * games). The sword and axe: `rounds.champion_order`; CHANGES 293 (idle allies nearer an enemy act later: ~52.0% of
 * 27,308, the reverse 44.4%) and 464 (Fish's contact order: two turns in a row across the round boundary; 52.9% of
 * 40,960 is on Fish's memento); its fit with our Prism is the team's own account.
 */
const EXHIBITS: Exhibit[] = [
  {
    x: 7, y: 14, label: 'Gem Cluster', show: { kind: 'sprite', name: 'gem-cluster' },
    lines: [
      'Prism gains 1.5 Focus for every gem she carries, and her spells scale with Focus. Our main strategy revolved around having her build up Focus the entire game by not tributing.',
      'Allies leave their gem captures to her, and she carries the team\'s gems until there are enough to win outright. That one change won 56.8% of 40,960 games against our previous bot.',
      'In half our games she ends up holding the winning bag: a median of 542 gems, which takes about 57 turns to tribute.',
      'Every cap on her bag we tried lost or broke even. Losing it still hurts, though: we won 92.9% of games where she never died, and 60.4% where she did.',
    ],
  },
  {
    x: 13, y: 14, label: 'Gold Cluster', show: { kind: 'sprite', name: 'gold-cluster' },
    lines: [
      'Early on, 16 of the top 18 teams were buying Treasure emblems. We weren\'t, and that\'s where almost all their extra gold came from.',
      'So we built a fitted emblem model that plays our bot against itself with random emblem choices to find the best emblem picks. Its second run played 800,000 games and changed 42% of our choices.',
      'Our Prism buys Health shards first. A Focus shard only gives her 8 Focus, about five gems\' worth, and she already has the gems.',
      'Greed never paid for itself. In our emblem lab, making it our seventh emblem cost 8.5 points of win rate.',
    ],
  },
  {
    x: 3, y: 14, label: 'Hourglass', show: { kind: 'hourglass' },
    lines: [
      'Every turn gets 100,000 fuel. Run out and you lose the rest of the turn.',
      'A fifth of our Prism\'s deaths came on turns where she ran out of fuel.',
      'To avoid running out, our code checks how much fuel is left before expensive work, and skips the work if there isn\'t enough.',
      'Starting a new goal with under 4,000 fuel left ran out 98% of the time, so we added a check to skip it.',
      'A check can be too careful, though. One kept back up to 55,000 fuel to build a map of walking distances, even after that map was built and saved for the game.',
      'On turns with less fuel left than that, our champions didn\'t plan which gem captures to leave to our Prism, and she ended up with about 8% fewer gems.',
      'Our escape planner looks five turns ahead in a 15x15 area. Its first version spent about 43,000 fuel on each plan, so retreating champions often ran out mid-turn. It won only 33.9% of games against our previous bot.',
      'We rewrote it to make exactly the same plans for about 10,000 fuel each, and it won 51.3%.',
      'In the finals our champions still ran out on 603 of 686,031 turns, about 3.6 a game. We ran pass after pass of fuel optimizations with GPT-6 Astra, but never got it down to zero.',
      'Intercontinental Fish found that bots written in OCaml got more favorable fuel limits. We didn\'t know about that until after the final submission deadline.',
    ],
  },
  {
    x: 5, y: 14, label: 'Rules Manual', show: { kind: 'manual' },
    lines: [
      'On the first day, we wrote one file with every rule of the game and every engine behavior we could find.',
      'Whenever an AI agent wasn\'t sure how something worked, it tested the engine and wrote the answer into the file.',
      'Some answers weren\'t in any doc. For example, calling the API to end your turn also consumes fuel, so trying to end your turn with less than 40 fuel left can paradoxically be the action that runs out of fuel.',
      'Every agent read the rules file at the start of every session. It used 34% fewer tokens than the organizers\' rules for LLMs, despite holding 32% more information.',
    ],
  },
  {
    x: 15, y: 14, label: 'Radio', show: { kind: 'radio' },
    lines: [
      'Each champion sets a priority: any whole number, readable by every champion that can see it. Within a team, higher acts first.',
      'The game gives a team only 8 bytes of shared memory, so priority became our second channel.',
      'Only the order between allies matters, so we kept the top bits for the turn order and packed a 16-bit message into the bottom: the camp a champion had claimed, and whether it was coming to help.',
      'Later a chase flag joined it, so allies counted a chasing champion into their fight from 7 tiles away instead of 4.',
      'Intercontinental Fish did it too. We decoded their bottom 20 bits from 244 games: masked to look random, they named a shared target, where it stood, its health and its cooldowns.',
    ],
  },
  {
    x: 17, y: 14, label: 'Ward', show: { kind: 'item', row: 7, column: 0 },
    lines: [
      'Before the game starts, our draft picks a ward tile for each camp group and altar, and our champions favor those tiles when they ward.',
      'With the plan, each champion placed 28 wards a game instead of 18, and surprise deaths fell by a quarter.',
      'When something we can\'t see hits us, we ward a bush that covers at least 23% of the spots it could be standing in.',
    ],
  },
  {
    x: 3, y: 10, label: 'Ghost', show: { kind: 'ghost' },
    lines: [
      'The key to winning fights is to avoid combat entirely when disadvantaged. Our bot has separate danger and retreat models, which meant it would often step onto a tile and then decide to retreat next turn.',
      'By making our bot calculate if it would want to retreat before moving, we reduced deaths by 29%.',
      'We further reduced deaths in other ways, such as by being more cautious around bushes.',
      'But most of the ways we tried to make our Prism more careful lost, because she spent less time farming.',
    ],
  },
  {
    x: 7, y: 10, label: 'Monolith', show: { kind: 'sprite', name: 'monolith', low: true },
    lines: [
      'Monoliths have 200 gems and 20,000 health. On maps with one, the top teams captured it in more than half their games. At first, we only managed 17%.',
      'Now, we attack a Monolith if our team can clear it within 20 rounds. That brought our Monolith captures up by 72%.',
      'If one is in reach of our spawn, we attack it from there and heal at the end of every turn.',
    ],
  },
  {
    x: 5, y: 10, label: 'Sword and Axe', show: { kind: 'weapons' },
    lines: [
      'Champions can set a turn priority to choose when they act relative to other champions.',
      'We initially thought that champions should set higher priorities in fights, so they act before the enemy.',
      'However, acting first often means having to walk into the enemy champion\'s range before you\'re able to attack. We experimented with letting champions nearer to an enemy take later turns, which won 52.0% of 27,308 games. The opposite, nearest acting first, won 44.4%.',
      'Once an enemy was in reach, we switched: take the last turn of one round, then raise priority for the first turn of the next.',
      'Being able to take two turns in a row resulted in our champions doing much more damage than the enemy would expect. This suited our Prism\'s heavy damage output.',
    ],
  },
  {
    x: 15, y: 10, label: 'Recall', show: { kind: 'recall', name: 'ren' },
    lines: [
      'A recall takes 5 turn ends to bring a champion home, and any damage cancels it.',
      'Even if we don\'t want to leave, we start a recall at the end of every turn.',
      'This recall can be freely canceled, so it can only ever save us a turn if we end up choosing to recall.',
      'Fish and Mite did the same.',
      'It fooled our own bot in self-play: enemies seemed to be recalling about 90% of the time. So we learned to believe a recall only once it\'s kept past the start of a turn.',
    ],
  },
  {
    x: 13, y: 10, label: 'Teleport Crystal', show: { kind: 'item', row: 7, column: 2 },
    lines: [
      'On a test map with every altar walled off by holes, our champions once stood still from round 150 on. The game ended 0 to 0.',
      'Now, when no altar can be reached on foot, we buy a crystal first. That map now ends in a 1,000-gem win at round 1,506.',
      'On one map walled into a ring of monsters, Mite hopped them with crystals 5 to 12 times a game. Our own crystal shortcuts never paid off overall.',
    ],
  },
  {
    x: 17, y: 10, label: 'Altar Lock', show: { kind: 'item', row: 7, column: 1 },
    lines: [
      'An altar lock costs 10 gold, and a champion can carry only one at a time. We buy one on every trip to the shop.',
      'In local tests, locks looked useless: never buying one scored 51%. On the live ladder, dropping our early locks cost about 2.7 points of win rate, and 6.6 on one-altar maps.',
      'We tried timing locks to land just before an enemy\'s tribute finished. In our live ladder games, it happened 53 times, but they broke the lock in a median of 13 rounds and finished their tribute anyway. So we dropped the timed lock.',
    ],
  },
  {
    x: 6, y: 5, label: 'Prism Statue', show: { kind: 'statue', name: 'prism' },
    lines: [
      'Our draft picked Prism in 90% of three-pick teams, 94% of four-pick teams and 95% of five-pick teams.',
      'She was the core of our combat-centric strategy.',
    ],
  },
  {
    x: 10, y: 5, label: 'Altar', show: { kind: 'altar' },
    lines: [
      'We found that tributing smaller bags isn\'t worth the walk. Initially, we set a hard floor of 25 gems before a champion would consider tributing.',
      'Our final bot calculates the trip\'s floor instead: higher for a long walk or if we have fast farming opportunities, lower while our carriers keep dying.',
      'We copied a feint from Mite: next to an altar, start a tribute at the end of every turn, since it\'s free, and cancel it next turn if needed.',
      'When an enemy started a winning tribute, rushing in to stun it got 63% of our runners killed within 25 rounds. Now we wait and arrive just in time to stop it.',
    ],
  },
  {
    x: 14, y: 5, label: 'Vesper Vale Statue', show: { kind: 'statue', name: 'xayah' },
    lines: [
      'The champion we feared most. Intercontinental Fish fed theirs gold until she could kill Prisms carrying a hundred gems or more.',
      'When she got those kills, she had a median of 465 Strength and 6,200 health. Our Prism had 2,300.',
      'In games where Fish\'s Vesper died even once, we won 76.3%. When she didn\'t, 44.8%.',
      'Mite drafted her 86% of the time and gave her more than half their gold.',
    ],
  },
];

const CURATOR_LINES = [
  'Hey, you found the museum! You can walk through the exhibits to learn more about various features of our bot.',
  'We tested almost every change on 10,000 games or more to reduce variance, all on custom-generated maps.',
  'To make that possible, we built our own game runner to be faster than the official engine. It\'s on display in the garage.',
  'In the end, we shipped over 500 changes this season.',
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
  /** Recall clocks: each ring, where its middle is (world pixels), and its depth. */
  const recalls: { ring: Graphics; group: Container; x: number; y: number; z: number }[] = [];
  /** The radio's TX lamp. */
  const lamps: Sprite[] = [];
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
    const big = show.kind === 'statue' || show.kind === 'radio' || (show.kind === 'sprite' && show.low);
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
      case 'weapons': {
        const s = art(weaponTrophy().texture(), 12, 26);
        s.position.set(placeX(x, 25) * PX, (top + 1) * PX);
        s.zIndex = z;
        sorted.addChild(s);
        break;
      }
      case 'radio': {
        // The garage's transceiver, its TX lamp keying a call now and then.
        const t = transceiver(), s = art(t.r.texture(), 15, t.r.h - 1), x0 = placeX(x, 30) - 15, y0 = top + 1 - (t.r.h - 1);
        s.position.set((x0 + 15) * PX, (top + 1) * PX);
        s.zIndex = z;
        sorted.addChild(s);
        const lamp = new Sprite(Texture.WHITE);
        lamp.setSize(PX, PX);
        lamp.tint = 0xff6a4a;
        lamp.position.set((x0 + t.tx.x) * PX, (y0 + t.tx.y) * PX);
        lamp.zIndex = z + 0.1;
        sorted.addChild(lamp);
        lamps.push(lamp);
        break;
      }
      case 'manual': {
        const s = art(manual().texture(), 8, 15);
        s.position.set(placeX(x, 17) * PX, (top + 1) * PX);
        s.zIndex = z;
        sorted.addChild(s);
        break;
      }
      case 'recall': {
        // A champion facing the nave, the visualiser's channel clock at its feet (white, as Mite's recall in the
        // coliseum) between the figure and the plinth's top, sized to the top and lit from its front, where the
        // figure's legs don't hide it.
        const s = figure(atlases.sprite('characters', show.name, 0), x, top, z);
        if (e.x > 10) s.scale.x *= -1;
        // In a render group of its own at the ring's depth: it is drawn again each time a pixel of it lights (about
        // 14 times a loop), and each redraw rebuilt the room's whole sorted layer.
        const ring = new Graphics(), group = new Container({ isRenderGroup: true });
        group.zIndex = z - 0.1;
        group.addChild(ring);
        sorted.addChild(group);
        recalls.push({ ring, group, x: (x + 0.5) * PX, y: (top + 0.5) * PX, z: z - 0.1 });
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
    curatorArrow = ctx.marker({ x: x + (c.left + c.width / 2 - frame.anchorX) * body.scale.x, y: y - (frame.anchorY - c.top) * CPX }, 'down', 'curator');
    return body;
  })();
  // Daylight through the door, warm on the mat.
  pool(262, 712, 1.6, 0.7, 0xffe2a8, 0.18);

  // Each glinter's star, made once at its depth and shown by its alpha: adding and destroying one per glint rebuilt
  // the room's draw order. One a glinter is enough, as a glint is gone (0.42 s) long before the next (1.6 s or more).
  const flashes = glinters.map(g => {
    const s = new Sprite(g.frames[0]);
    s.anchor.set(0.5);
    s.scale.set(CPX);
    s.blendMode = 'add';
    s.zIndex = g.z;
    s.alpha = 0;
    sorted.addChild(s);
    return { s, age: 0, live: false, dx: 0, dy: 0 };
  });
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
      for (const l of lamps) l.alpha = TX_KEYING[Math.floor(time / 0.14) % TX_KEYING.length] === '1' ? 1 : 0;
      // The recall: its clock shows at its start, lights one turn end of five, and goes as it is cancelled.
      {
        const L = RECALL_LOOP, u = time % L.period;
        for (const r of recalls) {
          // Hidden by its alpha: toggling `visible` rebuilds the layer's draw order.
          // The group too, so a body may keep its place past it while it draws nothing (zorder.ts); the fade is the
          // ring's, which packs its alpha as before.
          if (u < L.start || u >= L.cancel + L.fade) { r.ring.alpha = r.group.alpha = 0; continue; }
          r.group.alpha = 1;
          channelRing(r.ring, r.x, r.y, 0.2 * Math.min(1, Math.max(0, (u - L.start - 0.3) / L.tick)), 0xffffff, RECALL_RING, 0.5, r.z);
          r.ring.alpha = u < L.cancel ? 1 : 1 - (u - L.cancel) / L.fade;
        }
      }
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
      for (let i = 0; i < glinters.length; i++) {
        const g = glinters[i], s = g.sprite;
        if (s.position.x < view.x0 || s.position.x > view.x1 || s.position.y < view.y0 || s.position.y > view.y1) continue;
        g.next -= dt;
        if (g.next > 0) continue;
        g.next = 1.6 + Math.random() * 3.2;
        const [px, py] = g.points[Math.floor(Math.random() * g.points.length)], fl = flashes[i];
        // It rides what it shines on, so a floating altar carries its glint.
        fl.dx = px * CPX * (Math.sign(s.scale.x) || 1) + CPX / 2;
        fl.dy = py * CPX + CPX / 2;
        fl.age = 0;
        fl.live = true;
        fl.s.alpha = 1;
      }
      for (let i = 0; i < glinters.length; i++) {
        const l = flashes[i];
        if (!l.live) continue;
        l.age += dt;
        const k = Math.floor(l.age / 0.07), frames = glinters[i].frames, ride = glinters[i].sprite;
        if (k >= frames.length) { l.live = false; l.s.alpha = 0; continue; }
        l.s.texture = frames[k];
        l.s.position.set(ride.position.x + l.dx, ride.position.y + l.dy);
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
