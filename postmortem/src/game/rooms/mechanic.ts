import { Container, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import { bayer, glowTexture } from '../fx/pixel';
import { hash, valueNoise } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, World, type Entity } from '../world';
import { BLUE, DARK } from './amphitheatre';
import { GREEN } from './apparatus';
import { CH, CHROME, CLOCK, CW, H, NORTH, P, paintGarage, PHOSPHOR, RED, W } from './garage';
import { heads } from './garage-heads';
import { bake, surfaces, type Light, type Placed } from './garage-light';
import {
  bin, BLACK, boxes, broom, can, crane, drum, ENGINE, engine, fridge, headphones, jerrycan, keyboard, logbook, microphone, monitor, mug,
  fixture, officeChair, pendant, pizzaBox, PULLEYS, RACK, radio, RADIO_DESK, radioDesk, serverRack, TERM_DESK,
  terminalDesk, toolChest, tyres, WORKBENCH, workbench, CASE, desktopCase, troubleLight,
} from './garage-props';
import { garageHouse } from './garagehouse';
import type { RoomContext, RoomScene } from './index';
import { fireTexture, Night, type FireLight } from './night';
import { flatPiece, type Piece } from './studio-props';

/**
 * The garage: where our bots were built and run, at three in the morning. Along the north wall, west to east: the
 * radio desk in the corner with its QSL cards (how we scrimmed and pulled replays), the workbench under its pegboard
 * with five heads standing on it under two lamps (our five main bots, each dearer than the last), four old terminals on a long desk
 * (one for each of us) and the server cabinet in the corner they're all cabled to (our EC2 box). In the middle, under
 * the strongest lamp, the engine on its stand (our fast runner), a shop crane over it. Each piece reads with E from the
 * tile in front of it. Always night: a buzzing pendant over the engine, a dimmer one over the terminals, the screens'
 * green, the radio's dial and the rack's lamps; a moth turns round the lamp. The room's light is `garage-light.ts`'s.
 */

/** World pixels an art pixel. */
const PX = B / P;

/** The night's ambient at full share: cool, its blue near its green, so the lamps read warm. */
const AMBIENT = [0.23, 0.25, 0.34];
const TUNGSTEN = [1, 0.8, 0.52], SCREEN = [0.42, 1, 0.58], DIAL = [1, 0.72, 0.32], NIGHT_SKY = [0.55, 0.66, 1];

/** The pendants: where each hangs (its bulb's ground point and height), how bright, and whether it stutters. */
const LAMPS = [
  { x: 175, gy: 236, z: 100, power: 1.3, half: 62, reach: 240, stutter: false },
  { x: 309, gy: 176, z: 104, power: 0.62, half: 42, reach: 170, stutter: true },
];

/** The north wall's furniture: left edges, widths; the front row they stand on. */
const WALL_ROW = NORTH.face + 22;
const RADIO_X = 42, BENCH_X = 128, DESK_X = 252, RACK_X = 352;
/** The engine's left edge and front row; the crane's mast. */
const ENGINE_X = 133, ENGINE_GY = 246;
/** The heads on the bench: the first's middle (a tile's middle; each next a tile east), how far back on the top they stand. */
const HEAD_X = 137, HEAD_BACK = 9;
/**
 * The fixtures over the heads: each one's middle and the height of its open underside on the wall; their light, warm
 * yellow, falling down the wall onto the bench.
 */
const FIXTURES = [{ x: 162, z: 80 }, { x: 212, z: 80 }];
const FIXTURE_LIGHT = [1, 0.84, 0.46];

/** The trouble light on the floor by the engine: its raster's top-left; its bulb, low on the floor. */
const TROUBLE = { x: 196, y: 244 };

/** The teammates, west to east along the terminals. */
const TEAM = ['alext', 'osteo', 'skyenxt', 'herbertthebird'];

/**
 * What each piece says, read with E. Sources: research/notes/RUNNER.md (the runner's speed and its parity counts),
 * tools/README.md (the box's slots, the A/B time, the disk; the gate's batch), research/notes/ladder-scrims-2026-11-06
 * and data/games.jsonl (the scrims' quota and counts), research/EXPERIMENTS.md (the replay studies, the stand-ins'
 * correlation, the bots' head-to-heads), research/CHANGES.md and git history (each bot's dates and changes).
 */
const ENGINE_LINES = [
  'Our fast runner. It plays games with cambc\'s own engine and writes the same replays, byte for byte: no rule is rewritten. It calls the engine directly and runs each bot on wasmtime, or compiled to native code.',
  'On a laptop it played 77,460 games an hour where the stock runner played 16,410: 4.7 times as many. On our 96-core box, an A/B test of about 52,000 games took about three minutes.',
  'We checked it game for game against stock cambc at every version we used: 1,164 of 1,164 identical on 4.0.0, 1,360 of 1,360 on 5.0.0, and 2,352 of 2,352 in a re-check on 5.0.1. Every test we ran after that ran on it.',
];
const SERVER_LINES = [
  'Our EC2 box: one 96-core AMD EPYC machine on AWS, where nearly all of our test games were played.',
  'Every game took one of 94 CPU slots, shared fairly between whatever jobs were running, so many experiments could share the box at once. Caching each bot\'s compiled WebAssembly cut a full A/B test there from about 154 seconds to about 25.',
  'It ran draft labs of a million games and more, tuning runs of up to 6.5 million, and our gate\'s batches of 21,504 games on 2,560 fresh maps and 128 ladder maps.',
  'Its disk held 993 GB. Once, replays saved without a limit, about 140 GB an hour, filled it and took down about 25 runs.',
];
const RADIO_LINES = [
  'Our line to the ladder. We booked unranked scrims against the teams we chose, on maps and sides we chose, with each opponent\'s bot held at one version: by the end, up to 100 groups of 5 games an hour, shared by the team.',
  'From 6 to 13 November we played 39,330 of them: 16,175 against Mite, 13,835 against Intercontinental Fish and 2,320 against BattleCats. Re-running 10 live games reproduced all 10 exactly.',
  'We downloaded the replays, and the ladder\'s ranked games between the top teams. Mite\'s retreat rules came out of 495 ranked replays and 375 scrims; BattleCats\' fixed drafts, out of 3,564 replays.',
  'From those we built local stand-ins that play each rival\'s live drafts map by map. With them, how well our local results matched live ones, map by map, rose from a correlation of 0.06 to 0.34.',
];
/** Each head's version, read off the shelf: our main bots in the order they came. */
const VERSION = (name: string, k: number) => `V${k + 1}: ${name[0].toUpperCase()}${name.slice(1)}`;
const HEAD_LINES: Record<string, string[]> = {
  aphelios: [
    'Our first bot, put together on 13 October. It was our first two submissions to the ladder, on 14 and 15 October.',
    'Within the week a sparring bot built to beat it won 89.9% of their games.',
  ],
  hyperion: [
    'From 18 October. It began as a sparring bot, built to beat every bot we had, and did: by 59% to 71% of games against each.',
    'Renamed on 21 October, it was our main bot until V3, Astraeus, grew out of it two days later.',
  ],
  astraeus: [
    'From 23 October into November. Its draft came from the draft lab\'s model, and its team always took Cassi & Issac and never Stellar.',
    'Its new macro read 59.9% against the bot before it, and 83.3% against V2, Hyperion.',
  ],
  ocean: [
    'From 5 November: V3, Astraeus, with its constants tuned by SPSA, an escape planner, and feinted tributes.',
    'It beat Astraeus in 69.0% of 40,192 games, and went live on 6 November.',
  ],
  charybdis: [
    'From 11 November to the end: V4, Ocean, with our gems carried by Prism, who gains 1.5 Focus for each one she holds.',
    'It beat Ocean in 56.8% of 40,960 games, and Astraeus in 75.9% of 40,192. With a book of 40 drafts recorded against Mite and Fish, it was the bot we sent to the finals, and it won them: 1st of 831.',
  ],
};

