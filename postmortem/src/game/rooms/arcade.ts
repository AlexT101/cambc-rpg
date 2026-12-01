import { GAMES } from '../minigame/games';
import { World, type Entity } from '../world';
import { ARCADE, layArcade, paintArcade } from './arcade-layout';
import type { RoomContext, RoomScene } from './index';

/**
 * The arcade (`?room=arcade`, and the T menu): a cabinet for each minigame and a scoreboard. E at a cabinet shows its
 * game's card (`MinigameInfo`), whose Play goes into the game; E at the scoreboard shows each game's best levels
 * completed this session. Leaving a game lands in front of its cabinet (`Arcade.returnSpot`). This file is only the
 * wiring: where everything stands, how it looks and what it does each frame (its camera, light and screens) is
 * `arcade-layout.ts`, whose `paintArcade` gives the scene those parts.
 */
const CABINET = 'arcade-cabinet:', SCOREBOARD = 'arcade-scoreboard';

export function arcadeWorld(): World {
  const w = new World(ARCADE.w, ARCADE.h);
  layArcade(w);
  for (const info of GAMES) {
    const at = ARCADE.cabinets[info.id];
    if (at) w.add({ sprite: CABINET + info.id, x: at.x, y: at.y, label: info.title });
  }
  w.add({ sprite: SCOREBOARD, x: ARCADE.scoreboard.x, y: ARCADE.scoreboard.y, label: 'Scoreboard' });
  w.exits.push({ x0: ARCADE.exit.x, y0: ARCADE.exit.y, width: 1, height: 1 });
  w.start = { ...ARCADE.entry };
  return w;
}

export function buildArcade(ctx: RoomContext): RoomScene {
  const look = paintArcade(ctx);
  return {
    ...look,
    entry: { ...ARCADE.entry, facing: 1 },
    use(e: Entity) {
      if (e.sprite.startsWith(CABINET)) { ctx.arcade.cabinet(e.sprite.slice(CABINET.length)); return true; }
      if (e.sprite === SCOREBOARD) { ctx.arcade.scoreboard(); return true; }
      return false;
    },
  };
}
