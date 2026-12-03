import { Graphics } from 'pixi.js';
import { UI_SCALE } from '../../ui';
import { B } from '../foliage';
import { INK, ink, Strip } from '../../ui/minigame-hud';
import type { MinigameInfo } from '../minigame/types';
import { buildWalls, buildWallShadows } from '../terrain';
import { Tile, World } from '../world';
import { DASH_LEVELS, DASH_REGROW } from './dash-levels';
import type { RoomContext, RoomScene } from './index';
import { keyName } from '../../keys';

/**
 * The Dash Gauntlet: a time trial as Vendetta over floor islands and holes, crossed by her dash, which here comes back
 * only on breaking a gem cluster (one hit; it regrows after `DASH_REGROW` seconds), as her passive readies it on a
 * kill. A dash lands exactly where it is aimed (`breakables.fall`): aimed over a hole, she falls, and the run is lost.
 * The clock starts on leaving the start pad and stops on the goal pad. Flat arcade tiles and the outdoor walls.
 *
 * The courses are `dash-levels.ts`'s, all laid in this one world, one band each, with void between them taller than
 * the view, so the level being played is the band the player is placed in and the view frames only it. An exit tile
 * by each start pad asks to leave (`World.exits`).
 */

/** Rows of void between two levels' bands. */
const GAP = 16;
/** Seconds a fall shows before the game-over overlay. */
const FALL_BEAT = 1.0;
const MEDALS = [
  { name: 'GOLD', color: INK.medal },
  { name: 'SILVER', color: INK.silver },
  { name: 'BRONZE', color: INK.bronze },
];
/**
 * The HUD over the view, in screen pixels at UI scale 1: the strip from the top (its offset, two lines, padding and
 * border), the ability bar from the bottom (beside the 4% it sits up from the edge). The view fits a course between them.
 */
const HUD_TOP = 80, HUD_BOTTOM = 62;
/** Seconds a straight step waits after a walking key is pressed, for a second key that makes it a diagonal. */
const DIAGONAL_GRACE = 0.07;
const WALK_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright']);
/** The closest the view comes, so a short course still shows its next islands ahead. */
const MAX_ZOOM = 0.8;

/**
 * The cabinet's card and the rules shown on coming in, the one place the game explains itself. The game's rules behind them: a dash crosses holes but not walls or visible
 * camps (cambc-rules.yaml, `abilities.dash`), and Vendetta's passive readies both her abilities on a kill
 * (`champions.vendetta.passive`); breaking a cluster stands in for the kill. Landing exactly where aimed, and falling,
 * are this game's own.
 */
export const info: MinigameInfo = {
  id: 'dash',
  title: 'Dash Gauntlet',
  blurb: 'Race Vendetta across islands over the void, breaking gem clusters to get her dash back.',
  // Read as the rules show, so the dash's key is named as this keyboard prints it (A on AZERTY).
  get rules() {
    return [
      'Get from the blue pad to the gold pad as fast as you can.',
      `${keyName('q')} dashes two tiles over holes, the way you are holding or toward the pointer.`,
      'Your dash starts used up. Break a gem cluster to ready it, as a kill does in the game.',
    ];
  },
  levels: DASH_LEVELS.length,
};

/** Each level's band: its top row in the world. */
const BANDS = DASH_LEVELS.reduce<number[]>((tops, _, i) => [...tops, i ? tops[i - 1] + DASH_LEVELS[i - 1].map.length + GAP : 0], []);
const W = Math.max(...DASH_LEVELS.map(l => l.map[0].length));
const H = BANDS[BANDS.length - 1] + DASH_LEVELS[DASH_LEVELS.length - 1].map.length;

/** A level's tile, in its own coordinates. */
const at = (n: number, x: number, y: number) => DASH_LEVELS[n].map[y]?.[x] ?? ' ';
/** Each level's rows that hold anything, first and last. */
const ROWS = DASH_LEVELS.map(l => {
  const used = l.map.map((r, y) => (r.trim() ? y : -1)).filter(y => y >= 0);
  return { y0: Math.min(...used), y1: Math.max(...used) };
});

export function dashWorld(): World {
  const w = new World(W, H);
  DASH_LEVELS.forEach((l, n) => {
    const top = BANDS[n];
    for (let y = 0; y < l.map.length; y++) for (let x = 0; x < W; x++) {
      const c = at(n, x, y);
      w.set(x, top + y, c === '#' ? Tile.Wall : c === ' ' || c === 'K' ? Tile.Void : Tile.Ground);
      if (c === 'C' || c === 'K') w.add({ sprite: 'gem-cluster', x, y: top + y });
      if (c === 'X') w.exits.push({ x0: x, y0: top + y, width: 1, height: 1 });
    }
  });
  w.start = { ...DASH_LEVELS[0].entry };
  return w;
}

