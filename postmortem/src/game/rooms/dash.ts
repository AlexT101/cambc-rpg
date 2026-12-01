import { Graphics } from 'pixi.js';
import { B } from '../foliage';
import { INK, ink, Strip } from '../minigame/hud';
import type { MinigameInfo } from '../minigame/types';
import { buildWalls, buildWallShadows } from '../terrain';
import { Tile, World } from '../world';
import type { RoomContext, RoomScene } from './index';

/**
 * The Dash Gauntlet (an MVP for playtesting): floor islands over holes, crossed by Vendetta's dash, which here comes
 * back only on breaking a gem cluster (one hit; it regrows after REGROW seconds), as her passive readies it on a kill.
 * The clock starts on leaving the start pad and stops on the goal pad. Placeholder looks: flat tiles, the outdoor walls.
 *
 * `.` floor, ` ` hole, `#` wall, `C` a cluster on floor, `K` a cluster on a pedestal over a hole (its tile stays a hole,
 * so it never joins the floors either side), `S` the start pad, `G` the goal pad.
 */
const MAP = [
  '                                                  ',
  ' ....C...                    C.....               ',
  ' ........ ...#..C... K   K   ...... ..            ',
  ' SS...... ...#...... .   .   ...... ..            ',
  ' SS...... .C.#......   .   . ...... ..            ',
  ' ........     ......   K   K ...... K             ',
  ' ........                           ..            ',
  '             ...             ...    .. ..#...     ',
  '             ....#....       ..C       ..#... GGG ',
  '             ....#.#.. .....           ..#... GGG ',
  '             ....#.#.. .....           ...... GGG ',
  '             ......#.C C....           .....C     ',
  '                                                  ',
];
const W = MAP[0].length, H = MAP.length;
const REGROW = 3;
/** Medal times, seconds: gold about the fastest route we ran, bronze generous. */
const MEDALS = [
  { name: 'GOLD', time: 16, color: '#f2c94c' },
  { name: 'SILVER', time: 24, color: '#cfd6de' },
  { name: 'BRONZE', time: 40, color: '#d08a4e' },
];
const ENTRY = { x: 2, y: 4 };

/** The cabinet's card. */
export const info: MinigameInfo = {
  id: 'dash',
  title: 'Dash Gauntlet',
  intro: [
    'Cross the islands as Vendetta, from the start pad to the goal pad, against the clock.',
    'Q dashes over holes. The dash comes back only when you break a gem cluster.',
    'R restarts.',
  ],
};

const at = (x: number, y: number) => MAP[y]?.[x] ?? ' ';

export function dashWorld(): World {
  const w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = at(x, y);
    w.set(x, y, c === '#' ? Tile.Wall : c === ' ' || c === 'K' ? Tile.Void : Tile.Ground);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    if (at(x, y) === 'C' || at(x, y) === 'K') w.add({ sprite: 'gem-cluster', x, y });
  w.start = { ...ENTRY };
  return w;
}

export function buildDash(ctx: RoomContext): RoomScene & { gauntlet: unknown } {
  const { world } = ctx;
  // The floor: flat checkered tiles, a cliff face under each edge over a hole, the pads tinted.
  const g = new Graphics();
  const floor = (x: number, y: number) => world.at(x, y) === Tile.Ground || world.at(x, y) === Tile.Wall;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = at(x, y);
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
  }
  ctx.ground.addChild(g, buildWallShadows(world));
  buildWalls(world, ctx.atlases, c => ctx.sorted.addChild(c));

  // The clock, best and medals: the arcade's strip over the game.
  const hud = new Strip();

  const pad = (x: number, y: number, c: string) => at(x, y) === c;
  let state: 'ready' | 'running' | 'done' = 'ready', t0 = 0, last = 0, best = Infinity;
  const fmt = (s: number) => (Number.isFinite(s) ? s.toFixed(2) : '--.--');
  const medal = (s: number) => MEDALS.find(m => s <= m.time);
  const draw = () => {
    const m = state === 'done' ? medal(last) : undefined;
    const line1 = `TIME ${fmt(state === 'ready' ? 0 : last)}   BEST ${fmt(best)}`;
    const line2 = MEDALS.map(x => ink(`${x.name} ${x.time.toFixed(0)}`, x.color)).join('  ');
    const line3 = state === 'done' ? (m ? ink(`FINISH - ${m.name}`, m.color) : 'FINISH - NO MEDAL') : ink('R RESTART', INK.dim);
    hud.set([line1, line2, line3]);
  };

  return {
    entry: { ...ENTRY, facing: 1 },
    camera: { hold: { x0: 0, y0: 0, x1: W * B, y1: H * B }, margin: 3 * B, bounds: { x0: -B, y0: -B, x1: (W + 1) * B, y1: (H + 1) * B } },
    minigame: {
      champion: 'Vendetta',
      combat: true,
      breakables: { regrow: REGROW, spent: ['dash'] },
      start() { state = 'ready'; last = 0; hud.show(true); draw(); },
      stop() { hud.show(false); },
      key(k, repeat) {
        if (k !== 'r' && k !== 'backspace') return false;
        if (!repeat) ctx.arcade.restart();
        return true;
      },
    },
    // For scripted checks: the run.
    gauntlet: { get status() { return { state, time: last, best }; } },
    // Pulled back, a little ahead of the player, so the next islands show.
    view: p => ({ x: Math.min(Math.max(p.x + 2 * B, 9 * B), (W - 9) * B), y: (H * B) / 2, zoom: 0.75 }),
    update({ time, player }) {
      const x = Math.floor(player.x / B), y = Math.floor(player.y / B);
      if (state === 'ready' && !pad(x, y, 'S')) { state = 'running'; t0 = time; }
      if (state === 'running') {
        last = time - t0;
        if (pad(x, y, 'G')) { state = 'done'; best = Math.min(best, last); ctx.arcade.win(1); }
      }
      draw();
    },
  };
}
