import type { MinigameInfo } from './types';
import { info as mine } from '../rooms/mine';
import { info as hedge } from '../rooms/hedge';
import { info as dash } from '../rooms/dash';
import { info as mirror } from '../rooms/mirror';
import { info as tactics } from '../rooms/tactics';

/** The arcade's games, in the cabinets' order. Each game's card is its own (`info` in its room's file). */
export const GAMES: MinigameInfo[] = [mine, hedge, dash, mirror, tactics];

export const gameInfo = (id: string) => GAMES.find(g => g.id === id);
