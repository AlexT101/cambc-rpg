import { prismBarrage, type Effect, type EffectContext, type Origin, type Point } from './effects';

/** The visualiser's ability icons: 16 px cells, a row per champion, columns passive, spell 1, spell 2. */
export const ABILITY_ATLAS = { src: '/assets/ability-atlas.png', cell: 16, columns: 6, rows: 14 };
export interface IconCell { row: number; column: number }

/** Cooldowns run down in the game's 8 rounds: a slot cast in round t is ready again in round t+8. */
export const COOLDOWN_STEPS = 8;

interface AbilityBase {
  id: string;
  name: string;
  /** The mouse button that casts it (MouseEvent.button) and its label. */
  button: number;
  input: string;
  icon: IconCell;
  /** Seconds. */
  cooldown: number;
  /** Chebyshev range in tiles. */
  range: number;
}
/** A spell on a tile: `radius` is its square area's, and `effect` draws it from the caster onto the area's tiles. */
export interface GroundAbility extends AbilityBase {
  kind: 'ground';
  radius: number;
  effect(ctx: EffectContext, origin: Origin, tiles: Point[]): Effect;
}
/** A move of up to `range` king steps, landing as the game's dash does. */
export interface DashAbility extends AbilityBase { kind: 'dash' }
export type Ability = GroundAbility | DashAbility;

/** What the HUD shows for one ability: `step` is how many of COOLDOWN_STEPS remain covered. */
export interface AbilityState { id: string; name: string; input: string; icon: IconCell; step: number }

const dash = (icon: IconCell): DashAbility => ({ id: 'dash', name: 'Dash', button: 2, input: 'R-Click', icon, cooldown: 4, range: 2, kind: 'dash' });
/** The action bar's move icon, for champions the game gives no dash. */
const DASH = dash({ row: 0, column: 2 });

/** Abilities by champion sprite name; a champion missing here gets the dash alone. */
const ABILITIES: Record<string, Ability[]> = {
  prism: [
    { id: 'barrage', name: 'Barrage', button: 0, input: 'Click', icon: { row: 7, column: 2 }, cooldown: 6, range: 4, kind: 'ground', radius: 1, effect: prismBarrage },
    DASH,
  ],
  // Champions whose second spell is the game's dash keep its icon.
  vendetta: [dash({ row: 3, column: 2 })],
  issac: [dash({ row: 5, column: 2 })],
  ren: [dash({ row: 10, column: 2 })],
  'heart-of-ruin-sprite': [dash({ row: 11, column: 2 })],
};

export function abilitiesFor(champion: string): Ability[] {
  return ABILITIES[champion] ?? [DASH];
}
