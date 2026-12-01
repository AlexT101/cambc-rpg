import { GAMES } from '../minigame/games';
import { World, type Entity } from '../world';
import { ARCADE, ATTENDANT, layArcade, paintArcade } from './arcade-layout';
import type { RoomContext, RoomScene } from './index';

/**
 * The arcade (`?room=arcade`, and the T menu): a cabinet for each minigame, a scoreboard and an attendant at a desk.
 * E at a cabinet shows its game's card (`MinigameInfo`), whose Play goes into the game; E at either end of the desk
 * shows each game's levels completed this session; E at its middle, the attendant's greeting. Leaving a game lands in front of its cabinet (`Arcade.returnSpot`). This file is only the
 * wiring: where everything stands, how it looks and what it does each frame (its camera, light and screens) is
 * `arcade-layout.ts`, whose `paintArcade` gives the scene those parts.
 */
const CABINET = 'arcade-cabinet:', SCOREBOARD = 'arcade-scoreboard', ATTENDANT_ID = 'arcade-attendant';

export function arcadeWorld(): World {
  const w = new World(ARCADE.w, ARCADE.h);
  layArcade(w);
  for (const info of GAMES) {
    const at = ARCADE.cabinets[info.id];
    if (at) w.add({ sprite: CABINET + info.id, x: at.x, y: at.y, w: at.w, label: info.title });
  }
  for (const at of ARCADE.scoreboard) w.add({ sprite: SCOREBOARD, x: at.x, y: at.y, label: 'Scoreboard' });
  w.add({ sprite: ATTENDANT_ID, x: ARCADE.attendant.x, y: ARCADE.attendant.y, label: ATTENDANT.label, lines: ATTENDANT.lines });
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
      // The attendant: their lines, as dialogue; the arrow over them goes.
      if (e.sprite === ATTENDANT_ID) look.greeted();
      return false;
    },
  };
}
