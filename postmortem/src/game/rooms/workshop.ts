import { Container, Sprite, Texture } from 'pixi.js';
import { B } from '../foliage';
import { glowTexture } from '../fx/pixel';
import { canvasTexture, Raster } from '../pixelart';
import { Tile, World, type Entity } from '../world';
import { BOARD, Board } from '../workshop/board';
import { abandonLines, acceptLines, failLines, Painter, stageLines, type Attempt, type Family, type Frame, type Painting } from '../workshop/commission';
import exhibits from '../workshop/exhibits.json';
import { PALETTES, Sketch } from '../workshop/sketch';
import type { MinigameFrame, RoomContext, RoomScene } from './index';
import { middle, placeX } from './props';
import { AX, chartSheet, EASEL, easelBack, easelClamp, easelLedge, giltFrame, H, lectern, NORTH_FACE, P, paintStudio, plaque, rosette, W } from './studio';
import { CAT_TILES, dressStudio, type Dressing } from './studio-dressing';
import { studioHouse } from './studiohouse';

/**
 * The painter's workshop: a small studio on the glacier where our map generator paints. Three pattern books on
 * lecterns (the ladder's mix, the paradigms, the designed scenarios): E at one commissions a map of that family, E at
 * the easel another of the last. The real generator (`tools/mapgen/generate.mjs`) runs in a worker and hands back
 * every attempt stage by stage; the canvas shows the grid as each stage left it and the sign over it names the
 * stage. A map the generator's checks reject is scraped off with its reason in plain words; the one it accepts gets a
 * rosette and stays on the easel until the next commission. Three plaques say why we painted maps at all and how
 * close to the ladder's they came, each under what it shows. The room's dressing and its light are
 * `studio-dressing.ts`'s.
 */

/** World pixels an art pixel. */
const PX = B / P;

/** The easel's feet, and the top of its ledge, where a canvas's foot rests (art pixels on screen); the sign's top. */
const FEET = EASEL.feet, LEDGE = FEET - EASEL.ledge, BOARD_Y = 48;
/** Seconds: a canvas set on the easel, one lifted aside, the gap before the next is set on, a rejected one scraped. */
const ARRIVE = 0.55, LIFT = 0.5, OVERLAP = 0.2, SCRAPE = 0.5;
/** Seconds a rejection's reason holds, at full speed and fast; an abandoned seed's notice. */
const REASON = 2.2, REASON_FAST = 0.55, ABANDON = 2.4;

/**
 * The books' families, west to east, their tiles, and their prompts: in a row before the easel, the Ladder's in front
 * of the door, the others three tiles to either side. No tile reaches two books, or the easel and a book.
 */
const BOOKS: { family: Family; x: number; y: number; label: string }[] = [
  { family: 'paradigms', x: 8, y: 10, label: 'Paradigms' },
  { family: 'ladder', x: 11, y: 10, label: 'Ladder' },
  { family: 'designed', x: 14, y: 10, label: 'Designed' },
];
/** The easel's tiles. The row before it is kept clear of standing, so no spot reaches both it and a book. */
const EASEL_TILES = { x: 10, y: 8, w: 3 };

/**
 * The plaques, read with E, each under what it shows. Sources: research/EXPERIMENTS.md ("Fresh-map gate", 2026-11-09:
 * the four changes' ladder and fresh reads; "Ladder-v4 mapgen", 2026-11-12: the classifier), tools/fgate.py's
 * docstring (the gate decides on fresh maps only), tools/README.md's mapgen section (calibrations 2 and 3, the
 * paradigms' and stress families' use, the mixes' win rates), tools/mapgen/generate.mjs (`LADDER_LONG`,
 * `PICKS_BY_AREA`), tools/mapgen/paradigms.mjs and design.mjs (the twelve layouts, the eleven scenarios).
 */