/** The tiles each piece is read from: the one directly in front of it, so no tile reaches two. */
interface Spot { e: Entity; label: string; tiles: [number, number][] }

export function mechanicWorld(): World {
  const w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, Tile.Wall);
  for (let y = 6; y < 12; y++) for (let x = 2; x < 15; x++) w.set(x, y, Tile.Ground);
  for (let x = 7; x < 10; x++) w.set(x, 12, Tile.Ground);
  w.exits.push({ x0: 7, y0: 12, width: 3, height: 1 });
  const block = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.set(x, y, Tile.Wall); };
  // The tool chest by the west wall; the crane and the engine on its stand; the drums and jerrycan in the south-west
  // corner; the chair rolled back from the desks; the fridge, the bin, the tyres and boxes down the east wall.
  block(2, 3, 8, 9); block(4, 8, 8, 10); block(2, 3, 10, 12); block(3, 4, 11, 12);
  block(12, 13, 7, 8); block(14, 15, 8, 10); block(13, 15, 11, 12);
  // The north wall's row: its pieces stand on the floor's first row, which is otherwise wall.
  w.add({ sprite: 'radio', x: 2, y: 5, w: 3, h: 1 });
  for (let k = 0; k < 5; k++) w.add({ sprite: `head-${k}`, x: 5 + k, y: 5 });
  for (let k = 0; k < 4; k++) w.add({ sprite: `terminal-${k}`, x: 10 + k, y: 5 });
  w.add({ sprite: 'server', x: 14, y: 5 });
  w.add({ sprite: 'engine', x: 5, y: 8, w: 3, h: 2 });
  return w;
}

/** A sprite of art pixels at art pixel (x, y), its anchor its top-left. */
function art(t: Texture, x: number, y: number): Sprite {
  const s = new Sprite(t);
  s.scale.set(PX);
  s.position.set(x * PX, y * PX);
  return s;
}

/** A canvas texture repainted in place. */
class Painted {
  readonly canvas: HTMLCanvasElement;
  readonly texture: Texture;
  private readonly ctx: CanvasRenderingContext2D;
  readonly img: ImageData;
  constructor(readonly w: number, readonly h: number) {
    this.canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(w, h);
    this.texture = canvasTexture(this.canvas);
  }
  clear() { this.img.data.fill(0); }
  set(x: number, y: number, c: number, a = 255) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.img.data[i] = (c >> 16) & 255; this.img.data[i + 1] = (c >> 8) & 255; this.img.data[i + 2] = c & 255; this.img.data[i + 3] = a;
  }
  flush() { this.ctx.putImageData(this.img, 0, 0); this.texture.source.update(); }
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** A pixel line on a painted canvas. */
const line = (p: Painted, x0: number, y0: number, x1: number, y1: number, c: number) => {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let k = 0; k <= n; k++) p.set(Math.round(x0 + ((x1 - x0) * k) / n), Math.round(y0 + ((y1 - y0) * k) / n), c);
};

