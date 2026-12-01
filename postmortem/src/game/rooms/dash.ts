import { Graphics } from 'pixi.js';
import { B } from '../foliage';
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

export function buildDash(ctx: RoomContext): RoomScene {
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

  // The clock, best and medals: a plain HTML strip over the game.
  const hud = document.createElement('div');
  Object.assign(hud.style, {
    position: 'fixed', top: '12px', left: '50%', transform: 'translateX(-50%)', zIndex: '50', pointerEvents: 'none',
    font: '16px var(--pixel, monospace)', color: '#fff', background: 'rgba(10,12,18,0.78)', padding: '8px 14px',
    border: '2px solid #444a58', whiteSpace: 'pre', textAlign: 'center', display: 'none', letterSpacing: '0.06em',
  } as Partial<CSSStyleDeclaration>);
  document.body.appendChild(hud);

  const pad = (x: number, y: number, c: string) => at(x, y) === c;
  let state: 'ready' | 'running' | 'done' = 'ready', t0 = 0, last = 0, best = Infinity, shown = '';
  const fmt = (s: number) => (Number.isFinite(s) ? s.toFixed(2) : '--.--');
  const medal = (s: number) => MEDALS.find(m => s <= m.time);
  const draw = () => {
    const m = state === 'done' ? medal(last) : undefined;
    const line1 = `TIME ${fmt(state === 'ready' ? 0 : last)}   BEST ${fmt(best)}`;
    const line2 = MEDALS.map(x => `<span style="color:${x.color}">${x.name} ${x.time.toFixed(0)}</span>`).join('  ');
    const line3 = state === 'done' ? (m ? `<span style="color:${m.color}">FINISH - ${m.name}</span>` : 'FINISH - NO MEDAL') : '<span style="color:#8a90a0">R RESTART</span>';
    const html = `${line1}\n${line2}\n${line3}`;
    if (html !== shown) { hud.innerHTML = html; shown = html; }
  };

  return {
    entry: { ...ENTRY, facing: 1 },
    camera: { hold: { x0: 0, y0: 0, x1: W * B, y1: H * B }, margin: 3 * B, bounds: { x0: -B, y0: -B, x1: (W + 1) * B, y1: (H + 1) * B } },
    gauntlet: {
      champion: 'Vendetta',
      regrow: REGROW,
      restart() { state = 'ready'; last = 0; draw(); },
      get status() { return { state, time: last, best }; },
    },
    // Pulled back, a little ahead of the player, so the next islands show.
    view: p => ({ x: Math.min(Math.max(p.x + 2 * B, 9 * B), (W - 9) * B), y: (H * B) / 2, zoom: 0.75 }),
    enter(on) { hud.style.display = on ? 'block' : 'none'; if (on) { state = 'ready'; last = 0; } draw(); },
    update({ time, player }) {
      const x = Math.floor(player.x / B), y = Math.floor(player.y / B);
      if (state === 'ready' && !pad(x, y, 'S')) { state = 'running'; t0 = time; }
      if (state === 'running') {
        last = time - t0;
        if (pad(x, y, 'G')) { state = 'done'; best = Math.min(best, last); }
      }
      draw();
    },
  };
}