const PLAQUES: { x: number; label: string; lines: string[] }[] = [
  {
    x: 8, label: 'A Ladder Map and a Look-Alike',
    lines: [
      'The map to the left of the easel is an official ladder map. The map to the right is our own generated map. Both are 30 by 30, with rotational symmetry.',
      'To check how close our maps were, we trained a classifier on 130 measurements of each map to tell them apart from the 168 published maps. On an earlier version of our generator, it scored 0.63, where 0.50 means it can\'t tell the two apart.',
      'One giveaway: 41% of ladder maps leave the two tiles along their edges open, but only 19% of ours did.',
      'The version in the Ladder book fixes that. On new maps, the classifier now scores 0.54 to 0.55, close to what it gets by chance (0.50, give or take 0.04).',
    ],
  },
  {
    x: 16, label: 'Why Paint Maps',
    lines: [
      'Even though ladder maps are often representative of tournament maps, the exact map layout isn\'t revealed ahead of time. A change that works on a ladder map might gain nothing, or even do worse, on a tournament map.',
      'Early on, four changes we tested gained on the 128 ladder maps: +1.34, +0.91, +0.47 and +0.37 points of win rate. On new maps the same changes scored +0.27, +0.15, −0.10 and −0.04, close to nothing. The chart shows ladder maps in blue and new maps in red.',
      'Hence, our later changes were almost entirely judged on custom maps. We generated thousands of maps for even a single small change.',
      'Some of our maps aren\'t meant to look like the ladder. The Paradigms book holds twelve layouts the ladder never uses, such as a ring road around a core you can\'t cross, so our bot could handle unexpected tournament maps.',
      'The Designed book holds eleven scenarios that each test one thing, such as an island you can reach only by dash or crystal. Early on, our test maps mixed these in. Later we used both books only to check that our bot held up on strange maps, not to decide whether a change shipped.',
    ],
  },
  {
    x: 19, label: 'Calibration',
    lines: [
      'Our generator copies the ladder\'s numbers. We measured the 128 ladder maps of 5 November (their sizes and shapes, how many picks each size gets, where the altars go and how the camps are grouped) and tuned the generator to match.',
      'The chart shows how long the ladder maps\' longer side is. It runs from 28 to 100 tiles, and about one in six of the maps are 50 to 54 tiles long.',
      'Bigger maps get more picks. In our generator, a map under 1,600 tiles gets 3 picks 37% of the time, 4 picks 42% and 5 picks 21%. A map of 4,900 tiles or more gets 5 picks 93% of the time.',
      'In the end, none of the 74 statistics we compared showed a real difference from the ladder. Switching between versions of the generator moved our bots\' win rates by under half a point, and never changed which bot was better.',
    ],
  },
];
/** The fresh-map gate's four changes, ladder then fresh (points), and the ladder's long sides by band (% of maps). */
const GATE = [1.34, 0.27, 0.91, 0.15, 0.47, -0.10, 0.37, -0.04];
const LONG_SIDES = [4, 15, 4, 10, 12, 10, 20, 2, 9, 3, 5, 2, 12, 4, 10, 3, 5];

export function workshopWorld(): World {
  const w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, Tile.Wall);
  for (let y = 6; y < 12; y++) for (let x = 4; x < 19; x++) w.set(x, y, Tile.Ground);
  for (let x = 10; x < 13; x++) w.set(x, 12, Tile.Ground);
  w.exits.push({ x0: 10, y0: 12, width: 3, height: 1 });
  const block = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.set(x, y, Tile.Wall); };
  // The paint table and the monstera, the canvases by the west wall, the fern's stand; the cat; the taboret; the snake
  // plant and the canvases against the north wall; the side table and the armchair by the fire, the logs; the
  // corner's snake plant.
  block(4, 8, 6, 7); block(4, 5, 7, 9); block(4, 5, 11, 12); block(6, 8, 8, 9); block(8, 9, 7, 8);
  block(12, 15, 6, 7); block(14, 17, 7, 9); block(18, 19, 7, 8); block(18, 19, 11, 12);
  block(EASEL_TILES.x - 1, EASEL_TILES.x + EASEL_TILES.w + 1, EASEL_TILES.y + 1, EASEL_TILES.y + 2);
  w.add({ sprite: 'easel', x: EASEL_TILES.x, y: EASEL_TILES.y, w: EASEL_TILES.w, h: 1, label: 'Easel' });
  // The cat before the books, so where a tile reaches both, the book's prompt wins.
  w.add({ sprite: 'cat', x: CAT_TILES.x, y: CAT_TILES.y, w: CAT_TILES.w, h: 1, label: 'Pet Cat' });
  for (const b of BOOKS) w.add({ sprite: `book-${b.family}`, x: b.x, y: b.y, label: b.label });
  for (const p of PLAQUES) w.add({ sprite: 'plaque', x: p.x, y: 5, label: p.label, lines: p.lines });
  return w;
}