export function buildMechanic(ctx: RoomContext): RoomScene {
  const { ground, sorted, shadows, over, atlases } = ctx;
  const room = paintGarage();
  ground.addChild(art(canvasTexture(room.base), 0, 0));
  for (const o of room.occluders) {
    const s = art(canvasTexture(o.canvas), o.x0, o.y0);
    s.zIndex = (o.north + 0.5) * PX;
    sorted.addChild(s);
  }
  const placed: Placed[] = [];
  /** A piece standing on ground row `gy`, its last row at screen row `foot`, left edge `x0`; sorted there and lit as a solid. */
  const put = (piece: Piece, x0: number, foot: number, gy: number, o: { shade?: [number, number, number]; layer?: Container; unlit?: boolean } = {}) => {
    const y0 = foot - (piece.r.h - 1), s = art(piece.r.texture(), x0, y0);
    s.zIndex = (gy + 0.01) * PX;
    (o.layer ?? sorted).addChild(s);
    if (!o.unlit) placed.push({ piece, x0, y0, gy, rise: gy - foot });
    if (o.shade) {
      const [rx, ry, a] = o.shade, sh = new Sprite(glowTexture(rx, ry, 3, 1.1));
      sh.anchor.set(0.5); sh.scale.set(PX); sh.tint = 0x07070c; sh.alpha = a;
      sh.position.set((x0 + piece.r.w / 2) * PX, (gy - 1) * PX);
      shadows.addChild(sh);
    }
    return { s, y0 };
  };
  const flat = (r: Raster, round = true) => flatPiece(r, round);
  /**
   * Things on a top (a desk's, the bench's, the fridge's): each its own sprite, so it may rise above its base's raster,
   * sorted just after the base, the farther back first; lit as a solid standing `back` rows behind the base's front
   * and `rise` high (its base's top, unless the base itself stands on something). Returns its raster's top-left on screen.
   */
  let onOrder = 0;
  const onTop = (base: { piece: Piece; x0: number; y0: number; h: number; gy: number }, r: Raster, x: number, back: number, round = false, rise = base.h) => {
    const lip = base.y0 + base.piece.r.h - 1 - base.h, piece = flat(r, round), foot = lip - back, x0 = base.x0 + x, y0 = foot - (r.h - 1);
    const order = base.gy + 0.02 + (onOrder++ % 100) * 0.0001, s = art(r.texture(), x0, y0);
    s.zIndex = order * PX;
    sorted.addChild(s);
    placed.push({ piece, x0, y0, gy: base.gy - back, rise, order });
    return { s, x0, y0, piece };
  };

  // ------------------------------------------------ the radio desk, in the north-west corner
  const desk = radioDesk(), set = radio();
  const deskAt = put(desk, RADIO_X, WALL_ROW, WALL_ROW, { shade: [44, 5, 0.3] });
  const deskBase = { piece: desk, x0: RADIO_X, y0: deskAt.y0, h: RADIO_DESK.h, gy: WALL_ROW };
  const setAt = onTop(deskBase, set.r, 22, 15);
  setAt.piece.glow.push(...set.glow);
  onTop(deskBase, headphones(), 66, 12);
  onTop(deskBase, microphone(), 9, 9);
  onTop(deskBase, logbook(), 4, 6);
  onTop(deskBase, mug(BLUE), 74, 3);
  /** Where the radio's set is in the room: its raster's top-left on screen. */
  const setX = setAt.x0, setY = setAt.y0;

  // ------------------------------------------------ the workbench, the heads standing on it in a row
  const bench = workbench();
  const benchAt = put(bench, BENCH_X, WALL_ROW, WALL_ROW, { shade: [62, 5, 0.3] });
  const benchBase = { piece: bench, x0: BENCH_X, y0: benchAt.y0, h: WORKBENCH.h, gy: WALL_ROW };
  const headArt = heads();
  const headSprites = headArt.map((h, k) => {
    // Each over the middle of the tile it's read from, halfway back on the top.
    const x0 = HEAD_X + 25 * k - h.c, p = onTop(benchBase, h.r, x0 - BENCH_X, HEAD_BACK, true);
    return { h, x0, y0: p.y0, s: p.s };
  });
  // The two fixtures over them on the wall: a dark steel trapezoid on a short arm each, open to the bench.
  const fixtureArt = fixture(), fixtureTex = fixtureArt.r.texture();
  const fixtureCore = new Raster(fixtureArt.r.w, fixtureArt.r.h);
  for (let y = 0; y < fixtureArt.r.h; y++) for (let x = 0; x < fixtureArt.r.w; x++) if (fixtureArt.r.alpha[y * fixtureArt.r.w + x]) fixtureCore.set(x, y, 0x3a3a3a);
  for (const g of fixtureArt.glow) fixtureCore.set(g.x, g.y, 0xffffff);
  const fixtureCoreTex = fixtureCore.texture();
  const fixtureTops = FIXTURES.map(f => {
    const top = NORTH.face - f.z - (fixtureArt.r.h - 1), s = art(fixtureTex, f.x - (fixtureArt.r.w >> 1), top);
    s.zIndex = (NORTH.face + 1) * PX;
    sorted.addChild(s);
    return top;
  });

  // ------------------------------------------------ the terminals' desk: a CRT on a desktop case for each of us
  const tdesk = terminalDesk();
  const tdeskAt = put(tdesk, DESK_X, WALL_ROW, WALL_ROW, { shade: [50, 5, 0.3] });
  const tBase = { piece: tdesk, x0: DESK_X, y0: tdeskAt.y0, h: TERM_DESK.h, gy: WALL_ROW };
  const screens: { x: number; y: number; w: number; h: number; p: Painted; kind: number }[] = [];
  const leds: { x: number; y: number }[] = [];
  TEAM.forEach((_, k) => {
    const big = k === 2, mw = big ? 21 : 19, mh = big ? 18 : 16, m = monitor(mw, mh, big ? 13 : 11, k);
    const cx = 11 + 25 * k, mx = cx - Math.floor(mw / 2), caseBack = 4;
    const box = desktopCase(k), boxAt = onTop(tBase, box.r, cx - (CASE.w >> 1), caseBack);
    leds.push({ x: boxAt.x0 + box.led.x, y: boxAt.y0 + box.led.y });
    boxAt.piece.glow.push(box.led);
    // The monitor on the case, set back on it a little.
    const onCase = { piece: boxAt.piece, x0: boxAt.x0, y0: boxAt.y0, h: CASE.h, gy: WALL_ROW - caseBack };
    const monAt = onTop(onCase, m.piece.r, DESK_X + mx - boxAt.x0, 2, false, TERM_DESK.h + CASE.h);
    const sx = monAt.x0 + m.screen.x, sy = monAt.y0 + m.screen.y;
    for (let v = 0; v < m.screen.h; v++) for (let u = 0; u < m.screen.w; u++) monAt.piece.glow.push({ x: m.screen.x + u, y: m.screen.y + v });
    screens.push({ x: sx, y: sy, w: m.screen.w, h: m.screen.h, p: new Painted(m.screen.w, m.screen.h), kind: k });
    onTop(tBase, keyboard(k), cx - 7, 0);
  });
  onTop(tBase, can(BLUE, true), 95, 9);
  const mugAt = onTop(tBase, mug(RED), 47, 3);
  onTop(tBase, can(BLUE), 72, 2);
  for (const s of screens) {
    const sp = art(s.p.texture, s.x, s.y);
    sp.zIndex = (WALL_ROW + 0.03) * PX;
    sorted.addChild(sp);
  }

  // ------------------------------------------------ the server cabinet
  const rack = serverRack();
  const rackAt = put(rack.piece, RACK_X, WALL_ROW, WALL_ROW, { shade: [18, 5, 0.4] });

  // ------------------------------------------------ the engine and its crane
  const crn = crane(52, 20, 40);
  put(flat(crn.r, false), 112 - crn.mast, 214 + 30, 214);
  const eng = engine();
  const engAt = put(eng, ENGINE_X, ENGINE_GY, ENGINE_GY, { shade: [34, 7, 0.5] });
  // The pulleys turn while it runs: a spoke on each, drawn over the art.
  const pulleyPaint = new Painted(ENGINE.w, eng.r.h);
  const pulleySprite = art(pulleyPaint.texture, ENGINE_X, engAt.y0);
  pulleySprite.zIndex = (ENGINE_GY + 0.02) * PX;
  sorted.addChild(pulleySprite);

  // ------------------------------------------------ the floor's pieces
  put(toolChest(), 43, 222, 222, { shade: [16, 4, 0.35] });
  put(drum(BLUE, 47), 44, 274, 274, { shade: [11, 4, 0.4] });
  put(drum(RED, 48), 60, 297, 297, { shade: [11, 4, 0.4] });
  put(jerrycan(), 82, 297, 297, { shade: [7, 3, 0.3] });
  put(flat(broom(), false), 41, 252, 252);
  put(flat(officeChair()), 300, 196, 196, { shade: [10, 4, 0.35] });
  const fr = fridge(), frAt = put(fr, 361, 222, 222, { shade: [12, 4, 0.35] });
  const frBase = { piece: fr, x0: 361, y0: frAt.y0, h: 30, gy: 222 };
  onTop(frBase, pizzaBox(), 1, 6);
  onTop(frBase, can(GREEN), 16, 2);
  put(bin(), 366, 244, 244, { shade: [8, 3, 0.3] });
  put(tyres(), 358, 297, 297, { shade: [13, 4, 0.4] });
  put(flat(boxes(), false), 327, 297, 297);
  // On the floor, under whoever walks over it: the extension lead from the bench's socket strip across to the trouble
  // light by the engine, a loop of slack where it was kicked.
  {
    const lead = new Raster(CW, CH), pts: [number, number][] = [];
    for (let t = 0; t <= 1; t += 0.004) {
      // From the socket strip under the bench's east end, down and across in a loose S to the trouble light.
      const x = 244 + (TROUBLE.x + 12 - 244) * t + Math.sin(t * Math.PI * 2) * 12, y = 148 + (TROUBLE.y + 3 - 148) * t;
      pts.push([Math.round(x), Math.round(y)]);
    }
    for (const [x, y] of pts) { lead.set(x, y, 0xd07a2a); if (!lead.alpha[(y + 1) * CW + x]) lead.set(x, y + 1, 0x6e3a18, 160); }
    for (const [x, y] of pts) lead.set(x, y, 0xd07a2a);
    ground.addChild(art(lead.texture(), 0, 0));
    const lamp = troubleLight();
    ground.addChild(art(lamp.r.texture(), TROUBLE.x, TROUBLE.y));
    for (const g of lamp.glow) room.glow.push({ x: TROUBLE.x + g.x, y: TROUBLE.y + g.y });
  }

  // ------------------------------------------------ light
  const lights: Light[] = [
    ...LAMPS.map(l => ({ x: l.x, gy: l.gy, z: l.z, power: l.power, half: l.half, reach: l.reach, color: TUNGSTEN })),
    // The screens.
    ...screens.map(s => ({ x: s.x + s.w / 2, gy: WALL_ROW - 6, z: 34, power: 0.26, half: 14, reach: 70, color: SCREEN })),
    // The radio's dial and the rack's lamps.
    { x: setX + 20, gy: WALL_ROW - 8, z: 40, power: 0.24, half: 12, reach: 56, color: DIAL },
    { x: RACK_X + 16, gy: WALL_ROW + 4, z: 46, power: 0.24, half: 18, reach: 90, color: [0.5, 1, 0.8] },
    // The fixtures over the heads, from just out from the wall: down onto them and the bench, the wall under them.
    ...FIXTURES.map(f => ({ x: f.x, gy: NORTH.face + 7, z: f.z - 2, power: 0.62, half: 30, reach: 100, color: FIXTURE_LIGHT })),
    // The gold head's eyes.
    { x: HEAD_X + 100, gy: WALL_ROW - HEAD_BACK, z: WORKBENCH.h + 20, power: 0.12, half: 8, reach: 30, color: [1, 0.55, 0.95] },
    // The trouble light, low on the floor: a small warm pool round it and the engine's flank.
    { x: TROUBLE.x + 8, gy: TROUBLE.y + 6, z: 3, power: 0.42, half: 11, reach: 48, color: [1, 0.82, 0.55] },
    // Night through the door: faint and cool on the floor before it.
    { x: 212, gy: CH + 6, z: 400, power: 0.38, half: 40, reach: 110, color: NIGHT_SKY },
  ];
  const surf = surfaces(room, placed), baked = bake(surf, lights);
  const night = new Night(
    ctx.renderer, baked.ambient, baked.wash, PX,
    { always: atlases.sprite('characters', 'prism', 0).texture.source, grey: atlases.sprite('effects', 'smoke', 0).texture.source }, AMBIENT,
  );
  night.set(true, true);
  const air = new Container();
  over.addChild(night.overlay, air, night.effects);

  // The pendants: a cord from out of sight, the shade, the bulb lit over the dark, a pool that hums.
  const lampArt = pendant(), lampTex = lampArt.r.texture();
  const lampCore = new Raster(lampArt.r.w, lampArt.r.h);
  // The bulb and the rim it lights at full; the enamel a little, from the room's light off the floor under it.
  for (let y = 0; y < lampArt.r.h; y++) for (let x = 0; x < lampArt.r.w; x++) if (lampArt.r.alpha[y * lampArt.r.w + x]) lampCore.set(x, y, 0x4a4a4a);
  for (const g of lampArt.glow) lampCore.set(g.x, g.y, 0xffffff);
  const lampCoreTex = lampCore.texture();
  const lamps = LAMPS.map((l, n) => {
    const sy = l.gy - l.z, top = sy - (lampArt.r.h - 1), cord = new Raster(1, top + 1);
    for (let y = 0; y <= top; y++) cord.set(0, y, y % 6 === 2 ? BLACK[1] : BLACK[3]);
    const half = lampArt.w >> 1, c = art(cord.texture(), l.x, 0), s = art(lampTex, l.x - half, top);
    c.zIndex = s.zIndex = (l.gy + 40) * PX;
    sorted.addChild(c, s);
    const lamp = night.lamp(fireTexture(Math.round(l.half * 1.4), Math.round(l.half), 8, 1.5), lampCoreTex);
    lamp.pool.position.set(l.x, l.gy);
    lamp.core!.anchor.set(0);
    lamp.core!.position.set(l.x - half, top);
    return { l, lamp, seed: 30 + n * 7, k: 1, top };
  });
  // The key lamp's cone in the air: a soft dithered fan from the shade to its pool, motes turning in it.
  const KEY = lamps[0];
  const cone = (() => {
    const l = KEY.l, top = l.gy - l.z, bottom = l.gy - 4, r = new Raster(CW, CH);
    for (let y = top + 1; y < bottom; y++) {
      const t = (y - top) / (bottom - top), half = 7 + t * 42;
      for (let x = Math.floor(l.x - half); x <= Math.ceil(l.x + half); x++) {
        const across = Math.abs(x + 0.5 - l.x) / half;
        const I = (1 - smooth((across - 0.55) / 0.45)) * smooth(t / 0.12) * (1 - smooth((t - 0.55) / 0.45)) * 0.9;
        const q = Math.floor(I * 4 + bayer(x, y) - 0.5) / 4;
        if (q > 0) r.set(x, y, 0xffe2a8, Math.round(255 * q));
      }
    }
    const s = art(r.texture(), 0, 0);
    s.blendMode = 'add';
    s.alpha = 0.16;
    air.addChild(s);
    return s;
  })();

  // Under each fixture a fan of its light down the wall to the heads, dithered, faint; each fixture's underside lit.
  const fixtureLamps = FIXTURES.map((f, n) => {
    const top = fixtureTops[n] + fixtureArt.r.h, bottom = benchAt.y0 + bench.r.h - 1 - WORKBENCH.h - HEAD_BACK, r = new Raster(CW, CH);
    for (let y = top; y < bottom; y++) {
      const t = (y - top) / (bottom - top), half = 8 + t * 15;
      for (let x = Math.floor(f.x - half); x <= Math.ceil(f.x + half); x++) {
        const across = Math.abs(x + 0.5 - f.x) / half;
        const I = (1 - smooth((across - 0.5) / 0.5)) * (1 - smooth((t - 0.45) / 0.55)) * 0.9;
        const q = Math.floor(I * 4 + bayer(x, y) - 0.5) / 4;
        if (q > 0) r.set(x, y, 0xffe6a0, Math.round(255 * q));
      }
    }
    const fan = art(r.texture(), 0, 0);
    fan.blendMode = 'add';
    fan.alpha = 0.13;
    air.addChild(fan);
    const lamp = night.lamp(glowTexture(26, 10, 4, 1.4), fixtureCoreTex);
    lamp.core!.anchor.set(0);
    // The light map is in art pixels.
    lamp.core!.position.set(f.x - (fixtureArt.r.w >> 1), fixtureTops[n]);
    lamp.pool.tint = 0xffd77a;
    lamp.pool.position.set(f.x, bottom - 2);
    lamp.pool.alpha = 0.2;
    return { fan, lamp, seed: 70 + n * 5 };
  });

  // The screens light themselves; each has a pool on the desk.
  const screenLights = screens.map(s => {
    const l = night.lamp(glowTexture(18, 9, 4, 1.4), s.p.texture);
    l.core!.anchor.set(0);
    l.core!.position.set(s.x, s.y);
    l.pool.tint = 0x6bff95;
    l.pool.position.set(s.x + s.w / 2, WALL_ROW - 6);
    l.pool.alpha = 0.22;
    return l;
  });
  // The rack's lamps: painted onto a layer over it, lit over the dark.
  const rackLamps = new Painted(RACK.w, rack.piece.r.h);
  const rackLight = night.lamp(glowTexture(14, 22, 3, 1.4), rackLamps.texture);
  rackLight.core!.anchor.set(0);
  rackLight.core!.position.set(RACK_X, rackAt.y0);
  rackLight.pool.tint = 0x7fffb8;
  rackLight.pool.position.set(RACK_X + 16, rackAt.y0 + 40);
  rackLight.pool.alpha = 0.16;
  const rackSprite = art(rackLamps.texture, RACK_X, rackAt.y0);
  rackSprite.zIndex = (WALL_ROW + 0.03) * PX;
  sorted.addChild(rackSprite);
  // The radio's meter needle and TX lamp, over its art.
  const meter = new Painted(set.meter.w, set.meter.h);
  const meterLight = night.lamp(glowTexture(10, 6, 3, 1.4), meter.texture);
  meterLight.core!.anchor.set(0);
  meterLight.core!.position.set(setX + set.meter.x, setY + set.meter.y);
  meterLight.pool.tint = 0xffb84a;
  meterLight.pool.position.set(setX + 20, WALL_ROW - 8);
  meterLight.pool.alpha = 0.2;
  const meterSprite = art(meter.texture, setX + set.meter.x, setY + set.meter.y);
  meterSprite.zIndex = (WALL_ROW + 0.03) * PX;
  sorted.addChild(meterSprite);
  const txTex = (() => { const r = new Raster(1, 1); r.set(0, 0, 0xff5a3c); return r.texture(); })();
  const tx = night.lamp(glowTexture(5, 4, 2, 1.4), txTex);
  tx.core!.anchor.set(0);
  tx.core!.position.set(setX + set.tx.x, setY + set.tx.y);
  tx.pool.tint = 0xff6a4a;
  tx.pool.position.set(setX + set.tx.x, setY + set.tx.y + 3);
  // The heads' eyes: their glowing pixels lit over the dark, the dearer the brighter.
  const eyes = headSprites.map(({ h, x0, y0 }) => {
    if (!h.glow.length) return null;
    const m = new Raster(h.r.w, h.r.h);
    for (const g of h.glow) m.set(g.x, g.y, h.r.get(g.x, g.y));
    const l = night.lamp(glowTexture(6, 4, 2, 1.4), m.texture());
    l.core!.anchor.set(0);
    l.core!.position.set(x0, y0);
    l.pool.alpha = 0;
    l.core!.alpha = h.light;
    return { l, h };
  });
  // The clock's hands, on the wall.
  const hands = new Painted(CLOCK.r * 2 + 1, CLOCK.r * 2 + 1);
  const handsSprite = art(hands.texture, CLOCK.x - CLOCK.r - 0.5, NORTH.face - CLOCK.z - CLOCK.r - 0.5);
  ground.addChild(handsSprite);

  const dot = (c: number) => { const r = new Raster(1, 1); r.set(0, 0, c); return r.texture(); };
  // Dust in the lamp's cone; steam off the mug; an oil drip under the engine; the moth.
  const moteTex = dot(0xffeccc);
  const motes = Array.from({ length: 22 }, () => {
    const s = art(moteTex, 0, 0);
    s.blendMode = 'add';
    s.alpha = 0;
    air.addChild(s);
    return { s, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 0 };
  });
  const spawnMote = (m: (typeof motes)[number], age = 0) => {
    const l = KEY.l, top = l.gy - l.z;
    const t = 0.15 + Math.random() * 0.7, y = top + t * (l.z - 4), half = (7 + t * 42) * 0.6;
    Object.assign(m, { x: l.x + (Math.random() * 2 - 1) * half, y, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 1.5, age, life: 6 + Math.random() * 7 });
  };
  for (const m of motes) spawnMote(m, Math.random() * 6);
  const inCone = (x: number, y: number) => {
    const l = KEY.l, top = l.gy - l.z, t = (y - top) / (l.z - 4);
    return t <= 0 || t >= 1 ? 0 : Math.max(0, 1 - Math.abs(x - l.x) / (7 + t * 42)) * smooth(t / 0.15) * (1 - smooth((t - 0.6) / 0.4));
  };
  const wisps: { s: Sprite; x: number; y: number; age: number; life: number; ph: number }[] = [];
  const steamTex = dot(0xeef2f6);
  let nextSteam = 0;
  const MUG = { x: mugAt.x0 + 1, y: mugAt.y0 - 1 };
  const dripTex = dot(0x2a2a30);
  let dripAt = 3, dripY = -1;
  const ripple = art(dot(CHROME[3]), 0, 0);
  ripple.zIndex = (ENGINE_GY + 0.03) * PX;
  ripple.alpha = 0;
  sorted.addChild(ripple);
  const drip = art(dripTex, 0, 0);
  drip.zIndex = (ENGINE_GY + 0.03) * PX;
  drip.visible = false;
  sorted.addChild(drip);
  /** Where the drip falls from (the sump's foot) and lands (the pan). */
  const SUMP = { x: ENGINE_X + 34, y0: engAt.y0 + eng.r.h - 1 - 10 - 6, y1: ENGINE_GY - 8 };
  const mothTex = [dot(0xe8dcc4), (() => { const r = new Raster(3, 1); r.set(0, 0, 0xcfc2a8); r.set(1, 0, 0xf2e8d2); r.set(2, 0, 0xcfc2a8); return r.texture(); })()];
  const moth = art(mothTex[0], 0, 0);
  over.addChild(moth);

  // ------------------------------------------------ the engine run, after reading it
  let runAt = -1e9;
  const RUN = 3.2;

  // ------------------------------------------------ reading: each piece from the tile in front of it
  const spots: Spot[] = [];
  const ent = (sprite: string) => ctx.world.entities.find(e => e.sprite === sprite)!;
  spots.push({ e: ent('radio'), label: 'Radio', tiles: [[2, 6], [3, 6], [4, 6]] });
  headArt.forEach((h, k) => spots.push({ e: ent(`head-${k}`), label: VERSION(h.name, k), tiles: [[5 + k, 6]] }));
  TEAM.forEach((_, k) => spots.push({ e: ent(`terminal-${k}`), label: `Terminal ${k + 1}`, tiles: [[10 + k, 6]] }));
  spots.push({ e: ent('server'), label: 'Server', tiles: [[14, 6]] });
  spots.push({ e: ent('engine'), label: 'Engine', tiles: [[4, 7], [5, 7], [6, 7], [7, 7], [8, 7], [8, 8], [8, 9], [8, 10], [7, 10], [6, 10], [5, 10], [4, 10]] });
  ent('radio').lines = RADIO_LINES;
  headArt.forEach((h, k) => { ent(`head-${k}`).lines = HEAD_LINES[h.name]; });
  TEAM.forEach((name, k) => { ent(`terminal-${k}`).lines = [name]; });
  ent('server').lines = SERVER_LINES;
  ent('engine').lines = ENGINE_LINES;
  let standing = '';
  const reread = (px: number, py: number) => {
    const tx0 = Math.floor(px / B), ty0 = Math.floor(py / B), at = `${tx0},${ty0}`;
    if (at === standing) return;
    standing = at;
    for (const s of spots) s.e.label = s.tiles.some(([x, y]) => x === tx0 && y === ty0) ? s.label : undefined;
    ctx.refresh();
  };

  // ------------------------------------------------ the screens' programs
  /** Each terminal runs its own: a log scrolling, a win rate climbing, a game replayed on a little map, code being typed. */
  const paintScreen = (s: (typeof screens)[number], time: number, flash: number) => {
    const p = s.p, { w, h } = s;
    p.clear();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.set(x, y, (y + Math.floor(time * 6)) % h === 0 ? PHOSPHOR[2] : PHOSPHOR[1]);
    const ink = (x: number, y: number, k = 5) => p.set(x, y, PHOSPHOR[k]);
    if (s.kind === 0) {
      // A log: lines of varying length scrolling up, a line every half second.
      const scroll = Math.floor(time * 2);
      for (let row = 0; row < Math.floor(h / 2); row++) {
        const n = scroll + row, len = 2 + Math.floor(hash(n, 0, 51) * (w - 4));
        for (let x = 1; x < 1 + len; x++) if (hash(x, n, 52) > 0.18) ink(x, row * 2 + 1, hash(n, 1, 53) < 0.15 ? 6 : 4);
      }
    } else if (s.kind === 1) {
      // A win rate climbing over the runs, its axis; it starts again when it reaches the top.
      for (let y = 1; y < h - 1; y++) ink(1, y, 3);
      for (let x = 1; x < w - 1; x++) ink(x, h - 2, 3);
      const n = Math.floor((time * 4) % (w - 3));
      for (let x = 0; x <= n; x++) {
        const v = Math.round((h - 4) * (1 - Math.exp(-x / 5)) * 0.85 + Math.sin(x * 1.7) * 0.7);
        ink(2 + x, h - 3 - Math.max(0, v), x === n ? 6 : 5);
      }
    } else if (s.kind === 2) {
      // A game: walls on a little map, two blips chasing round it.
      for (const [x, y] of [[3, 2], [4, 2], [5, 2], [w - 5, h - 3], [w - 6, h - 3], [w - 4, h - 3], [Math.floor(w / 2), 4], [Math.floor(w / 2), 5], [Math.floor(w / 2) - 1, h - 5]]) ink(x, y, 3);
      const a = time * 0.9, bx = Math.round(w / 2 + Math.cos(a) * (w / 2 - 2)), by = Math.round(h / 2 + Math.sin(a * 1.3) * (h / 2 - 2));
      const cx = Math.round(w / 2 + Math.cos(a + 2.4) * (w / 2 - 3)), cy = Math.round(h / 2 + Math.sin(a * 1.3 + 2.4) * (h / 2 - 2));
      ink(bx, by, 6); ink(cx, cy, 5); ink(cx + 1, cy, 5);
    } else {
      // Code: indented lines, the cursor blinking at the last.
      const lines = [[1, 6], [3, 8], [3, 5], [5, 7], [3, 3], [1, 2]];
      const typed = Math.floor(time * 5) % 40;
      let left = typed, cursor: [number, number] | null = null;
      lines.forEach(([ind, len], row) => {
        const y = 1 + row * 2;
        if (y >= h - 1) return;
        const n = Math.min(len, Math.max(0, left));
        for (let x = 0; x < n; x++) ink(ind + x, y, x % 4 === 3 ? 3 : 4);
        if (left > 0 && left <= len) cursor = [ind + n, y];
        left -= len;
      });
      if (!cursor) cursor = [1, Math.min(h - 2, 1 + lines.length * 2)];
      if (Math.floor(time * 2.2) % 2 === 0) ink(cursor[0], cursor[1], 6);
    }
    if (flash > 0) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bayer(x, y) < flash) p.set(x, y, PHOSPHOR[5]);
    p.flush();
  };
  const flashAt = TEAM.map(() => -1e9);
  let lastScreen = -1;

  // ------------------------------------------------ the rack's lamps
  const paintRack = (time: number) => {
    rackLamps.clear();
    rack.lamps.forEach((l, k) => {
      const busy = valueNoise(time * (l.kind === 'blue' ? 9 : 5) + k * 3.1, k, 54);
      const on = l.kind === 'amber' ? busy > 0.72 : l.kind === 'blue' ? busy > 0.45 : busy > 0.3 || k % 5 === 0;
      if (!on) return;
      rackLamps.set(l.x, l.y, l.kind === 'green' ? 0x7dff9c : l.kind === 'amber' ? 0xffc04a : 0x8fd8ff);
    });
    rackLamps.flush();
  };
  let lastRack = -1;
  /** The meter's needle: from its pivot under the window, swinging with the signal. */
  let lastNeedle = -99;
  const paintMeter = (a: number) => {
    meter.clear();
    const { w, h } = set.meter, px0 = (w - 1) / 2, py0 = h + 3;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) meter.set(x, y, y === 1 && x % 2 === 1 ? (x > 5 ? RED[2] : DARK[1]) : 0xf7e6b8);
    const ang = -Math.PI / 2 + a;
    for (let k = 0; k < 12; k++) {
      const x = Math.round(px0 + Math.cos(ang) * k), y = Math.round(py0 + Math.sin(ang) * k);
      if (x >= 1 && x < w - 1 && y >= 1 && y < h - 1) meter.set(x, y, DARK[2]);
    }
    meter.flush();
  };
  /** The clock: five past three, its second hand ticking round. */
  let lastSecond = -1;
  const paintHands = (time: number) => {
    const sec = Math.floor(time) % 60;
    if (sec === lastSecond) return;
    lastSecond = sec;
    hands.clear();
    const c = CLOCK.r, minutes = 5 + (time / 60) % 60, hours = 3 + minutes / 60;
    const hand = (a: number, len: number, col: number) => { const ang = a * Math.PI * 2 - Math.PI / 2; line(hands, c, c, Math.round(c + Math.cos(ang) * len), Math.round(c + Math.sin(ang) * len), col); };
    hand(hours / 12, 3, DARK[2]);
    hand(minutes / 60, 5, DARK[2]);
    hand(sec / 60, 5, RED[2]);
    hands.flush();
  };

  const scene: RoomScene = {
    entry: { x: 8, y: 11, facing: 1 },
    // The whole room in view, as the workshop's: it's small.
    view: () => ({ x: (W / 2) * B, y: 6.4 * B, zoom: 0.84 }),
    camera: {
      hold: { x0: 8.5 * B, y0: 6.6 * B, x1: 8.5 * B, y1: 8 * B },
      margin: 2 * B,
      bounds: { x0: 0, y0: 0, x1: W * B, y1: H * B },
    },
    effectLayer: () => night.effects,
    fighterFilter: () => night.lift,
    darkness: () => night.level,
    use(e: Entity) {
      // A terminal wakes as it's read.
      const k = TEAM.findIndex((_, i) => e.sprite === `terminal-${i}`);
      if (k >= 0) flashAt[k] = ctx.time();
      return false;
    },
    talked(e: Entity) {
      // Read about, the engine turns over and runs a moment.
      if (e.sprite === 'engine') runAt = ctx.time();
    },
    update({ dt, time, player }) {
      reread(player.x, player.y);
      const run = time - runAt, running = run < RUN, rev = running ? smooth(run / 0.5) * (1 - smooth((run - RUN + 0.6) / 0.6)) : 0;

      // The pendants hum: a small fast flicker, never still; the one over the desks stutters now and then.
      const sources: FireLight[] = [];
      for (const lp of lamps) {
        let f = 0.96 + 0.04 * valueNoise(time * 23, lp.seed, 55) - (running && lp === KEY ? 0.05 * Math.max(0, Math.sin(run * 40)) * rev : 0);
        if (lp.l.stutter) {
          const s = valueNoise(time * 0.5, lp.seed, 56);
          if (s > 0.8) f *= Math.sin(time * 47) > 0.2 ? 1 : 0.55;
        }
        lp.k += (f - lp.k) * Math.min(1, dt * 30);
        lp.lamp.pool.alpha = (lp === KEY ? 0.34 : 0.26) * lp.k;
        lp.lamp.core!.alpha = 0.6 + 0.4 * lp.k;
        sources.push({ gx: lp.l.x * PX, gy: lp.l.gy * PX, power: lp.l.power * lp.k, flick: lp.k });
      }
      cone.alpha = 0.16 * KEY.k;
      // The fixtures over the heads: steady, the faintest hum.
      for (const fl of fixtureLamps) {
        const k = 0.97 + 0.03 * valueNoise(time * 19, fl.seed, 62);
        fl.fan.alpha = 0.13 * k;
        fl.lamp.pool.alpha = 0.2 * k;
      }

      // Screens, at a tenth of a second.
      const tick = Math.floor(time * 10);
      if (tick !== lastScreen) {
        lastScreen = tick;
        screens.forEach((s, k) => paintScreen(s, time, Math.max(0, 1 - (time - flashAt[k]) / 0.6)));
      }
      screenLights.forEach((l, k) => { l.pool.alpha = 0.2 + 0.03 * valueNoise(time * 3, k, 57) + 0.2 * Math.max(0, 1 - (time - flashAt[k]) / 0.6); });
      const rt = Math.floor(time * 8);
      if (rt !== lastRack) { lastRack = rt; paintRack(time); }
      // The meter rides the band's noise; now and then a burst of traffic, and the TX lamp while it answers.
      const traffic = valueNoise(time * 0.35, 3, 58) > 0.62;
      const needle = 0.25 + (traffic ? 0.7 : 0.2) * valueNoise(time * (traffic ? 9 : 3), 4, 59);
      const nq = Math.round(needle * 30);
      if (nq !== lastNeedle) { lastNeedle = nq; paintMeter(-0.75 + (nq / 30) * 1.5); }
      const txOn = traffic && valueNoise(time * 0.35 + 7, 3, 60) > 0.5;
      tx.core!.alpha = txOn ? 1 : 0;
      tx.pool.alpha = txOn ? 0.3 : 0;
      paintHands(time);
      // The gold head's eyes breathe.
      eyes.forEach(e => { if (e && e.h.name === 'charybdis') e.l.core!.alpha = 0.7 + 0.3 * Math.sin(time * 1.4); });

      // The engine: run after it's read, its belt's pulleys spinning and the whole of it shaking a pixel.
      turn += dt * (running ? 9 + 40 * rev : 0);
      const tq = Math.floor(turn * 2);
      if (tq !== lastTurn) {
        lastTurn = tq;
        pulleyPaint.clear();
        if (running || turn > 0) for (const p of PULLEYS) {
          const a = turn * (p.r > 4 ? 1 : 1.5), y = eng.r.h - 1 - p.z, x = p.x;
          const ex = Math.round(x - 0.5 + Math.cos(a) * (p.r - 1.5)), ey = Math.round(y - 0.5 + Math.sin(a) * (p.r - 1.5));
          pulleyPaint.set(ex, ey, CHROME[0]);
        }
        pulleyPaint.flush();
      }
      const shake = running ? (Math.sin(run * 60) > 0 ? 1 : 0) * (rev > 0.3 ? 1 : 0) : 0;
      engAt.s.position.y = (engAt.y0 - shake) * PX;
      pulleySprite.position.y = (engAt.y0 - shake) * PX;
      if (running && rev > 0.2 && time >= nextPuff) {
        nextPuff = time + 0.12 + Math.random() * 0.12;
        const smoke = atlases.sprite('effects', 'smoke', Math.floor(Math.random() * 4));
        const s = new Sprite(smoke.texture);
        // Lit by the lamp overhead: it scatters the lamp's light, so it's added over the dark, in the lamp's colour.
        s.anchor.set(0.5);
        s.tint = 0xffe0b0;
        s.blendMode = 'add';
        air.addChild(s);
        const side = Math.random() < 0.5 ? -1 : 1;
        puffs.push({ s, x: ENGINE_X + 30 + side * 29, y: engAt.y0 + eng.r.h - 1 - 12, vx: side * 14, vy: -6, age: 0, life: 0.9 });
      }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        if (p.age >= p.life) { p.s.destroy(); puffs.splice(i, 1); continue; }
        const t = p.age / p.life;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.s.position.set(Math.round(p.x) * PX, Math.round(p.y) * PX);
        // From a wisp at the pipe to a puff a tile across, drawn on the art's grid.
        p.s.scale.set(((6 + 16 * t) * PX) / p.s.texture.frame.width);
        p.s.alpha = 0.3 * (1 - smooth(t)) * KEY.k;
      }
      if (running && run > 0.2 && run < 0.3 && !kicked) { kicked = true; ctx.shake(0.04); }
      if (!running) kicked = false;

      // Dust in the cone.
      for (const m of motes) {
        m.age += dt;
        if (m.age >= m.life) { spawnMote(m); continue; }
        m.x += (m.vx + (valueNoise(time * 0.3, m.life * 13, 61) - 0.5) * 1.4) * dt; m.y += (m.vy + Math.sin(time * 0.6 + m.life) * 0.5) * dt;
        const fade = Math.min(1, m.age / 1.2, (m.life - m.age) / 1.2);
        m.s.position.set(Math.round(m.x) * PX, Math.round(m.y) * PX);
        m.s.alpha = inCone(m.x, m.y) * fade * KEY.k * (0.45 + 0.25 * Math.sin(time * 1.7 + m.life * 5));
      }
      // The moth: round and round the key lamp, never quite on it, its wings a beat.
      {
        const l = KEY.l, cy = KEY.top + 6, a = time * 1.9 + Math.sin(time * 0.7) * 1.3;
        const rx = 10 + 4 * Math.sin(time * 0.43), ry = 5 + 2 * Math.sin(time * 0.61 + 1);
        const mx = l.x + Math.cos(a) * rx, my = cy + Math.sin(a) * ry + Math.sin(time * 5.3) * 1.2;
        moth.texture = mothTex[Math.floor(time * 18) % 2];
        moth.position.set((Math.round(mx) - (moth.texture === mothTex[1] ? 1 : 0)) * PX, Math.round(my) * PX);
        // Behind the shade when it's round the far side.
        moth.alpha = Math.sin(a) < -0.55 ? 0.35 : 0.95;
      }
      // Steam off the mug.
      if (time >= nextSteam) {
        nextSteam = time + 0.6 + Math.random() * 0.6;
        const s = art(steamTex, 0, 0);
        night.effects.addChild(s);
        wisps.push({ s, x: MUG.x + Math.random() * 3, y: MUG.y, age: 0, life: 1.8 + Math.random(), ph: Math.random() * 6 });
      }
      for (let i = wisps.length - 1; i >= 0; i--) {
        const p = wisps[i];
        p.age += dt;
        if (p.age >= p.life) { p.s.destroy(); wisps.splice(i, 1); continue; }
        const t = p.age / p.life;
        p.s.position.set(Math.round(p.x + Math.sin(p.age * 2.1 + p.ph) * (1 + t * 2.5)) * PX, Math.round(p.y - p.age * 5) * PX);
        p.s.alpha = 0.28 * Math.sin(Math.PI * t);
      }
      // The oil drip: gathering, falling, a ripple in the pan.
      if (time >= dripAt && dripY < 0) dripY = SUMP.y0;
      if (dripY >= 0) {
        dripY += dt * 60;
        drip.visible = true;
        drip.position.set(SUMP.x * PX, Math.round(dripY) * PX);
        if (dripY >= SUMP.y1) { dripY = -1; drip.visible = false; rippleAt = time; dripAt = time + 5 + Math.random() * 6; }
      }
      const rp = time - rippleAt;
      ripple.alpha = rp < 0.5 ? 0.8 * (1 - rp / 0.5) : 0;
      ripple.position.set(SUMP.x * PX, SUMP.y1 * PX);

      // The player's shadow runs from the lamps.
      const bodies = ctx.bodies().filter(b => b.fighter);
      night.update(dt, bodies, sources, 1);
    },
  };
  let turn = 0, lastTurn = -1, nextPuff = 0, kicked = false, rippleAt = -1e9;
  const puffs: { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number }[] = [];
  return scene;
}

export { garageHouse as mechanicBuilding };