export function buildDash(ctx: RoomContext): RoomScene & { gauntlet: unknown } {
  const { world } = ctx;
  // The floor: flat checkered tiles, a cliff face under each edge over a hole, the pads tinted, the exit a dark slab
  // with a chevron pointing out.
  const g = new Graphics();
  const floor = (x: number, y: number) => world.at(x, y) === Tile.Ground || world.at(x, y) === Tile.Wall;
  DASH_LEVELS.forEach((l, n) => {
    const top = BANDS[n];
    for (let ly = 0; ly < l.map.length; ly++) for (let x = 0; x < W; x++) {
      const c = at(n, x, ly), y = top + ly;
      if (c === 'K') {
        // A narrow stone pedestal rising out of the hole.
        g.rect((x + 0.18) * B, (y + 0.35) * B, 0.64 * B, 0.65 * B).fill(0x6e6a73);
        g.rect((x + 0.18) * B, (y + 0.35) * B, 0.64 * B, 0.16 * B).fill(0x8d8993);
        continue;
      }
      if (!floor(x, y)) continue;
      g.rect(x * B, y * B, B, B).fill((x + y) % 2 ? 0x5f8a44 : 0x67934a);
      if (!floor(x, y + 1)) g.rect(x * B, (y + 1) * B, B, 0.4 * B).fill(0x4a3a2c);
      if (c === 'S' || c === 'G') {
        const color = c === 'S' ? 0x4a8fe0 : 0xe8c04a;
        g.rect((x + 0.06) * B, (y + 0.06) * B, 0.88 * B, 0.88 * B).fill({ color, alpha: 0.55 }).stroke({ color, width: 3, alpha: 0.95 });
      }
      if (c === 'X') {
        g.rect(x * B, y * B, B, B).fill(0x1c2130);
        g.rect((x + 0.06) * B, (y + 0.06) * B, 0.88 * B, 0.88 * B).stroke({ color: 0x8a90a0, width: 3 });
        // A chevron pointing west, out of the course.
        const s = B / 10;
        for (let i = 0; i < 3; i++) {
          g.rect((x + 0.38) * B + i * s, (y + 0.5) * B - (i + 1) * s, s, s).fill(0xe9ecf5);
          g.rect((x + 0.38) * B + i * s, (y + 0.5) * B + i * s, s, s).fill(0xe9ecf5);
        }
      }
    }
  });
  ctx.ground.addChild(g, buildWallShadows(world));
  buildWalls(world, ctx.atlases, c => ctx.sorted.addChild(c));

  // The clock, best and medals: the arcade's strip over the game.
  const hud = new Strip();

  /** When a walking key was last pressed (ms, the page's clock). */
  let pressed = -Infinity;
  let level = 0, state: 'ready' | 'running' | 'fell' | 'done' = 'ready', t0 = 0, last = 0, fellAt = 0;
  /** The minigame's clock as last updated: it stops while play is held, unlike `ctx.time()`. */
  let now = 0;
  /** The best time on each level, kept across visits (`save.ts`; Infinity, unrun, is kept as null). */
  const kept = ctx.saved.get<unknown[]>('best');
  const best = DASH_LEVELS.map((_, n) => { const v = Array.isArray(kept) ? kept[n] : null; return typeof v === 'number' && v > 0 ? v : Infinity; });
  const fmt = (s: number) => (Number.isFinite(s) ? s.toFixed(2) : '--.--');
  const medal = (s: number) => {
    const i = DASH_LEVELS[level].medals.findIndex(m => s <= m);
    return i < 0 ? undefined : MEDALS[i];
  };
  /** The player's tile in the current level's own coordinates. */
  const local = () => { const t = ctx.playerTile(); return { x: t.x, y: t.y - BANDS[level] }; };
  const draw = () => {
    const line1 = `TIME ${fmt(state === 'ready' ? 0 : last)}${best[level] < Infinity ? `   ${ink(`BEST ${fmt(best[level])}`, INK.dim)}` : ''}`;
    const line2 = MEDALS.map((m, i) => ink(`${m.name} ${DASH_LEVELS[level].medals[i]}`, m.color)).join('  ');
    hud.set([line1, line2]);
  };

  return {
    entry: { ...DASH_LEVELS[0].entry, facing: 1 },
    camera: { hold: { x0: 0, y0: 0, x1: W * B, y1: H * B }, margin: 3 * B, bounds: { x0: -B, y0: -B, x1: (W + 1) * B, y1: (H + 1) * B } },
    minigame: {
      champion: 'Vendetta',
      combat: true,
      breakables: { regrow: DASH_REGROW, spent: ['dash'], fall: true },
      // The course being played, from a head's height over its top row to the cliff under its bottom one.
      overview: () => ({ x0: 0, y0: (BANDS[level] + ROWS[level].y0 - 1) * B, x1: DASH_LEVELS[level].map[0].length * B, y1: (BANDS[level] + ROWS[level].y1 + 1.5) * B }),
      start() {
        level = Math.min(ctx.arcade.level(), DASH_LEVELS.length - 1);
        state = 'ready'; last = 0;
        hud.show(true);
        draw();
        const e = DASH_LEVELS[level].entry;
        return { x: e.x, y: BANDS[level] + e.y, facing: 1 };
      },
      stop() { hud.show(false); },
      key(k, repeat) {
        if (WALK_KEYS.has(k)) { if (!repeat) pressed = performance.now(); return false; }
        if (k !== 'r' && k !== 'backspace') return false;
        if (!repeat) ctx.arcade.restart();
        return true;
      },
      held: () => state === 'fell',
      // Walking, but a diagonal toward a hole stays put rather than sliding along the edge, so the keyed dash it aims
      // (two tiles the held way) leaves from where Vendetta stands.
      step(dx, dy) {
        // Two keys pressed for a diagonal land a frame or two apart: a straight step waits for the second a moment.
        if (!(dx && dy) && performance.now() - pressed < DIAGONAL_GRACE * 1000) return null;
        const t = ctx.playerTile(), to = { x: t.x + dx, y: t.y + dy };
        return world.walkable(to.x, to.y) ? { a: to, b: to } : null;
      },
      // Nothing is lost before the clock starts.
      atStake: () => state === 'running',
      landed() {
        const t = ctx.playerTile();
        if (state !== 'running' || world.isLand(t.x, t.y)) return;
        state = 'fell'; fellAt = now;
        ctx.shake(0.15);
      },
    },
    // For scripted checks: the run.
    gauntlet: { get status() { return { level, state, time: last, best: best[level] }; }, bands: BANDS },
    // The course's rows fitted between the strip and the ability bar, from a head's height over the top row to the
    // cliff under the bottom one; across, a little ahead of the player, inside the course and a tile round it.
    view: p => {
      const h = window.innerHeight, w = window.innerWidth, top = HUD_TOP * UI_SCALE, bottom = 0.04 * h + HUD_BOTTOM * UI_SCALE;
      const r = ROWS[level], y0 = (BANDS[level] + r.y0 - 1) * B, y1 = (BANDS[level] + r.y1 + 1.5) * B;
      // Screen pixels per world pixel, and that as a zoom over the player's own (VIEW_TILES rows to the screen).
      const s = Math.max(1, h - top - bottom) / (y1 - y0), zoom = Math.min(MAX_ZOOM, (s * 11 * B) / h);
      const k = (zoom * h) / (11 * B), hw = w / 2 / k, x1 = DASH_LEVELS[level].map[0].length * B;
      const x = x1 + 2 * B <= 2 * hw ? x1 / 2 : Math.min(Math.max(p.x + 2 * B, hw - B), x1 + B - hw);
      // The middle of the rows sits at the middle of the space between the HUD's two pieces.
      return { x, y: (y0 + y1) / 2 - (top - bottom) / 2 / k, zoom };
    },
    update({ time }) {
      now = time;
      const { x, y } = local();
      // The clock starts on leaving the pad for the course: not for the exit beside it.
      if (state === 'ready' && !'SX'.includes(at(level, x, y))) { state = 'running'; t0 = time; }
      if (state === 'running') {
        last = time - t0;
        if (at(level, x, y) === 'G') {
          state = 'done';
          const record = last < best[level];
          best[level] = Math.min(best[level], last);
          if (record) ctx.saved.set('best', best.map(v => (Number.isFinite(v) ? v : null)));
          const m = medal(last);
          ctx.arcade.win([
            m ? ink(`${m.name[0]}${m.name.slice(1).toLowerCase()} medal`, m.color) : 'No medal',
            `Time ${fmt(last)} s`,
            record ? ink('New best', INK.green) : `Best ${fmt(best[level])} s`,
          ]);
        }
      }
      if (state === 'fell' && time - fellAt >= FALL_BEAT) {
        state = 'done';
        ctx.arcade.fail('Fell!', `Into a hole at ${fmt(last)} s.`);
      }
      draw();
    },
  };
}