/** A sprite of art pixels, its anchor at texel (ax, ay), at art pixel (x, y). */
function art(t: Texture, ax: number, ay: number, x = 0, y = 0): Sprite {
  const s = new Sprite(t);
  s.anchor.set(ax / t.width, ay / t.height);
  s.scale.set(PX);
  s.position.set(x * PX, y * PX);
  return s;
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => { t = clamp01(t); return t * t * (3 - 2 * t); };
/** Out past the mark and back: a thing set down that settles. */
const easeBack = (t: number) => { t = clamp01(t); const c = 1.7; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

/** A map file's grid as one finished frame, for the hung pictures and the canvas waiting on the easel. */
interface Exhibit { id: string; width: number; height: number; symmetry: 'rotational' | 'horizontal' | 'vertical'; picks: number; spawn: { x: number; y: number; w: number; h: number }; tiles: string; camps: [string, number, number][] }
const exhibit = (id: string) => (exhibits as unknown as Exhibit[]).find(e => e.id === id)!;
function hung(e: Exhibit, cell = 1): Sketch {
  const { width: w, height: h, spawn: s } = e;
  const mx = e.symmetry === 'vertical' ? s.x : w - s.x - s.w, my = e.symmetry === 'horizontal' ? s.y : h - s.y - s.h;
  const frame: Frame = { stage: 'done', t: Uint8Array.from(e.tiles, c => c.charCodeAt(0) - 48), camps: e.camps, spawns: [[s.x, s.y, s.w, s.h], [mx, my, s.w, s.h]] };
  const attempt: Attempt = { attempt: 0, spec: { width: w, height: h, symmetry: e.symmetry, picks: e.picks }, frames: [frame] };
  const k = new Sketch(attempt, PALETTES[0], 1, cell);
  k.finish(0);
  return k;
}

/** A four-point star of light, 5 by 5, for an accepted canvas's glints. */
function glint(): Texture {
  const r = new Raster(5, 5);
  for (let k = -2; k <= 2; k++) { r.set(2 + k, 2, Math.abs(k) === 2 ? 0xfff3c4 : 0xffffff); r.set(2, 2 + k, Math.abs(k) === 2 ? 0xfff3c4 : 0xffffff); }
  return r.texture();
}

/** A canvas on the easel: its sprite, the sketch it shows if painting, its size and top-left (art pixels), its rosette, when it was set on. */
interface Canvas { sprite: Sprite; sketch: Sketch | null; cw: number; ch: number; rosette: Sprite | null; x0: number; y0: number; at: number }

interface Run {
  token: number;
  family: Family;
  painting: Painting | null;
  palette: number;
  /** The try showing, and its phase. */
  index: number;
  phase: 'wait' | 'paint' | 'verdict' | 'scrape' | 'abandoned' | 'done';
  since: number;
  speed: number;
  canvas: Canvas | null;
}

export function buildWorkshop(ctx: RoomContext): RoomScene {
  const { ground, sorted, shadows } = ctx;
  const t0 = performance.now();
  const room = paintStudio();
  ground.addChild(art(canvasTexture(room.base), 0, 0));
  for (const o of room.occluders) {
    const s = art(canvasTexture(o.canvas), 0, 0, o.x0, o.y0);
    s.zIndex = (o.north + 0.5) * PX;
    sorted.addChild(s);
  }
  const shade = (x: number, y: number, rx: number, ry: number, alpha: number) => {
    const s = new Sprite(glowTexture(rx, ry, 3, 1.1));
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.tint = 0x3a2412;
    s.alpha = alpha;
    s.position.set((x + 0.5) * PX, (y + 0.5) * PX);
    shadows.addChild(s);
  };
  /** A raster standing with its foot's middle at art pixel (x, foot), sorted there. */
  const stand = (r: Raster, x: number, foot: number, z = foot) => {
    const s = art(r.texture(), middle(r.w), r.h - 1, placeX(x, r.w), foot);
    s.zIndex = z * PX;
    sorted.addChild(s);
    return s;
  };
  const tileX = (tx: number) => tx * P + P / 2;

  // ------------------------------------------------ the north wall: what the plaques speak of, each over its plaque
  {
    const wall = new Container(), plate = plaque().texture();
    const hang = (r: Raster | Texture, x0: number, y0: number) => { wall.addChild(art(r instanceof Raster ? r.texture() : r, 0, 0, x0, y0)); };
    // The ladder map and the look-alike, either side of the easel, in gilt; a plate on the beadboard under the first.
    [exhibit('ladder'), exhibit('lookalike')].forEach((e, k) => {
      const pic = hung(e), x0 = 207 + k * 125;
      hang(giltFrame(pic.cw, pic.ch), x0, 80);
      hang(pic.texture, x0 + 3, 83);
    });
    hang(plate, 205, NORTH_FACE - 28);
    // Over the mantel, pinned up: why paint maps (the four changes, ladder and fresh in pairs), and calibration (the
    // ladder's long sides) above it to the east, each with its plate.
    hang(chartSheet(LONG_SIDES, 1, false), 430, 25);
    hang(plate, 463, 60);
    hang(chartSheet(GATE, 12, true), 399, 61);
    hang(plate, 405, 94);
    ground.addChild(wall);
  }
  const dressing = dressStudio(ctx, room, PX);

  // ------------------------------------------------ the lecterns, each with its family's book open on it
  const bookFoot = (b: (typeof BOOKS)[number]) => (b.y + 1) * P - 5;
  for (const b of BOOKS) {
    stand(lectern(b.family), tileX(b.x), bookFoot(b));
    shade(tileX(b.x), bookFoot(b) - 1, 11, 3, 0.3);
  }
  // An arrow over each book until its first commission.
  const bookArrows = new Map(BOOKS.map(b => [b.family, ctx.marker({ x: (placeX(tileX(b.x), 21) + 0.5) * PX, y: (bookFoot(b) - 29) * PX }, 'down', `book-${b.family}`)]));

  // ------------------------------------------------ the easel, its sign
  const easel = new Container();
  easel.zIndex = FEET * PX;
  sorted.addChild(easel);
  shade(AX - 0.5, FEET - 1, 36, 6, 0.2);
  easel.addChild(art(easelBack().texture(), middle(EASEL.w), EASEL.mast, placeX(AX, EASEL.w), FEET));
  const canvases = new Container();
  easel.addChild(canvases);
  const clamp = art(easelClamp().texture(), 0, 0, placeX(AX, 13) - middle(13), BOARD_Y + BOARD.h + 1);
  easel.addChild(clamp);
  const ledgeW = 65;
  easel.addChild(art(easelLedge(ledgeW).texture(), 0, 0, placeX(AX, ledgeW) - middle(ledgeW), LEDGE));
  const board = new Board();
  easel.addChild(art(board.texture, 0, 0, placeX(AX, BOARD.w) - middle(BOARD.w), BOARD_Y));
  const effects = new Container();
  easel.addChild(effects);
  const rosetteArt = rosette(), rosetteTex = rosetteArt.texture(), glintTex = glint();
  // The rosette's silhouette in white, to light it in full over the dark wherever it hangs past its canvas.
  const rosetteLit = (() => {
    const m = new Raster(rosetteArt.w, rosetteArt.h);
    for (let i = 0; i < m.w * m.h; i++) if (rosetteArt.alpha[i]) m.set(i % m.w, (i / m.w) | 0, 0xffffff);
    return m.texture();
  })();
  const glints: { s: Sprite; age: number; life: number }[] = [];
  const canvasX0 = (cw: number) => placeX(AX, cw) - middle(cw);

  /** Till the first commission, the ladder map from the wall waits on the easel, at the easel's scale. */
  let idle: Canvas | null;
  {
    const k = hung(exhibit('ladder'), 3), x0 = canvasX0(k.cw), y0 = LEDGE - k.ch, sprite = art(k.texture, 0, 0, x0, y0);
    canvases.addChild(sprite);
    idle = { sprite, sketch: null, cw: k.cw, ch: k.ch, rosette: null, x0, y0, at: -1e9 };
  }
  /** Where the clamp is going: the top of the canvas on the easel. */
  let clampTo = idle.y0 - 3, clampY = clampTo;
  clamp.position.y = clampY * PX;

  // ------------------------------------------------ the camera at the easel
  /** The framing, art pixels: the sign, the canvas at its largest, the easel's feet. */
  const HERO = { x0: AX - 92, x1: AX + 92, y0: BOARD_Y - 6, y1: FEET + 10 };
  let push = 0, pushTo = 0;
  let run: Run | null = null;
  const frameAt = (): MinigameFrame => {
    const { width, height } = ctx.renderer.screen, hw = HERO.x1 - HERO.x0, hh = HERO.y1 - HERO.y0;
    // Whole screen pixels to an art pixel at rest, as many as fit; a beat pushes in past that a moment.
    const s = Math.max(2, Math.floor(Math.min(height / hh, width / hw)));
    const k = s * (1 + push), w = width / k, h = height / k;
    const c = run?.canvas, cy0 = (HERO.y0 + HERO.y1) / 2, aim = c ? c.y0 + c.ch / 2 : cy0;
    const cx = AX, cy = cy0 + (aim - cy0) * Math.min(1, push / 0.08) * 0.6;
    const r = { x0: (cx - w / 2) * PX, y0: (cy - h / 2) * PX, x1: (cx + w / 2) * PX, y1: (cy + h / 2) * PX };
    return { show: r, fill: r };
  };

  // ------------------------------------------------ commissions
  const painter = new Painter();
  let token = 0, last: Family = 'ladder', engaged = false;
  /** The last commission failed: the sign says so until the next. */
  let failed = false;
  /** Canvases lifted off the easel, going aside as they fade. */
  const leaving: { c: Canvas; at: number }[] = [];

  /** The canvas on the easel goes: lifted and set aside, its rosette with it. */
  const clearEasel = (time: number) => {
    if (idle) { leaving.push({ c: idle, at: time }); idle = null; }
    const c = run?.canvas;
    if (!run || !c) return;
    run.canvas = null;
    if (c.rosette) { effects.removeChild(c.rosette); c.sprite.addChild(c.rosette); c.rosette.scale.set(1); c.rosette.position.set(c.cw - 7, -4); }
    leaving.push({ c, at: time });
  };

  const commission = (family: Family, time: number) => {
    bookArrows.get(family)?.dismiss();
    bookArrows.delete(family);
    last = family;
    clearEasel(time);
    const me = ++token;
    failed = false;
    run = { token: me, family, painting: null, palette: Math.floor(Math.random() * PALETTES.length), index: 0, phase: 'wait', since: time, speed: 1, canvas: null };
    const fail = () => { if (run?.token === me) { run = null; failed = true; board.show(['PAINTER FAILED', ''], 'red', ctx.time()); } };
    painter.commission(family).then(p => {
      // A painting with no attempt the easel shows has nothing to put on it: as a failure.
      if (!p.tries.length) { console.error('workshop: the painter sent no attempts', p.preset, p.seed); fail(); return; }
      if (run?.token === me) run.painting = p;
    }, err => {
      // One a newer commission replaced (superseded before it was painted, or failing after) is no matter.
      if (run?.token !== me) return;
      console.error('workshop: the painter failed', err);
      fail();
    });
  };

  /** A try's canvas set on the easel. */
  const startTry = (r: Run, i: number, time: number) => {
    const a = r.painting!.tries[i];
    // After a couple of rejections on a seed, the rest of its failures play fast; the one it keeps plays in full.
    r.speed = a.fail && i >= 2 ? (i >= 6 ? 16 : 6) : 1;
    r.index = i; r.phase = 'paint'; r.since = time;
    const sketch = new Sketch(a, PALETTES[r.palette], r.speed);
    const x0 = canvasX0(sketch.cw), y0 = LEDGE - sketch.ch;
    const sprite = art(sketch.texture, 0, 0, x0, y0);
    sprite.alpha = 0;
    canvases.addChild(sprite);
    r.canvas = { sprite, sketch, cw: sketch.cw, ch: sketch.ch, rosette: null, x0, y0, at: time };
    clampTo = y0 - 3;
    board.show(stageLines(a.frames[0].stage, a.spec, a.frames[0]), 'amber', time);
  };

  const accept = (c: Canvas) => {
    // A rosette pinned to its corner, glints round its edge.
    const ro = art(rosetteTex, 0, 0, c.x0 + c.cw - 7, c.y0 - 4);
    ro.alpha = 0;
    effects.addChild(ro);
    c.rosette = ro;
    for (let k = 0; k < 6; k++) {
      const side = k % 3, along = (k + 0.5) / 6;
      const gx = side === 2 ? (k < 3 ? c.x0 : c.x0 + c.cw) : c.x0 + Math.round(along * c.cw), gy = side === 2 ? c.y0 + Math.round(along * c.ch) : c.y0 + (side ? c.ch : 0);
      const g = art(glintTex, 2, 2, gx, gy);
      g.blendMode = 'add';
      g.alpha = 0;
      effects.addChild(g);
      glints.push({ s: g, age: -0.25 - k * 0.12, life: 0.55 });
    }
  };

  const updateRun = (time: number) => {
    const r = run;
    if (!r) { if (!failed) board.show(['CUSTOM MAP', 'GENERATOR'], 'amber', time); pushTo = 0; return; }
    const p = r.painting;
    if (r.phase === 'wait') {
      // The try is set on once the last canvas is clear of the easel.
      if (p && leaving.every(l => time - l.at >= OVERLAP)) startTry(r, r.index, time);
      pushTo = 0;
      return;
    }
    if (!p) return;
    const a = p.tries[r.index], c = r.canvas, dt = time - r.since;
    switch (r.phase) {
      case 'paint': {
        if (!c?.sketch) return;
        const t = dt - ARRIVE / Math.min(r.speed, 2);
        if (t < 0) { pushTo = 0; return; }
        c.sketch.update(t, time);
        const s = c.sketch.stageAt(t);
        board.show(stageLines(s.stage, a.spec, s.frame), 'amber', time);
        pushTo = s.stage === 'mirror' && r.speed === 1 ? 0.05 : 0;
        if (t >= c.sketch.length) {
          r.phase = a.fail ? 'verdict' : 'done'; r.since = time;
          if (a.fail) board.show(failLines(a), 'red', time);
          else { board.show(acceptLines(a), 'green', time); accept(c); }
        }
        return;
      }
      case 'verdict':
        pushTo = r.speed === 1 ? 0.035 : 0;
        if (dt >= (r.speed > 1 ? REASON_FAST : REASON)) { r.phase = 'scrape'; r.since = time; }
        return;
      case 'scrape': {
        if (!c?.sketch) return;
        const u = dt / (SCRAPE / Math.min(r.speed, 2));
        c.sketch.wipe(smooth(u), time);
        pushTo = 0;
        if (u >= 1) {
          clearEasel(time);
          if (r.index + 1 < p.tries.length) { r.phase = 'wait'; r.index++; r.since = time; }
          // The easel shows only the tries it shows well; the seed went after all 40 of its attempts failed.
          else { r.phase = 'abandoned'; r.since = time; board.show(abandonLines(40), 'amber', time); }
        }
        return;
      }
      case 'abandoned':
        // As a suite does: the seed goes, and a fresh one is drawn for the same family.
        if (dt >= ABANDON) commission(r.family, time);
        return;
      case 'done':
        // Accepted: a push in on it, easing back to rest close.
        pushTo = dt < 1.6 ? 0.09 : 0.035;
        return;
    }
  };

  const scene: RoomScene = {
    entry: { x: 11, y: 11, facing: 1 },
    view: () => ({ x: 11.5 * B, y: 6.6 * B, zoom: 0.70 }),
    camera: {
      hold: { x0: 11.5 * B, y0: 6.5 * B, x1: 11.5 * B, y1: 9.5 * B },
      margin: 3 * B,
      bounds: { x0: 0, y0: 0, x1: W * B, y1: H * B },
    },
    // Unlike the other dark rooms, the workshop has never drawn its spells over its dark, lifted its fighters or dimmed
    // their day shadows: kept so, rather than take `ctx.light`'s defaults, until someone decides it should.
    effectLayer: () => null,
    fighterFilter: () => null,
    darkness: () => 0,
    use(e: Entity) {
      if (e.sprite === 'cat') { dressing.pet(ctx.time()); return true; }
      const book = BOOKS.find(b => e.sprite === `book-${b.family}`);
      if (!book && e.sprite !== 'easel') return false;
      const time = ctx.time();
      // A book always starts a fresh commission; the easel starts another of the last family unless one is painting.
      if (book) commission(book.family, time);
      else if (!run || run.phase === 'done') commission(last, time);
      engaged = true;
      ctx.engage(true);
      return true;
    },
    leave() {
      if (!engaged) return;
      engaged = false;
      ctx.engage(false);
    },
    leaveLabel: 'Exit Easel',
    againLabel: 'Draw Again',
    // A fresh commission of the last family, as its book would start: one still painting gives way to it.
    again() { commission(last, ctx.time()); },
    frame: () => (engaged ? frameAt() : null),
    update({ dt, time }) {
      dressing.update(dt, time);
      updateRun(time);
      board.update(time);
      push += (pushTo - push) * (1 - Math.exp(-dt * 2.4));
      if (Math.abs(pushTo - push) < 1e-4) push = pushTo;

      // The canvas on the easel: set on from just above, settling onto the ledge as it fades in.
      const c = run?.canvas;
      if (run && c) {
        const u = (time - c.at) / (ARRIVE / Math.min(run.speed, 2));
        c.sprite.alpha = smooth(u * 1.6);
        let x = c.x0;
        // A rejection shudders it once.
        if (run.phase === 'verdict') {
          const v = time - run.since;
          if (v < 0.24) x += Math.round(Math.sin(v * 52) * (1 - v / 0.24) * 1.6);
        }
        c.sprite.position.set(x * PX, Math.round(c.y0 - 12 * (1 - easeBack(u))) * PX);
        if (c.rosette) {
          // The rosette drops into place.
          const v = run.phase === 'done' ? time - run.since : 0;
          c.rosette.alpha = smooth(v / 0.15);
          c.rosette.position.y = Math.round(c.y0 - 4 - 8 * (1 - easeBack(v / 0.4))) * PX;
        }
      }
      // The clamp slides along the mast to the canvas's top, easing in.
      clampY += (clampTo - clampY) * (1 - Math.exp(-dt * 9));
      clamp.position.y = Math.round(clampY) * PX;
      for (let i = leaving.length - 1; i >= 0; i--) {
        const l = leaving[i], u = (time - l.at) / LIFT;
        // Its texture is its sketch's, or the ladder map's that waited before the first commission.
        if (u >= 1) { const t = l.c.sprite.texture; l.c.sprite.destroy({ children: true }); t.destroy(true); leaving.splice(i, 1); continue; }
        const e = smooth(u);
        l.c.sprite.position.set(Math.round(l.c.x0 + 26 * e) * PX, Math.round(l.c.y0 - 6 * Math.sin(Math.PI * Math.min(1, u * 1.4))) * PX);
        l.c.sprite.alpha = 1 - e;
      }
      // The sign and the canvases light themselves a little: the sign's a lit board, a canvas catches the room's light.
      const lit: Parameters<Dressing['light']>[0] = [{ x: placeX(AX, BOARD.w) - middle(BOARD.w), y: BOARD_Y, w: BOARD.w, h: BOARD.h, a: 1, cover: 1 }];
      const onEasel = [idle, run?.canvas, ...leaving.map(l => l.c)].filter((k): k is Canvas => !!k);
      for (const k of onEasel) lit.push({ x: k.sprite.position.x / PX, y: k.sprite.position.y / PX, w: k.cw, h: k.ch, a: 0.55 * k.sprite.alpha, cover: k.sprite.alpha });
      for (const k of onEasel) {
        const ro = k.rosette;
        if (!ro) continue;
        // On the easel it hangs in the effects at room coordinates; set aside, it rides on its canvas.
        const inCanvas = ro.parent === k.sprite, x = (inCanvas ? k.sprite.position.x / PX + ro.position.x : ro.position.x / PX), y = (inCanvas ? k.sprite.position.y / PX + ro.position.y : ro.position.y / PX);
        lit.push({ x, y, w: rosetteArt.w, h: rosetteArt.h, a: ro.alpha * k.sprite.alpha, cover: ro.alpha * k.sprite.alpha, tex: rosetteLit });
      }
      dressing.light(lit);
      for (let i = glints.length - 1; i >= 0; i--) {
        const g = glints[i];
        g.age += dt;
        if (g.age >= g.life) { g.s.destroy(); glints.splice(i, 1); continue; }
        g.s.alpha = g.age < 0 ? 0 : Math.sin((Math.PI * g.age) / g.life);
      }
    },
  };
  console.debug(`workshop painted in ${Math.round(performance.now() - t0)} ms`);
  return scene;
}

export { studioHouse as workshopBuilding };
