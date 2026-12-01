import { Graphics, Text } from 'pixi.js';
import { B } from '../foliage';
import { buildWalls, buildWallShadows } from '../terrain';
import { Tile, type World } from '../world';
import type { Point, RoomContext } from './index';

/**
 * The arcade's layout and its painting: a PLACEHOLDER, to be replaced by the real room. Everything about where things
 * stand and how they look is here; `arcade.ts` only wires them (the cabinets' cards, the scoreboard). Keep the names
 * exported below (`ARCADE`'s fields, `layArcade`, `paintArcade`) and the wiring needs no change.
 *
 * Today: a plain hall, a wall round it, five cabinets and the scoreboard a row off the north wall, each one tile with the
 * tile in front of it (south) to stand on and press E. They stand three tiles apart, so no tile reaches two.
 */
export const ARCADE = {
  w: 21,
  h: 9,
  /** Where `?room=arcade` and the T menu land. */
  entry: { x: 10, y: 6 },
  /** The way out (outdoors, to the spawn, until the arcade has a door). */
  exit: { x: 10, y: 8 },
  /** Each game's cabinet (by `MinigameInfo.id`); its player stands on the tile south of it. */
  cabinets: { mine: { x: 3, y: 2 }, hedge: { x: 6, y: 2 }, dash: { x: 9, y: 2 }, mirror: { x: 12, y: 2 }, tactics: { x: 15, y: 2 } } as Record<string, Point>,
  scoreboard: { x: 18, y: 2 },
};

/** The hall's tiles: floor inside a ring of wall, a gap in the south wall for the way out. */
export function layArcade(w: World) {
  for (let y = 0; y < ARCADE.h; y++) for (let x = 0; x < ARCADE.w; x++)
    w.set(x, y, x === 0 || y === 0 || x === ARCADE.w - 1 || y === ARCADE.h - 1 ? Tile.Wall : Tile.Ground);
  w.set(ARCADE.exit.x, ARCADE.exit.y, Tile.Ground);
}

/** Flat placeholder tiles, the outdoor walls, and each cabinet a box with a screen and its game's name. */
export function paintArcade(ctx: RoomContext, titles: Record<string, string>) {
  const { world } = ctx;
  const g = new Graphics();
  for (let y = 0; y < ARCADE.h; y++) for (let x = 0; x < ARCADE.w; x++)
    if (world.at(x, y) === Tile.Ground) g.rect(x * B, y * B, B, B).fill((x + y) % 2 ? 0x2a2440 : 0x302a48);
  const box = (p: Point, body: number, screen: number, name: string) => {
    const x = p.x * B, y = p.y * B;
    g.rect(x + 0.08 * B, y - 0.5 * B, 0.84 * B, 1.45 * B).fill(body);
    g.rect(x + 0.18 * B, y - 0.35 * B, 0.64 * B, 0.5 * B).fill(screen);
    g.rect(x + 0.18 * B, y + 0.35 * B, 0.64 * B, 0.12 * B).fill(0x14101c);
    const t = new Text({ text: name, resolution: 2, style: { fontFamily: 'Silkscreen', fontSize: 11, fill: 0xf4f5fa, align: 'center', stroke: { color: 0x0d0f17, width: 3 }, wordWrap: true, wordWrapWidth: 2.6 * B } });
    t.anchor.set(0.5, 1);
    t.position.set(x + 0.5 * B, y - 0.55 * B);
    ctx.over.addChild(t);
  };
  for (const [id, p] of Object.entries(ARCADE.cabinets)) box(p, 0x3a3f6a, 0x5fd8ff, titles[id] ?? id);
  box(ARCADE.scoreboard, 0x6a4a2a, 0xffd23f, 'Scores');
  ctx.ground.addChild(g, buildWallShadows(world));
  buildWalls(world, ctx.atlases, c => ctx.sorted.addChild(c));
}
